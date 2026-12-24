from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PyQt6.QtGui import QFontDatabase
from PyQt6.QtWidgets import QApplication

from winpulse.cleaner_worker import run_elevated_cli
from winpulse.styles import FLUENT_DARK_QSS
from winpulse.ui_dashboard import WinPulseDashboard
from winpulse.ui_tray import WinPulseTrayController


def register_bundled_fonts() -> None:
    fonts_dir = Path(__file__).resolve().parent / "assets" / "fonts"
    if not fonts_dir.is_dir():
        return
    for font_file in fonts_dir.glob("*.ttf"):
        QFontDatabase.addApplicationFont(str(font_file))


def main() -> int:
    parser = argparse.ArgumentParser(description="WinPulse System Monitor & PC Cleaner")
    parser.add_argument("--clean-elevated", action="store_true", help="Run headless elevated clean worker")
    parser.add_argument("--targets", default="", help="Comma-separated approved admin target IDs")
    parser.add_argument("--result-file", default="", help="Absolute JSON path for elevated clean summary")
    parser.add_argument("--manifest-file", default="", help="Absolute scan manifest for elevated cleaning")
    parser.add_argument("--minimized", action="store_true", help="Start minimized to system tray")
    args = parser.parse_args()

    if args.clean_elevated:
        if not args.targets or not args.result_file or not args.manifest_file:
            parser.error("--clean-elevated requires --targets, --result-file, and --manifest-file")
        return run_elevated_cli(args.targets, args.result_file, args.manifest_file)

    app = QApplication(sys.argv)
    app.setApplicationName("WinPulse")
    app.setStyleSheet(FLUENT_DARK_QSS)
    register_bundled_fonts()

    window = WinPulseDashboard()
    tray = WinPulseTrayController(window)
    startup_available = window.identity.is_known and not window.identity.is_packaged
    tray.startup_action.setEnabled(startup_available)
    tray.startup_action.setChecked(startup_available and window.settings.launch_at_startup)

    tray.open_action.triggered.connect(window.showNormal)
    tray.flyout.open_dashboard_requested.connect(window.showNormal)
    tray.flyout.quick_scan_requested.connect(lambda: (window.showNormal(), window.run_scan()))
    tray.flyout.context_mode_requested.connect(window.apply_context_mode)
    tray.flyout.close_top_hog_requested.connect(window.close_top_hog)
    tray.quit_action.triggered.connect(app.quit)

    def toggle_startup_from_tray() -> None:
        window.toggle_startup_from_tray()
        tray.startup_action.blockSignals(True)
        tray.startup_action.setChecked(window.settings.launch_at_startup)
        tray.startup_action.blockSignals(False)

    tray.startup_action.toggled.connect(lambda _checked: toggle_startup_from_tray())
    app.aboutToQuit.connect(window.shutdown)
    window.telemetry_for_tray.connect(
        lambda cpu, ram, alert, hog: (
            tray.set_ram_alert(alert),
            tray.flyout.update_metrics(cpu, ram, alert, hog),
        )
    )

    if not args.minimized:
        window.show()
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
