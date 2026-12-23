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
        events, metrickit, broken, empty = reader.load(self.export(text))
        self.assertEqual(empty, [])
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

    def test_launches_that_recorded_nothing_are_counted(self):
        folder = Path(tempfile.mkdtemp())
        path = folder / "export.zip"
        with zipfile.ZipFile(path, "w") as archive:
            archive.writestr("Diagnostics/20261222-160000-0000abcd.jsonl", "\n".join([
                line(0, "session.start", build="7"), line(1, "chat.open", ms=40)]))
            archive.writestr("Diagnostics/20261222-160100-1111abcd.jsonl", json.dumps(
                {"t": "2026-12-22T16:01:00.000Z", "up": 5, "s": "1111abcd", "e": "session.start"}))
            archive.writestr("Diagnostics/20261222-160200-2222abcd.jsonl", "")
            archive.writestr("Diagnostics/20261222-160300-3333abcd.jsonl", "\n".join(
                json.dumps({"t": "2026-12-22T16:03:00.000Z", "up": 5, "s": "3333abcd", "e": name})
                for name in ("session.start", "launch.background")))
        out = reader.summary(path)
        self.assertIn("2 launches ended before the first write", out)
        self.assertIn("can't tell which): 1111abcd at", out)
        self.assertIn("1 launch into the background, with no screen: 3333abcd at", out)
        self.assertNotIn("3333abcd  ", out)
        self.assertIn("20261222-160200-2222abcd.jsonl (empty file)", out)
        self.assertNotIn("1111abcd  ", out)

    def test_by_uptime_compares_the_first_hour_with_the_last(self):
        def at(hours, minutes, event, **fields):
            seconds = hours * 3600 + minutes * 60
            return json.dumps({"t": "2026-12-22T16:00:00.000Z", "up": seconds * 1000, "s": "0000abcd", "e": event,
                               **fields})
        text = "\n".join([
            at(0, 0, "session.start", build="7"),
            at(0, 5, "chat.switch", ms=120),
            at(0, 6, "chat.switch", ms=140),
            at(0, 10, "perf.stall", ms=150),
            at(0, 30, "perf.sample", reason="minute", mem_mb=140.0, threads=20, busy_ms=900, turns=400,
               built_total=400, read_work=2),
            at(2, 5, "chat.switch", ms=380),
            at(2, 10, "perf.stall", ms=700),
            at(2, 11, "perf.stall", ms=900),
            at(2, 12, "perf.frames_late", count=4, frames=60, worst_ms=80.0, expected_ms=16.7),
            at(2, 30, "perf.sample", reason="minute", mem_mb=610.0, threads=21, busy_ms=4000, turns=410,
               built_total=5200, read_work=90),
        ])
        out = "\n".join(reader.by_uptime(reader.load(self.export(text))[0]))
        self.assertIn("switch_med", out)
        self.assertIn("Hour 0 (1 min) against hour 2 (1 min):", out)
        self.assertIn("stalls 1/min → 2/min", out)
        self.assertIn("switch_med 130 → 380", out)
        self.assertIn("mem_mb 140 → 610", out)
        self.assertIn("built_total 400 → 5200", out)
        self.assertIn("read_work 2 → 90", out)
        self.assertIn("busy_ms 900/min → 4000/min", out)
        self.assertIn("keeps counting while the device sleeps", out)

if __name__ == "__main__":
    unittest.main()
