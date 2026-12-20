"""Global news coverage and natural-disaster event summaries."""

import json
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode
from urllib.request import Request
from app.transport import read, capture, raw
from app.sources import snapshots, metadata, rows

from fastapi import APIRouter

router = APIRouter(tags=["world events"])
GDELT_URL = "https://api.gdeltproject.org/api/v2/doc/doc"
GDACS_URL = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH"
USGS_URL = (
    "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_day.geojson"
)


def _json(url: str, params: dict[str, str]) -> object:
    request = Request(
        f"{url}?{urlencode(params)}",
        headers={"User-Agent": "GlobalPulse/0.1", "Accept": "application/json"},
    )
    payload = capture(json.loads(read(request)))
    key = "articles" if url == GDELT_URL else "features"
    if not isinstance(payload, dict) or not isinstance(payload.get(key), list):
        raise ValueError("Invalid upstream response")
    return payload


def _news() -> list[dict]:
    payload = _json(
        GDELT_URL,
        {
            "query": "world",
            "mode": "ArtList",
            "format": "json",
            "sort": "DateDesc",
            "maxrecords": "50",
        },
    )
    articles = payload.get("articles", []) if isinstance(payload, dict) else []
    result = []
    for article in articles:
        if (
            not isinstance(article, dict)
            or not article.get("url")
            or not article.get("title")
        ):
            continue
        result.append(
            {
                "id": article.get("url"),
                "title": article["title"],
                "url": article["url"],
                "source": article.get("domain", "GDELT monitored source"),
                "published": article.get("seendate"),
                "country": article.get("sourcecountry") or "Global",
                "kind": "news",
                "attribution": "GDELT",
            }
        )
    return result


def _disasters() -> list[dict]:
    now = datetime.now(timezone.utc)
    start = (now - timedelta(days=7)).date().isoformat()
    end = now.date().isoformat()
    payload = _json(
        GDACS_URL,
        {
            "eventlist": "EQ;TC;FL;VO;DR;WF",
            "fromdate": start,
            "todate": end,
            "alertlevel": "red;orange;green",
        },
    )
    features = payload.get("features", []) if isinstance(payload, dict) else []
    result = []
    for feature in features:
        if not isinstance(feature, dict):
            continue
        props = feature.get("properties") or {}
        coords = (feature.get("geometry") or {}).get("coordinates") or []
        url = props.get("url")
        if isinstance(url, dict):
            url = url.get("report")
        if not isinstance(url, str) or not url.startswith(("https://", "http://")):
            url = "https://www.gdacs.org/"
        if len(coords) < 2 or not props.get("name"):
            continue
        result.append(
            {
                "id": feature.get("id", props.get("eventid", props["name"])),
                "title": props["name"],
                "url": url,
                "source": "GDACS",
                "published": props.get("fromdate") or props.get("datetime"),
                "country": props.get("country", ""),
                "kind": "disaster",
                "event_type": props.get("eventtype"),
                "alert_level": props.get("alertlevel"),
                "lat": coords[1],
                "lng": coords[0],
                "attribution": "GDACS",
            }
        )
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
        result.append(
            {
                "id": feature.get("id"),
                "title": props.get("title", "Significant earthquake"),
                "url": props.get("url", "https://earthquake.usgs.gov/"),
                "source": "USGS",
                "published": datetime.fromtimestamp(
                    props["time"] / 1000, timezone.utc
                ).isoformat()
                if props.get("time")
                else None,
                "country": props.get("place", ""),
                "kind": "earthquake",
                "magnitude": props.get("mag"),
                "lat": coords[1],
                "lng": coords[0],
                "attribution": "USGS",
            }
        )
    return result


@router.get("/events")
def world_events() -> dict:
    names = ["news", "disasters", "earthquakes"]
    docs = snapshots(names)
    state = metadata(docs, names)
    return {
        "updated": max(
            (s["last_success"] for s in state.values() if s["last_success"]),
            default=None,
        ),
        "sources": state,
        "status": {k: v["status"] for k, v in state.items()},
        **{name: rows(docs, name) for name in names},
    }
