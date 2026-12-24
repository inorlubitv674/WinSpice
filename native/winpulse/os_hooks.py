from __future__ import annotations

import ctypes
import math
import ntpath
import os
import subprocess
import sys
import time
from ctypes import wintypes
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import psutil

from winpulse.safety_filter import (
    GroupedDesktopApp,
    ProcessIdentity,
    RawWindowEntry,
    group_processes_by_app,
    is_protected_process,
)

WM_CLOSE = 0x0010
DWMWA_CLOAKED = 14
DWMWA_USE_IMMERSIVE_DARK_MODE = 20
DWMWA_SYSTEMBACKDROP_TYPE = 38
DWMSBT_MAINWINDOW = 2
ERROR_SUCCESS = 0
ERROR_INSUFFICIENT_BUFFER = 122
APPMODEL_ERROR_NO_PACKAGE = 15700
SHERB_NOCONFIRMATION = 0x00000001
SHERB_NOPROGRESSUI = 0x00000002
SHERB_NOSOUND = 0x00000004

# wintypes.LPARAM/WPARAM are 32-bit on Windows. Use the pointer-sized types for
# Win32 callbacks and messages on x64.
LPARAM = ctypes.c_ssize_t
WPARAM = ctypes.c_size_t
_ENUM_PROC = getattr(ctypes, "WINFUNCTYPE", ctypes.CFUNCTYPE)(
    wintypes.BOOL, wintypes.HWND, LPARAM
)


@lru_cache(maxsize=1)
def _user32():
    if os.name != "nt":
        return None
    library = ctypes.WinDLL("user32", use_last_error=True)
    library.IsWindowVisible.argtypes = [wintypes.HWND]
    library.IsWindowVisible.restype = wintypes.BOOL
    library.IsWindow.argtypes = [wintypes.HWND]
    library.IsWindow.restype = wintypes.BOOL
    library.GetWindowTextLengthW.argtypes = [wintypes.HWND]
    library.GetWindowTextLengthW.restype = ctypes.c_int
    library.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    library.GetWindowTextW.restype = ctypes.c_int
    library.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    library.GetWindowThreadProcessId.restype = wintypes.DWORD
    library.EnumWindows.argtypes = [_ENUM_PROC, LPARAM]
    library.EnumWindows.restype = wintypes.BOOL
    library.EnumChildWindows.argtypes = [wintypes.HWND, _ENUM_PROC, LPARAM]
    library.EnumChildWindows.restype = wintypes.BOOL
    library.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, WPARAM, LPARAM]
    library.PostMessageW.restype = wintypes.BOOL
    library.OpenClipboard.argtypes = [wintypes.HWND]
    library.OpenClipboard.restype = wintypes.BOOL
    library.EmptyClipboard.argtypes = []
    library.EmptyClipboard.restype = wintypes.BOOL
    library.CloseClipboard.argtypes = []
    library.CloseClipboard.restype = wintypes.BOOL
    return library


@dataclass(frozen=True)
class PackageIdentityInfo:
    is_packaged: bool
    package_full_name: str
    startup_mechanism: str
    is_known: bool = True


@dataclass(frozen=True)
class _ProcessSnapshot:
    name: str
    exe_path: str
    rss_mb: float
    identity: ProcessIdentity


def get_msix_identity() -> PackageIdentityInfo:
    if os.name != "nt":
        return PackageIdentityInfo(False, "", "HKCU Run Registry", is_known=False)
    try:
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        get_package = kernel32.GetCurrentPackageFullName
        get_package.argtypes = [ctypes.POINTER(wintypes.UINT), wintypes.LPWSTR]
        get_package.restype = wintypes.UINT
        length = wintypes.UINT(0)
        result = get_package(ctypes.byref(length), None)
        if result == APPMODEL_ERROR_NO_PACKAGE:
            return PackageIdentityInfo(False, "", "HKCU Run Registry")
        if result not in (ERROR_SUCCESS, ERROR_INSUFFICIENT_BUFFER) or length.value == 0:
            return PackageIdentityInfo(False, "", "Unknown package identity", is_known=False)
        buffer = ctypes.create_unicode_buffer(length.value)
        result = get_package(ctypes.byref(length), buffer)
        if result == ERROR_SUCCESS and buffer.value:
            return PackageIdentityInfo(True, buffer.value, "MSIX StartupTask")
    except (OSError, AttributeError, ValueError):
        pass
    return PackageIdentityInfo(False, "", "Unknown package identity", is_known=False)


