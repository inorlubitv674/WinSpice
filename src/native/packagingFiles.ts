import type { NativeFile } from './types';

export const PACKAGING_AND_TEST_FILES: NativeFile[] = [
  {
    path: 'tests/test_safety_filter.py',
    category: 'Tests',
    description:
      'Automated pytest suite covering self-PID & ApplicationFrameHost shields, multi-process RAM grouping, dev cache discovery, QTreeWidget scan models, MSIX GetCurrentPackageFullName detection, and alert threshold persistence.',
    language: 'python',
    content: `import json
from pathlib import Path
from types import SimpleNamespace

from winpulse import os_hooks
from winpulse.cleaner_worker import ScanTargetReport
from winpulse.safety_filter import (
    RawWindowEntry,
    build_scan_tree_model,
    discover_chromium_cache_paths,
    discover_dev_cache_paths,
    group_processes_by_app,
    is_protected_process,
)
from winpulse.settings_store import SettingsStore, WinPulseSettings


def test_self_and_application_frame_host_protected() -> None:
    tier, _ = is_protected_process("WinPulse.exe", pid=999, self_pid=999)
    assert tier == "system"

    tier_uwp, _ = is_protected_process("ApplicationFrameHost.exe", pid=2000, self_pid=999)
    assert tier_uwp == "system"

    tier_user, _ = is_protected_process("notepad.exe", pid=3000, self_pid=999, user_whitelist=["notepad.exe"])
    assert tier_user == "whitelisted"

    tier_free, _ = is_protected_process("discord.exe", pid=4000, self_pid=999)
    assert tier_free == "closable"


def test_multi_process_grouping_sums_ram_and_excludes_system() -> None:
    raw = [
        RawWindowEntry(hwnd=101, pid=10, exe_name="chrome.exe", exe_path=r"C:\\Chrome\\chrome.exe", title="Docs - Google Chrome", ram_mb=220.0),
        RawWindowEntry(hwnd=102, pid=11, exe_name="chrome.exe", exe_path=r"C:\\Chrome\\chrome.exe", title="Mail - Google Chrome", ram_mb=180.0),
        RawWindowEntry(hwnd=103, pid=20, exe_name="ApplicationFrameHost.exe", exe_path=r"C:\\Windows\\System32\\ApplicationFrameHost.exe", title="Host", ram_mb=40.0),
    ]
    ram_map = {r"c:\\chrome\\chrome.exe": ([10, 11, 12, 13], 1125.4)}
    grouped = group_processes_by_app(raw, ram_map, self_pid=999)

    assert len(grouped) == 1
    assert grouped[0].display_name == "Google Chrome"
    assert grouped[0].process_count == 4
    assert grouped[0].total_ram_mb == 1125.4
    assert grouped[0].hwnds == [101, 102]


def test_chromium_local_state_discovery_skips_cookies(tmp_path: Path) -> None:
    user_data = tmp_path / "User Data"
    (user_data / "Default" / "Cache" / "Cache_Data").mkdir(parents=True)
    (user_data / "Profile 1" / "Code Cache").mkdir(parents=True)
    (user_data / "Profile 1" / "Cookies").write_text("sensitive", encoding="utf-8")
    (user_data / "Local State").write_text(
        json.dumps({"profile": {"info_cache": {"Default": {}, "Profile 1": {}}}}),
        encoding="utf-8",
    )

    discovered = discover_chromium_cache_paths(user_data)
    names = [str(p) for p in discovered]
    assert any("Cache_Data" in n for n in names)
    assert any("Code Cache" in n for n in names)
    assert not any("Cookies" in n for n in names)


def test_dev_cache_discovery_targets_only_safe_caches(tmp_path: Path) -> None:
    proj = tmp_path / "app"
    (proj / "__pycache__").mkdir(parents=True)
    (proj / ".pytest_cache").mkdir(parents=True)
    (proj / "node_modules" / ".cache").mkdir(parents=True)
    (proj / "src").mkdir(parents=True)

    caches = discover_dev_cache_paths([tmp_path])
    cache_names = {c.name for c in caches}
    assert "__pycache__" in cache_names
    assert ".pytest_cache" in cache_names
    assert ".cache" in cache_names
    assert "src" not in cache_names


def test_scan_tree_model_builds_parent_and_child_nodes() -> None:
    reports = [
        ScanTargetReport(
            target_id="chrome",
            label="Google Chrome Caches",
            requires_admin=False,
            estimated_bytes=52428800,
            file_count=310,
            reparse_skipped=1,
            blocked_by_running_browser=True,
            paths=[r"C:\\Users\\Alex\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Cache\\Cache_Data"],
        )
    ]
    nodes = build_scan_tree_model(reports)
    assert len(nodes) == 1
    assert nodes[0].size_mb == 50.0
    assert "Blocked (browser running)" in nodes[0].status_note
    assert "1 reparse skipped" in nodes[0].status_note
    assert any(c.status == "blocked" for c in nodes[0].children)
    assert any(c.status == "reparse_skipped" for c in nodes[0].children)


def test_msix_identity_detection_unpackaged_and_packaged(monkeypatch) -> None:
    # Unpackaged (non-Windows or APPMODEL_ERROR_NO_PACKAGE)
    monkeypatch.setattr(os_hooks.os, "name", "posix")
    info_unpackaged = os_hooks.get_msix_identity()
    assert info_unpackaged.is_packaged is False
    assert info_unpackaged.startup_mechanism == "HKCU Run Registry"

    # Simulated packaged MSIX Windows runtime
    def fake_get_pkg(length_ptr, buf):
        if buf is None:
            length_ptr._obj.value = 32
            return 122  # ERROR_INSUFFICIENT_BUFFER
        buf.value = "WinPulse.Desktop_1.2.0.0_x64__abc123"
        return 0

    fake_kernel32 = SimpleNamespace(GetCurrentPackageFullName=fake_get_pkg)
    fake_windll = SimpleNamespace(kernel32=fake_kernel32)
    monkeypatch.setattr(os_hooks.os, "name", "nt")
    monkeypatch.setattr(os_hooks.ctypes, "windll", fake_windll, raising=False)

    info_packaged = os_hooks.get_msix_identity()
    assert info_packaged.is_packaged is True
    assert info_packaged.startup_mechanism == "MSIX StartupTask"
    assert "WinPulse.Desktop" in info_packaged.package_full_name


def test_settings_store_thresholds_roundtrip_and_corruption_recovery(tmp_path: Path) -> None:
    store = SettingsStore(config_dir=tmp_path)
    cfg = WinPulseSettings(
        clean_prefetch=False,
        lifetime_freed_bytes=123456,
        cpu_alert_threshold_pct=92,
        ram_alert_threshold_pct=88,
        low_disk_alert_gb=25.5,
    )
    store.save(cfg)

    loaded = store.load()
    assert loaded.lifetime_freed_bytes == 123456
    assert loaded.clean_prefetch is False
    assert loaded.cpu_alert_threshold_pct == 92
    assert loaded.ram_alert_threshold_pct == 88
    assert loaded.low_disk_alert_gb == 25.5

    store.settings_path.write_text("{corrupt json", encoding="utf-8")
    recovered = store.load()
    assert recovered.clean_user_temp is True
`,
  },
  {
    path: 'requirements.txt',
    category: 'Packaging',
    description: 'Pinned production and test dependencies for Windows 10/11 Python builds.',
    language: 'ini',
    content: `PyQt6==6.7.1
PyQt6-Qt6==6.7.1
psutil==6.0.0
pywin32==306
PyInstaller==6.10.0
pytest==8.3.2
`,
  },
  {
    path: 'winpulse.manifest',
    category: 'Packaging',
    description:
      'Standard-user (asInvoker) Windows UAC manifest with Per-Monitor V2 DPI awareness and Windows 10/11 compatibility.',
    language: 'xml',
    content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity version="1.2.0.0" processorArchitecture="amd64" name="WinPulse.Desktop" type="win32"/>
  <description>WinPulse System Monitor and PC Cleaner</description>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
    <security>
      <requestedPrivileges>
        <requestedExecutionLevel level="asInvoker" uiAccess="false"/>
      </requestedPrivileges>
    </security>
  </trustInfo>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1">
    <application>
      <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/>
    </application>
  </compatibility>
  <application xmlns="urn:schemas-microsoft-com:asm.v3">
    <windowsSettings>
      <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness>
    </windowsSettings>
  </application>
</assembly>
`,
  },
  {
    path: 'winpulse.spec',
    category: 'Packaging',
    description:
      'PyInstaller onedir build spec (~1s cold startup, custom WinPulse.ico, upx=False, excluding unused Qt modules).',
    language: 'python',
    content: `# -*- mode: python ; coding: utf-8 -*-

a = Analysis(
    ["winpulse/main.py"],
    pathex=[],
    binaries=[],
    datas=[],
    hiddenimports=["win32timezone"],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        "PyQt6.QtWebEngine",
        "PyQt6.QtWebEngineCore",
        "PyQt6.QtWebEngineWidgets",
        "PyQt6.QtMultimedia",
        "PyQt6.QtBluetooth",
        "tkinter",
    ],
    noarchive=False,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="WinPulse",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    icon="assets/WinPulse.ico",
    manifest="winpulse.manifest",
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    name="WinPulse",
)
`,
  },
  {
    path: 'build.bat',
    category: 'Packaging',
    description:
      'Windows build script: generates WinPulse.ico & MSIX assets, runs pytest suite, builds PyInstaller onedir executable, and prints SHA-256.',
    language: 'batch',
    content: `@echo off
setlocal
echo [1/4] Generating WinPulse.ico and MSIX PNG assets...
python assets\\generate_icons.py
if errorlevel 1 exit /b 1

echo [2/4] Running WinPulse pytest safety suite...
python -m pytest -v
if errorlevel 1 exit /b 1

echo [3/4] Building WinPulse onedir executable (upx=False)...
pyinstaller --clean --noconfirm winpulse.spec
if errorlevel 1 exit /b 1

echo [4/4] Generating SHA-256 verification hash...
certutil -hashfile dist\\WinPulse\\WinPulse.exe SHA256
echo Build complete: dist\\WinPulse\\WinPulse.exe
endlocal
`,
  },
  {
    path: 'README.md',
    category: 'Packaging',
    description:
      'Setup, MSIX & External Location packaging guide, Inno Setup installer steps, font licensing (OFL 1.1), and Windows verification matrix.',
    language: 'markdown',
    content: `# WinPulse — Native Windows Build & MSIX Guide

## Prerequisites
- **Windows 10 version 1903 (Build 18362)** or newer (Windows 11 22H2+ recommended for Mica).
- **Python 3.11 or 3.12 (64-bit)** and **Windows 10/11 SDK** (for \`MakeAppx.exe\` and \`signtool.exe\` when building MSIX).

## Quick Start
\`\`\`bat
python -m venv .venv
.venv\\Scripts\\activate
pip install -r requirements.txt
python assets\\generate_icons.py
python -m pytest -v
python -m winpulse.main
\`\`\`

## Packaging Options
1. **Full MSIX (\`.msix\`)**: Run \`powershell -ExecutionPolicy Bypass -File packaging\\build_msix.ps1\` to pack \`dist\\WinPulse_1.2.0_x64.msix\` with \`runFullTrust\` and \`StartupTask\` identity.
2. **Inno Setup + Packaged with External Location**: Compile \`packaging\\winpulse_setup.iss\` with Inno Setup, then run \`packaging\\register_external_location.ps1\` to attach sparse Windows 11 package identity to the unpacked install.

## Bundling Fonts (SIL OFL 1.1)
Place \`PlusJakartaSans-SemiBold.ttf\`, \`DMSans-Regular.ttf\`, and \`JetBrainsMono-Regular.ttf\` inside \`winpulse/assets/fonts/\` along with their \`OFL.txt\` license file.
`,
  },
];
