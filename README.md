# cliamp Web UI

A clean, dependency-free web front-end for the [cliamp](https://en.wikipedia.org/wiki/Winamp) terminal player.
It talks to a running cliamp instance over its Unix-socket JSON IPC and exposes
transport controls, search (Spotify + local files), a queue manager, radio &
remote sources, a 10-band EQ, device selection, themes, and 28 canvas
visualizers — all from the browser.

This is a refactor of the original single-file `server.py`: the backend is now a
small, well-separated Python package and the frontend lives in editable static
files. **Standard library only — nothing to `pip install`.**

## Quick start

```bash
# from inside the extracted folder
./run.py
# or
python -m cliamp_webui
```

Then open <http://127.0.0.1:8765>.

Make sure cliamp is running so its IPC socket exists (default
`~/.config/cliamp/cliamp.sock`).

## Command-line options

```
--host HOST            bind address           (default 127.0.0.1)
--port PORT            bind port              (default 8765)
--socket PATH          cliamp IPC socket      (default ~/.config/cliamp/cliamp.sock)
--spotify-creds PATH   Spotify credentials    (default ~/.config/cliamp/spotify_credentials.json)
--config-toml PATH     cliamp config.toml     (default ~/.config/cliamp/config.toml)
--client-id ID         Spotify client id override
--music-root DIR       local music dir (repeatable; overrides defaults)
```

Every option can also be set via environment variables:
`CLIAMP_HOST`, `CLIAMP_PORT`, `CLIAMP_SOCKET`, `CLIAMP_SPOTIFY_CREDS`,
`CLIAMP_CONFIG_TOML`, `CLIAMP_CLIENT_ID`, `CLIAMP_MUSIC_ROOTS` (`:`-separated),
`CLIAMP_CONFIG_DIR`.

Examples:

```bash
# expose on the LAN, custom port, two music folders
./run.py --host 0.0.0.0 --port 8080 \
         --music-root ~/Media/Music --music-root /mnt/nas/flac

# point at a non-standard cliamp socket
./run.py --socket /run/user/1000/cliamp.sock
```

## Project layout

```
cliamp-webui/
├── run.py                      # zero-install launcher
├── pyproject.toml              # optional `pip install .`
├── README.md
└── cliamp_webui/
    ├── __init__.py             # public API: Config, create_server, run
    ├── __main__.py             # `python -m cliamp_webui`
    ├── cli.py                  # argument parsing
    ├── config.py               # all configuration (CLI > env > defaults)
    ├── ipc.py                  # cliamp Unix-socket JSON client
    ├── spotify.py              # token refresh + search (thread-safe)
    ├── library.py              # local file search
    ├── queue.py                # thread-safe in-memory queue
    ├── server.py               # threaded HTTP server + route tables
    └── static/
        ├── index.html
        ├── css/app.css
        └── js/
            ├── app.js          # UI logic & wiring
            └── visualizer.js   # all 28 visualizer modes
```

## What changed vs. the original

**Bug fixes**

- Invalid CSS (`var(--accent)44`, `var(--accent)22`) replaced with real
  translucent variables (`--accent-soft`, `--accent-faint`) so borders/tints
  actually render.
- Server is now **threaded** (`ThreadingHTTPServer`); the original single-thread
  server stalled under the high-frequency bands polling.
- All shared state (queue, Spotify token) is now **lock-protected** — safe under
  concurrency.
- POST handlers validate numeric/int input and return clean `400`s instead of
  crashing with `500` on bad payloads.
- The UI queue now only mirrors an item if cliamp actually accepted it.
- Spotify token rotation is written **atomically** (temp file + `os.replace`).
- `do_DELETE` trailing-slash handling made consistent with the other verbs.

**Cleanups / extensibility**

- One monolithic file split into focused modules + editable static assets.
- Everything is configurable via CLI flags **and** environment variables.
- Transport commands and POST routes live in small tables — adding an endpoint
  is a one-line change.
- Visualizer modes live in `visualizer.js`; the dropdown is generated from the
  `Visualizer.MODES` list, so adding a mode means editing one array + one
  `case`.
- No inline `onclick` handlers — all wiring is done via `addEventListener`
  (cleaner and CSP-friendly).
- Static files are served from disk with path-traversal protection.

## Embedding

```python
from cliamp_webui import Config, run

run(Config(port=9000, music_roots=["/srv/music"]))
```

## License

MIT
