"""Lleida conditions and a bounded global MODIS thermal anomaly layer."""

import csv
import io
import json
import math
from datetime import datetime, timezone
from urllib.request import Request

from fastapi import APIRouter
from app.sources import snapshots, rows, metadata
from app.transport import raw, read

router = APIRouter(tags=["environment"])
METEO = (
    "https://api.open-meteo.com/v1/forecast?latitude=41.6176&longitude=0.6200"
    "&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,wind_direction_10m"
    "&timezone=GMT&wind_speed_unit=kmh&temperature_unit=celsius&precipitation_unit=mm"
)
FIRMS = "https://firms.modaps.eosdis.nasa.gov/data/active_fire/modis-c6.1/csv/MODIS_C6_1_Global_24h.csv"
LIMIT = 500


def number(value, low, high):
    n = float(value)
    if not math.isfinite(n) or not low <= n <= high:
        raise ValueError("Invalid environmental observation")
    return n


def weather():
    data = json.loads(read(Request(METEO)))["current"]
    raw.items = [data]
    stamp = datetime.strptime(data["time"], "%Y-%m-%dT%H:%M").replace(
        tzinfo=timezone.utc
    )
    return [
        {
            "id": "lleida",
            "published": stamp.isoformat(),
            "temperature_c": number(data["temperature_2m"], -90, 65),
            "humidity_pct": number(data["relative_humidity_2m"], 0, 100),
            "precipitation_mm": number(data["precipitation"], 0, 1000),
            "wind_kmh": number(data["wind_speed_10m"], 0, 500),
            "wind_from_deg": number(data["wind_direction_10m"], 0, 360) % 360,
            "source": "Open-Meteo",
            "url": "https://open-meteo.com/",
        }
    ]


def hotspots():
    records = csv.DictReader(io.StringIO(read(Request(FIRMS)).decode("utf-8-sig")))
    columns = {
        "latitude",
        "longitude",
        "acq_date",
        "acq_time",
        "satellite",
        "confidence",
        "frp",
    }
    if not columns.issubset(records.fieldnames or []):
        raise ValueError("Unexpected FIRMS format")
    unique = {}
    for item in records:
        confidence = int(number(item["confidence"], 0, 100))
        if confidence < 80:
            continue
        lat = number(item["latitude"], -90, 90)
        lng = number(item["longitude"], -180, 180)
        power = number(item["frp"], 0, 1e7)
        stamp = datetime.strptime(
            item["acq_date"] + item["acq_time"].zfill(4), "%Y-%m-%d%H%M"
        ).replace(tzinfo=timezone.utc)
        satellite = {"A": "Aqua", "T": "Terra"}[item["satellite"]]
        key = f"{satellite}:{stamp.isoformat()}:{lat}:{lng}"
        row = {
            "id": key,
            "lat": lat,
            "lng": lng,
            "published": stamp.isoformat(),
            "satellite": satellite,
            "frp_mw": power,
            "confidence": confidence,
            "source": "NASA FIRMS",
            "url": f"https://firms.modaps.eosdis.nasa.gov/map/#d:24hrs;@{lng},{lat},10z",
        }
        unique[key] = (row, {k: item[k] for k in columns})
    selected = sorted(
        unique.values(), key=lambda pair: pair[0]["frp_mw"], reverse=True
    )[:LIMIT]
    raw.items = [original for _, original in selected]
    return [row for row, _ in selected]


@router.get("/weather/lleida")
def lleida_conditions():
    """Latest modeled conditions for Lleida in UTC. Wind direction is the origin in degrees."""
    docs = snapshots(["weather"])
    data = rows(docs, "weather")
    return {
        **metadata(docs, ["weather"])["weather"],
        "current": data[0] if data else None,
    }


@router.get("/hotspots")
def thermal_detections():
    """Global MODIS 24 h snapshot. Up to 500 detections with confidence ≥80, ranked by radiative power in MW. Multiple detections may describe the same event."""
    docs = snapshots(["firms"])
    return {
        **metadata(docs, ["firms"])["firms"],
        "items": rows(docs, "firms"),
        "limit": LIMIT,
    }
