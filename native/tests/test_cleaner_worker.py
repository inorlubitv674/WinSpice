from __future__ import annotations

import os
from pathlib import Path

import pytest

from winpulse import cleaner_worker
from winpulse.cleaner_worker import (
    CleanerError,
    CleanOutcome,
    ScanManifest,
    ScanTargetReport,
    clean_manifest,
    clean_targets,
    resolve_target_paths,
    run_elevated_cli,
    scan_manifest,
    _validated_elevated_manifest,
)


class _Logger:
    def info(self, *_args) -> None:
        pass

    def warning(self, *_args) -> None:
        pass

    def error(self, *_args) -> None:
        pass


@pytest.fixture
def windows_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    local = tmp_path / "local"
    roaming = tmp_path / "roaming"
    windows = tmp_path / "windows"
    temp = tmp_path / "temp"
    for directory in (local, roaming, windows, temp):
        directory.mkdir()
    monkeypatch.setenv("LOCALAPPDATA", str(local))
    monkeypatch.setenv("APPDATA", str(roaming))
    monkeypatch.setenv("WINDIR", str(windows))
    monkeypatch.setenv("SystemRoot", str(windows))
    monkeypatch.setenv("TEMP", str(temp))
    monkeypatch.setenv("TMP", str(temp))
    monkeypatch.setenv("SystemDrive", str(tmp_path.anchor))
    return {"local": local, "roaming": roaming, "windows": windows, "temp": temp}


