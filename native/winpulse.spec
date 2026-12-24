# -*- mode: python ; coding: utf-8 -*-

import os

font_datas = []
if os.path.isdir("winpulse/assets/fonts"):
    font_datas.append(("winpulse/assets/fonts", "winpulse/assets/fonts"))

a = Analysis(
    ["winpulse/main.py"],
    pathex=[],
    binaries=[],
    datas=font_datas,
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
