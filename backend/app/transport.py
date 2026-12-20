"""Bounded upstream fetches. Retries only apply to transient errors."""

import time
from threading import local
from urllib.error import HTTPError
from urllib.request import urlopen


def read(request, timeout=15):
    for attempt in range(3):
        try:
            with urlopen(request, timeout=timeout) as response:
                return response.read()
        except HTTPError as exc:
            if exc.code != 429 and not 500 <= exc.code < 600:
                raise
            retry = exc.headers.get("Retry-After", "0") if exc.headers else "0"
            if not retry.isdigit() or int(retry) > 30:
                raise
            wait = max(2**attempt, int(retry))
        except OSError:
            wait = 2**attempt
        if attempt == 2:
            raise ConnectionError("Provider unavailable after three attempts")
        time.sleep(wait)


# Each ETL thread retains only the original fields needed for inspection.


raw = local()


def capture(payload):
    if isinstance(payload, list) and len(payload) > 1:
        items = payload[1]
    elif isinstance(payload, dict):
        items = next(
            (payload[k] for k in ("value", "features", "articles") if k in payload), []
        )
    else:
        items = []
    allowed = {
        "countryiso3code",
        "value",
        "date",
        "id",
        "region",
        "name",
        "latitude",
        "longitude",
        "Id",
        "Title",
        "UrlName",
        "PublicationDateAndTime",
        "PublicationDate",
        "OverrideTitle",
        "ItemDefaultUrl",
        "geometry",
        "title",
        "url",
        "domain",
        "sourcecountry",
        "seendate",
    }
    raw.items = []
    for item in items or []:
        if not isinstance(item, dict):
            continue
        row = {k: v for k, v in item.items() if k in allowed}
        if isinstance(item.get("properties"), dict):
            row["properties"] = {
                k: v
                for k, v in item["properties"].items()
                if k
                in {
                    "title",
                    "name",
                    "url",
                    "eventid",
                    "country",
                    "time",
                    "datetime",
                    "fromdate",
                    "mag",
                    "eventtype",
                    "alertlevel",
                }
            }
        raw.items.append(row)
    return payload
