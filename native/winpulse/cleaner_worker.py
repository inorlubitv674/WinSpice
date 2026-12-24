from __future__ import annotations

import errno
import json
import os
import stat
import tempfile
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Callable

import psutil

from winpulse.os_hooks import empty_recycle_bin, is_admin
from winpulse.safety_filter import (
    CHROMIUM_BROWSERS,
    assert_no_reparse_components,
    discover_chromium_cache_paths,
    discover_dev_cache_paths,
    is_reparse_point,
)
from winpulse.settings_store import get_audit_logger

ADMIN_REQUIRED_TARGETS: frozenset[str] = frozenset({
    "system_temp",
    "prefetch",
    "delivery_opt",
    "crash_dumps",
    "windows_update",
})

TARGET_LABELS: dict[str, str] = {
    "user_temp": "User Temp (%TEMP%)",
    "system_temp": "System Temp",
    "prefetch": "Windows Prefetch (Optional)",
    "chrome": "Google Chrome Caches",
    "edge": "Microsoft Edge Caches",
    "brave": "Brave Caches",
    "vivaldi": "Vivaldi Caches",
    "opera": "Opera Caches",
    "dev_caches": "Developer Caches",
    "delivery_opt": "Windows Delivery Optimization Cache",
    "crash_dumps": "Windows & App Crash Dumps",
    "windows_update": "Windows Update Download Cache",
    "thumbcache": "Windows Thumbnail Cache",
    "recycle_bin": "Windows Recycle Bin",
}

CancelCheck = Callable[[], bool] | None


class CleanerError(ValueError):
    pass


class CleanerCancelled(CleanerError):
    pass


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
    errors: list[str] = field(default_factory=list)
    # Private transaction data is serialized with the manifest. It prevents a
    # later target selection or a newly resolved path from changing the clean.
    scan_roots: list[str] = field(default_factory=list, repr=False)
    file_paths: list[str] = field(default_factory=list, repr=False)
    directory_paths: list[str] = field(default_factory=list, repr=False)


@dataclass
class CleanOutcome:
    freed_bytes: int = 0
    deleted_files: int = 0
    skipped_locked: int = 0
    skipped_reparse: int = 0
    skipped_permission: int = 0
    skipped_other: int = 0
    errors: list[str] = field(default_factory=list)
    blocked: list[str] = field(default_factory=list)


@dataclass
class ScanManifest:
    reports: list[ScanTargetReport]

    def filtered(self, target_ids: list[str]) -> "ScanManifest":
        if len(target_ids) != len(set(target_ids)):
            raise CleanerError("Duplicate requested cleanup target")
        allowed = set(target_ids)
        reports = [report for report in self.reports if report.target_id in allowed]
        if len(reports) != len(allowed) or {report.target_id for report in reports} != allowed:
            raise CleanerError("Scan manifest does not contain every requested target exactly once")
        return ScanManifest(reports)

    def to_dict(self) -> dict[str, object]:
        return {"version": 1, "reports": [asdict(report) for report in self.reports]}

    @classmethod
    def from_dict(cls, value: object) -> "ScanManifest":
        if not isinstance(value, dict) or value.get("version") != 1:
            raise CleanerError("Unsupported scan manifest")
        raw_reports = value.get("reports")
        if not isinstance(raw_reports, list):
            raise CleanerError("Scan manifest reports must be a list")
        reports: list[ScanTargetReport] = []
        fields = {
            "target_id", "label", "requires_admin", "estimated_bytes", "file_count",
            "reparse_skipped", "blocked_by_running_browser", "paths", "errors",
            "scan_roots", "file_paths", "directory_paths",
        }
        for raw in raw_reports:
            if not isinstance(raw, dict) or not set(raw).issubset(fields):
                raise CleanerError("Malformed scan manifest report")
            try:
                report = ScanTargetReport(**raw)
            except TypeError as exc:
                raise CleanerError("Malformed scan manifest report") from exc
            if not isinstance(report.target_id, str) or report.target_id not in TARGET_LABELS:
                raise CleanerError(f"Unknown cleanup target in manifest: {report.target_id}")
            for name in ("paths", "errors", "scan_roots", "file_paths", "directory_paths"):
                items = getattr(report, name)
                if not isinstance(items, list) or any(not isinstance(item, str) for item in items):
                    raise CleanerError(f"Manifest field {name} must contain strings")
            for name in ("estimated_bytes", "file_count", "reparse_skipped"):
                number = getattr(report, name)
                if type(number) is not int or number < 0:
                    raise CleanerError(f"Manifest field {name} must be a non-negative integer")
            if type(report.requires_admin) is not bool or type(report.blocked_by_running_browser) is not bool:
                raise CleanerError("Manifest boolean fields are malformed")
            if not isinstance(report.label, str):
                raise CleanerError("Manifest label must be a string")
            if report.target_id in {item.target_id for item in reports}:
                raise CleanerError(f"Duplicate cleanup target in manifest: {report.target_id}")
            reports.append(report)
        return cls(reports)


