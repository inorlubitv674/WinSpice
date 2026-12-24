from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from winpulse import os_hooks
from winpulse.cleaner_worker import ScanTargetReport
from winpulse.safety_filter import (
    GroupedDesktopApp,
    ProcessIdentity,
    RawWindowEntry,
    build_scan_tree_model,
    discover_chromium_cache_paths,
    discover_dev_cache_paths,
    group_processes_by_app,
    is_protected_process,
)
from winpulse.settings_store import SettingsStore, WinPulseSettings


def test_self_system_path_and_elevation_are_protected() -> None:
    assert is_protected_process("WinPulse.exe", pid=999, self_pid=999)[0] == "system"
    assert is_protected_process("ApplicationFrameHost.exe", pid=2000, self_pid=999)[0] == "system"
    assert is_protected_process(
        "notepad.exe",
        pid=3000,
        self_pid=999,
        exe_path=r"C:\Windows\System32\notepad.exe",
        require_verified_identity=True,
    )[0] == "system"
    assert is_protected_process(
        "app.exe",
        pid=3001,
        self_pid=999,
        exe_path=r"C:\Apps\app.exe",
        is_elevated=True,
        require_verified_identity=True,
    )[0] == "system"
    assert is_protected_process("notepad.exe", pid=3002, self_pid=999, user_whitelist=["notepad.exe"])[0] == "whitelisted"
    assert is_protected_process("discord.exe", pid=4000, self_pid=999)[0] == "closable"


def test_grouping_requires_verified_actionable_identity() -> None:
    identity = ProcessIdentity(10, r"c:\chrome\chrome.exe", 123.0)
    raw = [
        RawWindowEntry(101, 10, "chrome.exe", r"C:\Chrome\chrome.exe", "Docs", 220.0, identity=identity),
        RawWindowEntry(102, 11, "chrome.exe", r"C:\Chrome\chrome.exe", "Unverified", 180.0),
    ]
    ram_map = {r"c:\chrome\chrome.exe": ([10, 11], 400.0)}
    grouped = group_processes_by_app(raw, ram_map, self_pid=999)
    assert len(grouped) == 1
    assert grouped[0].identities == [identity]
    assert grouped[0].window_pids == {101: 10}
    assert grouped[0].process_count == 2  # display aggregate only


def test_chromium_discovery_rejects_profile_traversal(tmp_path: Path) -> None:
    base = tmp_path / "User Data"
    outside = tmp_path / "outside"
    (outside / "Default" / "Cache" / "Cache_Data").mkdir(parents=True)
    base.mkdir()
    (base / "Local State").write_text(
        json.dumps({"profile": {"info_cache": {"../outside/Default": {}}}}),
        encoding="utf-8",
    )
    assert discover_chromium_cache_paths(base) == []


def test_chromium_discovery_targets_only_safe_caches(tmp_path: Path) -> None:
    base = tmp_path / "User Data"
    (base / "Default" / "Cache" / "Cache_Data").mkdir(parents=True)
    (base / "Profile 1" / "Code Cache").mkdir(parents=True)
    (base / "Profile 1" / "Cookies").write_text("sensitive", encoding="utf-8")
    (base / "Local State").write_text(
        json.dumps({"profile": {"info_cache": {"Default": {}, "Profile 1": {}}}}),
        encoding="utf-8",
    )
    discovered = discover_chromium_cache_paths(base)
    assert any("Cache_Data" in str(path) for path in discovered)
    assert any("Code Cache" in str(path) for path in discovered)
    assert not any("Cookies" in str(path) for path in discovered)


def test_dev_cache_discovery_enforces_depth_and_skips_links(tmp_path: Path) -> None:
    scan_root = tmp_path / "scan"
    included = scan_root / "a" / "b" / "__pycache__"
    included.mkdir(parents=True)
    too_deep = scan_root / "a" / "b" / "c" / "__pycache__"
    too_deep.mkdir(parents=True)
    external_target = tmp_path / "external" / "__pycache__"
    external_target.mkdir(parents=True)
    link = scan_root / "a" / "link"
    link.symlink_to(external_target, target_is_directory=True)
    discovered = discover_dev_cache_paths([scan_root], max_depth=3)
    assert included in discovered
    assert too_deep not in discovered
    assert external_target not in discovered


def test_scan_tree_model_includes_error_status() -> None:
    report = ScanTargetReport(
        target_id="chrome",
        label="Chrome",
        requires_admin=False,
        estimated_bytes=52428800,
        file_count=10,
        reparse_skipped=1,
        blocked_by_running_browser=True,
        paths=["C:\\cache"],
        errors=["locked"],
    )
    nodes = build_scan_tree_model([report])
    assert nodes[0].size_mb == 50.0
    assert "Blocked" in nodes[0].status_note
    assert "error" in nodes[0].status_note
    assert any(child.status == "blocked" for child in nodes[0].children)


def test_settings_roundtrip_and_malformed_recovery(tmp_path: Path) -> None:
    store = SettingsStore(config_dir=tmp_path)
    settings = WinPulseSettings(lifetime_freed_bytes=123456, cpu_alert_threshold_pct=92)
    store.save(settings)
    assert store.load().lifetime_freed_bytes == 123456
    store.settings_path.write_text("[]", encoding="utf-8")
    assert store.load().cpu_alert_threshold_pct == 90
    store.settings_path.write_text('{"cpu_alert_threshold_pct": "bad"}', encoding="utf-8")
    assert store.load().cpu_alert_threshold_pct == 90


def test_only_window_owned_processes_are_actionable() -> None:
    window_identity = ProcessIdentity(10, r"c:\apps\app.exe", 123.0)
    background_identity = ProcessIdentity(11, r"c:\apps\app.exe", 123.0)
    app = GroupedDesktopApp(
        app_key="app", display_name="App", exe_name="app.exe", exe_path=r"C:\Apps\app.exe",
        identities=[window_identity, background_identity], window_pids={100: 10},
    )
    assert os_hooks._actionable_identities(app) == [window_identity]


def test_settings_warning_is_exposed_for_malformed_json(tmp_path: Path) -> None:
    store = SettingsStore(config_dir=tmp_path)
    store.settings_path.write_text("not json", encoding="utf-8")
    assert store.load().cpu_alert_threshold_pct == 90
    assert store.load_warning and "safe defaults" in store.load_warning


def test_msix_unpackaged_identity_on_non_windows() -> None:
    # Do not mutate global os.name: pathlib and pytest rely on it during a test.
    if os_hooks.os.name != "nt":
        info = os_hooks.get_msix_identity()
        assert info.is_packaged is False
        assert info.is_known is False
        assert info.startup_mechanism == "HKCU Run Registry"
