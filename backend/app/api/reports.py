"""Country indicators and source-attributed WHO outbreak notices."""

import json
import re
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode
from email.utils import parsedate_to_datetime
from urllib.request import Request

from fastapi import APIRouter, HTTPException
from app.http_client import open_with_retry
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from app.db import engine, records

router = APIRouter(tags=["reports"])
WORLD_BANK_URL = "https://api.worldbank.org/v2/country"
WHO_DON_URL = "https://www.who.int/api/news/diseaseoutbreaknews"
WHO_REPORTS_URL = "https://www.who.int/emergencies/disease-outbreak-news"
CDC_OUTBREAKS_URL = "https://tools.cdc.gov/api/v2/resources/media/281321.rss"
CDC_TRAVEL_URL = "https://wwwnc.cdc.gov/travel/rss/notices.xml"
_cache: dict[str, tuple[datetime, object]] = {}


def _stored(source: str) -> list[dict]:
    try:
        with engine.connect() as connection:
            return [row[0] for row in connection.execute(select(records.c.payload).where(records.c.source == source))]
    except SQLAlchemyError:
        return []


def _stored_age(source: str) -> int | None:
    try:
        with engine.connect() as connection:
            latest = connection.scalar(select(func.max(records.c.stored_at)).where(records.c.source == source))
        return int((datetime.now(timezone.utc).replace(tzinfo=None) - latest.replace(tzinfo=None)).total_seconds()) if latest else None
    except SQLAlchemyError:
        return None

# Compact offline centroids keep the map navigable during a provider outage.
_OFFLINE_COUNTRIES = [
    ("USA", "United States", "Americas", 39.8, -98.6), ("CAN", "Canada", "Americas", 56.1, -106.3),
    ("MEX", "Mexico", "Americas", 23.6, -102.5), ("BRA", "Brazil", "Americas", -10.8, -52.9),
    ("ARG", "Argentina", "Americas", -38.4, -63.6), ("CHL", "Chile", "Americas", -35.7, -71.5),
    ("GBR", "United Kingdom", "Europe & Central Asia", 55.4, -3.4), ("FRA", "France", "Europe & Central Asia", 46.2, 2.2),
    ("DEU", "Germany", "Europe & Central Asia", 51.2, 10.4), ("ESP", "Spain", "Europe & Central Asia", 40.5, -3.7),
    ("ITA", "Italy", "Europe & Central Asia", 41.9, 12.6), ("UKR", "Ukraine", "Europe & Central Asia", 48.4, 31.2),
    ("RUS", "Russian Federation", "Europe & Central Asia", 61.5, 105.3), ("NGA", "Nigeria", "Sub-Saharan Africa", 9.1, 8.7),
    ("COD", "Democratic Republic of the Congo", "Sub-Saharan Africa", -4.0, 21.8), ("KEN", "Kenya", "Sub-Saharan Africa", 0.2, 37.9),
    ("ZAF", "South Africa", "Sub-Saharan Africa", -30.6, 22.9), ("ETH", "Ethiopia", "Sub-Saharan Africa", 9.1, 40.5),
    ("CHN", "China", "East Asia & Pacific", 35.9, 104.2), ("JPN", "Japan", "East Asia & Pacific", 36.2, 138.3),
    ("IDN", "Indonesia", "East Asia & Pacific", -0.8, 113.9), ("AUS", "Australia", "East Asia & Pacific", -25.3, 133.8),
    ("IND", "India", "South Asia", 20.6, 78.9), ("PAK", "Pakistan", "South Asia", 30.4, 69.3),
    ("BGD", "Bangladesh", "South Asia", 23.7, 90.4), ("AFG", "Afghanistan", "South Asia", 33.9, 67.7),
    ("TUR", "Turkiye", "Middle East & North Africa", 38.9, 35.2), ("EGY", "Egypt", "Middle East & North Africa", 26.8, 30.8),
    ("IRN", "Iran", "Middle East & North Africa", 32.4, 53.7), ("SAU", "Saudi Arabia", "Middle East & North Africa", 23.9, 45.1),
]