def is_admin() -> bool:
    if os.name != "nt":
        return False
    try:
        shell32 = ctypes.WinDLL("shell32", use_last_error=True)
        shell32.IsUserAnAdmin.restype = wintypes.BOOL
        return bool(shell32.IsUserAnAdmin())
    except (OSError, AttributeError):
        return False


def apply_windows_backdrop(hwnd: int) -> str:
    if os.name != "nt":
        return "non-windows"
    try:
        build = sys.getwindowsversion().build
        dwmapi = ctypes.WinDLL("dwmapi", use_last_error=True)
        dwmapi.DwmSetWindowAttribute.argtypes = [wintypes.HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD]
        dwmapi.DwmSetWindowAttribute.restype = ctypes.c_long
        dark_value = ctypes.c_int(1)
        dark_result = dwmapi.DwmSetWindowAttribute(
            wintypes.HWND(hwnd),
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            ctypes.byref(dark_value),
            ctypes.sizeof(dark_value),
        )
        if dark_result < 0 and build < 20000:
            dark_result = dwmapi.DwmSetWindowAttribute(
                wintypes.HWND(hwnd),
                19,
                ctypes.byref(dark_value),
                ctypes.sizeof(dark_value),
            )
        if build >= 22621:
            backdrop = ctypes.c_int(DWMSBT_MAINWINDOW)
            backdrop_result = dwmapi.DwmSetWindowAttribute(
                wintypes.HWND(hwnd),
                DWMWA_SYSTEMBACKDROP_TYPE,
                ctypes.byref(backdrop),
                ctypes.sizeof(backdrop),
            )
            if backdrop_result >= 0 and dark_result >= 0:
                return "mica-win11"
        if dark_result >= 0:
            return "dark-win10-fallback"
    except (OSError, AttributeError, ValueError):
        pass
    return "unsupported"


def launch_elevated_worker(
    targets: list[str], result_file: str, manifest_file: str
) -> bool:
    if os.name != "nt" or not targets or not result_file or not manifest_file:
        return False
    executable = os.path.abspath(sys.executable)
    if getattr(sys, "frozen", False):
        prefix: list[str] = []
        working_directory = str(Path(executable).parent)
    else:
        package_parent = str(Path(__file__).resolve().parent.parent)
        # Do not use `python -m` with an inherited cwd: after UAC elevation that
        # could resolve a different winpulse package from an untrusted directory.
        code = (
            "import sys; "
            f"sys.path.insert(0, {package_parent!r}); "
            "from winpulse.main import main; "
            "raise SystemExit(main())"
        )
        prefix = ["-E", "-c", code]
        working_directory = package_parent
    parameters = subprocess.list2cmdline([
        *prefix,
        "--clean-elevated",
        "--targets",
        ",".join(targets),
        "--result-file",
        result_file,
        "--manifest-file",
        manifest_file,
    ])
    try:
        shell32 = ctypes.WinDLL("shell32", use_last_error=True)
        shell32.ShellExecuteW.argtypes = [
            wintypes.HWND,
            wintypes.LPCWSTR,
            wintypes.LPCWSTR,
            wintypes.LPCWSTR,
            wintypes.LPCWSTR,
            ctypes.c_int,
        ]
        shell32.ShellExecuteW.restype = ctypes.c_void_p
        result = shell32.ShellExecuteW(None, "runas", executable, parameters, working_directory, 0)
        return bool(result and int(result) > 32)
    except (OSError, AttributeError, ValueError):
        return False


def empty_recycle_bin() -> tuple[bool, str]:
    if os.name != "nt":
        return False, "Windows Shell API unavailable outside Windows"
    try:
        shell32 = ctypes.WinDLL("shell32", use_last_error=True)
        shell32.SHEmptyRecycleBinW.argtypes = [wintypes.HWND, wintypes.LPCWSTR, wintypes.DWORD]
        shell32.SHEmptyRecycleBinW.restype = ctypes.c_long
        flags = SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND
        result = shell32.SHEmptyRecycleBinW(None, None, flags)
        if result == 0:
            return True, "Recycle Bin emptied"
        return False, f"SHEmptyRecycleBinW returned HRESULT {result}"
    except (OSError, AttributeError) as exc:
        return False, f"Could not empty Recycle Bin: {exc}"