def get_running_browsers() -> set[str]:
    running: set[str] = set()
    exe_map = {
        "chrome.exe": "chrome",
        "msedge.exe": "edge",
        "brave.exe": "brave",
        "vivaldi.exe": "vivaldi",
        "opera.exe": "opera",
    }
    inspection_failed = False
    try:
        processes = psutil.process_iter(["name"])
        for process in processes:
            try:
                raw_name = process.info.get("name")
                if not raw_name:
                    inspection_failed = True
                    continue
                name = raw_name.casefold()
                if name in exe_map:
                    running.add(exe_map[name])
            except (psutil.Error, OSError, AttributeError):
                inspection_failed = True
    except (psutil.Error, OSError):
        inspection_failed = True
    if inspection_failed:
        # Fail closed: an unknown process state must not enable deletion.
        running.update(exe_map.values())
    return running


def _required_env_path(*names: str) -> Path:
    values = [os.environ.get(name) for name in names if os.environ.get(name)]
    if not values:
        raise CleanerError(f"Required Windows path variable is missing: {'/'.join(names)}")
    for value in values:
        if not Path(value).is_absolute():
            raise CleanerError(f"Windows path variable {names} must be absolute")
    return Path(values[0])


def _root(path: Path) -> Path:
    if not path.is_absolute() or path == Path(path.anchor):
        raise CleanerError(f"Unsafe cleanup root: {path}")
    try:
        if path.exists() or path.is_symlink():
            assert_no_reparse_components(path)
            resolved = path.resolve(strict=True)
            denied = {
                Path(path.anchor).resolve(),
                Path.home().resolve(),
                Path.cwd().resolve(),
            }
            if resolved in denied:
                raise CleanerError(f"Refusing to clean a home, drive, or working directory: {path}")
    except CleanerError:
        raise
    except OSError as exc:
        raise CleanerError(f"Cannot validate cleanup root {path}: {exc}") from exc
    return path