def test_missing_temp_fails_closed(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("TEMP", raising=False)
    monkeypatch.delenv("TMP", raising=False)
    monkeypatch.chdir(tmp_path)
    sentinel = tmp_path / "keep.txt"
    sentinel.write_text("keep", encoding="utf-8")
    with pytest.raises(CleanerError):
        resolve_target_paths("user_temp")
    outcome = clean_targets(["user_temp"])
    assert outcome.errors
    assert sentinel.exists()


def test_root_symlink_is_not_traversed(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, windows_env) -> None:
    outside = tmp_path / "outside"
    nested = outside / "nested"
    nested.mkdir(parents=True)
    sentinel = nested / "keep.txt"
    sentinel.write_text("keep", encoding="utf-8")
    link = tmp_path / "temp-link"
    link.symlink_to(outside, target_is_directory=True)
    monkeypatch.setenv("TEMP", str(link))
    monkeypatch.setenv("TMP", str(link))
    outcome = clean_targets(["user_temp"])
    assert outcome.errors or outcome.skipped_reparse
    assert sentinel.exists()


def test_nested_symlink_is_preserved(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, windows_env) -> None:
    temp = windows_env["temp"]
    (temp / "delete.txt").write_text("delete", encoding="utf-8")
    outside = tmp_path / "outside"
    outside.mkdir()
    sentinel = outside / "keep.txt"
    sentinel.write_text("keep", encoding="utf-8")
    (temp / "link").symlink_to(outside, target_is_directory=True)
    outcome = clean_targets(["user_temp"])
    assert not (temp / "delete.txt").exists()
    assert sentinel.exists()
    assert (temp / "link").is_symlink()


def test_running_browser_cannot_be_bypassed(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    cache = tmp_path / "cache"
    cache.mkdir()
    sentinel = cache / "keep.txt"
    sentinel.write_text("keep", encoding="utf-8")
    monkeypatch.setattr(cleaner_worker, "get_running_browsers", lambda: {"chrome"})
    monkeypatch.setattr(cleaner_worker, "resolve_target_paths", lambda *_args, **_kwargs: [cache])
    outcome = clean_targets(["chrome"], allow_locked_browser_skip=True)
    assert outcome.blocked == ["chrome"]
    assert sentinel.exists()


def test_permission_error_is_structured(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    path = tmp_path / "locked.txt"
    path.write_text("locked", encoding="utf-8")
    outcome = CleanOutcome()

    def deny(_self):
        raise PermissionError(13, "denied")

    monkeypatch.setattr(Path, "unlink", deny)
    cleaner_worker._delete_file(path, outcome, _Logger())
    assert outcome.skipped_permission == 1
    assert outcome.skipped_locked == 0
    assert outcome.errors


def test_elevated_cli_rejects_non_admin_target(tmp_path: Path) -> None:
    result = tmp_path / "result.json"
    assert run_elevated_cli("user_temp", str(result)) == 2
    assert not result.exists()


def test_elevated_cli_requires_a_manifest(tmp_path: Path) -> None:
    assert run_elevated_cli("system_temp", str(tmp_path / "result.json")) == 2


def test_clean_uses_scan_snapshot_not_new_files(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, windows_env) -> None:
    monkeypatch.setattr(cleaner_worker, "get_running_browsers", lambda: set())
    temp = windows_env["temp"]
    scanned = temp / "scanned.txt"
    scanned.write_text("delete me", encoding="utf-8")
    manifest = scan_manifest(["user_temp"])
    created_later = temp / "created-later.txt"
    created_later.write_text("keep me", encoding="utf-8")
    outcome = clean_manifest(manifest)
    assert not scanned.exists()
    assert created_later.exists()
    assert outcome.deleted_files == 1


def test_manifest_path_escape_is_refused(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, windows_env) -> None:
    monkeypatch.setattr(cleaner_worker, "get_running_browsers", lambda: set())
    temp = windows_env["temp"]
    outside = tmp_path / "outside.txt"
    outside.write_text("keep", encoding="utf-8")
    manifest = ScanManifest([ScanTargetReport(
        target_id="user_temp", label="User Temp", requires_admin=False,
        scan_roots=[str(temp)], file_paths=[str(outside)],
    )])
    outcome = clean_manifest(manifest)
    assert outside.exists()
    assert outcome.errors


def test_missing_browser_profile_is_an_error(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, windows_env) -> None:
    monkeypatch.setattr(cleaner_worker, "get_running_browsers", lambda: set())
    report = scan_manifest(["chrome"]).reports[0]
    assert report.errors
    assert report.file_paths == []


def test_admin_target_cannot_clean_without_elevation(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, windows_env) -> None:
    monkeypatch.setattr(cleaner_worker, "is_admin", lambda: False)
    monkeypatch.setattr(cleaner_worker, "get_running_browsers", lambda: set())
    target = windows_env["windows"] / "Temp"
    target.mkdir()
    sentinel = target / "keep.txt"
    sentinel.write_text("keep", encoding="utf-8")
    manifest = ScanManifest([ScanTargetReport(
        target_id="system_temp", label="System Temp", requires_admin=True,
        scan_roots=[str(target)], file_paths=[str(sentinel)],
    )])
    outcome = clean_manifest(manifest)
    assert sentinel.exists()
    assert any("elevation" in error for error in outcome.errors)


def test_any_scan_error_blocks_whole_manifest(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, windows_env) -> None:
    monkeypatch.setattr(cleaner_worker, "get_running_browsers", lambda: set())
    temp = windows_env["temp"]
    scanned = temp / "keep.txt"
    scanned.write_text("keep", encoding="utf-8")
    manifest = ScanManifest([
        ScanTargetReport(
            target_id="user_temp", label="User Temp", requires_admin=False,
            scan_roots=[str(temp)], file_paths=[str(scanned)],
        ),
        ScanTargetReport(target_id="chrome", label="Chrome", requires_admin=False, errors=["incomplete"]),
    ])
    outcome = clean_manifest(manifest)
    assert scanned.exists()
    assert outcome.deleted_files == 0
    assert outcome.errors


def test_clean_preserves_scan_root_directory(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, windows_env) -> None:
    monkeypatch.setattr(cleaner_worker, "get_running_browsers", lambda: set())
    temp = windows_env["temp"]
    (temp / "delete.txt").write_text("delete", encoding="utf-8")
    manifest = scan_manifest(["user_temp"])
    outcome = clean_manifest(manifest)
    assert temp.is_dir()
    assert not (temp / "delete.txt").exists()
    assert outcome.deleted_files == 1


def test_manifest_rejects_duplicate_targets(tmp_path: Path) -> None:
    report = ScanTargetReport(target_id="user_temp", label="User Temp", requires_admin=False)
    with pytest.raises(CleanerError):
        ScanManifest.from_dict({"version": 1, "reports": [report.__dict__, report.__dict__]})


def test_elevated_manifest_rejects_unrelated_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, windows_env) -> None:
    expected = windows_env["windows"] / "Temp"
    monkeypatch.setattr(cleaner_worker, "resolve_target_paths", lambda _target: [expected])
    manifest = ScanManifest([ScanTargetReport(
        target_id="system_temp", label="System Temp", requires_admin=True,
        scan_roots=[str(tmp_path)], file_paths=[],
    )])
    with pytest.raises(CleanerError):
        _validated_elevated_manifest(manifest, ["system_temp"])
