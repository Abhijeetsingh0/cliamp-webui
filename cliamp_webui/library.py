"""Local music library search.

Walks the configured music roots and returns tracks whose filename or
containing folder matches the query. Stops early once ``max_results`` is hit
to keep large libraries responsive.
"""
from __future__ import annotations

import os
from typing import Any, Dict

from .config import Config


def search_local_files(config: Config, query: str, max_results: int | None = None) -> Dict[str, Any]:
    """Case-insensitive substring search across the configured music roots."""
    limit = max_results or config.max_search_results
    needle = query.lower()
    results = []

    for root in config.music_roots:
        if not os.path.isdir(root):
            continue
        for dirpath, _dirs, files in os.walk(root):
            for fname in files:
                if os.path.splitext(fname)[1].lower() not in config.audio_exts:
                    continue
                if needle in fname.lower() or needle in dirpath.lower():
                    results.append({
                        "uri": os.path.join(dirpath, fname),
                        "title": os.path.splitext(fname)[0],
                        "artist": os.path.basename(dirpath),
                        "album": "",
                        "duration_ms": 0,
                        "image": "",
                    })
                    if len(results) >= limit:
                        return {"ok": True, "tracks": results}
    return {"ok": True, "tracks": results}
