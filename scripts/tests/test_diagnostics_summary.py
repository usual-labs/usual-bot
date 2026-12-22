"""The diagnostics reader: a line a crash cut short is skipped, and each part finds its lines."""

import importlib.machinery
import importlib.util
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "diagnostics-summary"
loader = importlib.machinery.SourceFileLoader("diagnostics_summary", str(SCRIPT))
spec = importlib.util.spec_from_loader("diagnostics_summary", loader)
reader = importlib.util.module_from_spec(spec)
loader.exec_module(reader)


def line(seconds, event, **fields):
    return json.dumps({"t": f"2026-12-22T16:00:{seconds:06.3f}Z", "up": int(seconds * 1000), "s": "0000abcd",
                       "e": event, **fields})


class DiagnosticsSummaryTests(unittest.TestCase):
    def export(self, text):
        folder = Path(tempfile.mkdtemp())
        path = folder / "export.zip"
        with zipfile.ZipFile(path, "w") as archive:
            archive.writestr("Diagnostics/20261222-160000-0000abcd.jsonl", text)
            archive.writestr("Diagnostics/metrickit-20261222-160000-diagnostics-1234abcd.json", "{}")
        return path

    def test_a_line_cut_short_is_skipped(self):
        text = "\n".join([line(1, "session.start", build="1"), line(2, "chat.open", ms=40)]) + '\n{"t":"2026-12-'
        events, metrickit, broken = reader.load(self.export(text))
        self.assertEqual([event["e"] for event in events], ["session.start", "chat.open"])
        self.assertEqual(broken, 1)
        self.assertEqual(metrickit, ["metrickit-20261222-160000-diagnostics-1234abcd.json"])

    def test_the_summary_finds_stalls_frames_spans_samples_and_marks(self):
        text = "\n".join([
            line(0, "session.start", build="7", device="Mac15,6"),
            line(1, "rpc", ms=30, method="session.history"),
            line(2, "rpc", ms=90, method="session.history"),
            line(3, "perf.stall", ms=230, screen="chat", chat="ab12cd34", last="rpc,chat.open"),
            line(3.01, "perf.sample", reason="stall", cpu_pct=55.0, mem_mb=210.5, threads=30),
            line(4, "perf.frames_late", count=3, frames=58, worst_ms=48.2, expected_ms=16.7),
            line(5, "perf.frames_late", count=2, frames=60, worst_ms=33.1, expected_ms=16.7),
            line(9, "ui.scroll", events=40, distance=2400, ms=900),
            line(12, "perf.mark", screen="chat"),
        ])
        out = reader.summary(self.export(text))
        self.assertIn("0000abcd", out)
        self.assertIn("230 ms", out)
        self.assertIn("cpu_pct=55.0", out)
        self.assertIn("5 late of   118 frames over   2 s, worst 48.2 ms", out)
        self.assertIn("rpc session.history", out)
        self.assertIn("-3.00s  ui.scroll", out)
        self.assertIn("metrickit-", out)


if __name__ == "__main__":
    unittest.main()
