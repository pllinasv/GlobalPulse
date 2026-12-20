"""Submit small, bounded country comparisons to the offline-first job queue."""

from collections import defaultdict
from datetime import date
from uuid import uuid4
from typing import Annotated
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, ConfigDict
from app.db import database, now
from app.api.auth import admin
from app.sources import snapshots, rows

router = APIRouter(tags=["quantum"], dependencies=[Depends(admin)])


class Job(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: list[Annotated[str, Field(pattern=r"^[A-Z]{3}$")]] = Field(
        min_length=4, max_length=10
    )
    start: int = Field(ge=1960, le=date.today().year)
    end: int = Field(ge=1960, le=date.today().year)


@router.post("/quantum/jobs", status_code=202)
def submit(form: Job):
    """Compare mean life expectancy in common years. Submit 4–10 distinct country codes."""
    if form.start > form.end or len(set(form.items)) != len(form.items):
        raise HTTPException(400, "Check the dates and use distinct countries")
    data = defaultdict(dict)
    for row in rows(snapshots(["indicators"]), "indicators"):
        year = int(row["year"])
        if form.start <= year <= form.end and row["code"] in form.items:
            data[row["code"]][year] = row["value"]
    years = sorted(set.intersection(*(set(data[code]) for code in form.items)))
    if not years:
        raise HTTPException(400, "No common years for these countries")
    means = [
        round(sum(data[c][year] for year in years) / len(years), 4) for c in form.items
    ]
    if max(means) == min(means):
        raise HTTPException(400, "Choose countries with distinct means")
    job = {
        "_id": uuid4().hex,
        "created": now(),
        "status": "queued",
        **form.model_dump(),
        "years": years,
        "means": means,
    }
    database().jobs.insert_one(job)
    return {"id": job["_id"], "status": "queued"}


@router.get("/quantum/jobs/{job_id}")
def result(job_id: str):
    """Return local and, if enabled, hardware cuts relative to the exhaustive optimum."""
    job = database().jobs.find_one({"_id": job_id})
    if not job:
        raise HTTPException(404, "Unknown job")
    job["id"] = job.pop("_id")
    return job


@router.get("/quantum/jobs")
def recent():
    return {
        "items": list(
            database()
            .jobs.find({}, {"status": 1, "created": 1, "items": 1})
            .sort("created", -1)
            .limit(10)
        )
    }
