"""QAOA p=1 for weighted Max-Cut on 4–10 countries. Only the final circuit can leave this worker."""

import os
import time
from datetime import datetime, timezone
from multiprocessing import get_context
from itertools import combinations
import numpy as np
from pymongo import MongoClient
from pymongo.errors import PyMongoError
from qiskit import QuantumCircuit
from qiskit.quantum_info import Statevector

SHOTS = 1024


def now():
    return datetime.now(timezone.utc)


def database():
    return MongoClient(
        os.environ["MONGO_URI"], tz_aware=True, serverSelectionTimeoutMS=5000
    ).get_default_database()


def problem(means):
    n = len(means)
    span = max(means) - min(means)
    weights = [
        (i, j, abs(means[i] - means[j]) / span) for i, j in combinations(range(n), 2)
    ]
    scores = np.array(
        [
            sum(w for i, j, w in weights if ((mask >> i) ^ (mask >> j)) & 1)
            for mask in range(1 << n)
        ]
    )
    return weights, scores


def circuit(n, weights, gamma, beta):
    qc = QuantumCircuit(n)
    qc.h(range(n))
    for i, j, w in weights:
        if w:
            qc.rzz(-gamma * w, i, j)
    qc.rx(2 * beta, range(n))
    return qc


def optimize(n, weights, scores):
    # Optimize expected cut locally over a fixed grid. No remote calls in this loop.
    def expectation(pair):
        state = Statevector.from_instruction(circuit(n, weights, *pair))
        return float(state.probabilities() @ scores)

    candidates = [
        (i * np.pi / 16, j * np.pi / 32) for i in range(1, 13) for j in range(1, 8)
    ]
    return max(candidates, key=expectation)


def cut(items, scores, keys):
    winner = max(keys, key=lambda mask: scores[mask])
    return {
        "groups": [
            [code for i, code in enumerate(items) if ((winner >> i) & 1) == b]
            for b in (0, 1)
        ],
        "cut": float(scores[winner]),
        "ratio": float(scores[winner] / scores.max()),
    }


def hardware(job_id):
    from qiskit_ibm_runtime import QiskitRuntimeService, SamplerV2
    from qiskit.transpiler.preset_passmanagers import generate_preset_pass_manager

    db = database()
    row = db.jobs.find_one({"_id": job_id})
    service = QiskitRuntimeService(
        channel="ibm_quantum_platform",
        token=os.environ["IBM_API_KEY"],
        instance=os.environ["IBM_INSTANCE"],
    )
    if row.get("ibm_job_id"):
        job = service.job(row["ibm_job_id"])
    else:
        backend = service.least_busy(
            operational=True, simulator=False, min_num_qubits=len(row["items"])
        )
        weights, _ = problem(row["means"])
        qc = circuit(len(row["items"]), weights, *row["angles"])
        qc.measure_all()
        isa = generate_preset_pass_manager(backend=backend, optimization_level=1).run(
            qc
        )
        # Reserve a slot before submission. Never re-submit an uncertain request.
        limit = min(5, max(0, int(os.getenv("IBM_JOB_LIMIT", "0"))))
        db.quota.update_one({"_id": "ibm"}, {"$setOnInsert": {"used": 0}}, upsert=True)
        if not db.quota.update_one(
            {"_id": "ibm", "used": {"$lt": limit}}, {"$inc": {"used": 1}}
        ).modified_count:
            return
        db.jobs.update_one({"_id": job_id}, {"$set": {"reserved": True}})
        job = SamplerV2(mode=backend).run([isa], shots=SHOTS)
        db.jobs.update_one({"_id": job_id}, {"$set": {"ibm_job_id": job.job_id()}})
    while not job.in_final_state():
        time.sleep(4)
    if str(job.status()).upper().split(".")[-1] != "DONE":
        return
    counts = job.result()[0].data.meas.get_int_counts()
    _, scores = problem(row["means"])
    result = cut(row["items"], scores, counts)
    times = job.metrics().get("timestamps", {})

    def interval(a, b):
        if not (times.get(a) and times.get(b)):
            return None
        return (
            datetime.fromisoformat(times[b]) - datetime.fromisoformat(times[a])
        ).total_seconds()

    result.update(
        shots=sum(counts.values()),
        queue_seconds=interval("created", "running"),
        execution_seconds=interval("running", "finished"),
    )
    db.jobs.update_one({"_id": job_id}, {"$set": {"hardware": result}})


def safe_hardware(job_id):
    try:
        hardware(job_id)
    except Exception:
        pass  # Never persist provider exceptions containing account details.


def solve(db, row):
    start = time.monotonic()
    weights, scores = problem(row["means"])
    items = row["items"]
    angles = optimize(len(items), weights, scores)
    state = Statevector.from_instruction(circuit(len(items), weights, *angles))
    state.seed(42)
    counts = state.sample_counts(SHOTS)
    local = cut(items, scores, [int(key, 2) for key in counts])
    local.update(
        shots=SHOTS,
        execution_seconds=time.monotonic() - start,
        queue_seconds=(row["started"] - row["created"]).total_seconds(),
    )
    job_id = row["_id"]
    result = {
        "simulator": local,
        "angles": list(angles),
        "depth": 1,
        "qubits": len(items),
        "optimum": cut(items, scores, range(len(scores))),
        "provider": "simulator",
    }
    db.jobs.update_one({"_id": job_id}, {"$set": result})
    if os.getenv("IBM_ENABLED") == "true":
        if not row.get("reserved") or row.get("ibm_job_id"):
            task = get_context("spawn").Process(target=safe_hardware, args=(job_id,))
            task.start()
            task.join(120)
            if task.is_alive():
                task.terminate()
                task.join()
        saved = db.jobs.find_one({"_id": job_id})
        if "hardware" in saved:
            result["provider"] = "hardware"
        else:
            result["fallback"] = (
                "Hardware unavailable, quota exhausted or 120 s deadline exceeded"
            )
    db.jobs.update_one(
        {"_id": job_id}, {"$set": {**result, "status": "done", "finished": now()}}
    )


if __name__ == "__main__":
    db = database()
    db.jobs.update_many({"status": "running"}, {"$set": {"status": "queued"}})
    while True:
        try:
            row = db.jobs.find_one_and_update(
                {"status": "queued"},
                {"$set": {"status": "running", "started": now()}},
                sort=[("created", 1)],
                return_document=True,
            )
            if row:
                try:
                    solve(db, row)
                except PyMongoError:
                    raise
                except Exception as exc:
                    db.jobs.update_one(
                        {"_id": row["_id"]},
                        {"$set": {"status": "failed", "error": type(exc).__name__}},
                    )
            else:
                time.sleep(1)
        except PyMongoError:
            time.sleep(3)
            raise
