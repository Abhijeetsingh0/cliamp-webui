"""Thin, robust client for cliamp's Unix-socket JSON IPC protocol.

The cliamp player exposes a newline-delimited JSON request/response protocol
over a Unix domain socket. This module wraps a single request/response cycle
and turns every failure mode into a uniform ``{"ok": False, "error": ...}``
dict so the HTTP layer never has to special-case exceptions.
"""
from __future__ import annotations

import json
import socket
from typing import Any, Dict


def send(sock_path: str, request: Dict[str, Any], timeout: float = 5.0) -> Dict[str, Any]:
    """Send a single JSON request to cliamp and return its JSON response.

    Returns a dict with ``ok=False`` and an ``error`` message on any failure,
    rather than raising, so callers can forward the result straight to the UI.
    """
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
            s.settimeout(timeout)
            s.connect(sock_path)
            s.sendall((json.dumps(request) + "\n").encode())
            buf = b""
            while b"\n" not in buf:
                chunk = s.recv(4096)
                if not chunk:
                    break
                buf += chunk
            if not buf:
                return {"ok": False, "error": "cliamp returned an empty response"}
            return json.loads(buf.split(b"\n", 1)[0])
    except FileNotFoundError:
        return {"ok": False, "error": f"cliamp not running (socket missing: {sock_path})"}
    except ConnectionRefusedError:
        return {"ok": False, "error": "cliamp not running (connection refused)"}
    except socket.timeout:
        return {"ok": False, "error": f"cliamp timed out after {timeout:g}s"}
    except json.JSONDecodeError:
        return {"ok": False, "error": "cliamp returned malformed JSON"}
    except OSError as exc:
        return {"ok": False, "error": f"socket error: {exc}"}
