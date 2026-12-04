import json
import re
import unittest
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class EventHints(unittest.TestCase):
    def test_curated_hints_use_known_curriculum_ids_without_dates(self):
        hints = json.loads((ROOT / "data/event-hints.json").read_text())
        events = {e["id"]: e for name in ("events", "curriculum-supplements")
                  for e in json.loads((ROOT / f"data/{name}.json").read_text())}
        self.assertEqual(Counter(events[ident]["unit"] for ident in hints),
                         {"B": 42, "C": 26, "D": 18})
        for hint in hints.values():
            self.assertTrue(10 <= len(hint) <= 64)
            self.assertNotRegex(hint, r"[0-9０-９]{3,4}年|[0-9０-９]{1,2}月[0-9０-９]{1,2}日")
