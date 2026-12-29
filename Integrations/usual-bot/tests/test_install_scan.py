"""Hermes scans the plugin before it installs it, and stops to ask at anything it rates "high". One is
the word sudo in a sentence, which could be a command. Alone in quotes it's the name of Hermes's own
password prompt, which the plugin has to know, and passes."""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class InstallScanTest(unittest.TestCase):
    def test_sudo_is_only_ever_the_prompts_name(self):
        flagged = []
        for path in sorted(ROOT.rglob("*.py")):
            if "tests" in path.relative_to(ROOT).parts:
                continue
            for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
                if re.search(r"\bsudo\b", line.replace('"sudo"', "")):
                    flagged.append(f"{path.relative_to(ROOT)}:{number}: {line.strip()}")
        self.assertEqual(flagged, [])


if __name__ == "__main__":
    unittest.main()
