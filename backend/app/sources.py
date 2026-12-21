from app.db import database, now

# Polling intervals in seconds.
INTERVALS = {
    "weather": 900,
    "firms": 3600,
    "countries": 86400,
    "indicators": 86400,
    "who": 21600,
    "cdc": 21600,
    "travel": 21600,
    "news": 300,
    "disasters": 900,
    "earthquakes": 60,
}


def snapshots(names=None, *, metadata_only=False):
    names = names or INTERVALS.keys()
    docs = database().snapshots.find(
        {"_id": {"$in": list(names)}},
        {"raw": 0, "rows": 0} if metadata_only else {"raw": 0},
    )
    return {d["_id"]: d for d in docs}


def metadata(docs, names):
    result = {}
    for name in names:
        doc = docs.get(name, {})
        success = doc.get("updated")
        age = int((now() - success).total_seconds()) if success else None
        status = (
            "unavailable"
            if not success
            else "stale"
            if doc.get("error") or age > INTERVALS[name] + 120
            else "live"
        )
        result[name] = {
            "status": status,
            "last_success": success,
            "age_seconds": age,
            "last_error": doc.get("last_error"),
            "failed_at": doc.get("failed_at"),
            "interval_seconds": INTERVALS[name],
        }
    return result


def rows(docs, name):
    return docs.get(name, {}).get("rows", [])
