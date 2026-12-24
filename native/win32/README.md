# Win32 launcher and setup executable

`build_windows_exe.py` cross-compiles two real x64 Windows PE files with Zig:

- `WinPulse.exe`: a native Win32 monitor/launcher. It displays real Windows memory and disk metrics and starts the installed Python suite.
- `WinPulse-Setup.exe`: a current-user installer that writes the launcher, `launch.py`, the Python/PyQt6 suite sources, and `requirements.txt` to `%LOCALAPPDATA%\Programs\WinPulse`.

The setup file is intentionally honest about its dependency: the full cleaner and tray UI require Python 3.11+ and the packages in `requirements.txt`. The small Win32 monitor does not emulate those Python features. The executables are unsigned; verify the SHA-256 values in the build output before installing.

To rebuild on any machine with Zig installed:

```bat
python native\build_windows_exe.py --zig C:\tools\zig\zig.exe
```

The script writes `WinPulse.exe` and `WinPulse-Setup.exe` at the repository root, copies both artifacts to `public/` for the React preview, and prints SHA-256 hashes. It verifies every embedded payload file and all published copies, and normalizes PE timestamps so repeated builds are byte-reproducible. It does not download or execute Windows binaries; Windows installation and GUI runtime testing are still required.