def _offline_countries() -> list[dict]:
    return [{"code": code, "name": name, "region": region, "lat": lat, "lng": lng}
            for code, name, region, lat, lng in _OFFLINE_COUNTRIES]


def _get_json(url: str, params: dict[str, str | list[str]]) -> object:
    request = Request(f"{url}?{urlencode(params, doseq=True)}", headers={"User-Agent": "GlobalPulse/0.1 (health report pilot)"})
    with open_with_retry(request, timeout=12) as response:
        return json.load(response)


def _get_xml(url: str) -> ET.Element:
    request = Request(url, headers={"User-Agent": "GlobalPulse/0.1 (outbreak notice pilot)"})
    with open_with_retry(request, timeout=12) as response:
        return ET.fromstring(response.read())


def _cached(key: str, lifetime: timedelta, fetch):
    now = datetime.now(timezone.utc)
    cached = _cache.get(key)
    if cached and cached[0] > now:
        return cached[1]
    result = fetch()
    _cache[key] = (now + lifetime, result)
    return result


def _countries() -> list[dict]:
    payload = _get_json(WORLD_BANK_URL, {"format": "json", "per_page": "400"})
    if not isinstance(payload, list) or len(payload) < 2 or not isinstance(payload[1], list):
        raise ValueError("Invalid World Bank response")
    countries = []
    for item in payload[1]:
        try:
            if item["region"]["id"] == "NA":
                continue  # World Bank aggregate, not a country
            countries.append({
                "code": item["id"], "name": item["name"],
                "lat": float(item["latitude"]), "lng": float(item["longitude"]),
                "region": {"LCN": "Americas", "NAC": "Americas", "ECS": "Europe & Central Asia", "SSF": "Sub-Saharan Africa", "EAS": "East Asia & Pacific", "SAS": "South Asia", "MEA": "Middle East & North Africa"}.get(item["region"]["id"], "Other"),
            })
        except (KeyError, TypeError, ValueError):
            continue
    return countries


def _country_matcher(countries: list[dict]):
    """Match complete names left to right, preferring the longest at each position."""
    names = {c["name"].casefold(): c for c in countries}
    # Reserve compound names even if one country is missing from the feed.
    alternatives = sorted(set(names) | {"south sudan", "equatorial guinea", "papua new guinea"},
                          key=len, reverse=True)
    pattern = re.compile(r"(?<!\w)(?:" + "|".join(map(re.escape, alternatives)) + r")(?!\w)", re.I)

    def match(title: str) -> list[dict]:
        found = {}
        for token in pattern.finditer(title):
            entry = names.get(token.group().casefold())
            if entry:
                found[entry["code"]] = entry
        return list(found.values())

    return match


def _published_at(report: dict) -> float:
    raw = report["published"]
    try:
        date = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        try:
            date = parsedate_to_datetime(raw)
        except (ValueError, TypeError, OverflowError):
            return float("-inf")
    return (date if date.tzinfo else date.replace(tzinfo=timezone.utc)).timestamp()


def _unique_reports(entries: list[dict]) -> list[dict]:
    latest = {}
    for entry in sorted(entries, key=_published_at, reverse=True):
        key = (entry.get("source"), entry.get("code"), entry.get("url") or entry["id"])
        latest.setdefault(key, entry)
    return list(latest.values())


def _reports_from_payload(payload: object, countries: list[dict]) -> list[dict]:
    match = _country_matcher(countries)
    if not isinstance(payload, dict) or not isinstance(payload.get("value"), list):
        raise ValueError("Invalid WHO Disease Outbreak News response")
    reports = []
    for item in payload["value"]:
        if not isinstance(item, dict):
            continue
        title = item.get("Title") or item.get("OverrideTitle") or ""
        country = next(iter(match(title)), None)
        published = item.get("PublicationDateAndTime") or item.get("PublicationDate")
        slug = item.get("UrlName")
        url = f"{WHO_REPORTS_URL}/item/{slug}" if slug else item.get("ItemDefaultUrl")
        if not country or not published or not url or not title:
            continue
        reports.append({
            "id": str(item.get("Id", url)), "title": title, "url": url,
            "source": "World Health Organization", "published": published, "country": country["name"],
            "activity_status": "unknown", "status_checked": None,
            "code": country["code"], "region": country["region"], "lat": country["lat"], "lng": country["lng"],
        })
    return reports


