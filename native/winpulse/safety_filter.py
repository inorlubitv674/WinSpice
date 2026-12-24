from __future__ import annotations

import ctypes
import json
import ntpath
import os
from ctypes import wintypes
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Iterable

FILE_ATTRIBUTE_REPARSE_POINT = 0x0400
INVALID_FILE_ATTRIBUTES = 0xFFFFFFFF

# Kept as a defense-in-depth list. The process adapter also verifies executable
# identity, integrity level, and creation time before performing an action.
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
class ProcessIdentity:
    pid: int
    exe_path: str
    create_time: float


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
    identity: ProcessIdentity | None = None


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
    protection_tier: str = "closable"
    protection_reason: str = ""
    # Only verified window-owning processes are actionable. pids remains a
    # display aggregate and must never be used as a termination list.
    identities: list[ProcessIdentity] = field(default_factory=list)
    window_pids: dict[int, int] = field(default_factory=dict)


@dataclass(frozen=True)
class ScanTreeChild:
    label: str
    detail: str
    status: str


@dataclass(frozen=True)
class ScanTreeNode:
    target_id: str
    title: str
    size_mb: float
    file_count: int
    status_note: str
    children: tuple[ScanTreeChild, ...]


def normalize_exe(exe_name: str) -> str:
    return ntpath.basename((exe_name or "").strip()).casefold()


def is_protected_process(
    exe_name: str,
    pid: int,
    self_pid: int,
    user_whitelist: Iterable[str] = (),
    *,
    exe_path: str | None = None,
    is_elevated: bool = False,
    require_verified_identity: bool = False,
) -> tuple[str, str]:
    """Return a protection tier, failing closed for unverified identities."""
    norm = normalize_exe(exe_name)
    if pid == self_pid or norm == "winpulse.exe":
        return "system", "WinPulse self-protection"
    if pid in (0, 4) or norm == "applicationframehost.exe":
        return "system", "Windows system or shared host process"
    if norm in IMMUTABLE_SYSTEM_PROCESSES:
        return "system", "Critical Windows system component"

    if exe_path:
        normalized_path = ntpath.normpath(exe_path).casefold()
        if "\\windows\\system32\\" in normalized_path or "\\windows\\syswow64\\" in normalized_path:
            return "system", "Windows system directory"
    if is_elevated:
        return "system", "Elevated process requires explicit review"
    if require_verified_identity and not exe_path:
        return "system", "Unverified process identity"

    whitelist_set = {normalize_exe(item) for item in user_whitelist if item.strip()}
    if norm in whitelist_set:
        return "whitelisted", "User Safeguard Whitelist"
    return "closable", ""


@lru_cache(maxsize=1)
def _kernel32():
    if os.name != "nt":
        return None
    library = ctypes.WinDLL("kernel32", use_last_error=True)
    library.GetFileAttributesW.argtypes = [wintypes.LPCWSTR]
    library.GetFileAttributesW.restype = wintypes.DWORD
    return library


def is_reparse_point(path: str | Path) -> bool:
    """Return whether path is a symlink/reparse point; never hide query errors."""
    p = Path(path)
    if p.is_symlink():
        return True
    library = _kernel32()
    if library is None:
        return False
    attrs = library.GetFileAttributesW(str(p))
    if attrs == INVALID_FILE_ATTRIBUTES:
        error = ctypes.get_last_error()
        raise OSError(error, f"GetFileAttributesW failed for {p}")
    return bool(attrs & FILE_ATTRIBUTE_REPARSE_POINT)


def assert_no_reparse_components(path: str | Path) -> None:
    p = Path(path)
    if not p.is_absolute():
        raise ValueError(f"Path must be absolute: {p}")
    current = Path(p.anchor)
    for part in p.parts[1:]:
        if part == "..":
            raise ValueError(f"Parent traversal is not allowed: {p}")
        current = current / part
        if is_reparse_point(current):
            raise ValueError(f"Reparse point in path: {current}")


