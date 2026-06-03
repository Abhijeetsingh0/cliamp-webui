"""Centralised, overridable configuration for the cliamp Web UI.

Every value can be overridden in three ways (highest priority first):

    1. CLI flag      (see ``cli.py``)
    2. Environment   (``CLIAMP_*`` variables)
    3. Built-in default

Keeping all configuration in one dataclass makes the server easy to embed,
test, or extend without hunting for magic constants scattered across modules.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import List

# --- Paths -------------------------------------------------------------------
CONFIG_DIR = os.path.expanduser(os.environ.get("CLIAMP_CONFIG_DIR", "~/.config/cliamp"))


def _config_path(name: str) -> str:
    return os.path.join(CONFIG_DIR, name)


# --- Defaults ----------------------------------------------------------------
DEFAULT_HOST = os.environ.get("CLIAMP_HOST", "127.0.0.1")
DEFAULT_PORT = int(os.environ.get("CLIAMP_PORT", "8765"))
DEFAULT_SOCKET = os.environ.get("CLIAMP_SOCKET", _config_path("cliamp.sock"))
DEFAULT_SPOTIFY_CREDS = os.environ.get("CLIAMP_SPOTIFY_CREDS", _config_path("spotify_credentials.json"))
DEFAULT_CONFIG_TOML = os.environ.get("CLIAMP_CONFIG_TOML", _config_path("config.toml"))
DEFAULT_CLIENT_ID = os.environ.get("CLIAMP_CLIENT_ID", "f16c0dd5a50045468535513ac39fe7f6")

# Audio file extensions recognised by the local search.
AUDIO_EXTS = {".mp3", ".flac", ".ogg", ".wav", ".m4a", ".aac", ".opus", ".wma"}


def _default_music_roots() -> List[str]:
    env = os.environ.get("CLIAMP_MUSIC_ROOTS")
    if env:
        return [os.path.expanduser(p) for p in env.split(os.pathsep) if p.strip()]
    return [
        os.path.expanduser("~/Music"),
        os.path.expanduser("~/music"),
        "/mnt/music",
    ]


@dataclass
class Config:
    """Runtime configuration shared by every component of the server."""

    host: str = DEFAULT_HOST
    port: int = DEFAULT_PORT
    socket_path: str = DEFAULT_SOCKET
    spotify_creds_path: str = DEFAULT_SPOTIFY_CREDS
    config_toml_path: str = DEFAULT_CONFIG_TOML
    client_id: str = DEFAULT_CLIENT_ID

    ipc_timeout: float = 5.0
    bands_timeout: float = 1.0
    http_timeout: float = 8.0

    music_roots: List[str] = field(default_factory=_default_music_roots)
    audio_exts: set = field(default_factory=lambda: set(AUDIO_EXTS))

    max_search_results: int = 40
    spotify_search_limit: int = 20