def _is_window_cloaked(hwnd: int) -> bool:
    try:
        dwmapi = ctypes.WinDLL("dwmapi", use_last_error=True)
        dwmapi.DwmGetWindowAttribute.argtypes = [wintypes.HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD]
        dwmapi.DwmGetWindowAttribute.restype = ctypes.c_long
        cloaked = ctypes.c_int(0)
        result = dwmapi.DwmGetWindowAttribute(
            wintypes.HWND(hwnd),
            DWMWA_CLOAKED,
            ctypes.byref(cloaked),
            ctypes.sizeof(cloaked),
        )
        # Unknown window state is not safe to act on.
        return result != 0 or bool(cloaked.value)
    except (OSError, AttributeError, ValueError):
        return True


def _resolve_uwp_child(frame_hwnd: int, host_pid: int) -> tuple[int, int] | None:
    """Resolve only an unambiguous UWP child; never guess among multiple apps."""
    user32 = _user32()
    if user32 is None:
        return None
    found: list[tuple[int, int]] = []

    @_ENUM_PROC
    def child_callback(child_hwnd: int, _lparam: int) -> bool:
        pid = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(child_hwnd, ctypes.byref(pid))
        if pid.value and pid.value != host_pid:
            found.append((pid.value, child_hwnd))
        return True

    user32.EnumChildWindows(frame_hwnd, child_callback, 0)
    unique_pids = {pid for pid, _ in found}
    # Multiple child HWNDs make the action ambiguous even when they happen to
    # share a PID. Refuse to choose a stale/arbitrary handle.
    if len(found) == 1 and len(unique_pids) == 1:
        return found[0]
    return None


def _resolve_uwp_child_pid(frame_hwnd: int, host_pid: int) -> int:
    resolved = _resolve_uwp_child(frame_hwnd, host_pid)
    return resolved[0] if resolved else host_pid


class _TokenElevation(ctypes.Structure):
    _fields_ = [("TokenIsElevated", wintypes.DWORD)]


@lru_cache(maxsize=1)
def _elevation_apis():
    if os.name != "nt":
        return None
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    advapi32 = ctypes.WinDLL("advapi32", use_last_error=True)
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.CloseHandle.restype = wintypes.BOOL
    advapi32.OpenProcessToken.argtypes = [
        wintypes.HANDLE,
        wintypes.DWORD,
        ctypes.POINTER(wintypes.HANDLE),
    ]
    advapi32.OpenProcessToken.restype = wintypes.BOOL
    advapi32.GetTokenInformation.argtypes = [
        wintypes.HANDLE,
        ctypes.c_int,
        ctypes.c_void_p,
        wintypes.DWORD,
        ctypes.POINTER(wintypes.DWORD),
    ]
    advapi32.GetTokenInformation.restype = wintypes.BOOL
    return kernel32, advapi32


def _is_elevated_process(identity: ProcessIdentity) -> bool:
    if os.name != "nt" or not _identity_matches(identity):
        return True  # unknown or changed identity: never treat it as safe
    apis = _elevation_apis()
    if apis is None:
        return True
    kernel32, advapi32 = apis
    process_handle = kernel32.OpenProcess(0x0400, False, identity.pid)  # PROCESS_QUERY_INFORMATION (required for OpenProcessToken)
    if not process_handle:
        return True  # fail closed
    try:
        # Recheck after opening the handle so a reused PID cannot supply a token
        # for a different process than the window snapshot.
        if not _identity_matches(identity):
            return True
        token_handle = wintypes.HANDLE()
        if not advapi32.OpenProcessToken(process_handle, 0x0008, ctypes.byref(token_handle)):  # TOKEN_QUERY
            return True
        try:
            elevation = _TokenElevation()
            return_length = wintypes.DWORD(0)
            if not advapi32.GetTokenInformation(
                token_handle,
                20,  # TokenElevation
                ctypes.byref(elevation),
                ctypes.sizeof(elevation),
                ctypes.byref(return_length),
            ):
                return True
            return bool(elevation.TokenIsElevated)
        finally:
            kernel32.CloseHandle(token_handle)
    finally:
        kernel32.CloseHandle(process_handle)


@lru_cache(maxsize=4096)
def _cached_elevation(identity: ProcessIdentity) -> bool:
    try:
        return _is_elevated_process(identity)
    except (OSError, AttributeError, ValueError):
        return True


