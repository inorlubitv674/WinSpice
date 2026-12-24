"""Installed launcher for the WinPulse Python/PyQt6 application."""
from pathlib import Path
import sys

# Python puts this script's directory on sys.path. Keep the installed package
# self-contained instead of relying on the caller's working directory.
sys.path.insert(0, str(Path(__file__).resolve().parent))

from winpulse.main import main

if __name__ == "__main__":
    raise SystemExit(main())
