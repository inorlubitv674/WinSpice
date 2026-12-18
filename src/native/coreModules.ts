import type { NativeFile } from './types';

export const CORE_PYTHON_FILES: NativeFile[] = [
  {
    path: 'winpulse/__init__.py',
    category: 'Core Python',
    description: 'Package metadata and minimum Windows version constants.',
    language: 'python',
    content: `"""WinPulse — Unified Windows System Monitor & PC Cleaner."""

__app_name__ = "WinPulse"
__version__ = "1.2.0"
__min_windows_build__ = 18362  # Windows 10 version 1903
`,
  },
  {
    path: 'winpulse/safety_filter.py',
    category: 'Core Python',
    description:
      'Pure-logic safety shields, multi-process RAM grouping, NTFS reparse-point guard, Chromium Local State discovery, dev cache scanner, and QTreeWidget scan preview model builder.',
    language: 'python',
    content: `from __future__ import annotations

import ctypes
import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

FILE_ATTRIBUTE_REPARSE_POINT = 0x0400

IMMUTABLE_SYSTEM_PROCESSES: frozenset[str] = frozenset({
    "winpulse.exe",
    "python.exe",
    "pythonw.exe",
    "applicationframehost.exe",
    "explorer.exe",
    "svchost.exe",
    "csrss.exe",
    "wininit.exe",
    "winlogon.exe",
    "lsass.exe",
    "services.exe",
    "smss.exe",
    "dwm.exe",
    "sihost.exe",
    "shellexperiencehost.exe",
    "searchhost.exe",
    "startmenuexperiencehost.exe",
    "taskmgr.exe",
    "system",
    "registry",
    "idle",
})

DEFAULT_USER_SAFEGUARDS: tuple[str, ...] = (
    "windowsterminal.exe",
    "cmd.exe",
    "powershell.exe",
    "pwsh.exe",
    "code.exe",
)

SAFE_BROWSER_CACHE_SUBDIRS: tuple[str, ...] = (
    os.path.join("Cache", "Cache_Data"),
    "Code Cache",
    "GPUCache",
)

CHROMIUM_BROWSERS: dict[str, tuple[str, ...]] = {
    "chrome": ("Google", "Chrome", "User Data"),
    "edge": ("Microsoft", "Edge", "User Data"),
    "brave": ("BraveSoftware", "Brave-Browser", "User Data"),
    "vivaldi": ("Vivaldi", "User Data"),
    "opera": ("Opera Software", "Opera Stable"),
}

DEV_CACHE_DIR_NAMES: frozenset[str] = frozenset({
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
})


@dataclass(frozen=True)
class RawWindowEntry:
    hwnd: int
    pid: int
    exe_name: str
    exe_path: str
    title: str
    ram_mb: float
    is_uwp: bool = False
    is_elevated: bool = False


@dataclass
class GroupedDesktopApp:
    app_key: str
    display_name: str
    exe_name: str
    exe_path: str
    pids: list[int] = field(default_factory=list)
    hwnds: list[int] = field(default_factory=list)
    titles: list[str] = field(default_factory=list)
    process_count: int = 0
    total_ram_mb: float = 0.0
    is_uwp: bool = False
    is_elevated: bool = False
    protection_tier: str = "closable"  # "system" | "whitelisted" | "closable"
    protection_reason: str = ""


@dataclass(frozen=True)
class ScanTreeChild:
    label: str
    detail: str
    status: str  # "ready" | "blocked" | "reparse_skipped"


@dataclass(frozen=True)
class ScanTreeNode:
    target_id: str
    title: str
    size_mb: float
    file_count: int
    status_note: str
    children: tuple[ScanTreeChild, ...]


def normalize_exe(exe_name: str) -> str:
    return os.path.basename(exe_name or "").strip().lower()


def is_protected_process(
    exe_name: str,
    pid: int,
    self_pid: int,
    user_whitelist: Iterable[str] = (),
) -> tuple[str, str]:
    """Return (protection_tier, reason) for a process."""
    norm = normalize_exe(exe_name)
    if pid == self_pid or norm == "winpulse.exe":
        return "system", "WinPulse self-protection"
    if norm == "applicationframehost.exe":
        return "system", "Shared UWP host container (protected)"
    if norm in IMMUTABLE_SYSTEM_PROCESSES:
        return "system", "Critical Windows system component"

    whitelist_set = {normalize_exe(item) for item in user_whitelist if item.strip()}
    if norm in whitelist_set:
        return "whitelisted", "User Safeguard Whitelist"

    return "closable", ""


def is_reparse_point(path: str | Path) -> bool:
    """Return True if path is a symlink or Windows NTFS reparse point / junction."""
    p = Path(path)
    if os.path.islink(p):
        return True
    if os.name == "nt":
        try:
            attrs = ctypes.windll.kernel32.GetFileAttributesW(str(p))
            if attrs != -1 and (attrs & FILE_ATTRIBUTE_REPARSE_POINT):
                return True
        except Exception:
            return False
    return False


def group_processes_by_app(
    entries: Iterable[RawWindowEntry],
    process_ram_by_exe: dict[str, tuple[list[int], float]],
    self_pid: int,
    user_whitelist: Iterable[str] = (),
) -> list[GroupedDesktopApp]:
    """Group multi-process apps (Chrome, VS Code, Discord, etc.) into one entry with summed RAM."""
    grouped: dict[str, GroupedDesktopApp] = {}

    for win in entries:
        norm_exe = normalize_exe(win.exe_name)
        if not norm_exe:
            continue

        tier, reason = is_protected_process(norm_exe, win.pid, self_pid, user_whitelist)
        if tier == "system":
            continue

        key = (win.exe_path or norm_exe).lower()
        if key not in grouped:
            all_pids, summed_ram = process_ram_by_exe.get(key, ([win.pid], win.ram_mb))
            display = win.title.split(" - ")[-1].strip() if " - " in win.title else os.path.splitext(win.exe_name)[0]
            friendly_map = {
                "chrome.exe": "Google Chrome",
                "msedge.exe": "Microsoft Edge",
                "code.exe": "Visual Studio Code",
                "discord.exe": "Discord",
                "ms-teams.exe": "Microsoft Teams",
                "spotify.exe": "Spotify",
            }
            display = friendly_map.get(norm_exe, display or win.exe_name)

            grouped[key] = GroupedDesktopApp(
                app_key=key,
                display_name=display,
                exe_name=win.exe_name,
                exe_path=win.exe_path,
                pids=list(dict.fromkeys(all_pids)),
                hwnds=[win.hwnd],
                titles=[win.title] if win.title else [],
                process_count=len(set(all_pids)),
                total_ram_mb=round(summed_ram, 1),
                is_uwp=win.is_uwp,
                is_elevated=win.is_elevated,
                protection_tier=tier,
                protection_reason=reason,
            )
        else:
            app = grouped[key]
            if win.hwnd not in app.hwnds:
                app.hwnds.append(win.hwnd)
            if win.title and win.title not in app.titles:
                app.titles.append(win.title)
            app.is_uwp = app.is_uwp or win.is_uwp
            app.is_elevated = app.is_elevated or win.is_elevated

    return sorted(grouped.values(), key=lambda a: a.total_ram_mb, reverse=True)


def discover_chromium_cache_paths(user_data_dir: str | Path) -> list[Path]:
    """Read Chromium Local State JSON to enumerate profile cache directories safely."""
    base = Path(user_data_dir)
    if not base.exists() or is_reparse_point(base):
        return []

    profile_names: list[str] = []
    local_state = base / "Local State"
    if local_state.is_file():
        try:
            data = json.loads(local_state.read_text(encoding="utf-8"))
            info_cache = data.get("profile", {}).get("info_cache", {})
            if isinstance(info_cache, dict):
                profile_names.extend(str(k) for k in info_cache.keys())
        except (OSError, json.JSONDecodeError):
            pass

    if not profile_names:
        for child in base.iterdir():
            if child.is_dir() and (child.name == "Default" or child.name.startswith("Profile ")):
                profile_names.append(child.name)

    cache_paths: list[Path] = []
    for prof in sorted(set(profile_names)):
        prof_dir = base / prof
        if not prof_dir.is_dir() or is_reparse_point(prof_dir):
            continue
        for sub in SAFE_BROWSER_CACHE_SUBDIRS:
            target = prof_dir / sub
            if target.is_dir() and not is_reparse_point(target):
                cache_paths.append(target)

    return cache_paths


def discover_dev_cache_paths(workspace_roots: Iterable[str | Path], max_depth: int = 3) -> list[Path]:
    """Safely find __pycache__, .pytest_cache, and node_modules/.cache without traversing symlinks."""
    discovered: list[Path] = []
    for raw_root in workspace_roots:
        root = Path(raw_root)
        if not root.is_dir() or is_reparse_point(root):
            continue
        base_depth = len(root.parts)
        for dirpath, dirnames, _ in os.walk(root, topdown=True, followlinks=False):
            current = Path(dirpath)
            if is_reparse_point(current) or (len(current.parts) - base_depth) > max_depth:
                dirnames[:] = []
                continue

            if current.name == "node_modules":
                nm_cache = current / ".cache"
                if nm_cache.is_dir() and not is_reparse_point(nm_cache):
                    discovered.append(nm_cache)
                dirnames[:] = []
                continue

            next_dirs: list[str] = []
            for d in dirnames:
                sub = current / d
                if is_reparse_point(sub):
                    continue
                if d in DEV_CACHE_DIR_NAMES:
                    discovered.append(sub)
                elif d not in {".git", ".venv", "venv"}:
                    next_dirs.append(d)
            dirnames[:] = next_dirs

    return discovered


def build_scan_tree_model(reports: Iterable[object]) -> list[ScanTreeNode]:
    """Build a pure, testable tree model for PyQt6 QTreeWidget from ScanTargetReport entries."""
    nodes: list[ScanTreeNode] = []
    for rep in reports:
        target_id = getattr(rep, "target_id", "")
        label = getattr(rep, "label", target_id)
        est_bytes = int(getattr(rep, "estimated_bytes", 0))
        file_count = int(getattr(rep, "file_count", 0))
        reparse_skipped = int(getattr(rep, "reparse_skipped", 0))
        blocked = bool(getattr(rep, "blocked_by_running_browser", False))
        requires_admin = bool(getattr(rep, "requires_admin", False))
        paths = list(getattr(rep, "paths", []))

        notes: list[str] = []
        if blocked:
            notes.append("Blocked (browser running)")
        if requires_admin:
            notes.append("Requires Admin UAC")
        if reparse_skipped:
            notes.append(f"{reparse_skipped} reparse skipped")
        status_note = " · ".join(notes) if notes else "Ready"

        children: list[ScanTreeChild] = []
        for p in paths:
            children.append(
                ScanTreeChild(
                    label=str(p),
                    detail="Browser locked" if blocked else "Queued for clean",
                    status="blocked" if blocked else "ready",
                )
            )
        if reparse_skipped > 0:
            children.append(
                ScanTreeChild(
                    label=f"Skipped {reparse_skipped} NTFS reparse point(s)",
                    detail="Junction / symlink guard",
                    status="reparse_skipped",
                )
            )

        nodes.append(
            ScanTreeNode(
                target_id=target_id,
                title=label,
                size_mb=round(est_bytes / (1024 * 1024), 2),
                file_count=file_count,
                status_note=status_note,
                children=tuple(children),
            )
        )
    return nodes
`,
  },
  {
    path: 'winpulse/settings_store.py',
    category: 'Core Python',
    description:
      'Atomic %APPDATA%\\WinPulse\\settings.json persistence with configurable CPU, RAM, and Low Disk alert thresholds and rotating audit.log logger.',
    language: 'python',
    content: `from __future__ import annotations

import json
import logging
import os
import tempfile
from dataclasses import asdict, dataclass, field
from logging.handlers import RotatingFileHandler
from pathlib import Path

from winpulse.safety_filter import DEFAULT_USER_SAFEGUARDS


def get_appdata_dir() -> Path:
    base = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
    app_dir = Path(base) / "WinPulse"
    app_dir.mkdir(parents=True, exist_ok=True)
    return app_dir


@dataclass
class WinPulseSettings:
    user_whitelist: list[str] = field(default_factory=lambda: list(DEFAULT_USER_SAFEGUARDS))
    dev_workspace_roots: list[str] = field(default_factory=lambda: [str(Path.home() / "Projects")])
    clean_user_temp: bool = True
    clean_system_temp: bool = False
    clean_prefetch: bool = False
    clean_chrome_cache: bool = True
    clean_edge_cache: bool = True
    clean_other_chromium: bool = False
    clean_dev_caches: bool = False
    clean_delivery_opt: bool = False
    clean_crash_dumps: bool = False
    clean_windows_update: bool = False
    clean_thumbcache: bool = False
    clean_recycle_bin: bool = False
    launch_at_startup: bool = False
    start_minimized_tray: bool = False
    cpu_alert_threshold_pct: int = 90
    ram_alert_threshold_pct: int = 85
    ram_alert_sustained_sec: int = 30
    low_disk_alert_gb: float = 20.0
    lifetime_freed_bytes: int = 0


class SettingsStore:
    def __init__(self, config_dir: Path | None = None) -> None:
        self.config_dir = config_dir or get_appdata_dir()
        self.config_dir.mkdir(parents=True, exist_ok=True)
        self.settings_path = self.config_dir / "settings.json"

    def load(self) -> WinPulseSettings:
        if not self.settings_path.exists():
            return WinPulseSettings()
        try:
            raw = json.loads(self.settings_path.read_text(encoding="utf-8"))
            defaults = asdict(WinPulseSettings())
            merged = {k: raw.get(k, v) for k, v in defaults.items()}
            return WinPulseSettings(**merged)
        except (OSError, json.JSONDecodeError, TypeError):
            return WinPulseSettings()

    def save(self, settings: WinPulseSettings) -> None:
        payload = json.dumps(asdict(settings), indent=2)
        fd, tmp_path = tempfile.mkstemp(prefix="settings_", suffix=".tmp", dir=str(self.config_dir))
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                handle.write(payload)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_path, self.settings_path)
        finally:
            if os.path.exists(tmp_path):
                try:
                    os.unlink(tmp_path)
                except OSError:
                    pass


def get_audit_logger(config_dir: Path | None = None) -> logging.Logger:
    log_dir = config_dir or get_appdata_dir()
    log_path = log_dir / "audit.log"

    logger = logging.getLogger("winpulse.audit")
    if not logger.handlers:
        logger.setLevel(logging.INFO)
        handler = RotatingFileHandler(
            log_path,
            maxBytes=5 * 1024 * 1024,
            backupCount=3,
            encoding="utf-8",
        )
        formatter = logging.Formatter("%(asctime)s | %(levelname)s | %(message)s")
        handler.setFormatter(formatter)
        logger.addHandler(handler)
    return logger
`,
  },
  {
    path: 'winpulse/os_hooks.py',
    category: 'Core Python',
    description:
      'MSIX GetCurrentPackageFullName runtime identity & StartupTask integration, Win32/UWP HWND enumeration, graceful WM_CLOSE, Mica/Win10 backdrop, headless UAC launcher, and Quick Actions.',
    language: 'python',
    content: `from __future__ import annotations

import ctypes
import os
import subprocess
import sys
import time
from ctypes import wintypes
from dataclasses import dataclass

import psutil

from winpulse.safety_filter import GroupedDesktopApp, RawWindowEntry, group_processes_by_app

WM_CLOSE = 0x0010
DWMWA_CLOAKED = 14
DWMWA_USE_IMMERSIVE_DARK_MODE = 20
DWMWA_SYSTEMBACKDROP_TYPE = 38
DWMSBT_MAINWINDOW = 2  # Mica

ERROR_SUCCESS = 0
APPMODEL_ERROR_NO_PACKAGE = 15700

SHERB_NOCONFIRMATION = 0x00000001
SHERB_NOPROGRESSUI = 0x00000002
SHERB_NOSOUND = 0x00000004


@dataclass(frozen=True)
class PackageIdentityInfo:
    is_packaged: bool
    package_full_name: str
    startup_mechanism: str  # "MSIX StartupTask" | "HKCU Run Registry"


def get_msix_identity() -> PackageIdentityInfo:
    """Detect whether WinPulse runs with MSIX / External Location package identity."""
    if os.name != "nt":
        return PackageIdentityInfo(False, "", "HKCU Run Registry")

    try:
        kernel32 = ctypes.windll.kernel32
        length = wintypes.UINT(0)
        rc = kernel32.GetCurrentPackageFullName(ctypes.byref(length), None)
        if rc == APPMODEL_ERROR_NO_PACKAGE or length.value == 0:
            return PackageIdentityInfo(False, "", "HKCU Run Registry")
        buf = ctypes.create_unicode_buffer(length.value)
        rc2 = kernel32.GetCurrentPackageFullName(ctypes.byref(length), buf)
        if rc2 == ERROR_SUCCESS and buf.value:
            return PackageIdentityInfo(True, buf.value, "MSIX StartupTask")
    except Exception:
        pass
    return PackageIdentityInfo(False, "", "HKCU Run Registry")


def is_admin() -> bool:
    if os.name != "nt":
        return False
    try:
        return bool(ctypes.windll.shell32.IsUserAnAdmin())
    except Exception:
        return False


def apply_windows_backdrop(hwnd: int) -> str:
    """Apply Windows 11 Mica backdrop on build 22621+, dark titlebar on 1903+, or dark fallback."""
    if os.name != "nt":
        return "non-windows"
    try:
        build = sys.getwindowsversion().build
        dwmapi = ctypes.windll.dwmapi
        dark_value = ctypes.c_int(1)
        dwmapi.DwmSetWindowAttribute(
            wintypes.HWND(hwnd),
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            ctypes.byref(dark_value),
            ctypes.sizeof(dark_value),
        )
        if build >= 22621:
            backdrop = ctypes.c_int(DWMSBT_MAINWINDOW)
            dwmapi.DwmSetWindowAttribute(
                wintypes.HWND(hwnd),
                DWMWA_SYSTEMBACKDROP_TYPE,
                ctypes.byref(backdrop),
                ctypes.sizeof(backdrop),
            )
            return "mica-win11"
        return "dark-win10-fallback"
    except Exception:
        return "dark-win10-fallback"


def launch_elevated_worker(targets: list[str], result_file: str) -> bool:
    """Spawn a silent headless elevated worker via ShellExecuteW('runas') without restarting the GUI."""
    if os.name != "nt":
        return False
    args = f'--clean-elevated --targets {",".join(targets)} --result-file "{result_file}"'
    ret = ctypes.windll.shell32.ShellExecuteW(None, "runas", sys.executable, args, None, 0)
    return int(ret) > 32


def empty_recycle_bin() -> tuple[bool, str]:
    if os.name != "nt":
        return False, "Windows Shell API unavailable outside Windows"
    flags = SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND
    hr = ctypes.windll.shell32.SHEmptyRecycleBinW(None, None, flags)
    if hr == 0:
        return True, "Recycle Bin emptied"
    return False, f"SHEmptyRecycleBinW returned HRESULT {hr}"


def _is_window_cloaked(hwnd: int) -> bool:
    cloaked = ctypes.c_int(0)
    try:
        res = ctypes.windll.dwmapi.DwmGetWindowAttribute(
            wintypes.HWND(hwnd),
            DWMWA_CLOAKED,
            ctypes.byref(cloaked),
            ctypes.sizeof(cloaked),
        )
        return res == 0 and cloaked.value != 0
    except Exception:
        return False


def _resolve_uwp_child_pid(frame_hwnd: int, host_pid: int) -> int:
    user32 = ctypes.windll.user32
    found_pid = host_pid

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def child_cb(child_hwnd: int, _lparam: int) -> bool:
        nonlocal found_pid
        pid_val = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(child_hwnd, ctypes.byref(pid_val))
        if pid_val.value and pid_val.value != host_pid:
            found_pid = pid_val.value
            return False
        return True

    user32.EnumChildWindows(frame_hwnd, child_cb, 0)
    return found_pid


def enumerate_grouped_apps(user_whitelist: list[str]) -> list[GroupedDesktopApp]:
    """Enumerate visible Win32 + uncloaked UWP desktop windows grouped by executable."""
    if os.name != "nt":
        return []

    user32 = ctypes.windll.user32
    proc_map: dict[int, tuple[str, str, float]] = {}
    ram_by_exe: dict[str, tuple[list[int], float]] = {}

    for proc in psutil.process_iter(["pid", "name", "exe", "memory_info"]):
        try:
            info = proc.info
            pid = info["pid"]
            name = info["name"] or ""
            exe_path = info["exe"] or name
            rss_mb = (info["memory_info"].rss / (1024 * 1024)) if info["memory_info"] else 0.0
            proc_map[pid] = (name, exe_path, rss_mb)
            key = exe_path.lower()
            pids_list, total_ram = ram_by_exe.get(key, ([], 0.0))
            pids_list.append(pid)
            ram_by_exe[key] = (pids_list, total_ram + rss_mb)
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue

    raw_windows: list[RawWindowEntry] = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def enum_cb(hwnd: int, _lparam: int) -> bool:
        if not user32.IsWindowVisible(hwnd) or _is_window_cloaked(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length == 0:
            return True
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        title = buf.value.strip()
        if not title:
            return True

        pid_val = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid_val))
        pid = pid_val.value
        name, exe_path, rss_mb = proc_map.get(pid, ("", "", 0.0))

        is_uwp = False
        if name.lower() == "applicationframehost.exe":
            child_pid = _resolve_uwp_child_pid(hwnd, pid)
            if child_pid != pid and child_pid in proc_map:
                pid = child_pid
                name, exe_path, rss_mb = proc_map[child_pid]
                is_uwp = True

        if name:
            raw_windows.append(
                RawWindowEntry(
                    hwnd=hwnd,
                    pid=pid,
                    exe_name=name,
                    exe_path=exe_path,
                    title=title,
                    ram_mb=rss_mb,
                    is_uwp=is_uwp,
                )
            )
        return True

    user32.EnumWindows(enum_cb, 0)
    return group_processes_by_app(raw_windows, ram_by_exe, os.getpid(), user_whitelist)


def graceful_close_app(app: GroupedDesktopApp, timeout_ms: int = 3000) -> tuple[bool, str]:
    """Send WM_CLOSE first and wait up to timeout_ms before reporting unresponsive apps."""
    if os.name != "nt":
        return False, "Not running on Windows"

    user32 = ctypes.windll.user32
    for hwnd in app.hwnds:
        user32.PostMessageW(wintypes.HWND(hwnd), WM_CLOSE, 0, 0)

    deadline = time.monotonic() + (timeout_ms / 1000.0)
    while time.monotonic() < deadline:
        alive = [pid for pid in app.pids if psutil.pid_exists(pid)]
        if not alive:
            return True, f"Closed {app.display_name} gracefully via WM_CLOSE"
        time.sleep(0.15)

    return False, f"{app.display_name} did not exit within {timeout_ms}ms (unsaved prompt or hung)"


def force_terminate_app(app: GroupedDesktopApp) -> tuple[bool, str]:
    """Explicit fallback termination after graceful WM_CLOSE timeout."""
    errors: list[str] = []
    for pid in app.pids:
        try:
            psutil.Process(pid).terminate()
        except psutil.NoSuchProcess:
            continue
        except psutil.AccessDenied:
            errors.append(f"PID {pid} requires Administrator")
    if errors:
        return False, "; ".join(errors)
    return True, f"Force-terminated {app.display_name}"


def set_startup_enabled(enabled: bool, start_minimized: bool = False) -> tuple[bool, str]:
    identity = get_msix_identity()
    if identity.is_packaged:
        # In MSIX / External Location builds, StartupTask is managed via Windows Settings > Apps > Startup
        return True, (
            f"MSIX StartupTask (WinPulseStartupTask) active for {identity.package_full_name}; "
            "manage state in Windows Startup Apps"
        )

    if os.name != "nt":
        return False, "Windows Registry unavailable"
    import winreg

    key_path = r"Software\\Microsoft\\Windows\\CurrentVersion\\Run"
    cmd = f'"{sys.executable}"' + (" --minimized" if start_minimized else "")
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_path, 0, winreg.KEY_SET_VALUE) as key:
        if enabled:
            winreg.SetValueEx(key, "WinPulse", 0, winreg.REG_SZ, cmd)
            return True, "Added WinPulse to HKCU Run startup"
        try:
            winreg.DeleteValue(key, "WinPulse")
        except FileNotFoundError:
            pass
        return True, "Removed WinPulse from HKCU Run startup"


def list_startup_entries() -> list[dict[str, str]]:
    if os.name != "nt":
        return []
    import winreg

    entries: list[dict[str, str]] = []
    targets = [
        (winreg.HKEY_CURRENT_USER, "HKCU", r"Software\\Microsoft\\Windows\\CurrentVersion\\Run"),
        (winreg.HKEY_LOCAL_MACHINE, "HKLM", r"Software\\Microsoft\\Windows\\CurrentVersion\\Run"),
    ]
    for hive, label, subkey in targets:
        try:
            with winreg.OpenKey(hive, subkey, 0, winreg.KEY_READ) as key:
                idx = 0
                while True:
                    try:
                        name, value, _ = winreg.EnumValue(key, idx)
                        entries.append({"name": name, "command": str(value), "hive": label})
                        idx += 1
                    except OSError:
                        break
        except OSError:
            continue
    return entries


def run_quick_action(action: str) -> tuple[bool, str]:
    if action == "flush_dns":
        res = subprocess.run(["ipconfig", "/flushdns"], capture_output=True, text=True, check=False)
        return res.returncode == 0, res.stdout.strip() or "DNS resolver cache flushed"
    if action == "restart_explorer":
        for proc in psutil.process_iter(["name"]):
            if (proc.info.get("name") or "").lower() == "explorer.exe":
                proc.terminate()
        subprocess.Popen(["explorer.exe"])
        return True, "Windows Explorer restarted"
    if action == "clear_clipboard":
        if os.name == "nt":
            ctypes.windll.user32.OpenClipboard(0)
            ctypes.windll.user32.EmptyClipboard()
            ctypes.windll.user32.CloseClipboard()
        return True, "Clipboard cleared"
    return False, f"Unknown quick action: {action}"
`,
  },
  {
    path: 'winpulse/cleaner_worker.py',
    category: 'Core Python',
    description:
      'Scan-First & Confirm-Clean workers covering Temp, Prefetch, Local State browser profiles, developer caches, Delivery Optimization, Crash Dumps, and Windows Update download cache.',
    language: 'python',
    content: `from __future__ import annotations

import json
import os
from dataclasses import asdict, dataclass, field
from pathlib import Path

import psutil

from winpulse.os_hooks import empty_recycle_bin
from winpulse.safety_filter import (
    CHROMIUM_BROWSERS,
    discover_chromium_cache_paths,
    discover_dev_cache_paths,
    is_reparse_point,
)
from winpulse.settings_store import get_audit_logger

ADMIN_REQUIRED_TARGETS: frozenset[str] = frozenset({
    "system_temp",
    "prefetch",
    "delivery_opt",
    "windows_update",
})


@dataclass
class ScanTargetReport:
    target_id: str
    label: str
    requires_admin: bool
    estimated_bytes: int = 0
    file_count: int = 0
    reparse_skipped: int = 0
    blocked_by_running_browser: bool = False
    paths: list[str] = field(default_factory=list)


@dataclass
class CleanOutcome:
    freed_bytes: int = 0
    deleted_files: int = 0
    skipped_locked: int = 0
    skipped_reparse: int = 0
    errors: list[str] = field(default_factory=list)


def get_running_browsers() -> set[str]:
    running: set[str] = set()
    exe_map = {
        "chrome.exe": "chrome",
        "msedge.exe": "edge",
        "brave.exe": "brave",
        "vivaldi.exe": "vivaldi",
        "opera.exe": "opera",
    }
    for proc in psutil.process_iter(["name"]):
        name = (proc.info.get("name") or "").lower()
        if name in exe_map:
            running.add(exe_map[name])
    return running


def _measure_dir(root: Path) -> tuple[int, int, int]:
    total_bytes = 0
    file_count = 0
    reparse_skipped = 0
    if not root.exists():
        return 0, 0, 0

    for dirpath, dirnames, filenames in os.walk(root, topdown=True, followlinks=False):
        safe_dirs: list[str] = []
        for d in dirnames:
            full_d = Path(dirpath) / d
            if is_reparse_point(full_d):
                reparse_skipped += 1
            else:
                safe_dirs.append(d)
        dirnames[:] = safe_dirs

        for f in filenames:
            full_f = Path(dirpath) / f
            if is_reparse_point(full_f):
                reparse_skipped += 1
                continue
            try:
                total_bytes += full_f.stat().st_size
                file_count += 1
            except OSError:
                continue
    return total_bytes, file_count, reparse_skipped


def resolve_target_paths(target_id: str, dev_roots: list[str] | None = None) -> list[Path]:
    local_app = Path(os.environ.get("LOCALAPPDATA") or "")
    app_data = Path(os.environ.get("APPDATA") or "")
    win_dir = Path(os.environ.get("WINDIR") or r"C:\\Windows")

    if target_id == "user_temp":
        return [Path(os.environ.get("TEMP") or os.environ.get("TMP") or "")]
    if target_id == "system_temp":
        return [win_dir / "Temp"]
    if target_id == "prefetch":
        return [win_dir / "Prefetch"]
    if target_id in CHROMIUM_BROWSERS:
        return discover_chromium_cache_paths(local_app.joinpath(*CHROMIUM_BROWSERS[target_id]))
    if target_id == "dev_caches":
        paths = discover_dev_cache_paths(dev_roots or [Path.home() / "Projects"])
        for npm_dir in (local_app / "npm-cache", app_data / "npm-cache"):
            if npm_dir.is_dir() and not is_reparse_point(npm_dir):
                paths.append(npm_dir)
        return paths
    if target_id == "delivery_opt":
        return [
            win_dir / "SoftwareDistribution" / "DeliveryOptimization" / "Cache",
            win_dir / "ServiceProfiles" / "NetworkService" / "AppData" / "Local" / "Microsoft" / "Windows" / "DeliveryOptimization" / "Cache",
        ]
    if target_id == "crash_dumps":
        return [local_app / "CrashDumps", win_dir / "Minidump"]
    if target_id == "windows_update":
        return [win_dir / "SoftwareDistribution" / "Download"]
    if target_id == "thumbcache":
        explorer_dir = local_app / "Microsoft" / "Windows" / "Explorer"
        if explorer_dir.is_dir():
            return [p for p in explorer_dir.glob("thumbcache_*.db") if not is_reparse_point(p)]
    return []


def scan_targets(target_ids: list[str], dev_roots: list[str] | None = None) -> list[ScanTargetReport]:
    running = get_running_browsers()
    reports: list[ScanTargetReport] = []
    meta = {
        "user_temp": "User Temp (%TEMP%)",
        "system_temp": "System Temp (C:\\Windows\\Temp)",
        "prefetch": "Windows Prefetch (Optional)",
        "chrome": "Google Chrome Caches",
        "edge": "Microsoft Edge Caches",
        "dev_caches": "Developer Caches (__pycache__, pytest, npm)",
        "delivery_opt": "Windows Delivery Optimization Cache",
        "crash_dumps": "Windows & App Crash Dumps",
        "windows_update": "Windows Update Download Cache",
        "thumbcache": "Windows Thumbnail Cache",
        "recycle_bin": "Windows Recycle Bin",
    }

    for tid in target_ids:
        report = ScanTargetReport(
            target_id=tid,
            label=meta.get(tid, tid),
            requires_admin=(tid in ADMIN_REQUIRED_TARGETS),
            blocked_by_running_browser=(tid in running),
        )
        for p in resolve_target_paths(tid, dev_roots):
            if not p.exists():
                continue
            report.paths.append(str(p))
            if p.is_file():
                try:
                    report.estimated_bytes += p.stat().st_size
                    report.file_count += 1
                except OSError:
                    pass
            elif p.is_dir():
                b, c, r = _measure_dir(p)
                report.estimated_bytes += b
                report.file_count += c
                report.reparse_skipped += r
        reports.append(report)
    return reports


def clean_targets(
    target_ids: list[str],
    allow_locked_browser_skip: bool = False,
    dev_roots: list[str] | None = None,
) -> CleanOutcome:
    logger = get_audit_logger()
    running = get_running_browsers()
    outcome = CleanOutcome()

    for tid in target_ids:
        if tid == "recycle_bin":
            ok, msg = empty_recycle_bin()
            logger.info("CLEAN recycle_bin | ok=%s | %s", ok, msg)
            if not ok:
                outcome.errors.append(msg)
            continue

        if tid in running and not allow_locked_browser_skip:
            msg = f"Skipped {tid}: browser is currently running"
            outcome.errors.append(msg)
            logger.warning("CLEAN_BLOCKED | %s", msg)
            continue

        for root in resolve_target_paths(tid, dev_roots):
            if root.is_file():
                _delete_file(root, outcome, logger)
                continue
            if not root.is_dir():
                continue

            for dirpath, dirnames, filenames in os.walk(root, topdown=False, followlinks=False):
                if is_reparse_point(dirpath):
                    outcome.skipped_reparse += 1
                    logger.info("SKIP_REPARSE | %s", dirpath)
                    continue
                for f in filenames:
                    _delete_file(Path(dirpath) / f, outcome, logger)
                for d in dirnames:
                    sub = Path(dirpath) / d
                    if is_reparse_point(sub):
                        outcome.skipped_reparse += 1
                        continue
                    try:
                        sub.rmdir()
                    except OSError:
                        pass

    logger.info(
        "CLEAN_SUMMARY | freed_bytes=%d | deleted=%d | locked=%d | reparse=%d",
        outcome.freed_bytes,
        outcome.deleted_files,
        outcome.skipped_locked,
        outcome.skipped_reparse,
    )
    return outcome


def _delete_file(path: Path, outcome: CleanOutcome, logger) -> None:
    if is_reparse_point(path):
        outcome.skipped_reparse += 1
        logger.info("SKIP_REPARSE_FILE | %s", path)
        return
    try:
        size = path.stat().st_size
        path.unlink()
        outcome.freed_bytes += size
        outcome.deleted_files += 1
    except PermissionError as exc:
        outcome.skipped_locked += 1
        logger.info("SKIP_LOCKED | %s | %s", path, exc)
    except OSError as exc:
        outcome.skipped_locked += 1
        logger.info("SKIP_ERROR | %s | %s", path, exc)


def run_elevated_cli(targets_csv: str, result_file: str) -> int:
    targets = [t.strip() for t in targets_csv.split(",") if t.strip()]
    outcome = clean_targets(targets, allow_locked_browser_skip=True)
    Path(result_file).write_text(json.dumps(asdict(outcome), indent=2), encoding="utf-8")
    return 0 if not outcome.errors else 1
`,
  },
];