def enumerate_grouped_apps(user_whitelist: list[str]) -> list[GroupedDesktopApp]:
    if os.name != "nt":
        return []
    proc_map: dict[int, _ProcessSnapshot] = {}
    ram_by_exe: dict[str, tuple[list[int], float]] = {}
    try:
        processes = psutil.process_iter(["pid", "name", "exe", "memory_info", "create_time"])
        for process in processes:
            try:
                info = process.info
                pid = int(info["pid"])
                name = info.get("name") or ""
                exe_path = info.get("exe") or ""
                created = info.get("create_time")
                if not name or not exe_path or not Path(exe_path).is_absolute() or created is None:
                    continue
                identity = ProcessIdentity(pid, os.path.normcase(exe_path), float(created))
                memory = info.get("memory_info")
                rss_mb = memory.rss / (1024 * 1024) if memory else 0.0
                proc_map[pid] = _ProcessSnapshot(name, exe_path, rss_mb, identity)
                key = os.path.normcase(exe_path).casefold()
                pids, total_ram = ram_by_exe.get(key, ([], 0.0))
                pids.append(pid)
                ram_by_exe[key] = (pids, total_ram + rss_mb)
            except (psutil.Error, OSError, KeyError, TypeError, ValueError):
                continue
    except (psutil.Error, OSError):
        return []

    raw_windows: list[RawWindowEntry] = []
    user32 = _user32()
    if user32 is None:
        return []

    @_ENUM_PROC
    def enum_callback(hwnd: int, _lparam: int) -> bool:
        try:
            if not user32.IsWindowVisible(hwnd) or _is_window_cloaked(hwnd):
                return True
            length = user32.GetWindowTextLengthW(hwnd)
            if length <= 0:
                return True
            buffer = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(hwnd, buffer, length + 1)
            title = buffer.value.strip()
            if not title:
                return True
            pid_value = wintypes.DWORD(0)
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid_value))
            snapshot = proc_map.get(pid_value.value)
            if snapshot is None:
                return True
            window_hwnd = hwnd
            is_uwp = False
            if snapshot.name.casefold() == "applicationframehost.exe":
                child = _resolve_uwp_child(hwnd, pid_value.value)
                if child is None:
                    return True
                child_pid, window_hwnd = child
                snapshot = proc_map.get(child_pid)
                if snapshot is None:
                    return True
                is_uwp = True
            elevation = _cached_elevation(snapshot.identity)
            raw_windows.append(RawWindowEntry(
                hwnd=window_hwnd,
                pid=snapshot.identity.pid,
                exe_name=snapshot.name,
                exe_path=snapshot.exe_path,
                title=title,
                ram_mb=snapshot.rss_mb,
                is_uwp=is_uwp,
                is_elevated=elevation,
                identity=snapshot.identity,
            ))
        except Exception:
            # A callback must never propagate an exception into Win32.
            pass
        return True

    user32.EnumWindows(enum_callback, 0)
    return group_processes_by_app(raw_windows, ram_by_exe, os.getpid(), user_whitelist)


def _canonical_exe_path(path: str) -> str:
    normalized = path.strip()
    if normalized.startswith("\\\\?\\"):
        normalized = normalized[4:]
    return ntpath.normpath(normalized).casefold()


def _identity_matches(identity: ProcessIdentity) -> bool:
    try:
        process = psutil.Process(identity.pid)
        exe_path = process.exe()
        return (
            bool(exe_path)
            and _canonical_exe_path(exe_path) == _canonical_exe_path(identity.exe_path)
            and math.isclose(process.create_time(), identity.create_time, rel_tol=0.0, abs_tol=0.01)
        )
    except (psutil.Error, OSError, ValueError):
        return False


def _window_belongs_to_pid(hwnd: int, pid: int) -> bool:
    try:
        user32 = _user32()
        if user32 is None or not user32.IsWindow(hwnd):
            return False
        actual_pid = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(actual_pid))
        return actual_pid.value == pid
    except (OSError, AttributeError, ValueError):
        return False


def _identity_for_pid(app: GroupedDesktopApp, pid: int) -> ProcessIdentity | None:
    return next((identity for identity in app.identities if identity.pid == pid), None)


def _actionable_identities(app: GroupedDesktopApp) -> list[ProcessIdentity]:
    """Return only processes that owned a verified window in the snapshot."""
    window_pids = set(app.window_pids.values())
    return [identity for identity in app.identities if identity.pid in window_pids]


