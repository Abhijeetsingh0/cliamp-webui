"""Spotify integration: token refresh + track search.

Reuses the refresh token that ``cliamp setup`` stores on disk, so no extra
authentication step is needed. Token state is cached in-process and protected
by a lock because the server runs request handlers in multiple threads.
"""
from __future__ import annotations

import json
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, Tuple

from .config import Config


class SpotifyClient:
    """Caches an access token and performs authenticated Spotify requests."""

    TOKEN_URL = "https://accounts.spotify.com/api/token"
    SEARCH_URL = "https://api.spotify.com/v1/search"

    def __init__(self, config: Config):
        self.cfg = config
        self._token = ""
        self._token_expiry = 0.0
        self._lock = threading.Lock()

    # -- credentials ----------------------------------------------------------
    def _load_refresh_token(self) -> Tuple[str, str]:
        """Read the refresh token + client id from cliamp's config files."""
        refresh_token = ""
        client_id = self.cfg.client_id
        try:
            with open(self.cfg.spotify_creds_path) as f:
                refresh_token = json.load(f).get("refresh_token", "")
        except (OSError, json.JSONDecodeError):
            return "", client_id

        # An explicit client_id in config.toml overrides the default.
        if os.path.exists(self.cfg.config_toml_path):
            try:
                with open(self.cfg.config_toml_path) as f:
                    for line in f:
                        if line.strip().startswith("client_id"):
                            parts = line.split("=", 1)
                            if len(parts) == 2:
                                client_id = parts[1].strip().strip('"').strip("'")
                                break
            except OSError:
                pass
        return refresh_token, client_id

    def _persist_rotated_token(self, new_refresh: str) -> None:
        """Spotify may rotate the refresh token; persist it atomically."""
        try:
            with open(self.cfg.spotify_creds_path) as f:
                creds = json.load(f)
        except (OSError, json.JSONDecodeError):
            creds = {}
        creds["refresh_token"] = new_refresh
        tmp = self.cfg.spotify_creds_path + ".tmp"
        try:
            with open(tmp, "w") as f:
                json.dump(creds, f)
            os.replace(tmp, self.cfg.spotify_creds_path)
        except OSError:
            pass

    # -- token ----------------------------------------------------------------
    def get_token(self) -> str:
        """Return a valid access token, refreshing it if needed. ``""`` on failure."""
        with self._lock:
            if self._token and time.time() < self._token_expiry - 60:
                return self._token

            refresh_token, client_id = self._load_refresh_token()
            if not refresh_token:
                return ""

            data = urllib.parse.urlencode({
                "grant_type": "refresh_token",
                "refresh_token": refresh_token,
                "client_id": client_id,
            }).encode()
            req = urllib.request.Request(
                self.TOKEN_URL,
                data=data,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=self.cfg.http_timeout) as resp:
                    body = json.loads(resp.read())
            except (urllib.error.URLError, json.JSONDecodeError, OSError):
                return ""

            self._token = body.get("access_token", "")
            self._token_expiry = time.time() + body.get("expires_in", 3600)
            if body.get("refresh_token"):
                self._persist_rotated_token(body["refresh_token"])
            return self._token

    # -- search ---------------------------------------------------------------
    def search(self, query: str, limit: int = 20) -> Dict[str, Any]:
        """Search Spotify tracks and return a normalised track list."""
        token = self.get_token()
        if not token:
            return {"ok": False, "error": "Spotify not authenticated — run: cliamp setup"}

        params = urllib.parse.urlencode({
            "q": query,
            "type": "track",
            "limit": max(1, min(limit, 50)),
        })
        req = urllib.request.Request(
            f"{self.SEARCH_URL}?{params}",
            headers={"Authorization": f"Bearer {token}"},
        )
        try:
            with urllib.request.urlopen(req, timeout=self.cfg.http_timeout) as resp:
                body = json.loads(resp.read())
        except urllib.error.HTTPError as exc:
            return {"ok": False, "error": f"Spotify API {exc.code}: {exc.reason}"}
        except (urllib.error.URLError, json.JSONDecodeError, OSError) as exc:
            return {"ok": False, "error": f"Spotify request failed: {exc}"}

        tracks = []
        for item in body.get("tracks", {}).get("items", []):
            if not item:
                continue
            album = item.get("album", {})
            tracks.append({
                "uri": item.get("uri", ""),
                "title": item.get("name", ""),
                "artist": ", ".join(a.get("name", "") for a in item.get("artists", [])),
                "album": album.get("name", ""),
                "duration_ms": item.get("duration_ms", 0),
                "image": (album.get("images") or [{}])[0].get("url", ""),
            })
        return {"ok": True, "tracks": tracks}
