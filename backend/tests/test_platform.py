import os
import unittest
from unittest.mock import patch

from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

from app.api import analytics, auth, etl, quantum
from app.db import metadata, now, quantum_jobs


class PlatformTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        metadata.create_all(self.engine)
        self.patches = [patch.object(module, "engine", self.engine) for module in (auth, analytics, etl, quantum)]
        self.patches += [patch.object(auth, "init_db", lambda: None), patch.dict(os.environ, {"JWT_SECRET": "a" * 32})]
        for item in self.patches:
            item.start()

    def tearDown(self):
        for item in reversed(self.patches):
            item.stop()
        self.engine.dispose()

    def test_authentication_and_refresh_revocation(self):
        account = auth.register(auth.Credentials(username="member", password="password123"))
        self.assertEqual(account["role"], "user")
        with self.assertRaises(auth.HTTPException) as wrong:
            auth.login(auth.Credentials(username="missing", password="password123"))
        self.assertEqual(wrong.exception.status_code, 401)
        tokens = auth.login(auth.Credentials(username="member", password="password123"))
        self.assertEqual(auth.current_user("Bearer " + tokens["access_token"])["id"], account["id"])
        refreshed = auth.refresh(auth.TokenRequest(refresh_token=tokens["refresh_token"]))
        self.assertTrue(refreshed["access_token"])
        auth.logout(auth.TokenRequest(refresh_token=tokens["refresh_token"]))
        with self.assertRaises(auth.HTTPException) as revoked:
            auth.refresh(auth.TokenRequest(refresh_token=tokens["refresh_token"]))
        self.assertEqual(revoked.exception.status_code, 401)

    def test_etl_is_idempotent_and_logs_runs(self):
        item = {"id": "notice-1", "country": "Spain", "title": "Dengue notice", "published": "2026-12-01T00:00:00Z"}
        with patch.object(etl, "_fetch", return_value=[item]), patch.dict(etl.MIN_RUN_GAP, {"who": 0}):
            first = etl.start_run("who")
            second = etl.start_run("who")
        self.assertEqual(etl.latest("who", {})["id"], second)
        self.assertEqual(etl.history("who", 1, 20, {})["total"], 2)
        self.assertEqual(etl.history("who", 1, 20, {})["items"][1]["stored"], 1)
        self.assertEqual(etl.history("who", 1, 20, {})["items"][0]["stored"], 0)
        self.assertNotEqual(first, second)

    def test_analytics_combine_stored_sources(self):
        with patch.object(etl, "_fetch", side_effect=lambda source: [{"id": source + "-1", "country": "Spain", "published": "2026-12-01T00:00:00Z", "value": 82.1 if source == "world_bank" else None}]):
            for source in ("who", "cdc_travel", "world_bank", "gdacs"):
                etl.start_run(source)
        self.assertEqual(analytics.summary()["total_records"], 4)
        context = analytics.country_context("Spain")
        self.assertEqual(context["notice_count"], 2)
        self.assertEqual(context["event_count"], 1)
        self.assertEqual(context["life_expectancy"]["value"], 82.1)
        self.assertEqual(analytics.source_overlap()["count"], 1)
        self.assertEqual(analytics.hazard_context(page=1, limit=20)["total"], 2)

    def test_quantum_simulator_compares_with_exact_cut(self):
        edges = [(0, 1, 1.0), (1, 2, 1.0), (2, 3, 1.0), (3, 0, 1.0)]
        result, circuit = quantum._simulate(4, edges)
        self.assertEqual(circuit.num_qubits, 4)
        self.assertEqual(result["exact_optimum"], 4.0)
        self.assertGreaterEqual(result["approximation_ratio"], 0)
        self.assertLessEqual(result["approximation_ratio"], 1)

    def test_quantum_job_persists_simulator_result(self):
        account = auth.register(auth.Credentials(username="quantum_admin", password="password123"))
        with self.engine.begin() as connection:
            connection.execute(quantum_jobs.insert().values(id="job-1", user_id=account["id"], status="queued",
                request={"items": ["Spain", "France", "Germany", "Italy"], "start": "2026-01-01", "end": "2026-12-31"}, created_at=now()))
        with patch.object(quantum, "_weights", return_value=[(0, 1, 1.0), (1, 2, 1.0), (2, 3, 1.0), (3, 0, 1.0)]):
            quantum.solve_job("job-1", allow_hardware=False)
        result = quantum.get_job("job-1", {"id": account["id"]})
        self.assertEqual(result["status"], "done")
        self.assertEqual(result["result"]["where"], "local_statevector")


if __name__ == "__main__":
    unittest.main()
