"""Command-line entry point for the cliamp Web UI."""
from __future__ import annotations

import argparse
import os
from typing import List, Optional

from .config import (
    DEFAULT_CLIENT_ID,
    DEFAULT_CONFIG_TOML,
    DEFAULT_HOST,
    DEFAULT_PORT,
    DEFAULT_SOCKET,
    DEFAULT_SPOTIFY_CREDS,
    Config,
)
from .server import run


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="cliamp-webui",
        description="cliamp Web UI — a clean, threaded web front-end for the cliamp player.",
    )
    p.add_argument("--host", default=DEFAULT_HOST, help=f"bind address (default: {DEFAULT_HOST})")
    p.add_argument("--port", type=int, default=DEFAULT_PORT, help=f"bind port (default: {DEFAULT_PORT})")
    p.add_argument("--socket", default=DEFAULT_SOCKET, help="path to the cliamp IPC socket")
    p.add_argument("--spotify-creds", default=DEFAULT_SPOTIFY_CREDS, help="path to Spotify credentials JSON")
    p.add_argument("--config-toml", default=DEFAULT_CONFIG_TOML, help="path to cliamp config.toml")
    p.add_argument("--client-id", default=DEFAULT_CLIENT_ID, help="Spotify client id override")
    p.add_argument(
        "--music-root",
        action="append",
        dest="music_roots",
        metavar="DIR",
        help="directory to search for local files (repeatable; overrides defaults)",
    )
    return p


def config_from_args(args: argparse.Namespace) -> Config:
    cfg = Config(
        host=args.host,
        port=args.port,
        socket_path=os.path.expanduser(args.socket),
        spotify_creds_path=os.path.expanduser(args.spotify_creds),
        config_toml_path=os.path.expanduser(args.config_toml),
        client_id=args.client_id,
    )
    if args.music_roots:
        cfg.music_roots = [os.path.expanduser(p) for p in args.music_roots]
    return cfg


def main(argv: Optional[List[str]] = None) -> int:
    args = build_parser().parse_args(argv)
    run(config_from_args(args))
    return 0
