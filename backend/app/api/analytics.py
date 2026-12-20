"""Aggregates over published notices, never clinical case counts."""

from collections import Counter, defaultdict
from datetime import date, datetime, timezone
from functools import lru_cache
import os
from statistics import mean
from time import monotonic

from fastapi import APIRouter, Depends, HTTPException, Query
from app.api.auth import admin, current
from app.api.reports import _published_at
from app.db import database
from app.sources import INTERVALS, metadata, rows, snapshots

router = APIRouter(tags=["analytics"])
feeds = ("countries", "indicators", "who", "cdc", "travel")


@lru_cache(maxsize=2)
def cached_window(bucket):
    return snapshots(feeds)


def dataset(
    start: date | None = None,
    end: date | None = None,
    country: str | None = Query(None, pattern="^[A-Z]{3}$"),
):
    if start and end and end < start:
        raise HTTPException(400, "End precedes start")
    ttl = int(os.getenv("ANALYTICS_CACHE_SECONDS", "10"))
    docs = cached_window(int(monotonic() // ttl)) if ttl else snapshots(feeds)
    countries = {
        c["code"]: c
        for c in rows(docs, "countries")
        if not country or c["code"] == country
    }
    if country and not countries and rows(docs, "countries"):
        raise HTTPException(404, "Unknown country")
    source_state = metadata(docs, feeds)
    notices = []
    invalid = 0
    for src in feeds[2:]:
        for row in rows(docs, src):
            if country and row["code"] != country:
                continue
            ts = _published_at(row)
            if ts == float("-inf"):
                invalid += 1
                continue
            day = datetime.fromtimestamp(ts, timezone.utc).date()
            if (start and day < start) or (end and day > end):
                continue
            notices.append((src, row, day))
    latest = {}
    for item in rows(docs, "indicators"):
        year = int(item["year"])
        if (start and year < start.year) or (end and year > end.year):
            continue
        code = item["code"]
        if code in countries and (
            code not in latest or item["year"] > latest[code]["year"]
        ):
            latest[code] = item
    info = {
        "sources": source_state,
        "from": start,
        "to": end,
        "undated": invalid,
        "country": country,
        "coverage": "Latest provider snapshots only. Missing publications do not imply zero cases.",
        "incomplete": [k for k, v in source_state.items() if v["status"] != "live"],
    }
    return countries, notices, latest, info


def paging(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100)):
    return page, limit


def result(info, data, pages):
    page, limit = pages
    return {
        **info,
        "page": page,
        "limit": limit,
        "total": len(data),
        "items": data[(page - 1) * limit : page * limit],
    }


@router.get("/analytics/global-summary")
def summary(data=Depends(dataset)):
    """Count publication-country pairs and countries with indicator data."""
    countries, notices, indicators, info = data
    return {
        **info,
        "notices": len(notices),
        "locations": len({r["code"] for _, r, _ in notices}),
        "indicator_countries": len(indicators),
        "countries": len(countries),
    }


@router.get("/analytics/country-profile")
def profiles(data=Depends(dataset), pages=Depends(paging)):
    """Join notice totals with the latest life expectancy in the requested years."""
    countries, notices, latest, info = data
    counts = Counter(r["code"] for _, r, _ in notices)
    out = [
        {
            "country": c["name"],
            "code": code,
            "region": c["region"],
            "notices": counts[code],
            "life_expectancy": latest.get(code, {}).get("value"),
            "year": latest.get(code, {}).get("year"),
        }
        for code, c in countries.items()
    ]
    return result(info, sorted(out, key=lambda r: (-r["notices"], r["code"])), pages)


@router.get("/analytics/regional-comparison")
def regional(data=Depends(dataset), pages=Depends(paging)):
    """Compare regional publication totals and unweighted country means in years."""
    countries, notices, latest, info = data
    counts = Counter(r["region"] for _, r, _ in notices)
    values = defaultdict(list)
    for r in latest.values():
        values[r["region"]].append(r["value"])
    out = [
        {
            "region": name,
            "notices": counts[name],
            "samples": len(values[name]),
            "mean_years": round(mean(values[name]), 2) if values[name] else None,
        }
        for name in sorted({c["region"] for c in countries.values()} | set(counts))
    ]
    return result(info, out, pages)


@router.get("/analytics/source-comparison")
def compare(data=Depends(dataset), pages=Depends(paging)):
    """Compare WHO and CDC publications by country within the selected period."""
    _, notices, _, info = data
    by_country = defaultdict(Counter)
    for src, r, _ in notices:
        by_country[r["country"]][src] += 1
    return result(
        info,
        [
            {
                "country": country,
                "who": d["who"],
                "cdc": d["cdc"] + d["travel"],
                "both": bool(d["who"] and (d["cdc"] or d["travel"])),
            }
            for country, d in sorted(by_country.items())
        ],
        pages,
    )


@router.get("/analytics/trends")
def trends(data=Depends(dataset), pages=Depends(paging)):
    """Align the publication feeds by UTC calendar year. CDC includes travel notices."""
    _, notices, _, info = data
    periods = defaultdict(Counter)
    for src, _, day in notices:
        periods[day.year][src] += 1
    return result(
        info,
        [
            {
                "year": year,
                "who": d["who"]
                if "who" not in info["incomplete"] or d["who"]
                else None,
                "cdc": d["cdc"] + d["travel"]
                if not {"cdc", "travel"}.intersection(info["incomplete"])
                or d["cdc"] + d["travel"]
                else None,
            }
            for year, d in sorted(periods.items())
        ],
        pages,
    )


@router.get("/admin/raw/{source}", dependencies=[Depends(admin)])
def raw(source: str, pages=Depends(paging)):
    """Inspect retained fields from the latest successful provider response."""
    if source not in INTERVALS:
        raise HTTPException(404, "Unknown source")
    doc = database().snapshots.find_one({"_id": source}, {"raw": 1, "updated": 1}) or {}
    return result({"updated": doc.get("updated")}, doc.get("raw", []), pages)


def stats(field, query):
    return list(
        database().usage.aggregate(
            [
                {"$match": query},
                {
                    "$group": {
                        "_id": field,
                        "requests": {"$sum": 1},
                        "errors": {
                            "$sum": {"$cond": [{"$gte": ["$status", 400]}, 1, 0]}
                        },
                        "mean_ms": {"$avg": "$ms"},
                    }
                },
                {"$sort": {"requests": -1}},
                {"$limit": 100},
            ]
        )
    )


@router.get("/admin/usage", dependencies=[Depends(admin)])
def usage():
    """Top 100 endpoints and user IDs, including anonymous calls, over the retained 30 days."""
    return {"endpoints": stats("$endpoint", {}), "users": stats("$user", {})}


@router.get("/analytics/my-usage")
def personal(user=Depends(current)):
    """Request counts and errors by route for the current account only."""
    return {"items": stats("$endpoint", {"user": user["_id"]})}