def _reports(countries: list[dict]) -> list[dict]:
    payload = _get_json(WHO_DON_URL, {"$top": "100", "$orderby": "PublicationDateAndTime desc"})
    return _reports_from_payload(payload, countries)


def _cdc_reports(countries: list[dict]) -> list[dict]:
    """Normalize CDC's current US outbreak RSS feed; CDC outbreak list is US-focused."""
    usa = next((country for country in countries if country["code"] == "USA"), None)
    if not usa:
        return []
    root = _get_xml(CDC_OUTBREAKS_URL)
    entries = []
    for item in root.findall(".//item"):
        title = item.findtext("title")
        link = item.findtext("link")
        published = item.findtext("pubDate")
        guid = item.findtext("guid") or link
        if not title or not link or not published:
            continue
        entries.append({"id": f"cdc-{guid}", "title": title, "url": link,
                        "source": "CDC", "published": published, "country": usa["name"],
                        "activity_status": "listed_by_source", "status_checked": datetime.now(timezone.utc).isoformat(),
                        "code": usa["code"], "region": usa["region"], "lat": usa["lat"], "lng": usa["lng"]})
    return entries


def _cdc_travel_reports(countries: list[dict]) -> list[dict]:
    """Normalize CDC travel notices, which explicitly cover current travel health risks."""
    match = _country_matcher(countries)
    root = _get_xml(CDC_TRAVEL_URL)
    entries = []
    for item in root.findall(".//item"):
        title, link, published = item.findtext("title"), item.findtext("link"), item.findtext("pubDate")
        if not title or not link or not published:
            continue
        for country in match(title):
            if country["code"] == "USA":
                continue
            entries.append({"id": f"cdc-thn-{link}", "title": title, "url": link,
                            "source": "CDC Travel Health Notice", "published": published,
                            "country": country["name"], "code": country["code"], "region": country["region"],
                            "lat": country["lat"], "lng": country["lng"], "activity_status": "listed_by_source",
                            "status_checked": datetime.now(timezone.utc).isoformat()})
    return entries


def _same_event_title(left: str, right: str, country: str = "") -> bool:
    ignored = {"disease", "virus", "outbreak", "in", "the", "and", "of", "for", "cdc", "health", "notice", "global"}
    ignored.update(country.lower().split())
    words = lambda text: {word.lower() for word in re.findall(r"[A-Za-z]{4,}", text) if word.lower() not in ignored}
    return bool(words(left) & words(right))


def _indicators(countries: list[dict]) -> list[dict]:
    """Latest available life expectancy value for each mapped country."""
    payload = _get_json(f"{WORLD_BANK_URL}/all/indicator/SP.DYN.LE00.IN", {"format": "json", "per_page": "400", "mrv": "1"})
    if not isinstance(payload, list) or len(payload) < 2 or not isinstance(payload[1], list):
        raise ValueError("Invalid World Bank indicator response")
    by_code = {country["code"]: country for country in countries}
    result = []
    for item in payload[1]:
        country = by_code.get(item.get("countryiso3code")) if isinstance(item, dict) else None
        if not country or not isinstance(item.get("value"), (int, float)) or not item.get("date"):
            continue
        result.append({"code": country["code"], "country": country["name"], "region": country["region"],
                       "value": round(item["value"], 1), "year": item["date"],
                       "url": f"https://data.worldbank.org/indicator/SP.DYN.LE00.IN?locations={country['code']}"})
    return result