class _FILETIME(ctypes.Structure):
    _fields_ = [
        ("dwLowDateTime", wintypes.DWORD),
        ("dwHighDateTime", wintypes.DWORD),
    ]


def _filetime_to_unix(value: _FILETIME) -> float:
    ticks = (value.dwHighDateTime << 32) | value.dwLowDateTime
    return ticks / 10_000_000 - 11_644_473_600


def _is_elevated_process_handle(handle: int) -> bool:
    """Query a token from an already-open process handle (PID-reuse safe)."""
    try:
        advapi32 = ctypes.WinDLL("advapi32", use_last_error=True)
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        advapi32.OpenProcessToken.argtypes = [
            wintypes.HANDLE,
            wintypes.DWORD,
            ctypes.POINTER(wintypes.HANDLE),
        ]
        advapi32.OpenProcessToken.restype = wintypes.BOOL
        advapi32.GetTokenInformation.argtypes = [
            wintypes.HANDLE,
            ctypes.c_int,
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.POINTER(wintypes.DWORD),
        ]
        advapi32.GetTokenInformation.restype = wintypes.BOOL
        kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel32.CloseHandle.restype = wintypes.BOOL
        token = wintypes.HANDLE()
        if not advapi32.OpenProcessToken(handle, 0x0008, ctypes.byref(token)):  # TOKEN_QUERY
            return True
        try:
            elevation = _TokenElevation()
            return_length = wintypes.DWORD(0)
            if not advapi32.GetTokenInformation(
                token, 20, ctypes.byref(elevation), ctypes.sizeof(elevation), ctypes.byref(return_length)
            ):
                return True
            return bool(elevation.TokenIsElevated)
        finally:
            kernel32.CloseHandle(token)
    except (OSError, AttributeError, ValueError):
        return True


def _already_exited(pid: int) -> bool:
    try:
        psutil.Process(pid)
    except psutil.NoSuchProcess:
        return True
    except psutil.Error:
        return False
    return False


def _terminate_identity_with_handle(identity: ProcessIdentity, user_whitelist: list[str]) -> tuple[bool, str]:
    """Terminate a verified process through a handle, never a reusable PID alone."""
    if os.name != "nt":
        return False, "Windows process handles unavailable"
    if not _identity_matches(identity):
        if _already_exited(identity.pid):
            return True, f"PID {identity.pid} already exited"
        return False, f"PID {identity.pid} identity changed; skipped"
    try:
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        kernel32.OpenProcess.restype = wintypes.HANDLE
        kernel32.QueryFullProcessImageNameW.argtypes = [
            wintypes.HANDLE,
            wintypes.DWORD,
            wintypes.LPWSTR,
            ctypes.POINTER(wintypes.DWORD),
        ]
        kernel32.QueryFullProcessImageNameW.restype = wintypes.BOOL
        kernel32.GetProcessTimes.argtypes = [
            wintypes.HANDLE,
            ctypes.POINTER(_FILETIME),
            ctypes.POINTER(_FILETIME),
            ctypes.POINTER(_FILETIME),
            ctypes.POINTER(_FILETIME),
        ]
        kernel32.GetProcessTimes.restype = wintypes.BOOL
        kernel32.TerminateProcess.argtypes = [wintypes.HANDLE, wintypes.UINT]
        kernel32.TerminateProcess.restype = wintypes.BOOL
        kernel32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
        kernel32.WaitForSingleObject.restype = wintypes.DWORD
        kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel32.CloseHandle.restype = wintypes.BOOL
        # PROCESS_TERMINATE | PROCESS_QUERY_INFORMATION (token query requirement)
        handle = kernel32.OpenProcess(0x0001 | 0x0400, False, identity.pid)
        if not handle:
            if _already_exited(identity.pid):
                return True, f"PID {identity.pid} already exited"
            return False, f"Could not open PID {identity.pid} for verified termination"
        try:
            # Recheck after opening the handle, then verify the handle itself.
            if not _identity_matches(identity):
                return False, f"PID {identity.pid} changed before termination; skipped"
            buffer = ctypes.create_unicode_buffer(32768)
            length = wintypes.DWORD(len(buffer))
            if not kernel32.QueryFullProcessImageNameW(handle, 0, buffer, ctypes.byref(length)):
                return False, f"Could not verify executable for PID {identity.pid}"
            if _canonical_exe_path(buffer.value) != _canonical_exe_path(identity.exe_path):
                return False, f"Executable changed for PID {identity.pid}; skipped"
            creation = _FILETIME()
            exit_time = _FILETIME()
            kernel_time = _FILETIME()
            user_time = _FILETIME()
            if not kernel32.GetProcessTimes(
                handle, ctypes.byref(creation), ctypes.byref(exit_time), ctypes.byref(kernel_time), ctypes.byref(user_time)
            ):
                return False, f"Could not verify creation time for PID {identity.pid}"
            if not math.isclose(_filetime_to_unix(creation), identity.create_time, rel_tol=0.0, abs_tol=0.01):
                return False, f"Creation time changed for PID {identity.pid}; skipped"
            tier, reason = is_protected_process(
                ntpath.basename(identity.exe_path),
                identity.pid,
                os.getpid(),
                user_whitelist,
                exe_path=identity.exe_path,
                is_elevated=_is_elevated_process_handle(handle),
                require_verified_identity=True,
            )
            if tier != "closable":
                return False, f"PID {identity.pid} is protected: {reason}"
            if not kernel32.TerminateProcess(handle, 1):
                return False, f"TerminateProcess failed for PID {identity.pid}: {ctypes.get_last_error()}"
            if kernel32.WaitForSingleObject(handle, 3000) != 0:  # WAIT_OBJECT_0
                return False, f"PID {identity.pid} did not exit after termination"
            return True, f"Force-terminated verified PID {identity.pid}"
        finally:
            kernel32.CloseHandle(handle)
    except (OSError, AttributeError, ValueError) as exc:
        return False, f"Could not terminate PID {identity.pid}: {exc}"


