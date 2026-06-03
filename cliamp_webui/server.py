"""HTTP server and request handler for the cliamp Web UI.

Design goals:
  * Thread-safe (ThreadingHTTPServer + thread-safe queue/token state).
  * Generic & extensible: transport commands and POST routes are declared in
    small tables, so adding an endpoint is a one-line change.
  * Defensive: malformed input yields a clean 400, never a 500 traceback.
  * Static assets are served from disk so the frontend can be edited freely.
"""
from __future__ import annotations

import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable, Dict, Optional
from urllib.parse import parse_qs, urlparse

from . import ipc
from .config import Config
from .library import search_local_files
from .queue import Queue
from .spotify import SpotifyClient

STATIC_DIR = os.path.join(os.path.dirname(__file__), "static")

_CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
}

# Transport commands that take no arguments: URL path -> cliamp IPC command.
SIMPLE_COMMANDS = {
    "/api/play": "play",
    "/api/pause": "pause",
    "/api/toggle": "toggle",
    "/api/next": "next",
    "/api/prev": "prev",
    "/api/stop": "stop",
}


def _to_float(value: Any, default: float = 0.0) -> Optional[float]:
    """Best-effort float parse; returns None when the value is unusable."""
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def make_handler(config: Config, queue: Queue, spotify: SpotifyClient):
    """Build a request-handler class bound to the given dependencies.

    Using a factory keeps the handler free of module-level globals and makes
    the server trivially embeddable / testable.
    """

    class CliampHandler(BaseHTTPRequestHandler):
        server_version = "cliamp-webui/2.0"

        # -- low-level helpers ------------------------------------------------
        def log_message(self, fmt, *args):  # noqa: N802 (stdlib name)
            sys.stderr.write(f"[{self.address_string()}] {fmt % args}\n")

        def _safe_write(self, body: bytes) -> None:
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def _send(self, code: int, body: bytes, content_type: str, extra=None) -> None:
            try:
                self.send_response(code)
                self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Access-Control-Allow-Origin", "*")
                for k, v in (extra or {}).items():
                    self.send_header(k, v)
                self.end_headers()
            except (BrokenPipeError, ConnectionResetError):
                return
            if self.command != "HEAD":
                self._safe_write(body)

        def _json(self, data: Dict[str, Any], code: int = 200) -> None:
            self._send(code, json.dumps(data).encode(), "application/json")

        def _read_json_body(self) -> Dict[str, Any]:
            try:
                length = int(self.headers.get("Content-Length", 0))
            except (TypeError, ValueError):
                length = 0
            raw = self.rfile.read(length) if length > 0 else b""
            if not raw:
                return {}
            try:
                parsed = json.loads(raw)
                return parsed if isinstance(parsed, dict) else {}
            except json.JSONDecodeError:
                return {}

        def _ipc(self, request: Dict[str, Any], timeout: Optional[float] = None) -> Dict[str, Any]:
            return ipc.send(config.socket_path, request, timeout or config.ipc_timeout)

        # -- static files -----------------------------------------------------
        def _serve_static(self, rel_path: str) -> bool:
            """Serve a file from the static dir; returns False if not found.

            Guards against path traversal by resolving and confirming the file
            stays inside STATIC_DIR.
            """
            rel_path = rel_path.lstrip("/") or "index.html"
            target = os.path.realpath(os.path.join(STATIC_DIR, rel_path))
            if not target.startswith(os.path.realpath(STATIC_DIR) + os.sep):
                return False
            if not os.path.isfile(target):
                return False
            ext = os.path.splitext(target)[1].lower()
            ctype = _CONTENT_TYPES.get(ext, "application/octet-stream")
            try:
                with open(target, "rb") as f:
                    body = f.read()
            except OSError:
                return False
            self._send(200, body, ctype)
            return True

        # -- verbs ------------------------------------------------------------
        def do_OPTIONS(self):  # noqa: N802
            try:
                self.send_response(204)
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                self.end_headers()
            except (BrokenPipeError, ConnectionResetError):
                pass

        def do_HEAD(self):  # noqa: N802
            self.do_GET()

        def do_GET(self):  # noqa: N802
            parsed = urlparse(self.path)
            path = parsed.path.rstrip("/") or "/"
            qs = parse_qs(parsed.query)

            if path == "/":
                if not self._serve_static("index.html"):
                    self._json({"ok": False, "error": "UI assets missing"}, 500)
                return
            if path == "/api/status":
                self._json(self._ipc({"cmd": "status"}))
                return
            if path == "/api/bands":
                self._json(self._ipc({"cmd": "bands"}, timeout=config.bands_timeout))
                return
            if path == "/api/queue":
                self._json({"ok": True, "items": queue.items()})
                return
            if path == "/api/search":
                self._handle_search(qs)
                return
            # Fall back to static asset (css/js/etc.)
            if self._serve_static(parsed.path):
                return
            self._json({"ok": False, "error": "Not found"}, 404)

        def do_DELETE(self):  # noqa: N802
            path = urlparse(self.path).path.rstrip("/")
            if path.startswith("/api/queue/"):
                raw_id = path.rsplit("/", 1)[-1]
                try:
                    queue.remove(int(raw_id))
                except ValueError:
                    self._json({"ok": False, "error": "invalid id"}, 400)
                    return
                self._json({"ok": True, "items": queue.items()})
                return
            self._json({"ok": False, "error": "Not found"}, 404)

        def do_POST(self):  # noqa: N802
            path = urlparse(self.path).path.rstrip("/")
            payload = self._read_json_body()

            if path in SIMPLE_COMMANDS:
                self._json(self._ipc({"cmd": SIMPLE_COMMANDS[path]}))
                return

            handler = self._post_routes().get(path)
            if handler is not None:
                handler(payload)
                return
            self._json({"ok": False, "error": "Unknown endpoint"}, 404)

        # -- search -----------------------------------------------------------
        def _handle_search(self, qs: Dict[str, list]) -> None:
            query = (qs.get("q", [""])[0] or "").strip()
            source = (qs.get("source", ["spotify"])[0] or "spotify").strip()
            if not query:
                self._json({"ok": False, "error": "q param required"}, 400)
                return
            if source == "local":
                self._json(search_local_files(config, query))
            else:
                self._json(spotify.search(query, config.spotify_search_limit))

        # -- POST route table -------------------------------------------------
        def _numeric_ipc(self, cmd: str, payload: Dict[str, Any], key: str = "value",
                         default: float = 0.0) -> None:
            value = _to_float(payload.get("value", default), default)
            if value is None:
                self._json({"ok": False, "error": f"{cmd}: numeric value required"}, 400)
                return
            self._json(self._ipc({"cmd": cmd, key: value}))

        def _post_routes(self) -> Dict[str, Callable[[Dict[str, Any]], None]]:
            def volume(p):
                self._numeric_ipc("volume", p)

            def seek(p):
                self._numeric_ipc("seek", p)

            def speed(p):
                value = _to_float(p.get("value", 1.0), 1.0)
                if value is None:
                    self._json({"ok": False, "error": "speed: numeric value required"}, 400)
                    return
                self._json(self._ipc({"cmd": "speed", "value": value}))

            def shuffle(p):
                self._json(self._ipc({"cmd": "shuffle", "name": p.get("mode", "toggle")}))

            def repeat(p):
                self._json(self._ipc({"cmd": "repeat", "name": p.get("mode", "cycle")}))

            def mono(_p):
                self._json(self._ipc({"cmd": "mono", "name": "toggle"}))

            def vis(p):
                self._json(self._ipc({"cmd": "vis", "name": p.get("name", "next")}))

            def theme(p):
                self._json(self._ipc({"cmd": "theme", "name": p.get("name", "")}))

            def load(p):
                playlist = (p.get("playlist", "") or "").strip()
                if not playlist:
                    self._json({"ok": False, "error": "playlist name required"}, 400)
                    return
                self._json(self._ipc({"cmd": "load", "playlist": playlist}))

            def eq(p):
                req: Dict[str, Any] = {"cmd": "eq"}
                if "band" in p:
                    try:
                        req["band"] = int(p["band"])
                    except (TypeError, ValueError):
                        self._json({"ok": False, "error": "eq: band must be an integer"}, 400)
                        return
                    db = _to_float(p.get("db", 0), 0.0)
                    if db is None:
                        self._json({"ok": False, "error": "eq: db must be numeric"}, 400)
                        return
                    req["value"] = db
                else:
                    req["name"] = p.get("preset", "Flat")
                self._json(self._ipc(req))

            def device(p):
                self._json(self._ipc({"cmd": "device", "name": p.get("name", "list")}))

            def queue_add(p):
                target = (p.get("path", "") or "").strip()
                if not target:
                    self._json({"ok": False, "error": "path required"}, 400)
                    return
                label = (p.get("label", "") or "").strip() or target.split("/")[-1]
                source = p.get("source", "local")
                resp = self._ipc({"cmd": "queue", "path": target})
                # Only mirror into the UI queue if cliamp accepted it.
                if resp.get("ok", True):
                    queue.add(label, target, source)
                self._json({**resp, "items": queue.items()})

            def queue_clear(_p):
                queue.clear()
                self._json({"ok": True, "items": []})

            return {
                "/api/volume": volume,
                "/api/seek": seek,
                "/api/speed": speed,
                "/api/shuffle": shuffle,
                "/api/repeat": repeat,
                "/api/mono": mono,
                "/api/vis": vis,
                "/api/theme": theme,
                "/api/load": load,
                "/api/eq": eq,
                "/api/device": device,
                "/api/queue": queue_add,
                "/api/queue/clear": queue_clear,
            }

    return CliampHandler


def create_server(config: Config) -> ThreadingHTTPServer:
    """Wire up dependencies and return a ready-to-serve HTTP server."""
    queue = Queue()
    spotify = SpotifyClient(config)
    handler_cls = make_handler(config, queue, spotify)
    httpd = ThreadingHTTPServer((config.host, config.port), handler_cls)
    httpd.daemon_threads = True
    return httpd


def run(config: Config) -> None:
    """Start the server and block until interrupted."""
    httpd = create_server(config)
    print(f"cliamp Web UI  ->  http://{config.host}:{config.port}")
    print(f"IPC socket     ->  {config.socket_path}")
    print("Ctrl+C to stop.")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        httpd.server_close()
