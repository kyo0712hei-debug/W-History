import csv
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from build_yhistory_dataset import is_date_header, make_date_info


class TimelineDates(unittest.TestCase):
    def test_irregular_heads(self):
        examples = {
            "〃": None, "1543/5/24": "1543-05-24", "1800-1-1": "1800-01-01",
            "1791 9/": "1791-09", "1904 5*": "1904-05", "1867 */*": "1867",
            "1938 11/9-11": "1938-11-09", "2001 3/2~14": "2001-03-02",
            "1940 3~4": "1940-03", "1965 10~": "1965-10",
            "1892~93": "1892", "1世紀中頃": "50", "1-3世紀": "150",
            "376*-414*": "395",
        }
        for heading, expected in examples.items():
            with self.subTest(heading=heading):
                self.assertTrue(is_date_header(heading))
                if expected is not None:
                    self.assertEqual(make_date_info(heading)["date"], expected)
        self.assertFalse(is_date_header("1938年の出来事"))

    def test_importer_does_not_reuse_previous_event_date(self):
        fixture = (
            "51: 1938 11/3\n52: 日本の内閣声明\n53: 1938 11/9-11\n54: 水晶の夜\n"
            "55: 〃\n56: 別の出来事\n57: 2001 1/20\n58: 米大統領就任\n"
            "59: 2001 3/2~14\n60: バーミヤン石仏破壊\n"
        )
        with tempfile.TemporaryDirectory() as tmp:
            t = Path(tmp)
            (t / "source").write_text(fixture, encoding="utf-8")
            subprocess.run([sys.executable, ROOT / "scripts/build_yhistory_dataset.py",
                            "--input", t / "source", "--output", t], check=True)
            events = json.loads((t / "events.json").read_text())
        self.assertEqual([e["date"] for e in events],
                         ["1938-11-03", "1938-11-09", "1938-11-09", "2001-01-20", "2001-03-02"])
        self.assertEqual(events[1]["rangeEndDate"], "1938-11-10")
        self.assertEqual(events[-1]["rangeEndDate"], "2001-03-14")

    def test_checked_in_data(self):
        events = [e for p in ("events", "pre-modern-events") for e in
                  json.loads((ROOT / f"data/{p}.json").read_text())]
        with (ROOT / "data/yhistory-coverage.csv").open(encoding="utf-8-sig") as f:
            rows = list(csv.DictReader(f))
        by_line = {e["sourceLine"]: e for e in events}
        self.assertEqual(len(events), 2949)
        self.assertEqual({e["id"] for e in events}, {r["event_id"] for r in rows if r["decision"] == "registered"})
        self.assertEqual(sum(r["notes_or_exclusion_reason"] == "日付見出し（出来事ではない）" for r in rows), 36)
        self.assertEqual(by_line[4648]["rangeStartDate"], "1938-11-09")
        self.assertEqual(by_line[5930]["rangeStartDate"], "2001-03-02")
        self.assertEqual(by_line[5679]["rangeStartYear"], 1986)
        self.assertEqual(by_line[5679]["rangeEndYear"], 1991)


if __name__ == "__main__":
    unittest.main()
