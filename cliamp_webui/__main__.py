"""Allow running the package directly: ``python -m cliamp_webui``."""
import sys

from .cli import main

if __name__ == "__main__":
    sys.exit(main())
