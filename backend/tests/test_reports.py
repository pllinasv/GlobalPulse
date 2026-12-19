import unittest
import xml.etree.ElementTree as ET
from unittest.mock import patch

from app.api import reports


class ReportPilotTests(unittest.TestCase):
    def setUp(self):
        reports._cache.clear()

    def test_who_notice_normalization_and_world_bank_indicator(self):
        countries = [{"code": "ESP", "name": "Spain", "region": "Europe & Central Asia", "lat": 40.42, "lng": -3.70}]
        who_payload = {"value": [{"Id": "abc", "Title": "Dengue - Spain", "UrlName": "dengue-spain",
                                  "PublicationDateAndTime": "2026-01-03T00:00:00Z"}]}
        with patch.object(reports, "_countries", return_value=countries), \
             patch.object(reports, "_indicators", return_value=[{"code": "ESP", "country": "Spain", "region": "Europe & Central Asia", "value": 83.2, "year": "2023", "url": "https://data.worldbank.org/"}]), \
             patch.object(reports, "_get_json", return_value=who_payload), \
             patch.object(reports, "_cdc_reports", return_value=[]), \
             patch.object(reports, "_cdc_travel_reports", return_value=[]):
            reports._cache.clear()
            result = reports.list_reports()
        self.assertEqual(result["status"], "live")
        self.assertEqual(result["reports"][0]["source"], "World Health Organization")
        self.assertEqual(result["reports"][0]["published"], "2026-01-03T00:00:00Z")
        self.assertEqual(result["indicators"][0]["year"], "2023")

    def test_who_normalizer_ignores_unmatched_titles(self):
        payload = {"value": [{"Id": "1", "Title": "Global update", "UrlName": "global-update",
                              "PublicationDate": "2026-01-01"}]}
        countries = [{"code": "ESP", "name": "Spain", "region": "Europe & Central Asia", "lat": 40.4, "lng": -3.7}]
        self.assertEqual(reports._reports_from_payload(payload, countries), [])

    def test_cdc_rss_notice_is_attributed_to_cdc_and_us(self):
        countries = [{"code": "USA", "name": "United States", "region": "Americas", "lat": 39.8, "lng": -98.6}]
        xml = ET.fromstring("<rss><channel><item><title>Salmonella outbreak</title><link>https://cdc.gov/example</link><pubDate>Mon, 01 Jan 2026 00:00:00 GMT</pubDate></item></channel></rss>")
        with patch.object(reports, "_get_xml", return_value=xml):
            items = reports._cdc_reports(countries)
        self.assertEqual(items[0]["source"], "CDC")
        self.assertEqual(items[0]["country"], "United States")
        self.assertEqual(items[0]["activity_status"], "listed_by_source")

    def test_title_matching_requires_shared_disease_term(self):
        self.assertTrue(reports._same_event_title("Chikungunya - Spain", "Level 2 Chikungunya in Spain", "Spain"))
        self.assertFalse(reports._same_event_title("Dengue - Spain", "Level 2 Chikungunya in Spain", "Spain"))

    def test_upstream_indicator_failure_does_not_hide_reports(self):
        countries = [{"code": "ESP", "name": "Spain", "region": "Europe & Central Asia", "lat": 40.4, "lng": -3.7}]
        with patch.object(reports, "_countries", return_value=countries), \
             patch.object(reports, "_indicators", side_effect=OSError("offline")), \
             patch.object(reports, "_reports", return_value=[{"id": "1", "published": "2026-01-01"}]), \
             patch.object(reports, "_cdc_reports", return_value=[]):
            result = reports.list_reports()
        self.assertEqual(result["indicator_status"], "unavailable")
        self.assertEqual(result["report_status"], "live")


if __name__ == "__main__":
    unittest.main()
