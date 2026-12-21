import os
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import mongomock
from fastapi.testclient import TestClient

from app import db, transport, worker
from app.api.analytics import cached_window
from app.api.records import SOURCES
from app.main import app


class PlatformTests(unittest.TestCase):
    def setUp(self):
        env = patch.dict(
            os.environ,
            JWT_SECRET="t" * 40,
            ADMIN_EMAIL="test-admin@example.org",
            ADMIN_PASSWORD="local-password-for-tests",
            ANALYTICS_CACHE_SECONDS="0",
        )
        env.start()
        self.addCleanup(env.stop)
        self.store = mongomock.MongoClient(tz_aware=True).test
        db.database.cache_clear()
        client = patch.object(
            db,
            "MongoClient",
            return_value=type(
                "Pool", (), {"get_default_database": lambda s: self.store}
            )(),
        )
        client.start()
        self.addCleanup(client.stop)
        self.addCleanup(db.database.cache_clear)
        self.addCleanup(cached_window.cache_clear)
        self.env = patch.dict(os.environ, MONGO_URI="mongodb://localhost/test")
        self.env.start()
        self.addCleanup(self.env.stop)
        self.api = self.enterContext(TestClient(app))
        self.info = {"email": "user@example.org", "password": "testing-only-123"}
        self.user = self.api.post(
            "/api/auth/register", json=dict(self.info, name="Visitor")
        ).json()

    def login(self, admin=False):
        form = (
            {
                "email": os.environ["ADMIN_EMAIL"],
                "password": os.environ["ADMIN_PASSWORD"],
            }
            if admin
            else self.info
        )
        res = self.api.post("/api/auth/login", json=form)
        self.assertEqual(res.status_code, 200, res.text[:100])
        return res.json()

    def test_bad_password_and_missing_account(self):
        responses = [
            self.api.post("/api/auth/login", json={"email": mail, "password": "bad"})
            for mail in ("user@example.org", "missing@example.org")
        ]
        self.assertEqual([r.status_code for r in responses], [401, 401])
        self.assertEqual(*[r.json()["error"]["message"] for r in responses])

    def test_rotate_and_logout(self):
        old = self.login()["refresh_token"]
        self.assertEqual(self.api.post("/api/auth/refresh").status_code, 200)
        self.assertEqual(
            self.api.post("/api/auth/refresh", json={"refresh_token": old}).status_code,
            401,
        )
        self.assertEqual(self.api.post("/api/auth/logout").status_code, 204)
        self.assertEqual(self.api.get("/api/auth/me").status_code, 401)

    def test_access_controls(self):
        self.assertEqual(self.api.get("/api/reports").status_code, 401)
        self.login()
        self.assertEqual(self.api.get("/api/users").status_code, 403)
        self.assertEqual(
            self.api.post(
                "/api/etl/who/run", headers={"Idempotency-Key": "test"}
            ).status_code,
            403,
        )
        self.assertEqual(self.api.get("/api/users/other").status_code, 403)
        self.assertEqual(
            self.api.put(
                "/api/users/" + self.user["id"], json={"role": "admin"}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.api.post(
                "/api/auth/register", json=dict(self.info, name="U", role="admin")
            ).status_code,
            403,
        )
        self.assertEqual(self.api.post("/api/quantum/jobs", json={}).status_code, 403)

    def test_admin_and_revocation(self):
        member = self.login()
        self.login(True)
        path = "/api/users/" + self.user["id"]
        self.assertEqual(self.api.get("/api/users?role=user").json()["total"], 1)
        self.assertEqual(
            self.api.put(path + "/role", json={"role": "admin"}).status_code, 200
        )
        self.assertEqual(
            self.api.get(
                "/api/auth/me",
                headers={"Authorization": "Bearer " + member["access_token"]},
            ).status_code,
            401,
        )
        self.assertEqual(self.api.delete(path).status_code, 204)
        self.assertEqual(self.api.get(path).status_code, 404)

    def test_etl_idempotence_and_failure(self):
        row = {
            "id": "ESP",
            "name": "Spain",
            "region": {"id": "ECS"},
            "latitude": "40",
            "longitude": "-3",
        }
        for n in range(3):
            run = {"_id": str(n), "source": "countries"}
            self.store.runs.insert_one(run)
            with patch(
                "app.api.reports._get_json",
                return_value=[{}, [row, row]],
                side_effect=TimeoutError if n == 2 else None,
            ):
                worker.execute(run)
        doc = self.store.snapshots.find_one()
        self.assertEqual(len(doc["rows"]), 1)
        self.assertEqual(doc["error"], "TimeoutError")
        self.assertEqual(self.store.runs.count_documents({"status": "done"}), 2)

    def test_analytics_and_limits(self):
        self.login()
        for src in ["who", "travel"]:
            self.store.snapshots.insert_one(
                {
                    "_id": src,
                    "updated": db.now(),
                    "rows": [
                        {
                            "country": "Spain",
                            "code": "ESP",
                            "region": "Europe",
                            "published": "2025-03-01",
                        }
                    ],
                }
            )
        for path in [
            "global-summary",
            "trends",
            "country-profile",
            "source-comparison",
            "regional-comparison",
        ]:
            self.assertEqual(self.api.get("/api/analytics/" + path).status_code, 200)
        self.assertTrue(
            self.api.get("/api/analytics/source-comparison").json()["items"][0]["both"]
        )
        self.assertEqual(
            self.api.get("/api/analytics/global-summary?country=ESP").json()["notices"],
            2,
        )
        self.assertEqual(
            self.api.get("/api/analytics/trends?start=2026-01-01").json()["total"], 0
        )
        self.assertEqual(self.api.get("/api/analytics/trends?limit=0").status_code, 400)

    @patch("app.transport.time.sleep")
    def test_retry_rules(self, sleep):
        for status, attempts in [(400, 1), (429, 3), (503, 3)]:
            with patch(
                "app.transport.urlopen",
                side_effect=HTTPError("test", status, "test", {}, None),
            ) as call:
                with self.assertRaises(OSError):
                    transport.read("test")
                self.assertEqual(call.call_count, attempts)

    def test_quantum_requires_aligned_samples(self):
        self.login(True)
        form = {"items": ["ESP", "FRA", "IND", "USA"], "start": 2020, "end": 2024}
        self.assertEqual(self.api.post("/api/quantum/jobs", json=form).status_code, 400)
        rows = [
            {"code": code, "year": "2022", "value": 70 + n}
            for n, code in enumerate(form["items"])
        ]
        self.store.snapshots.insert_one({"_id": "indicators", "rows": rows})
        response = self.api.post("/api/quantum/jobs", json=form)
        self.assertEqual(response.status_code, 202)
        saved = self.api.get("/api/quantum/jobs/" + response.json()["id"]).json()
        self.assertEqual(saved["status"], "queued")
        self.assertEqual(saved["years"], [2022])
        self.assertEqual(saved["means"], [70, 71, 72, 73])

    def test_run_key_replays_original_id(self):
        with patch.object(worker.pool, "submit") as submit:
            first = worker.start("cdc", "key")
            again = worker.start("cdc", "key")
            self.assertEqual(first["_id"], again["_id"])
            self.assertEqual(submit.call_count, 1)

    def test_request_id_and_api_examples(self):
        response = self.api.get("/api/analytics/trends")
        self.assertEqual(
            response.headers["x-request-id"], response.json()["error"]["request_id"]
        )
        for operations in app.openapi()["paths"].values():
            for operation in operations.values():
                for code, schema in operation["responses"].items():
                    if code in ("200", "201", "202"):
                        self.assertIn("example", next(iter(schema["content"].values())))

    def test_cross_feed_context(self):
        self.login()
        for source, dates in {
            "who": ["2025-03-01"],
            "disasters": ["2025-03-31", "2025-04-01"],
            "travel": ["2025-03-01"],
        }.items():
            self.store.snapshots.insert_one(
                {
                    "_id": source,
                    "updated": db.now(),
                    "rows": [{"country": "Spain", "published": d} for d in dates],
                }
            )

        def fetch(route):
            return self.api.get("/api/analytics/" + route).json()

        self.assertEqual(fetch("summary")["total_records"], 4)
        self.assertEqual(fetch("countries/spain")["event_count"], 2)
        pairs = fetch("hazard-context")
        self.assertEqual(pairs["total"], 2)
        self.assertEqual(
            {pair["hazard"]["published"] for pair in pairs["items"]}, {"2025-03-31"}
        )
        self.assertEqual(fetch("timeline?end=2025-03-01")["total"], 1)
        self.assertEqual(fetch("source-overlap")["count"], 1)
        self.assertEqual(self.api.get("/api/admin/records").status_code, 403)

    def test_record_analytics_distinguish_empty_period_from_source_failure(self):
        self.login()
        for feed in set(SOURCES.values()):
            self.store.snapshots.insert_one(
                {"_id": feed, "updated": db.now(), "rows": []}
            )
        period = "?start=2020-01-01&end=2020-12-31"
        routes = ("summary", "timeline", "source-overlap", "hazard-context")
        for route in routes:
            response = self.api.get("/api/analytics/" + route + period)
            self.assertEqual(response.status_code, 200)
            body = response.json()
            self.assertEqual(body["incomplete_sources"], [])
            self.assertEqual(body["period_coverage"]["from"], "2020-01-01")
            self.assertFalse(body["period_coverage"]["complete"])

        self.store.snapshots.update_one(
            {"_id": "who"},
            {
                "$set": {
                    "error": "TimeoutError",
                    "last_error": "TimeoutError",
                    "rows": [{"country": "Spain", "published": "2025-03-01"}],
                }
            },
        )
        body = self.api.get("/api/analytics/summary" + period).json()
        self.assertEqual(body["incomplete_sources"], ["who"])
        self.assertEqual(body["sources"]["who"]["status"], "stale")
        self.assertIsInstance(body["sources"]["who"]["age_seconds"], int)
        self.assertEqual(body["sources"]["who"]["last_error"], "TimeoutError")
        current = self.api.get("/api/analytics/summary").json()
        self.assertEqual(current["total_records"], 1)

    def ingest_environment(self, source, body):
        run = {"_id": str(self.store.runs.count_documents({})), "source": source}
        self.store.runs.insert_one(run)
        with patch("app.api.environment.read", return_value=body):
            worker.execute(run)

    def test_weather_failure_keeps_previous_observation(self):
        path = "/api/weather/lleida"
        self.assertEqual(self.api.get(path).status_code, 401)
        self.login()
        self.assertIsNone(self.api.get(path).json()["current"])
        body = b'{"current":{"time":"2026-03-01T10:00","temperature_2m":12,"relative_humidity_2m":78,"precipitation":0,"wind_speed_10m":9,"wind_direction_10m":360}}'
        self.ingest_environment("weather", body)
        live = self.api.get(path).json()
        self.assertEqual(live["status"], "live")
        self.assertEqual(live["current"]["wind_from_deg"], 0)
        self.ingest_environment("weather", body.replace(b"78", b"101"))
        stale = self.api.get(path).json()
        self.assertEqual(stale["status"], "stale")
        self.assertEqual(stale["current"], live["current"])

    def test_firms_filter_order_and_deduplication(self):
        path = "/api/hotspots"
        self.assertEqual(self.api.get(path).status_code, 401)
        self.login()
        header = b"latitude,longitude,acq_date,acq_time,satellite,confidence,frp\n"
        row = b"40,-3,2026-03-01,0007,T,80,40.5\n"
        self.ingest_environment(
            "firms",
            header
            + row
            + row
            + b"42,2,2026-03-01,1030,A,79,100\n41,1,2026-03-01,1100,A,90,90\n",
        )
        data = self.api.get(path).json()
        self.assertEqual([x["frp_mw"] for x in data["items"]], [90, 40.5])
        self.assertEqual(data["items"][1]["published"], "2026-03-01T00:07:00+00:00")
        self.ingest_environment("firms", b"provider error")
        self.assertEqual(self.api.get(path).json()["status"], "stale")
        self.ingest_environment("firms", header)
        self.assertEqual(self.api.get(path).json()["items"], [])
