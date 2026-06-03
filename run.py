#!/usr/bin/env python3
"""Convenience launcher so you can run the UI without installing anything.

    ./run.py --port 8080 --music-root ~/Media/Music

Equivalent to ``python -m cliamp_webui``.
"""
import sys

from cliamp_webui.cli import main

if __name__ == "__main__":
    sys.exit(main())
