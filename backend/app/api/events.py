"""Global news coverage and natural-disaster event summaries."""

import json
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode
from urllib.request import Request

from fastapi import APIRouter
from app.http_client import open_with_retry
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from app.db import engine, records

router = APIRouter(tags=["world events"])
GDELT_URL = "https://api.gdeltproject.org/api/v2/doc/doc"
GDACS_URL = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH"
USGS_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_day.geojson"
_cache: dict[str, tuple[datetime, object]] = {}


def _json(url: str, params: dict[str, str]) -> object:
    request = Request(f"{url}?{urlencode(params)}", headers={"User-Agent": "GlobalPulse/0.1", "Accept": "application/json"})
    with open_with_retry(request, timeout=15) as response:
        return json.load(response)


def _cached(key: str, seconds: int, fetch):
    now = datetime.now(timezone.utc)
    hit = _cache.get(key)
    if hit and hit[0] > now:
        return hit[1]
    value = fetch()
    _cache[key] = (now + timedelta(seconds=seconds), value)
    return value


def _news() -> list[dict]:
    payload = _json(GDELT_URL, {"query": "world", "mode": "ArtList", "format": "json", "sort": "DateDesc", "maxrecords": "50"})
    articles = payload.get("articles", []) if isinstance(payload, dict) else []
    result = []
    for article in articles:
        if not isinstance(article, dict) or not article.get("url") or not article.get("title"):
            continue
        result.append({"id": article.get("url"), "title": article["title"], "url": article["url"],
                       "source": article.get("domain", "GDELT monitored source"),
                       "published": article.get("seendate"), "country": article.get("sourcecountry") or "Global",
                       "kind": "news", "attribution": "GDELT"})
    return result


def _disasters() -> list[dict]:
    now = datetime.now(timezone.utc)
    start = (now - timedelta(days=7)).date().isoformat()
    end = now.date().isoformat()
    payload = _json(GDACS_URL, {"eventlist": "EQ;TC;FL;VO;DR;WF", "fromdate": start, "todate": end,
                                "alertlevel": "red;orange;green"})
    features = payload.get("features", []) if isinstance(payload, dict) else []
    result = []
    for feature in features:
        if not isinstance(feature, dict):
            continue
        props = feature.get("properties") or {}
        coords = (feature.get("geometry") or {}).get("coordinates") or []
        if len(coords) < 2 or not props.get("name"):
            continue
        result.append({"id": feature.get("id", props.get("eventid", props["name"])), "title": props["name"],
                       "url": props.get("url", "https://www.gdacs.org/"), "source": "GDACS",
                       "published": props.get("fromdate") or props.get("datetime"),
                       "country": props.get("country", ""), "kind": "disaster",
                       "event_type": props.get("eventtype"), "alert_level": props.get("alertlevel"),
                       "lat": coords[1], "lng": coords[0], "attribution": "GDACS"})
    return result


def _earthquakes() -> list[dict]:
    payload = _json(USGS_URL, {})
    features = payload.get("features", []) if isinstance(payload, dict) else []
    result = []
    for feature in features:
        if not isinstance(feature, dict):
            continue
        props = feature.get("properties") or {}
        coords = (feature.get("geometry") or {}).get("coordinates") or []
        if len(coords) < 2:
            continue
        result.append({"id": feature.get("id"), "title": props.get("title", "Significant earthquake"),
                       "url": props.get("url", "https://earthquake.usgs.gov/"), "source": "USGS",
                       "published": datetime.fromtimestamp(props["time"] / 1000, timezone.utc).isoformat() if props.get("time") else None,
                       "country": props.get("place", ""), "kind": "earthquake", "magnitude": props.get("mag"),
                       "lat": coords[1], "lng": coords[0], "attribution": "USGS"})
    return result


@router.get("/events")
def world_events() -> dict:
    result = {"updated": datetime.now(timezone.utc).isoformat(), "news": [], "disasters": [], "earthquakes": [], "status": {}, "stored_age_seconds": {}}
    for name, source, lifetime, fetch in (("news", "gdelt", 300, _news), ("disasters", "gdacs", 900, _disasters), ("earthquakes", "usgs", 60, _earthquakes)):
        try:
            result[name] = _cached(name, lifetime, fetch)
            result["status"][name] = "live"
        except (OSError, ValueError, json.JSONDecodeError):
            result["status"][name] = "unavailable"
            try:
                with engine.connect() as connection:
                    result[name] = [row[0] for row in connection.execute(select(records.c.payload).where(records.c.source == source))]
                    latest = connection.scalar(select(func.max(records.c.stored_at)).where(records.c.source == source))
                if latest:
                    result["status"][name] = "stored"
                    result["stored_age_seconds"][name] = int((datetime.now(timezone.utc).replace(tzinfo=None) - latest.replace(tzinfo=None)).total_seconds())
            except SQLAlchemyError:
                pass
    return result
