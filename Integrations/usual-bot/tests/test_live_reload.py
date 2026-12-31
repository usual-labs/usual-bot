"""An update under a running Hermes: Hermes 1.0.3 and later import the routes again from the new files
(`hermes_cli/web_server_plugin_remount.py`) without a restart. The new routes must call the new code,
never what was loaded before them, and say that a restart is owed until there is one."""

import importlib.util
import json
import logging
import os
import shutil
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
# How Hermes names the route's module, and the hooks' package (`hermes_plugins.<key>`).
ROUTE = "hermes_dashboard_plugin_usual-bot"
HOOKS = "hermes_plugins_under_test"


class HTTPException(Exception):
    def __init__(self, status_code=500, detail=None):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class Router:
    def _route(self, *_args, **_kwargs):
        return lambda function: function

    get = put = post = patch = delete = websocket = _route

    def include_router(self, *_args, **_kwargs):
        pass


class BaseModel:
    def __init__(self, **values):
        for name in getattr(type(self), "__annotations__", {}):
            setattr(self, name, values.get(name, getattr(type(self), name, None)))

    def model_dump(self, exclude_none=False):
        fields = {name: getattr(self, name) for name in getattr(type(self), "__annotations__", {})}
        return {k: v for k, v in fields.items() if v is not None or not exclude_none}


def _stubs(root: Path) -> dict:
    """What the routes import from FastAPI, pydantic and Hermes, and no aiohttp (no browser view)."""
    fastapi = types.ModuleType("fastapi")
    fastapi.APIRouter = Router
    fastapi.HTTPException = HTTPException
    fastapi.WebSocket = object
    fastapi.WebSocketDisconnect = type("WebSocketDisconnect", (Exception,), {})
    pydantic = types.ModuleType("pydantic")
    pydantic.BaseModel = BaseModel
    constants = types.ModuleType("hermes_constants")
    constants.get_default_hermes_root = lambda: root
    constants.get_hermes_home = lambda: root
    return {"fastapi": fastapi, "pydantic": pydantic, "hermes_constants": constants, "aiohttp": None}


