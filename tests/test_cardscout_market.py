import json
import tempfile
import unittest
from datetime import date, datetime, timezone
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from scripts.update_cardscout_market import exchange_rates, refresh, sale_average, write_snapshot


MANIFEST = {"pokemon": {"guide": 6, "category": 51, "cards": [[10, "Pikachu", "Test set"]]}}
NOW = datetime(2026, 12, 3, 12, tzinfo=timezone.utc)


def guide(day, *rows):
    return {
        "version": 1,
        "createdAt": f"{day}T02:40:00+0100",
        "priceGuides": list(rows) or [
            {"idProduct": 10, "idCategory": 51, "avg1": 100, "avg7": 250, "avg30": 200, "low": 1}
        ],
    }


class MarketRefreshTests(unittest.TestCase):
    def refresh(self, day, previous=None):
        return refresh(MANIFEST, previous or {}, lambda _: guide(day), NOW)

    def test_source_date_and_only_completed_sale_fields_are_retained(self):
        first = self.refresh("2026-12-01")
        market = first["markets"][0]
        self.assertEqual("2026-12-01T02:40:00+01:00", market["updatedAt"])
        self.assertEqual([["2026-12-01", 100, 250, 200]], market["cards"][0]["series"])
        self.assertEqual(first, self.refresh("2026-12-01", first))

    def test_new_day_appends_same_day_replaces_older_download_is_rejected(self):
        first = self.refresh("2026-12-01")
        second = self.refresh("2026-12-02", first)
        amended = guide("2026-12-02", {"idProduct": 10, "idCategory": 51, "avg7": 52})
        replaced = refresh(MANIFEST, second, lambda _: amended, NOW)
        self.assertEqual(
            [["2026-12-01", 100, 250, 200], ["2026-12-02", None, 52, None]],
            replaced["markets"][0]["cards"][0]["series"],
        )
        with self.assertRaisesRegex(ValueError, "older snapshot"):
            self.refresh("2026-12-01", second)

    def test_incomplete_future_or_empty_sold_data_is_rejected(self):
        yesterday = self.refresh("2026-12-01")
        missing = guide("2026-12-02", {"idProduct": 42, "idCategory": 51, "avg7": 52})
        empty = guide("2026-12-02", {"idProduct": 10, "idCategory": 51, "low": 52})
        for payload, message in [
            (missing, "omitted tracked IDs"), (empty, "no completed-sale averages"),
            (guide("2026-12-05"), "invalid publication timestamp"),
        ]:
            with self.subTest(message=message), self.assertRaisesRegex(ValueError, message):
                refresh(MANIFEST, yesterday, lambda _: payload, NOW)
        self.assertEqual([["2026-12-01", 100, 250, 200]], yesterday["markets"][0]["cards"][0]["series"])

    def test_history_is_bounded_to_a_year_and_json_round_trips(self):
        first = self.refresh("2025-12-02")
        current = self.refresh("2026-12-02", first)
        self.assertEqual([["2026-12-02", 100, 250, 200]], current["markets"][0]["cards"][0]["series"])
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "market-data.json"
            write_snapshot(output, current)
            self.assertEqual(current, json.loads(output.read_text(encoding="utf-8")))
            self.assertEqual([output], list(Path(directory).iterdir()))

    def test_ecb_rates_are_sorted_and_skip_future_and_expired_rates(self):
        buffer = BytesIO()
        with ZipFile(buffer, "w") as zipped:
            zipped.writestr("eurofxref-hist.csv", "Date,USD,JPY,\n"
                           "2026-12-02,1.2,125,\n2026-12-01,1.0907,124,\n"
                           "2026-11-30,1.08,123,\n2025-01-01,1.01,122,\n")
        self.assertEqual(
            [["2026-11-30", 1.08], ["2026-12-01", 1.0907]],
            exchange_rates(buffer.getvalue(), date(2026, 12, 1)),
        )
        with self.assertRaisesRegex(ValueError, "unavailable or stale"):
            exchange_rates(buffer.getvalue(), date(2026, 12, 10))

    def test_missing_or_unusable_averages_do_not_become_zero_sales(self):
        for invalid in [True, None, -5, 0, "15", float("inf"), 0.001]:
            self.assertIsNone(sale_average(invalid))
        self.assertEqual(2.35, sale_average(2.346))
