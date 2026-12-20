import unittest
import xml.etree.ElementTree as ET
from unittest.mock import patch

from app.api import reports
from app.db import now


class ReportPilotTests(unittest.TestCase):
    def setUp(self):
        self.docs = {
            name: {"updated": now(), "rows": []}
            for name in ["countries", "who", "indicators", "travel", "cdc"]
        }
        stub = patch.object(reports, "snapshots", return_value=self.docs)
        stub.start()
        self.addCleanup(stub.stop)

    def test_who_notice_normalization_and_world_bank_indicator(self):
        countries = [
            {
                "code": "ESP",
                "name": "Spain",
                "region": "Europe & Central Asia",
                "lat": 40.42,
                "lng": -3.70,
            }
        ]
        who_payload = {
            "value": [
                {
                    "Id": "abc",
                    "Title": "Dengue - Spain",
                    "UrlName": "dengue-spain",
                    "PublicationDateAndTime": "2026-01-03T00:00:00Z",
                }
            ]
        }
        self.docs["countries"]["rows"] = countries
        self.docs["who"]["rows"] = reports._reports_from_payload(who_payload, countries)
        self.docs["indicators"]["rows"] = [
            {"code": "ESP", "year": "2023", "value": 83.2}
        ]
        result = reports.list_reports()
        self.assertEqual(result["status"], "live")
        self.assertEqual(result["reports"][0]["source"], "World Health Organization")
        self.assertEqual(result["reports"][0]["published"], "2026-01-03T00:00:00Z")
        self.assertEqual(result["indicators"][0]["year"], "2023")

    def test_who_normalizer_ignores_unmatched_titles(self):
        payload = {
            "value": [
                {
                    "Id": "1",
                    "Title": "Global update",
                    "UrlName": "global-update",
                    "PublicationDate": "2026-01-01",
                }
            ]
        }
        countries = [
            {
                "code": "ESP",
                "name": "Spain",
                "region": "Europe & Central Asia",
                "lat": 40.4,
                "lng": -3.7,
            }
        ]
        self.assertEqual(reports._reports_from_payload(payload, countries), [])

    def test_cdc_rss_notice_is_attributed_to_cdc_and_us(self):
        countries = [
            {
                "code": "USA",
                "name": "United States",
                "region": "Americas",
                "lat": 39.8,
                "lng": -98.6,
            }
        ]
        xml = ET.fromstring(
            "<rss><channel><item><title>Salmonella outbreak</title><link>https://cdc.gov/example</link><pubDate>Mon, 01 Jan 2026 00:00:00 GMT</pubDate></item></channel></rss>"
        )
        with patch.object(reports, "_get_xml", return_value=xml):
            items = reports._cdc_reports(countries)
        self.assertEqual(items[0]["source"], "CDC")
        self.assertEqual(items[0]["country"], "United States")
        self.assertEqual(items[0]["activity_status"], "listed_by_source")

    def test_title_matching_requires_shared_disease_term(self):
        self.assertTrue(
            reports._same_event_title(
                "Chikungunya - Spain", "Level 2 Chikungunya in Spain", "Spain"
            )
        )
        self.assertFalse(
            reports._same_event_title(
                "Dengue - Spain", "Level 2 Chikungunya in Spain", "Spain"
            )
        )

    def test_nested_country_names_and_multiple_destinations(self):
        countries = [
            dict(code=code, name=name, region="Africa", lat=1, lng=2)
            for code, name in [("SDN", "Sudan"), ("SSD", "South Sudan")]
        ]
        title = "Yellow Fever in the Republic of South Sudan"
        payload = {
            "value": [
                {"Title": title, "UrlName": "test", "PublicationDate": "2026-01-02"}
            ]
        }
        self.assertEqual(
            reports._reports_from_payload(payload, countries)[0]["code"], "SSD"
        )
        self.assertEqual(reports._reports_from_payload(payload, countries[:1]), [])
        xml = ET.fromstring(
            f"<rss><item><title>{title}</title><link>https://cdc.gov/test</link>"
            "<pubDate>2026-01-02</pubDate></item></rss>"
        )
        with patch.object(reports, "_get_xml", return_value=xml):
            self.assertEqual(
                [x["code"] for x in reports._cdc_travel_reports(countries)], ["SSD"]
            )
        found = reports._country_matcher(countries)("Sudan, South Sudan and Sudan")
        self.assertEqual([x["code"] for x in found], ["SDN", "SSD"])

    def test_duplicates_keep_newest_per_source_and_destination(self):
        item = dict(
            code="SSD",
            source="CDC",
            url="example",
            published="Wed, 25 Nov 2026 05:00:00 GMT",
        )
        newer = dict(item, published="2026-12-01T10:00:00Z")
        other = dict(item, code="SDN")
        self.assertEqual(
            reports._unique_reports([item, other, newer, item]), [newer, other]
        )

    def test_history_filters_missing_values_and_caches_sorted_years(self):
        rows = [
            dict(countryiso3code=c, date=y, value=v)
            for c, y, v in [
                ("ESP", "2024", 83.91),
                ("ESP", "2023", None),
                ("ESP", "2022", 82.4),
                ("FRA", "2021", 80),
            ]
        ]
        countries = [{"code": "ESP", "name": "Spain", "region": "Europe"}]
        self.docs["countries"]["rows"] = countries
        with patch.object(reports, "_get_json", return_value=[{}, rows]) as get:
            self.docs["indicators"]["rows"] = reports._indicators(countries)
            expected = [
                {"year": "2022", "value": 82.4},
                {"year": "2024", "value": 83.9},
            ]
            self.assertEqual(reports.country_history("ESP")["history"], expected)
            reports.country_history("ESP")
            self.assertEqual(get.call_count, 1)

    def test_history_rejects_bad_codes_and_handles_outages(self):
        with self.assertRaises(reports.HTTPException) as bad:
            reports.country_history("bad/code")
        self.assertEqual(bad.exception.status_code, 400)
        with (
            patch.object(reports, "snapshots", return_value={}),
            self.assertRaises(reports.HTTPException) as offline,
        ):
            reports.country_history("ESP")
        self.assertEqual(offline.exception.status_code, 503)

    def test_upstream_indicator_failure_does_not_hide_reports(self):
        countries = [
            {
                "code": "ESP",
                "name": "Spain",
                "region": "Europe & Central Asia",
                "lat": 40.4,
                "lng": -3.7,
            }
        ]
        self.docs.pop("indicators")
        self.docs["who"]["rows"] = [{"id": "1", "published": "2026-01-01"}]
        result = reports.list_reports()
        self.assertEqual(result["indicator_status"], "unavailable")
        self.assertEqual(result["report_status"], "live")


if __name__ == "__main__":
    unittest.main()
