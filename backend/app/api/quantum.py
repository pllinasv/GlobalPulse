"""Asynchronous Max-Cut QAOA jobs built from stored report activity."""

import os
import threading
import uuid
from datetime import date

import numpy as np
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from qiskit import QuantumCircuit, transpile
from qiskit.quantum_info import Statevector
from scipy.optimize import minimize
from sqlalchemy import and_, func, select, update

from app.api.auth import require_admin
from app.db import engine, now, quantum_jobs, records

router = APIRouter(prefix="/api/quantum", tags=["quantum"], dependencies=[Depends(require_admin)])


class JobRequest(BaseModel):
    items: list[str] = Field(min_length=4, max_length=10)
    start: date
    end: date


def _weights(items: list[str], start: date, end: date) -> list[tuple[int, int, float]]:
    weeks = max(1, (end - start).days // 7 + 1)
    series = np.zeros((len(items), weeks))
    with engine.connect() as connection:
        rows = connection.execute(select(records.c.country, records.c.published).where(records.c.country.in_(items))).all()
    for country, published in rows:
        if not published or not start <= published.date() <= end:
            continue
        series[items.index(country), min(weeks - 1, (published.date() - start).days // 7)] += 1
    if any(not series[i].any() for i in range(len(items))):
        raise ValueError("Every selected country needs stored records in the chosen period")
    edges = []
    for i in range(len(items)):
        for j in range(i + 1, len(items)):
            left, right = series[i], series[j]
            if np.std(left) == 0 and np.std(right) == 0:
                difference = 0.0 if np.array_equal(left, right) else 1.0
            elif np.std(left) == 0 or np.std(right) == 0:
                difference = 1.0
            else:
                difference = float(1 - np.corrcoef(left, right)[0, 1])
            edges.append((i, j, max(0.0, difference)))
    return edges


def _cut(bits: int, edges: list[tuple[int, int, float]]) -> float:
    return sum(weight for i, j, weight in edges if (bits >> i & 1) != (bits >> j & 1))


def _circuit(n: int, edges: list[tuple[int, int, float]], gamma: float, beta: float) -> QuantumCircuit:
    circuit = QuantumCircuit(n)
    circuit.h(range(n))
    for i, j, weight in edges:
        circuit.rzz(-gamma * weight, i, j)
    circuit.rx(2 * beta, range(n))
    return circuit


def _simulate(n: int, edges: list[tuple[int, int, float]]) -> tuple[dict, QuantumCircuit]:
    cuts = np.array([_cut(bits, edges) for bits in range(1 << n)])
    optimum = float(cuts.max())
    exact_bits = int(np.argmax(cuts))

    def objective(parameters):
        probabilities = Statevector.from_instruction(_circuit(n, edges, *parameters)).probabilities()
        return -float(np.dot(probabilities, cuts))

    optimized = minimize(objective, [0.6, 0.3], method="COBYLA", options={"maxiter": 60})
    circuit = _circuit(n, edges, *optimized.x)
    probabilities = Statevector.from_instruction(circuit).probabilities()
    sampled = np.random.default_rng(42).choice(1 << n, size=1024, p=probabilities)
    chosen = int(max(sampled, key=lambda bits: cuts[bits]))
    return {"cut_value": float(cuts[chosen]), "exact_optimum": optimum,
            "approximation_ratio": float(cuts[chosen] / optimum) if optimum else 1.0,
            "groups": [[i for i in range(n) if chosen >> i & 1], [i for i in range(n) if not chosen >> i & 1]],
            "exact_groups": [[i for i in range(n) if exact_bits >> i & 1], [i for i in range(n) if not exact_bits >> i & 1]],
            "gamma": float(optimized.x[0]), "beta": float(optimized.x[1]), "depth": 1,
            "simulator_shots": 1024, "where": "local_statevector"}, circuit


def _hardware(job_id: str, circuit: QuantumCircuit, edges: list[tuple[int, int, float]], exact: float) -> dict:
    from qiskit_ibm_runtime import QiskitRuntimeService
    from qiskit_ibm_runtime.executor_sampler import Sampler

    with engine.connect() as connection:
        count = connection.scalar(select(func.count()).select_from(quantum_jobs).where(quantum_jobs.c.ibm_job_id.is_not(None)))
    if count >= 5:
        raise RuntimeError("Project hardware job quota reached")
    token = os.environ["IBM_QUANTUM_API_KEY"]
    instance = os.environ["IBM_QUANTUM_INSTANCE"]
    service = QiskitRuntimeService(channel="ibm_quantum_platform", token=token, instance=instance)
    backend = service.least_busy(operational=True, simulator=False, min_num_qubits=circuit.num_qubits)
    measured = circuit.copy()
    measured.measure_all()
    sampler = Sampler(mode=backend)
    job = sampler.run([transpile(measured, backend)], shots=1024)
    with engine.begin() as connection:
        connection.execute(update(quantum_jobs).where(quantum_jobs.c.id == job_id).values(ibm_job_id=job.job_id()))
    counts = job.result(timeout=120)[0].data.meas.get_counts()
    chosen = max((int(bits.replace(" ", ""), 2) for bits in counts), key=lambda bits: _cut(bits, edges))
    value = _cut(chosen, edges)
    return {"cut_value": value, "exact_optimum": exact, "approximation_ratio": value / exact if exact else 1.0,
            "groups": [[i for i in range(circuit.num_qubits) if chosen >> i & 1], [i for i in range(circuit.num_qubits) if not chosen >> i & 1]],
            "where": "ibm_hardware", "shots": 1024, "backend": backend.name}


def solve_job(job_id: str, allow_hardware: bool = True) -> None:
    with engine.begin() as connection:
        row = connection.execute(select(quantum_jobs).where(quantum_jobs.c.id == job_id)).mappings().one()
        connection.execute(update(quantum_jobs).where(quantum_jobs.c.id == job_id).values(status="running"))
    try:
        request = row["request"]
        items = request["items"]
        edges = _weights(items, date.fromisoformat(request["start"]), date.fromisoformat(request["end"]))
        result, circuit = _simulate(len(items), edges)
        if allow_hardware and os.getenv("ENABLE_IBM_HARDWARE") == "1":
            try:
                hardware = _hardware(job_id, circuit, edges, result["exact_optimum"])
                result["simulator"] = {key: result[key] for key in ("cut_value", "approximation_ratio", "groups")}
                result.update(hardware)
            except Exception as error:
                result["where"] = "local_fallback"
                result["hardware_error"] = str(error)[:200]
        result["items"] = items
        result["edges"] = [{"left": items[i], "right": items[j], "weight": round(weight, 4)} for i, j, weight in edges]
        with engine.begin() as connection:
            connection.execute(update(quantum_jobs).where(quantum_jobs.c.id == job_id).values(status="done", result=result, ended_at=now()))
    except Exception as error:
        with engine.begin() as connection:
            connection.execute(update(quantum_jobs).where(quantum_jobs.c.id == job_id).values(status="failed", error=str(error)[:1000], ended_at=now()))


@router.post("/jobs", status_code=202)
def submit(body: JobRequest, admin: dict = Depends(require_admin)) -> dict:
    if body.start > body.end or (body.end - body.start).days > 365 or len(set(body.items)) != len(body.items) or any(not item or len(item) > 120 for item in body.items):
        raise HTTPException(400, "Choose 4-10 distinct countries and a period of at most one year")
    job_id = str(uuid.uuid4())
    with engine.begin() as connection:
        connection.execute(quantum_jobs.insert().values(id=job_id, user_id=admin["id"], status="queued", request={"items": body.items, "start": body.start.isoformat(), "end": body.end.isoformat()}, created_at=now()))
    threading.Thread(target=solve_job, args=(job_id,), daemon=True).start()
    return {"job_id": job_id, "status": "queued"}


@router.get("/jobs/{job_id}")
def get_job(job_id: str, admin: dict = Depends(require_admin)) -> dict:
    with engine.connect() as connection:
        row = connection.execute(select(quantum_jobs).where(and_(quantum_jobs.c.id == job_id, quantum_jobs.c.user_id == admin["id"]))).mappings().first()
    if not row:
        raise HTTPException(404, "Job not found")
    return dict(row)