def _import(name: str, path: Path, package: Path | None = None):
    """As `hermes_cli.plugin_isolation.import_user_code` (the route) or the plugin loader (the hooks)."""
    spec = importlib.util.spec_from_file_location(
        name, path, submodule_search_locations=[str(package)] if package else None
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def _remount(dashboard: Path):
    """As Hermes's remount: forget the route's module and its `<name>_*` siblings from its folder, then
    import the route file again."""
    for name, module in list(sys.modules.items()):
        if name == ROUTE or (name.startswith(ROUTE + "_") and str(getattr(module, "__file__", "")).startswith(str(dashboard))):
            sys.modules.pop(name, None)
    return _import(ROUTE, dashboard / "plugin_api.py")


class LiveReloadTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        self.plugin = self.home / "plugins" / "usual-bot"
        # Everything loaded here goes when the test ends, the process's marker too.
        patcher = mock.patch.dict(sys.modules, _stubs(self.home))
        patcher.start()
        self.addCleanup(patcher.stop)
        sys.modules.pop("usual_bot_process", None)
        # "No browser view": there's no aiohttp here, as intended.
        quiet = logging.NullHandler()
        logging.getLogger(ROUTE).addHandler(quiet)
        self.addCleanup(logging.getLogger(ROUTE).removeHandler, quiet)
        for name in [n for n in sys.modules if n.startswith("usual_bot_plugin")]:
            sys.modules.pop(name)

    def _install(self, older: bool):
        """This plugin's files, or an older version's: no `push.present`, and a route that didn't call it."""
        shutil.copytree(
            ROOT, self.plugin, dirs_exist_ok=True, ignore=shutil.ignore_patterns("tests", "__pycache__", "dist")
        )
        if not older:
            return
        push = self.plugin / "push.py"
        push.write_text(push.read_text().replace("def present(", "def _not_yet_present("))
        api = self.plugin / "dashboard" / "plugin_api.py"
        call = "plugin.push.present(new.device, new.chat, new.active, tuple(new.shows[:20]))"
        self.assertIn(call, api.read_text())
        api.write_text(api.read_text().replace(call, "store.set_open(new.device, new.chat)"))
        init = self.plugin / "__init__.py"
        init.write_text(init.read_text().replace('VERSION = "', 'VERSION = "0.0.1-older-'))

    def _update_under_a_running_hermes(self, before_markers: bool):
        self._install(older=True)
        _import(HOOKS, self.plugin / "__init__.py", self.plugin)
        old = _import(ROUTE, self.plugin / "dashboard" / "plugin_api.py")
        self.assertEqual(old.presence(old.Presence(device="mac", chat="forge", active=True)), {"ok": True})
        if before_markers:
            # The older plugin was from before 0.22.0, which left no marker behind.
            sys.modules.pop("usual_bot_process", None)
        self._install(older=False)
        return _remount(self.plugin / "dashboard")

    def test_a_remounted_route_reports_presence_with_the_new_code(self):
        new = self._update_under_a_running_hermes(before_markers=False)
        self.assertEqual(new.presence(new.Presence(device="mac", chat="forge", active=True)), {"ok": True})
        presence = json.loads((self.home / "usual-push" / "presence.json").read_text())
        self.assertEqual(presence["mac"]["chat"], "forge")
        self.assertTrue(presence["mac"]["active"])

    def test_it_says_a_restart_is_owed_until_hermes_restarts(self):
        for before_markers in (False, True):
            with self.subTest(before_markers=before_markers):
                new = self._update_under_a_running_hermes(before_markers)
                settings = new.read_settings()
                self.assertTrue(settings["restart_owed"])
                process = settings["process"]
                # A restart: a new process, with nothing loaded before.
                for name in [n for n in sys.modules if n.startswith((ROUTE, HOOKS, "usual_bot_"))]:
                    sys.modules.pop(name)
                restarted = _import(ROUTE, self.plugin / "dashboard" / "plugin_api.py").read_settings()
                self.assertFalse(restarted["restart_owed"])
                self.assertNotEqual(restarted["process"], process)

    def test_a_route_meeting_older_code_answers_409_and_logs_once(self):
        self._install(older=False)
        route = _import(ROUTE, self.plugin / "dashboard" / "plugin_api.py")
        del route.plugin.push.present
        # The file changed after the route loaded it: an update this process hasn't run.
        later = route._loaded_at + 60
        os.utime(self.plugin / "push.py", (later, later))
        with self.assertLogs(route.log, "WARNING") as logged:
            for _ in range(3):
                with self.assertRaises(HTTPException) as refused:
                    route.presence(route.Presence(device="mac", chat=None, active=False))
                self.assertEqual(refused.exception.status_code, 409)
                self.assertEqual(refused.exception.detail, "Restart Hermes to finish the update.")
        self.assertEqual(len(logged.records), 1)

    def test_a_missing_attribute_with_the_file_unchanged_is_a_bug_not_a_restart(self):
        self._install(older=False)
        route = _import(ROUTE, self.plugin / "dashboard" / "plugin_api.py")
        del route.plugin.push.present
        with self.assertLogs(route.log, "ERROR") as logged:
            for _ in range(3):
                with self.assertRaises(HTTPException) as failed:
                    route.presence(route.Presence(device="mac", chat=None, active=False))
                self.assertEqual(failed.exception.status_code, 500)
                self.assertNotIn("Restart", failed.exception.detail)
        # In full once, the traceback in the log; then one line each.
        self.assertEqual([r.exc_info is not None for r in logged.records], [True, False, False])


try:
    import fastapi
    from fastapi.testclient import TestClient
except ImportError:  # The macOS check's Python; CI's plugin job installs both (`requirements.txt`).
    fastapi = None


@unittest.skipIf(fastapi is None, "needs FastAPI and httpx (tests/requirements.txt)")
class WrappedRouteTests(unittest.TestCase):
    """`_whole` wraps every route: FastAPI must still see each one's path parameters and body."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        home = Path(folder.name)
        constants = _stubs(home)["hermes_constants"]
        patcher = mock.patch.dict(sys.modules, {"hermes_constants": constants, "aiohttp": None})
        patcher.start()
        self.addCleanup(patcher.stop)
        sys.modules.pop("usual_bot_process", None)
        quiet = logging.NullHandler()
        logging.getLogger(ROUTE).addHandler(quiet)
        self.addCleanup(logging.getLogger(ROUTE).removeHandler, quiet)
        plugin = home / "plugins" / "usual-bot"
        shutil.copytree(ROOT, plugin, ignore=shutil.ignore_patterns("tests", "__pycache__", "dist"))
        route = _import(ROUTE, plugin / "dashboard" / "plugin_api.py")
        app = fastapi.FastAPI()
        app.include_router(route.router, prefix="/api/plugins/usual-bot")
        self.client = TestClient(app)
        self.home = home

    def test_path_parameters_and_bodies_reach_a_wrapped_route(self):
        device = {"relay": "https://relay.example.com", "send_key": "k", "seal_key": "B" * 43 + "="}
        put = self.client.put("/api/plugins/usual-bot/devices/mac", json=device)
        self.assertEqual(put.status_code, 200, put.text)
        presence = self.client.put(
            "/api/plugins/usual-bot/presence", json={"device": "mac", "chat": "forge", "active": True}
        )
        self.assertEqual(presence.status_code, 200, presence.text)
        settings = self.client.get("/api/plugins/usual-bot/settings").json()
        self.assertEqual([d["id"] for d in settings["devices"]], ["mac"])
        self.assertEqual(json.loads((self.home / "usual-push" / "presence.json").read_text())["mac"]["chat"], "forge")
        # A body that isn't one is still FastAPI's 422, from the route's own signature.
        self.assertEqual(self.client.put("/api/plugins/usual-bot/presence", json={}).status_code, 422)


if __name__ == "__main__":
    unittest.main()
