"""Persistent platform tables. Compose uses YugabyteDB YSQL; SQLite supports local development."""

import os
from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, MetaData, String, Table, Column, UniqueConstraint, create_engine

metadata = MetaData()
users = Table(
    "users", metadata,
    Column("id", Integer, primary_key=True),
    Column("username", String(80), unique=True, nullable=False),
    Column("password_hash", String(255), nullable=False),
    Column("role", String(16), nullable=False, default="user"),
    Column("deleted", Boolean, nullable=False, default=False),
    Column("created_at", DateTime(timezone=True), nullable=False),
)
refresh_tokens = Table(
    "refresh_tokens", metadata,
    Column("jti_hash", String(64), primary_key=True),
    Column("user_id", Integer, ForeignKey("users.id"), nullable=False),
    Column("expires_at", DateTime(timezone=True), nullable=False),
    Column("revoked", Boolean, nullable=False, default=False),
)
records = Table(
    "records", metadata,
    Column("id", Integer, primary_key=True),
    Column("source", String(40), nullable=False),
    Column("external_id", String(512), nullable=False),
    Column("kind", String(40), nullable=False),
    Column("country", String(120)),
    Column("published", DateTime(timezone=True)),
    Column("value", Float),
    Column("payload", JSON, nullable=False),
    Column("stored_at", DateTime(timezone=True), nullable=False),
    UniqueConstraint("source", "external_id"),
)
etl_runs = Table(
    "etl_runs", metadata,
    Column("id", String(36), primary_key=True),
    Column("source", String(40), nullable=False),
    Column("request_key", String(100), unique=True),
    Column("status", String(20), nullable=False),
    Column("started_at", DateTime(timezone=True), nullable=False),
    Column("ended_at", DateTime(timezone=True)),
    Column("fetched", Integer, nullable=False, default=0),
    Column("stored", Integer, nullable=False, default=0),
    Column("error", String(1000)),
)
request_logs = Table(
    "request_logs", metadata,
    Column("id", Integer, primary_key=True),
    Column("request_id", String(80), nullable=False),
    Column("path", String(200), nullable=False),
    Column("method", String(10), nullable=False),
    Column("status", Integer, nullable=False),
    Column("user_id", Integer),
    Column("duration_ms", Float, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False),
)
quantum_jobs = Table(
    "quantum_jobs", metadata,
    Column("id", String(36), primary_key=True),
    Column("user_id", Integer, ForeignKey("users.id"), nullable=False),
    Column("status", String(20), nullable=False),
    Column("request", JSON, nullable=False),
    Column("result", JSON),
    Column("ibm_job_id", String(120)),
    Column("created_at", DateTime(timezone=True), nullable=False),
    Column("ended_at", DateTime(timezone=True)),
    Column("error", String(1000)),
)

_url = os.getenv("DATABASE_URL", "sqlite:///./globalpulse.db")
engine = create_engine(_url, pool_pre_ping=True, connect_args={"check_same_thread": False} if _url.startswith("sqlite") else {})


def now() -> datetime:
    return datetime.now(timezone.utc)


def init_db() -> None:
    metadata.create_all(engine)
