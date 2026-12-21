"""Small, synthetic OpenAPI examples. Real responses also carry source metadata."""

from fastapi.openapi.utils import get_openapi

user = {"id": "abc123", "email": "user@example.org", "name": "Alex", "role": "user"}
credentials = {"email": user["email"], "password": "<your password>"}
tokens = {
    "access_token": "<access>",
    "refresh_token": "<refresh>",
    "role": "user",
    "expires_in": 900,
    "user": user,
}
run = {
    "run_id": "run123",
    "source": "who",
    "status": "queued",
    "fetched": 0,
    "stored": 0,
    "finished": False,
}
finished = {**run, "status": "done", "fetched": 100, "stored": 61, "finished": True}
usage = {"_id": "/api/reports", "requests": 10, "errors": 1, "mean_ms": 11.8}
requests = {
    "register": {**credentials, "name": "Alex"},
    "login": credentials,
    "refresh": {"refresh_token": "<refresh>"},
    "logout": {"refresh_token": "<refresh>"},
    "edit": {"name": "Sam"},
    "role": {"role": "user"},
    "submit": {"items": ["ESP", "USA", "IND", "BRA"], "start": 2018, "end": 2024},
}
examples = {
    "lleida_conditions": {
        "status": "live",
        "age_seconds": 15,
        "current": {
            "temperature_c": 12,
            "humidity_pct": 70,
            "wind_kmh": 9,
            "wind_from_deg": 240,
            "precipitation_mm": 0,
            "published": "2026-01-02T15:00:00+00:00",
        },
    },
    "thermal_detections": {
        "status": "live",
        "limit": 500,
        "items": [
            {
                "lat": 42,
                "lng": 1,
                "confidence": 92,
                "frp_mw": 40,
                "satellite": "Terra",
                "published": "2026-01-02T15:00:00+00:00",
            }
        ],
    },
    "get_run": finished,
    "records": {
        "items": [{"source": "who", "country": "Spain"}],
        "total": 1,
        "page": 1,
        "limit": 20,
    },
    "source_health": {"sources": {"who": finished}},
    "record_summary": {
        "total_records": 2,
        "by_source": {"who": 2},
        "by_country": {"Spain": 2},
    },
    "country_context": {
        "country": "Spain",
        "notice_count": 2,
        "event_count": 1,
        "life_expectancy": None,
    },
    "source_overlap": {
        "items": [{"country": "Spain", "sources": ["cdc_travel", "who"]}],
        "count": 1,
    },
    "timeline": {"items": [{"date": "2025-03-01", "counts": {"who": 1}}], "total": 1},
    "hazard_context": {"items": [], "total": 0, "page": 1, "limit": 20},
    "health_check": {
        "status": "ok",
        "database": "live",
        "ingestion": "live",
        "sources": {"who": {"status": "live", "age_seconds": 5}},
    },
    "register": user,
    "login": tokens,
    "refresh": tokens,
    "me": user,
    "profile": user,
    "edit": {**user, "name": "Sam"},
    "users": {"total": 1, "items": [user]},
    "role": user,
    "start": run,
    "latest": finished,
    "history": {"total": 1, "items": [finished]},
    "watch": 'data: {"status":"done","finished":true}\n\n',
    "recent": {"items": [{"_id": "job123", "status": "done"}]},
    "submit": {"id": "job123", "status": "queued"},
    "result": {
        "id": "job123",
        "status": "done",
        "provider": "simulator",
        "simulator": {"ratio": 1, "shots": 1024},
    },
    "list_reports": {
        "status": "live",
        "reports": [{"country": "Spain", "code": "ESP", "published": "2025-01-08"}],
    },
    "country_history": {"code": "ESP", "history": [{"year": "2024", "value": 83.9}]},
    "world_events": {
        "news": [],
        "earthquakes": [],
        "disasters": [],
        "status": {"news": "unavailable"},
    },
    "summary": {
        "notices": 20,
        "locations": 8,
        "indicator_countries": 50,
        "incomplete": [],
    },
    "profiles": {
        "items": [
            {
                "country": "Spain",
                "code": "ESP",
                "notices": 2,
                "year": "2024",
                "life_expectancy": 83.9,
            }
        ]
    },
    "regional": {
        "items": [
            {"region": "Americas", "notices": 15, "samples": 12, "mean_years": 75.4}
        ]
    },
    "compare": {"items": [{"country": "Spain", "who": 2, "cdc": 1, "both": True}]},
    "trends": {"items": [{"year": 2024, "who": 5, "cdc": 2}]},
    "raw": {"total": 1, "items": [{"Title": "Example notice", "Id": "123"}]},
    "usage": {"endpoints": [usage], "users": []},
    "personal": {"items": [usage]},
}
params = {
    "source": "who",
    "run_id": "run123",
    "job_id": "job123",
    "user_id": "abc123",
    "code": "ESP",
    "country": "ESP",
    "page": 1,
    "limit": 20,
    "start": "2020-01-01",
    "end": "2024-12-31",
    "role": "user",
    "Idempotency-Key": "demo-01",
}


def schema(app):
    if app.openapi_schema:
        return app.openapi_schema
    doc = get_openapi(
        title=app.title,
        version=app.version,
        routes=app.routes,
        description="Use a bearer access token or the browser session. Examples are abbreviated. Admin privileges are required for ingestion, user lists, role changes, raw data, usage and quantum jobs.",
    )
    for path, methods in doc["paths"].items():
        for method, op in methods.items():
            name = op["operationId"].split("_api_")[0]
            for p in op.get("parameters", []):
                if p["name"] in params:
                    p["example"] = (
                        "Spain"
                        if name == "country_context" and p["name"] == "country"
                        else params[p["name"]]
                    )
            if name in requests:
                op["requestBody"]["content"]["application/json"]["example"] = requests[
                    name
                ]
            responses = op["responses"]
            if name in examples:
                success = next(v for k, v in responses.items() if k.startswith("2"))
                mime = "text/event-stream" if name == "watch" else "application/json"
                success["content"] = {mime: {"example": examples[name]}}
            responses.pop("422", None)
            for code, msg in [
                (400, "Invalid input"),
                (401, "Invalid or expired session"),
                (403, "Access denied"),
                (503, "Service unavailable"),
            ]:
                if (
                    code in (401, 403)
                    and name in ("health_check", "login", "register")
                    and not (code == 401 and name == "login")
                ):
                    continue
                responses[str(code)] = {
                    "description": msg,
                    "content": {
                        "application/json": {
                            "example": {
                                "error": {
                                    "status": code,
                                    "message": msg,
                                    "request_id": "abc123",
                                }
                            }
                        }
                    },
                }
    app.openapi_schema = doc
    return doc
