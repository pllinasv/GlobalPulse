"""Shared connection pool. Each source replaces one bounded snapshot atomically."""
import os
from datetime import datetime, timezone
from functools import lru_cache

from pymongo import MongoClient


def now():
    return datetime.now(timezone.utc)


@lru_cache
def database():
    client = MongoClient(os.environ["MONGO_URI"], tz_aware=True,
                         serverSelectionTimeoutMS=3500, socketTimeoutMS=10000)
    return client.get_default_database()


def save_snapshot(source, rows):
    database().snapshots.update_one({"_id": source},
        {"$set": {"rows": rows, "updated": now()}}, upsert=True)
