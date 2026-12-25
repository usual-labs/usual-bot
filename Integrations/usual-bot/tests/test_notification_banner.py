"""A reply notification shows the reply's first line. The table is shared with the Swift tests."""

import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from plain import notification_text  # noqa: E402  (by path: the plugin's folder name isn't a package name)

TABLE = Path(__file__).resolve().parents[3] / "scripts" / "fixtures" / "notification-banner.json"


class BannerTests(unittest.TestCase):
    def test_the_shared_table(self):
        rows = json.loads(TABLE.read_text(encoding="utf-8"))
        self.assertTrue(rows)
        for row in rows:
            shown = notification_text(row["input"], row["kind"])
            self.assertEqual(shown, row["output"], row["name"])
            if row["name"] == "version":
                self.assertTrue(shown.startswith("v0.12.4 is up."))
                self.assertNotEqual(shown, "v0.")


if __name__ == "__main__":
    unittest.main()