def validate_path_within(path: str | Path, allowed_root: str | Path, *, exact: bool = False) -> Path:
    """Validate an existing path and its containment before scanning/deletion."""
    candidate = Path(path)
    base = Path(allowed_root)
    assert_no_reparse_components(candidate)
    assert_no_reparse_components(base)
    resolved_candidate = candidate.resolve(strict=True)
    resolved_base = base.resolve(strict=True)
    contained = resolved_candidate == resolved_base or resolved_base in resolved_candidate.parents
    if (exact and resolved_candidate != resolved_base) or (not exact and not contained):
        raise ValueError(f"Path escaped allowed root: {candidate}")
    return candidate


def _valid_profile_name(name: object) -> bool:
    if not isinstance(name, str) or not name or name in {".", ".."}:
        return False
    if Path(name).is_absolute() or ntpath.isabs(name):
        return False
    return "/" not in name and "\\" not in name


def discover_chromium_cache_paths(user_data_dir: str | Path) -> list[Path]:
    """Discover only validated cache directories below a Chromium User Data directory."""
    base = Path(user_data_dir)
    try:
        if not base.is_absolute() or not base.is_dir() or is_reparse_point(base):
            return []
        local_state = base / "Local State"
        profile_names: set[str] = set()
        if local_state.exists():
            if is_reparse_point(local_state) or not local_state.is_file():
                return []
            data = json.loads(local_state.read_text(encoding="utf-8"))
            if not isinstance(data, dict):
                return []
            profile = data.get("profile", {})
            info_cache = profile.get("info_cache", {}) if isinstance(profile, dict) else {}
            if isinstance(info_cache, dict):
                profile_names.update(key for key in info_cache if _valid_profile_name(key))
        else:
            for child in base.iterdir():
                if child.name == "Default" or child.name.startswith("Profile "):
                    if child.is_dir() and not is_reparse_point(child):
                        profile_names.add(child.name)
    except (OSError, json.JSONDecodeError, TypeError, ValueError):
        return []

    cache_paths: list[Path] = []
    for profile_name in sorted(profile_names):
        try:
            profile_dir = base / profile_name
            validate_path_within(profile_dir, base)
            if not profile_dir.is_dir():
                continue
            for sub in SAFE_BROWSER_CACHE_SUBDIRS:
                target = profile_dir / sub
                try:
                    # Missing optional cache directories are normal. Validate each
                    # candidate independently so an absent sibling does not hide
                    # other safe cache directories.
                    if not target.exists() and not target.is_symlink():
                        continue
                    validate_path_within(target, base)
                    if target.is_dir() and not is_reparse_point(target):
                        cache_paths.append(target)
                except (OSError, ValueError):
                    continue
        except (OSError, ValueError):
            continue
    return cache_paths


def _raise_walk_error(error: OSError) -> None:
    raise error


def discover_dev_cache_paths(workspace_roots: Iterable[str | Path], max_depth: int = 3) -> list[Path]:
    """Find caches without following links and without exceeding max_depth."""
    if max_depth < 0:
        raise ValueError("max_depth must be non-negative")
    discovered: list[Path] = []
    for raw_root in workspace_roots:
        root = Path(raw_root)
        if not root.is_absolute():
            raise ValueError(f"Workspace root must be absolute: {root}")
        if not root.is_dir() or is_reparse_point(root):
            continue
        base_depth = len(root.parts)
        for dirpath, dirnames, _ in os.walk(
            root,
            topdown=True,
            followlinks=False,
            onerror=_raise_walk_error,
        ):
            current = Path(dirpath)
            relative_depth = len(current.parts) - base_depth
            if relative_depth >= max_depth or is_reparse_point(current):
                dirnames[:] = []
                continue

            if current.name == "node_modules":
                nm_cache = current / ".cache"
                if nm_cache.is_dir() and not is_reparse_point(nm_cache):
                    discovered.append(nm_cache)
                dirnames[:] = []
                continue

            next_dirs: list[str] = []
            for name in dirnames:
                child = current / name
                if is_reparse_point(child):
                    continue
                if name in DEV_CACHE_DIR_NAMES:
                    discovered.append(child)
                elif name not in {".git", ".venv", "venv"}:
                    next_dirs.append(name)
            dirnames[:] = next_dirs

    unique: dict[str, Path] = {}
    for path in discovered:
        unique[os.path.normcase(str(path))] = path
    return list(unique.values())