def graceful_close_app(
    app: GroupedDesktopApp,
    timeout_ms: int = 3000,
    user_whitelist: list[str] | None = None,
) -> tuple[bool, str]:
    if os.name != "nt":
        return False, "Not running on Windows"
    if app.protection_tier != "closable" or not app.identities or not app.window_pids:
        return False, f"{app.display_name} is protected or has no verified window identity"
    errors: list[str] = []
    for hwnd, pid in app.window_pids.items():
        identity = _identity_for_pid(app, pid)
        if identity is None or not _identity_matches(identity) or not _window_belongs_to_pid(hwnd, pid):
            errors.append(f"Window/PID identity changed for {app.display_name}")
            continue
        tier, _ = is_protected_process(
            ntpath.basename(identity.exe_path),
            identity.pid,
            os.getpid(),
            user_whitelist or [],
            exe_path=identity.exe_path,
            is_elevated=_cached_elevation(identity),
            require_verified_identity=True,
        )
        if tier != "closable":
            errors.append(f"{app.display_name} is now protected")
            continue
        user32 = _user32()
        if user32 is None or not user32.PostMessageW(wintypes.HWND(hwnd), WM_CLOSE, 0, 0):
            errors.append(f"Could not send WM_CLOSE to HWND {hwnd}")
    if errors:
        return False, "; ".join(errors)

    actionable = _actionable_identities(app)
    if not actionable:
        return False, f"{app.display_name} has no verified window-owned processes"
    deadline = time.monotonic() + timeout_ms / 1000.0
    while time.monotonic() < deadline:
        if not any(_identity_matches(identity) for identity in actionable):
            return True, f"Closed {app.display_name} gracefully via WM_CLOSE"
        time.sleep(0.15)
    return False, f"{app.display_name} did not exit within {timeout_ms}ms; review before forcing"


def force_terminate_app(
    app: GroupedDesktopApp,
    user_whitelist: list[str] | None = None,
) -> tuple[bool, str]:
    if os.name != "nt":
        return False, "Not running on Windows"
    actionable = _actionable_identities(app)
    if app.protection_tier != "closable" or not actionable:
        return False, f"{app.display_name} is protected or has no verified window-owned process identity"
    whitelist = user_whitelist or []
    errors: list[str] = []
    terminated = 0
    for identity in actionable:
        ok, message = _terminate_identity_with_handle(identity, whitelist)
        if ok:
            terminated += 1
        elif "already exited" not in message:
            errors.append(message)
    # A stale snapshot must never be reported as a successful termination.
    remaining = [identity.pid for identity in actionable if _identity_matches(identity)]
    if remaining:
        errors.append(f"Process(es) still running after termination: {remaining}")
    if errors:
        return False, "; ".join(errors)
    if terminated == 0:
        return True, f"{app.display_name} had already exited"
    return True, f"Force-terminated {terminated} verified process(es) for {app.display_name}"


