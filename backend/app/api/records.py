"""Cross-feed views over the latest successful snapshots."""

from collections import Counter, defaultdict
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.analytics import paging, result
from app.api.auth import admin
from app.api.reports import _published_at
from app.db import database
from app.sources import INTERVALS, metadata, rows, snapshots

router = APIRouter(tags=["analytics"])
SOURCES = {
    "world_bank": "indicators",
    "who": "who",
    "cdc": "cdc",
    "cdc_travel": "travel",
    "gdelt": "news",
    "gdacs": "disasters",
    "usgs": "earthquakes",
}


def _rows(country=None, start=None, end=None, source=None):
    if start and end and start > end:
        raise HTTPException(400, "start must be on or before end")
    docs = snapshots([SOURCES[source]] if source else SOURCES.values())
    records = []
    for name, feed in SOURCES.items():
        for item in rows(docs, feed):
            location = item.get("country") or ""
            if country and location.casefold() != country.casefold():
                continue
            if feed == "indicators":
                published = datetime(int(item["year"]), 1, 1, tzinfo=timezone.utc)
            else:
                stamp = _published_at(item) if item.get("published") else float("-inf")
                published = (
                    datetime.fromtimestamp(stamp, timezone.utc)
                    if stamp != float("-inf")
                    else None
                )
            if start and (not published or published.date() < start):
                continue
            if end and (not published or published.date() > end):
                continue
            records.append(
                dict(
                    source=name,
                    country=location,
                    published=published,
                    stored_at=docs[feed].get("updated"),
                    payload=item,
                )
            )
    return records, docs


def coverage(docs, start=None, end=None):
    state = metadata(docs, dict.fromkeys(SOURCES.values()))
    sources = {name: state[feed] for name, feed in SOURCES.items()}
    return {
        "sources": sources,
        "incomplete_sources": [
            name for name, details in sources.items() if details["status"] != "live"
        ],
        "period_coverage": {
            "from": start,
            "to": end,
            "complete": False,
            "reason": "Only the latest provider snapshots are retained; earlier publications may be missing.",
        },
    }


@router.get("/admin/records", dependencies=[Depends(admin)])
def records(source: str | None = None, pages=Depends(paging)):
    """Inspect normalized records from the most recent successful snapshots."""
    if source is not None and source not in SOURCES:
        raise HTTPException(400, "Unknown source")
    data, _ = _rows(source=source)
    data.sort(
        key=lambda r: r["stored_at"] or datetime.min.replace(tzinfo=timezone.utc),
        reverse=True,
    )
    return result({}, data, pages)


@router.get("/admin/sources", dependencies=[Depends(admin)])
def source_health():
    """Latest ingestion run per source, excluding private idempotency keys."""
    return {
        "sources": {
            name: database().runs.find_one(
                {"source": name}, {"key": 0}, sort=[("started", -1)]
            )
            for name in INTERVALS
        }
    }


@router.get("/analytics/summary")
def record_summary(start: date | None = None, end: date | None = None) -> dict:
    """Stored record counts by source and country; counts are reports, not disease cases."""
    rows, docs = _rows(start=start, end=end)
    return {
        **coverage(docs, start, end),
        "total_records": len(rows),
        "by_source": dict(Counter(row["source"] for row in rows)),
        "by_country": dict(Counter(row["country"] for row in rows if row["country"])),
    }


@router.get("/analytics/countries/{country}")
def country_context(
    country: str, start: date | None = None, end: date | None = None
) -> dict:
    """Compare source notices, hazards and the latest stored World Bank life expectancy."""
    if not country or len(country) > 120:
        raise HTTPException(400, "Invalid country")
    rows, docs = _rows(country, start, end)
    indicator = max(
        (row["payload"] for row in rows if row["source"] == "world_bank"),
        key=lambda item: int(item["year"]),
        default=None,
    )
    return {
        **coverage(docs, start, end),
        "country": country,
        "notice_count": sum(
            row["source"] in ("who", "cdc", "cdc_travel") for row in rows
        ),
        "event_count": sum(row["source"] in ("gdelt", "gdacs", "usgs") for row in rows),
        "life_expectancy": indicator,
        "by_source": dict(Counter(row["source"] for row in rows)),
    }


@router.get("/analytics/timeline")
def timeline(
    start: date | None = None,
    end: date | None = None,
    page: int = Query(1, ge=1),
    limit: int = Query(30, ge=1, le=100),
) -> dict:
    """Daily counts aligned across all stored sources."""
    rows, docs = _rows(start=start, end=end)
    days: dict[str, Counter] = defaultdict(Counter)
    for row in rows:
        if row["published"]:
            days[row["published"].date().isoformat()][row["source"]] += 1
    items = [
        {"date": day, "counts": dict(counts)} for day, counts in sorted(days.items())
    ]
    return {
        **coverage(docs, start, end),
        "items": items[(page - 1) * limit : page * limit],
        "total": len(items),
        "page": page,
        "limit": limit,
    }


@router.get("/analytics/source-overlap")
def source_overlap(start: date | None = None, end: date | None = None) -> dict:
    """Countries listed by more than one notice publisher; this is not case confirmation."""
    rows, docs = _rows(start=start, end=end)
    by_country: dict[str, set[str]] = defaultdict(set)
    for row in rows:
        if row["source"] in ("who", "cdc", "cdc_travel") and row["country"]:
            by_country[row["country"]].add(row["source"])
    items = [
        {"country": country, "sources": sorted(sources)}
        for country, sources in sorted(by_country.items())
        if len(sources) > 1
    ]
    return {
        **coverage(docs, start, end),
        "items": items,
        "count": len(items),
    }


@router.get("/analytics/hazard-context")
def hazard_context(
    start: date | None = None,
    end: date | None = None,
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
) -> dict:
    """Country and date overlap of notices and hazards within 30 days; no causal claim."""
    rows, docs = _rows(start=start, end=end)
    notices = [
        row
        for row in rows
        if row["source"] in ("who", "cdc", "cdc_travel") and row["published"]
    ]
    hazards = [
        row for row in rows if row["source"] in ("gdacs", "usgs") and row["published"]
    ]
    pairs = []
    for notice in notices:
        for hazard in hazards:
            if (
                notice["country"]
                and notice["country"] == hazard["country"]
                and abs((notice["published"].date() - hazard["published"].date()).days)
                <= 30
            ):
                pairs.append(
                    {
                        "country": notice["country"],
                        "notice": notice["payload"],
                        "hazard": hazard["payload"],
                    }
                )
    return {
        **coverage(docs, start, end),
        "items": pairs[(page - 1) * limit : page * limit],
        "total": len(pairs),
        "page": page,
        "limit": limit,
    }