_PROTECTION_RANK = {"closable": 0, "whitelisted": 1, "system": 2}


def group_processes_by_app(
    entries: Iterable[RawWindowEntry],
    process_ram_by_exe: dict[str, tuple[list[int], float]],
    self_pid: int,
    user_whitelist: Iterable[str] = (),
) -> list[GroupedDesktopApp]:
    """Group display data while retaining only verified, actionable identities."""
    grouped: dict[str, GroupedDesktopApp] = {}
    for win in entries:
        norm_exe = normalize_exe(win.exe_name)
        if not norm_exe:
            continue
        tier, reason = is_protected_process(
            norm_exe,
            win.pid,
            self_pid,
            user_whitelist,
            exe_path=win.exe_path,
            is_elevated=win.is_elevated,
            require_verified_identity=True,
        )
        if tier == "system" or win.identity is None:
            continue

        key = os.path.normcase(win.exe_path or norm_exe).casefold()
        all_pids, summed_ram = process_ram_by_exe.get(key, ([win.pid], win.ram_mb))
        if key not in grouped:
            friendly_map = {
                "chrome.exe": "Google Chrome",
                "msedge.exe": "Microsoft Edge",
                "code.exe": "Visual Studio Code",
                "discord.exe": "Discord",
                "ms-teams.exe": "Microsoft Teams",
                "spotify.exe": "Spotify",
            }
            display = friendly_map.get(norm_exe) or win.title.split(" - ")[-1].strip() or win.exe_name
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
                identities=[win.identity],
                window_pids={win.hwnd: win.pid},
            )
        else:
            app = grouped[key]
            if win.hwnd not in app.hwnds:
                app.hwnds.append(win.hwnd)
            if win.title and win.title not in app.titles:
                app.titles.append(win.title)
            if win.identity not in app.identities:
                app.identities.append(win.identity)
            app.window_pids[win.hwnd] = win.pid
            app.is_uwp = app.is_uwp or win.is_uwp
            app.is_elevated = app.is_elevated or win.is_elevated
            if _PROTECTION_RANK[tier] > _PROTECTION_RANK[app.protection_tier]:
                app.protection_tier = tier
                app.protection_reason = reason

    return sorted(grouped.values(), key=lambda app: app.total_ram_mb, reverse=True)


def build_scan_tree_model(reports: Iterable[object]) -> list[ScanTreeNode]:
    nodes: list[ScanTreeNode] = []
    for report in reports:
        target_id = getattr(report, "target_id", "")
        label = getattr(report, "label", target_id)
        estimated_bytes = int(getattr(report, "estimated_bytes", 0))
        file_count = int(getattr(report, "file_count", 0))
        reparse_skipped = int(getattr(report, "reparse_skipped", 0))
        blocked = bool(getattr(report, "blocked_by_running_browser", False))
        requires_admin = bool(getattr(report, "requires_admin", False))
        errors = list(getattr(report, "errors", []))
        paths = list(getattr(report, "paths", []))

        notes: list[str] = []
        if blocked:
            notes.append("Blocked (browser running)")
        if requires_admin:
            notes.append("Requires Admin UAC")
        if reparse_skipped:
            notes.append(f"{reparse_skipped} reparse skipped")
        if errors:
            notes.append(f"{len(errors)} error(s)")
        status_note = " · ".join(notes) if notes else "Ready"

        children = [
            ScanTreeChild(
                label=str(path),
                detail="Browser locked" if blocked else "Queued for clean",
                status="blocked" if blocked else "ready",
            )
            for path in paths
        ]
        if reparse_skipped:
            children.append(ScanTreeChild(
                label=f"Skipped {reparse_skipped} NTFS reparse point(s)",
                detail="Junction / symlink guard",
                status="reparse_skipped",
            ))
        nodes.append(ScanTreeNode(
            target_id=target_id,
            title=label,
            size_mb=round(estimated_bytes / (1024 * 1024), 2),
            file_count=file_count,
            status_note=status_note,
            children=tuple(children),
        ))
    return nodes