def _validate_browser_base(base: Path) -> None:
    if not base.is_absolute() or not base.is_dir() or is_reparse_point(base):
        raise CleanerError(f"Chromium User Data directory is missing or unsafe: {base}")
    local_state = base / "Local State"
    if local_state.exists():
        if is_reparse_point(local_state) or not local_state.is_file():
            raise CleanerError(f"Chromium Local State is unsafe: {local_state}")
        try:
            data = json.loads(local_state.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise CleanerError(f"Cannot read Chromium Local State: {exc}") from exc
        if not isinstance(data, dict):
            raise CleanerError("Chromium Local State must contain a JSON object")


def resolve_target_paths(target_id: str, dev_roots: list[str] | None = None) -> list[Path]:
    if target_id not in TARGET_LABELS:
        raise CleanerError(f"Unknown cleanup target: {target_id}")
    if target_id == "recycle_bin":
        return []

    if target_id == "user_temp":
        return [_root(_required_env_path("TEMP", "TMP"))]

    windows_dir = _required_env_path("WINDIR", "SystemRoot")
    if target_id == "system_temp":
        return [_root(windows_dir / "Temp")]
    if target_id == "prefetch":
        return [_root(windows_dir / "Prefetch")]
    if target_id in CHROMIUM_BROWSERS:
        local_app = _required_env_path("LOCALAPPDATA")
        base = local_app.joinpath(*CHROMIUM_BROWSERS[target_id])
        _validate_browser_base(base)
        return [_root(path) for path in discover_chromium_cache_paths(base)]
    if target_id == "dev_caches":
        roots = dev_roots if dev_roots is not None else [str(Path.home() / "Projects")]
        if not roots:
            raise CleanerError("No developer workspace roots were configured")
        for raw_root in roots:
            root = Path(raw_root)
            if not root.is_absolute() or not root.is_dir():
                raise CleanerError(f"Developer workspace root is missing or relative: {root}")
        paths = discover_dev_cache_paths(roots)
        local_app = _required_env_path("LOCALAPPDATA")
        app_data = _required_env_path("APPDATA")
        for npm_dir in (local_app / "npm-cache", app_data / "npm-cache"):
            if npm_dir.is_dir() and not is_reparse_point(npm_dir):
                paths.append(_root(npm_dir))
        return [_root(path) for path in paths]
    if target_id == "delivery_opt":
        return [
            _root(windows_dir / "SoftwareDistribution" / "DeliveryOptimization" / "Cache"),
            _root(windows_dir / "ServiceProfiles" / "NetworkService" / "AppData" / "Local" / "Microsoft" / "Windows" / "DeliveryOptimization" / "Cache"),
        ]
    if target_id == "crash_dumps":
        local_app = _required_env_path("LOCALAPPDATA")
        return [_root(local_app / "CrashDumps"), _root(windows_dir / "Minidump")]
    if target_id == "windows_update":
        return [_root(windows_dir / "SoftwareDistribution" / "Download")]
    if target_id == "thumbcache":
        local_app = _required_env_path("LOCALAPPDATA")
        explorer_dir = local_app / "Microsoft" / "Windows" / "Explorer"
        if not explorer_dir.is_dir():
            return []
        return [_root(path) for path in explorer_dir.glob("thumbcache_*.db") if not is_reparse_point(path)]
    return []


def _check_cancel(cancel_check: CancelCheck) -> None:
    if cancel_check is not None and cancel_check():
        raise CleanerCancelled("Operation cancelled")


def _measure_dir(
    root: Path,
    errors: list[str],
    file_paths: list[str],
    directory_paths: list[str],
    cancel_check: CancelCheck = None,
) -> tuple[int, int, int]:
    total_bytes = 0
    file_count = 0
    reparse_skipped = 0

    def visit(directory: Path) -> None:
        nonlocal total_bytes, file_count, reparse_skipped
        _check_cancel(cancel_check)
        if is_reparse_point(directory):
            reparse_skipped += 1
            return
        with os.scandir(directory) as entries:
            for entry in entries:
                _check_cancel(cancel_check)
                path = Path(entry.path)
                try:
                    if is_reparse_point(path):
                        reparse_skipped += 1
                        continue
                    if entry.is_dir(follow_symlinks=False):
                        directory_paths.append(str(path))
                        visit(path)
                    elif entry.is_file(follow_symlinks=False):
                        info = entry.stat(follow_symlinks=False)
                        total_bytes += info.st_size
                        file_count += 1
                        file_paths.append(str(path))
                except OSError as exc:
                    errors.append(f"Cannot inspect {path}: {exc}")

    try:
        visit(root)
    except OSError as exc:
        errors.append(f"Cannot scan {root}: {exc}")
    return total_bytes, file_count, reparse_skipped


def scan_targets(
    target_ids: list[str],
    dev_roots: list[str] | None = None,
    cancel_check: CancelCheck = None,
) -> list[ScanTargetReport]:
    running = get_running_browsers()
    reports: list[ScanTargetReport] = []
    for target_id in target_ids:
        _check_cancel(cancel_check)
        report = ScanTargetReport(
            target_id=target_id,
            label=TARGET_LABELS.get(target_id, target_id),
            requires_admin=target_id in ADMIN_REQUIRED_TARGETS,
            blocked_by_running_browser=target_id in running,
        )
        reports.append(report)
        if target_id not in TARGET_LABELS:
            report.errors.append(f"Unknown cleanup target: {target_id}")
            continue
        try:
            paths = resolve_target_paths(target_id, dev_roots)
            report.scan_roots = [str(path) for path in paths]
        except (CleanerError, OSError, ValueError) as exc:
            report.errors.append(str(exc))
            continue
        for path in paths:
            _check_cancel(cancel_check)
            try:
                info = path.lstat()
            except FileNotFoundError:
                continue
            except OSError as exc:
                report.errors.append(f"Cannot inspect {path}: {exc}")
                continue
            try:
                _root(path)
                if stat.S_ISLNK(info.st_mode) or is_reparse_point(path):
                    report.reparse_skipped += 1
                    continue
                report.paths.append(str(path))
                if stat.S_ISREG(info.st_mode):
                    report.file_paths.append(str(path))
                    report.estimated_bytes += info.st_size
                    report.file_count += 1
                elif stat.S_ISDIR(info.st_mode):
                    # _measure_dir records nested directories only. Never remove
                    # the target root itself; it defines the cleanup boundary.
                    size, count, reparse = _measure_dir(
                        path, report.errors, report.file_paths, report.directory_paths, cancel_check
                    )
                    report.estimated_bytes += size
                    report.file_count += count
                    report.reparse_skipped += reparse
                else:
                    report.errors.append(f"Unsupported file type skipped: {path}")
            except CleanerCancelled:
                raise
            except (CleanerError, OSError, ValueError) as exc:
                report.errors.append(f"Unsafe path skipped: {path}: {exc}")
    return reports


def scan_manifest(
    target_ids: list[str],
    dev_roots: list[str] | None = None,
    cancel_check: CancelCheck = None,
) -> ScanManifest:
    return ScanManifest(scan_targets(target_ids, dev_roots, cancel_check))


def _record_error(outcome: CleanOutcome | ScanTargetReport, message: str) -> None:
    outcome.errors.append(message)


def _delete_file(path: Path, outcome: CleanOutcome, logger) -> None:
    try:
        if is_reparse_point(path):
            outcome.skipped_reparse += 1
            logger.info("SKIP_REPARSE_FILE | %s", path)
            return
        info = path.lstat()
        if stat.S_ISLNK(info.st_mode) or not stat.S_ISREG(info.st_mode):
            outcome.skipped_other += 1
            outcome.errors.append(f"Unsupported file type skipped: {path}")
            return
        size = info.st_size
        # Recheck the path immediately before unlink; a replaced link is not
        # followed or deleted as a regular file.
        if is_reparse_point(path):
            outcome.skipped_reparse += 1
            return
        path.unlink()
    except FileNotFoundError:
        return
    except PermissionError as exc:
        outcome.skipped_permission += 1
        outcome.errors.append(f"Permission denied: {path}: {exc}")
        logger.warning("SKIP_PERMISSION | %s | %s", path, exc)
        return
    except OSError as exc:
        winerror = getattr(exc, "winerror", None)
        if winerror in {32, 33}:
            outcome.skipped_locked += 1
        else:
            outcome.skipped_other += 1
        outcome.errors.append(f"Delete failed: {path}: {exc}")
        logger.warning("DELETE_ERROR | %s | %s", path, exc)
        return
    outcome.freed_bytes += size
    outcome.deleted_files += 1


def _nonempty_directory_error(exc: OSError) -> bool:
    return (
        getattr(exc, "winerror", None) in {32, 33, 145}
        or exc.errno in {errno.ENOTEMPTY, errno.EEXIST}
    )


def _validate_manifest_path(path: Path, allowed_roots: list[Path]) -> Path:
    if not path.is_absolute():
        raise CleanerError(f"Manifest path must be absolute: {path}")
    assert_no_reparse_components(path)
    resolved_path = path.resolve(strict=True)
    for root in allowed_roots:
        assert_no_reparse_components(root)
        resolved_root = root.resolve(strict=True)
        if resolved_path == resolved_root or resolved_root in resolved_path.parents:
            if path.is_symlink() or is_reparse_point(path):
                raise CleanerError(f"Reparse point in manifest path: {path}")
            return path
    raise CleanerError(f"Manifest path escaped its scanned root: {path}")


def clean_manifest(
    manifest: ScanManifest,
    target_ids: list[str] | None = None,
    cancel_check: CancelCheck = None,
) -> CleanOutcome:
    """Clean exactly the validated files captured by a scan manifest."""
    if not isinstance(manifest, ScanManifest):
        raise CleanerError("A validated scan manifest is required")
    selected = manifest if target_ids is None else manifest.filtered(target_ids)
    seen_targets: set[str] = set()
    for report in selected.reports:
        if report.target_id not in TARGET_LABELS or report.target_id in seen_targets:
            raise CleanerError(f"Invalid or duplicate cleanup target in manifest: {report.target_id}")
        seen_targets.add(report.target_id)
    logger = get_audit_logger()
    running = get_running_browsers()
    outcome = CleanOutcome()
    scan_errors = [
        (report.target_id, error)
        for report in selected.reports
        for error in report.errors
    ]
    if scan_errors:
        # The UI and worker use the same transaction rule: an incomplete scan
        # prevents every deletion in the selected manifest, not just one row.
        outcome.errors.extend(f"Scan: {error}" for _target, error in scan_errors)
        outcome.skipped_other += len(selected.reports)
        logger.warning("CLEAN_ABORTED | scan errors: %s", scan_errors)
        logger.info(
            "CLEAN_SUMMARY | freed_bytes=%d | deleted=%d | locked=%d | reparse=%d | errors=%d",
            outcome.freed_bytes, outcome.deleted_files, outcome.skipped_locked,
            outcome.skipped_reparse, len(outcome.errors),
        )
        return outcome

    for report in selected.reports:
        _check_cancel(cancel_check)
        target_id = report.target_id
        outcome.errors.extend(f"Scan: {error}" for error in report.errors)
        if report.errors:
            # An incomplete scan is not a safe deletion manifest.
            outcome.skipped_other += 1
            logger.warning("CLEAN_SCAN_ERROR | %s | %s", target_id, report.errors)
            continue
        if target_id == "recycle_bin":
            ok, message = empty_recycle_bin()
            logger.info("CLEAN recycle_bin | ok=%s | %s", ok, message)
            if not ok:
                outcome.errors.append(message)
            continue
        if target_id in ADMIN_REQUIRED_TARGETS and not is_admin():
            outcome.skipped_other += 1
            outcome.errors.append(f"{target_id}: administrator elevation is required")
            logger.warning("CLEAN_ELEVATION_REQUIRED | %s", target_id)
            continue
        if target_id in running or report.blocked_by_running_browser:
            outcome.blocked.append(target_id)
            logger.warning("CLEAN_BLOCKED | %s", target_id)
            continue
        try:
            allowed_roots = [_root(Path(value)) for value in report.scan_roots]
        except (CleanerError, OSError, ValueError) as exc:
            outcome.errors.append(f"{target_id}: invalid scan root: {exc}")
            continue

        for file_name in report.file_paths:
            _check_cancel(cancel_check)
            path = Path(file_name)
            try:
                validated = _validate_manifest_path(path, allowed_roots)
                info = validated.lstat()
                if stat.S_ISLNK(info.st_mode) or is_reparse_point(validated):
                    outcome.skipped_reparse += 1
                    continue
                if not stat.S_ISREG(info.st_mode):
                    outcome.skipped_other += 1
                    outcome.errors.append(f"Scanned file changed type: {validated}")
                    continue
                _delete_file(validated, outcome, logger)
            except FileNotFoundError:
                continue
            except (CleanerError, OSError, ValueError) as exc:
                outcome.skipped_other += 1
                outcome.errors.append(f"Unsafe scanned file skipped: {path}: {exc}")

        # Remove only directories present in the scan. Newly created files make
        # rmdir fail safely and remain untouched.
        for directory_name in sorted(report.directory_paths, key=lambda value: len(value), reverse=True):
            _check_cancel(cancel_check)
            directory = Path(directory_name)
            try:
                validated = _validate_manifest_path(directory, allowed_roots)
                if not validated.is_dir() or is_reparse_point(validated):
                    continue
                validated.rmdir()
            except FileNotFoundError:
                continue
            except OSError as exc:
                if not _nonempty_directory_error(exc):
                    outcome.errors.append(f"Cannot remove scanned directory {directory}: {exc}")
            except (CleanerError, ValueError) as exc:
                outcome.errors.append(f"Unsafe scanned directory skipped: {directory}: {exc}")

    logger.info(
        "CLEAN_SUMMARY | freed_bytes=%d | deleted=%d | locked=%d | reparse=%d | errors=%d",
        outcome.freed_bytes,
        outcome.deleted_files,
        outcome.skipped_locked,
        outcome.skipped_reparse,
        len(outcome.errors),
    )
    return outcome


def clean_targets(
    target_ids: list[str],
    allow_locked_browser_skip: bool = False,
    dev_roots: list[str] | None = None,
    cancel_check: CancelCheck = None,
) -> CleanOutcome:
    """Scan and clean as one transaction; the legacy bypass flag is ignored."""
    del allow_locked_browser_skip
    manifest = scan_manifest(target_ids, dev_roots, cancel_check)
    return clean_manifest(manifest, cancel_check=cancel_check)


def _write_result_atomic(result_path: Path, outcome: CleanOutcome) -> None:
    if not result_path.is_absolute():
        raise CleanerError("Result file must be an absolute path")
    result_path.parent.mkdir(parents=True, exist_ok=True)
    assert_no_reparse_components(result_path.parent)
    fd, temporary = tempfile.mkstemp(prefix="wp_result_", suffix=".tmp", dir=str(result_path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(asdict(outcome), handle, indent=2)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, result_path)
    finally:
        try:
            if os.path.exists(temporary):
                os.unlink(temporary)
        except OSError:
            pass


def _path_key(path: str | Path) -> str:
    return os.path.normcase(str(Path(path).absolute()))


def _validated_elevated_manifest(manifest: ScanManifest, targets: list[str]) -> ScanManifest:
    """Bind an elevated request to fixed, administrator-only target roots."""
    if len(targets) != len(set(targets)):
        raise CleanerError("Duplicate elevated target")
    selected = manifest.filtered(targets)
    for report in selected.reports:
        if report.target_id not in ADMIN_REQUIRED_TARGETS or not report.requires_admin:
            raise CleanerError(f"Target is not administrator-restricted: {report.target_id}")
        expected_roots = {_path_key(path) for path in resolve_target_paths(report.target_id)}
        scanned_roots = {_path_key(path) for path in report.scan_roots}
        if not scanned_roots or not scanned_roots.issubset(expected_roots):
            raise CleanerError(f"Manifest roots do not match the fixed target: {report.target_id}")
    return selected


def run_elevated_cli(targets_csv: str, result_file: str, manifest_file: str = "") -> int:
    if not result_file or not manifest_file or not is_admin():
        return 2
    targets = [item.strip() for item in targets_csv.split(",") if item.strip()]
    if not targets or any(target not in ADMIN_REQUIRED_TARGETS for target in targets):
        return 2
    try:
        manifest_path = Path(manifest_file)
        if not manifest_path.is_absolute():
            return 2
        manifest = ScanManifest.from_dict(json.loads(manifest_path.read_text(encoding="utf-8")))
        selected = _validated_elevated_manifest(manifest, targets)
        outcome = clean_manifest(selected)
        _write_result_atomic(Path(result_file), outcome)
    except Exception as exc:
        get_audit_logger().error("ELEVATED_CLEAN_FAILED | %s", exc)
        return 2
    return 0 if not outcome.errors and not outcome.blocked else 1