def _startup_command(start_minimized: bool) -> str:
    if getattr(sys, "frozen", False):
        arguments = [sys.executable]
    else:
        # Registry Run entries have no reliable working directory or PYTHONPATH.
        # Embed the absolute package parent rather than assuming `python -m`
        # can find an unpackaged source checkout at login time.
        package_parent = str(Path(__file__).resolve().parent.parent)
        code = (
            "import sys; "
            f"sys.path.insert(0, {package_parent!r}); "
            "from winpulse.main import main; "
            "raise SystemExit(main())"
        )
        arguments = [sys.executable, "-c", code]
    if start_minimized:
        arguments.append("--minimized")
    return subprocess.list2cmdline(arguments)


def set_startup_enabled(enabled: bool, start_minimized: bool = False) -> tuple[bool, str]:
    identity = get_msix_identity()
    if not identity.is_known:
        return False, "Package identity could not be determined; startup was not changed"
    if identity.is_packaged:
        return False, "StartupTask is managed in Windows Settings; no change was made"
    if os.name != "nt":
        return False, "Windows Registry unavailable"
    try:
        import winreg
        key_path = r"Software\Microsoft\Windows\CurrentVersion\Run"
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_path, 0, winreg.KEY_SET_VALUE) as key:
            if enabled:
                winreg.SetValueEx(key, "WinPulse", 0, winreg.REG_SZ, _startup_command(start_minimized))
                return True, "Added WinPulse to HKCU Run startup"
            try:
                winreg.DeleteValue(key, "WinPulse")
            except FileNotFoundError:
                pass
            return True, "Removed WinPulse from HKCU Run startup"
    except OSError as exc:
        return False, f"Could not update startup entry: {exc}"


def list_startup_entries() -> list[dict[str, str]]:
    if os.name != "nt":
        return []
    import winreg
    entries: list[dict[str, str]] = []
    targets = [
        (winreg.HKEY_CURRENT_USER, "HKCU", r"Software\Microsoft\Windows\CurrentVersion\Run"),
        (winreg.HKEY_LOCAL_MACHINE, "HKLM", r"Software\Microsoft\Windows\CurrentVersion\Run"),
    ]
    for hive, label, subkey in targets:
        try:
            with winreg.OpenKey(hive, subkey, 0, winreg.KEY_READ) as key:
                index = 0
                while True:
                    try:
                        name, value, _ = winreg.EnumValue(key, index)
                        entries.append({"name": name, "command": str(value), "hive": label})
                        index += 1
                    except OSError as exc:
                        if getattr(exc, "winerror", None) == 259:
                            break
                        break
        except OSError:
            continue
    return entries


def run_quick_action(action: str) -> tuple[bool, str]:
    if os.name != "nt":
        return False, "Windows quick actions are unavailable on this platform"
    if action == "flush_dns":
        try:
            result = subprocess.run(
                ["ipconfig", "/flushdns"],
                capture_output=True,
                text=True,
                check=False,
                timeout=10,
            )
            if result.returncode != 0:
                return False, result.stderr.strip() or "ipconfig /flushdns failed"
            return True, result.stdout.strip() or "DNS resolver cache flushed"
        except (OSError, subprocess.TimeoutExpired) as exc:
            return False, f"DNS flush failed: {exc}"
    if action == "restart_explorer":
        # Force-killing every shell process can disrupt other logon sessions.
        return False, "Automatic Explorer restart is disabled; use Task Manager > Restart Explorer"
    if action == "clear_clipboard":
        if os.name != "nt":
            return False, "Clipboard API unavailable outside Windows"
        try:
            user32 = _user32()
            if user32 is None or not user32.OpenClipboard(None):
                return False, "Could not open the Windows clipboard"
            try:
                if not user32.EmptyClipboard():
                    return False, "Could not clear the Windows clipboard"
                return True, "Clipboard cleared"
            finally:
                user32.CloseClipboard()
        except (OSError, AttributeError, ValueError) as exc:
            return False, f"Clipboard operation failed: {exc}"
    return False, f"Unknown quick action: {action}"
