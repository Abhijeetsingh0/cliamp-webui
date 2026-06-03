"""cliamp Web UI — a clean, extensible web front-end for the cliamp player.

Public API::

    from cliamp_webui import Config, create_server, run
"""
from .config import Config
from .server import create_server, run

__version__ = "2.0.0"
__all__ = ["Config", "create_server", "run", "__version__"]
