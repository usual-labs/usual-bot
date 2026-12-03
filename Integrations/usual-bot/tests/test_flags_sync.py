"""The flags read a Bot's browser settings from wherever this Hermes keeps them."""

import sys
import tempfile
import types
import unittest
from unittest import mock

from test_context import plugin

flags = plugin.flags


def _module(name, **names):
    module = types.ModuleType(name)
    module.__dict__.update(names)
    return module


class SyncTests(unittest.TestCase):
    def sync_with_settings_at(self, path: str) -> list[str]:
        home = tempfile.TemporaryDirectory()
        self.addCleanup(home.cleanup)
        read = []

        def browser_section():
            read.append(path)
            return {}  # Real-profile browsing off: no flags wanted.

        fakes = {
            "hermes_cli": _module("hermes_cli"),
            "hermes_cli.config": _module(
                "hermes_cli.config", get_config_path=lambda: "config.yaml", read_user_config_raw=lambda _: {}
            ),
            "hermes_cli.config_backend": _module("hermes_cli.config_backend", write_config_key=mock.Mock()),
            "hermes_constants": _module("hermes_constants", get_hermes_home=lambda: home.name),
            path.split(".")[0]: _module(path.split(".")[0]),
            path: _module(path, browser_section=browser_section),
        }
        with mock.patch.dict(sys.modules, fakes):
            self.assertFalse(flags.sync())
        return read

    def test_since_hermes_0_23_6(self):
        self.assertEqual(self.sync_with_settings_at("browser.session_cloud"), ["browser.session_cloud"])

    def test_before(self):
        self.assertEqual(self.sync_with_settings_at("tools.browser_session_cloud"), ["tools.browser_session_cloud"])


if __name__ == "__main__":
    unittest.main()