@router.get("/reports")
def list_reports() -> dict:
    # Keep indicators and notices independently available when an upstream is down.
    try:
        countries = _cached("countries", timedelta(days=1), _countries)
        country_status = "live"
    except (OSError, ValueError, json.JSONDecodeError):
        countries = _offline_countries()
        country_status = "unavailable"
    # These feeds only depend on the country list, so fetch them together.
    with ThreadPoolExecutor(max_workers=4) as executor:
        futures = {
            "indicators": executor.submit(_cached, "indicators", timedelta(days=1), lambda: _indicators(countries)),
            "who": executor.submit(_cached, "who-don-reports", timedelta(hours=6), lambda: _reports(countries)),
            "cdc": executor.submit(_cached, "cdc-outbreak-reports", timedelta(hours=6), lambda: _cdc_reports(countries)),
            "travel": executor.submit(_cached, "cdc-travel-notices", timedelta(hours=6), lambda: _cdc_travel_reports(countries)),
        }
    def result(name: str, errors: tuple[type[Exception], ...]) -> tuple[list[dict], str]:
        try:
            return futures[name].result(), "live"
        except errors:
            return [], "unavailable"

    indicators, indicator_status = result("indicators", (OSError, ValueError, json.JSONDecodeError))
    reports, report_status = result("who", (OSError, ValueError, json.JSONDecodeError))
    cdc_reports, cdc_status = result("cdc", (OSError, ValueError, ET.ParseError))
    travel_reports, travel_status = result("travel", (OSError, ValueError, ET.ParseError))
    if indicator_status == "unavailable":
        indicators = _stored("world_bank")
        if indicators:
            indicator_status = "stored"
    if report_status == "unavailable":
        reports = _stored("who")
        if reports:
            report_status = "stored"
    if cdc_status == "unavailable":
        cdc_reports = _stored("cdc")
        if cdc_reports:
            cdc_status = "stored"
    if travel_status == "unavailable":
        travel_reports = _stored("cdc_travel")
        if travel_reports:
            travel_status = "stored"
    # Cross-source matches require the same country and at least one disease-specific title term.
    reports = [report.copy() for report in reports]
    for who_report in reports:
        matches = [notice for notice in travel_reports if notice["code"] == who_report["code"]
                   and _same_event_title(who_report["title"], notice["title"], who_report["country"])]
        if matches:
            who_report["corroborated_by"] = "CDC Travel Health Notice"
            who_report["corroborating_url"] = matches[0]["url"]
            who_report["activity_status"] = "listed_by_multiple_sources"
            who_report["status_checked"] = matches[0]["status_checked"]
    reports = _unique_reports([*reports, *cdc_reports, *travel_reports])
    statuses = (country_status, indicator_status, report_status, cdc_status, travel_status)
    overall_status = "live" if all(status == "live" for status in statuses) else "partial"
    return {"status": overall_status, "countries": countries, "country_status": country_status,
            "indicators": indicators, "indicator_status": indicator_status,
            "reports": reports, "report_status": report_status, "cdc_status": cdc_status,
            "travel_status": travel_status,
            "stored_age_seconds": {source: _stored_age(source) for source in ("world_bank", "who", "cdc", "cdc_travel")}}


def _life_expectancy_history(code: str) -> list[dict]:
    payload = _get_json(f"{WORLD_BANK_URL}/{code}/indicator/SP.DYN.LE00.IN",
                        {"format": "json", "per_page": "100"})
    if not isinstance(payload, list) or len(payload) < 2 or not isinstance(payload[1], list):
        raise ValueError("Invalid World Bank history")
    years = {}
    for item in payload[1]:
        if not isinstance(item, dict) or item.get("countryiso3code") != code:
            continue
        value = item.get("value")
        year = str(item.get("date"))
        if isinstance(value, (int, float)) and re.fullmatch(r"[0-9]{4}", year):
            years[year] = round(value, 1)
    return [{"year": year, "value": years[year]} for year in sorted(years)]


@router.get("/reports/{code}/history")
def country_history(code: str) -> dict:
    if not re.fullmatch(r"[A-Z]{3}", code):
        raise HTTPException(400, "Expected a three-letter country code")
    try:
        countries = _cached("countries", timedelta(days=1), _countries)
        if not any(country["code"] == code for country in countries):
            raise HTTPException(404, "Country not found")
        history = _cached(f"life-history-{code}", timedelta(days=1),
                          lambda: _life_expectancy_history(code))
    except (OSError, ValueError) as error:
        raise HTTPException(503, "World Bank history unavailable") from error
    return {"code": code, "history": history}
