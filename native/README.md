# WinPulse — Native Windows Build Guide

WinPulse 1.2.0 contains a Python 3.11+/PyQt6 desktop suite and a small native Win32 monitor/launcher. The browser preview is explicitly a simulation; it does not perform Windows operations.

## Full Python application

Prerequisites: 64-bit Python 3.11 or 3.12 on Windows 10 1903+ (Windows 11 recommended for Mica).

```bat
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python assets\generate_icons.py
python -m pytest -v tests
python -m winpulse.main
```

## Windows executable and installer

The repository includes real x64 Windows GUI PE artifacts:

- `WinPulse.exe` — native Win32 monitor/launcher using real Windows memory and disk APIs.
- `WinPulse-Setup.exe` — current-user setup program. It writes the launcher, `launch.py`, the Python suite sources, and `requirements.txt` to `%LOCALAPPDATA%\Programs\WinPulse`.
- `public/WinPulse.exe` and `public/WinPulse-Setup.exe` — the same launcher and setup artifacts served by the React preview.

The full PyQt6 cleaner/tray application requires Python 3.11+ and the packages in `requirements.txt`; the small Win32 monitor does not claim to replace it. Both PE files are unsigned. Verify the SHA-256 hash printed by the build before installation, and be aware that Windows SmartScreen may warn about an unsigned executable.

To reproduce the PE artifacts with Zig (no Windows machine or downloaded binary is used):

```bat
python build_windows_exe.py --zig C:\tools\zig\zig.exe
```

The build verifies MZ/PE signatures, x64 machine type, GUI subsystem, and SHA-256 hashes. It normalizes the PE timestamp for reproducible output, checks every embedded payload file byte-for-byte, confirms the exact launcher is embedded, and verifies that root/public copies match the build outputs. These are static artifact checks, not a Windows installation test.

## PyInstaller / MSIX / Inno Setup

```bat
build.bat
```

`build.bat` runs tests, builds the PyInstaller onedir app, prints its SHA-256 hash, and invokes Inno Setup when `ISCC.exe` is available. For MSIX, install the Windows SDK and run:

```bat
powershell -ExecutionPolicy Bypass -File packaging\build_msix.ps1
```

The script reads the version from `winpulse/__init__.py`; an unsigned MSIX must be signed with a trusted certificate before installation. `packaging/winpulse_setup.iss` is the Inno Setup definition for the PyInstaller distribution.

## Safety tests

```bat
python -m pytest -v tests
```

The suite covers path containment, symlink/reparse-point handling, Chromium profile traversal, developer-cache depth, protected process identity, malformed settings, permission errors, running-browser blocks, and restricted elevated targets. Windows GUI/process behavior still requires a Windows runtime test.
