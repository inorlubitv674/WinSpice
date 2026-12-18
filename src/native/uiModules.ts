import type { NativeFile } from './types';

export const UI_PYTHON_FILES: NativeFile[] = [
  {
    path: 'winpulse/styles.py',
    category: 'UI & Tray',
    description: 'Windows 11 Fluent Dark QSS theme tokens and typography styles.',
    language: 'python',
    content: `FLUENT_DARK_QSS = """
QMainWindow, QWidget#RootCanvas {
    background-color: #000000;
    color: #F1F5F9;
    font-family: "DM Sans", "Segoe UI Variable", "Segoe UI", sans-serif;
    font-size: 13px;
}

QFrame#PanelCard {
    background-color: #1A1D24;
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 10px;
}

QLabel#TitleHeading {
    font-family: "Plus Jakarta Sans", "Segoe UI Variable", sans-serif;
    font-size: 16px;
    font-weight: 600;
    color: #F8FAFC;
}

QLabel#MetricMono {
    font-family: "JetBrains Mono", "Cascadia Mono", "Consolas", monospace;
    font-size: 12px;
    color: #E2E8F0;
}

QPushButton {
    background-color: #222630;
    color: #E2E8F0;
    border: 1px solid rgba(255, 255, 255, 0.10);
    border-radius: 6px;
    padding: 5px 12px;
    font-weight: 500;
}

QPushButton:hover {
    background-color: #2B303D;
    border-color: rgba(255, 255, 255, 0.18);
}

QPushButton#PrimaryButton {
    background-color: #60CDFF;
    color: #0B1117;
    border: none;
    font-weight: 600;
}

QPushButton#PrimaryButton:hover {
    background-color: #7DD8FF;
}

QPushButton#DangerButton {
    background-color: rgba(248, 113, 113, 0.14);
    color: #FCA5A5;
    border: 1px solid rgba(248, 113, 113, 0.35);
}

QLineEdit, QComboBox, QPlainTextEdit, QSpinBox, QDoubleSpinBox {
    background-color: #13161C;
    color: #F1F5F9;
    border: 1px solid rgba(255, 255, 255, 0.10);
    border-radius: 6px;
    padding: 5px 10px;
}

QListWidget, QTreeWidget {
    background-color: #13161C;
    border: 1px solid rgba(255, 255, 255, 0.06);
    border-radius: 8px;
}

QHeaderView::section {
    background-color: #1A1D24;
    color: #94A3B8;
    border: none;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    padding: 4px 8px;
    font-size: 11px;
}

QProgressBar {
    background-color: #12151B;
    border: none;
    border-radius: 4px;
    height: 8px;
    text-align: center;
}

QProgressBar::chunk {
    background-color: #60CDFF;
    border-radius: 4px;
}
"""
`,
  },
  {
    path: 'winpulse/ui_tray.py',
    category: 'UI & Tray',
    description:
      'Minimalist QSystemTrayIcon and Fluent Dark flyout widget with 30s >85% RAM-hog warning accent (#FBBF24), Close Top Hog, Context Modes, and Startup toggle.',
    language: 'python',
    content: `from __future__ import annotations

from PyQt6.QtCore import Qt, pyqtSignal
from PyQt6.QtGui import QAction, QColor, QCursor, QIcon, QPainter, QPixmap
from PyQt6.QtWidgets import (
    QHBoxLayout,
    QLabel,
    QMenu,
    QProgressBar,
    QPushButton,
    QSystemTrayIcon,
    QVBoxLayout,
    QWidget,
)


def create_tray_icon(ram_alert: bool = False) -> QIcon:
    pix = QPixmap(32, 32)
    pix.fill(Qt.GlobalColor.transparent)
    painter = QPainter(pix)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)
    accent = QColor("#FBBF24") if ram_alert else QColor("#60CDFF")
    painter.setBrush(QColor("#1A1D24"))
    painter.setPen(accent)
    painter.drawRoundedRect(2, 2, 28, 28, 7, 7)
    painter.setBrush(accent)
    painter.drawEllipse(11, 11, 10, 10)
    painter.end()
    return QIcon(pix)


class TrayFlyoutWidget(QWidget):
    open_dashboard_requested = pyqtSignal()
    quick_scan_requested = pyqtSignal()
    context_mode_requested = pyqtSignal(str)
    close_top_hog_requested = pyqtSignal()

    def __init__(self) -> None:
        super().__init__()
        self.setWindowFlags(Qt.WindowType.Popup | Qt.WindowType.FramelessWindowHint)
        self.setObjectName("RootCanvas")
        self.setFixedWidth(320)

        root = QVBoxLayout(self)
        root.setContentsMargins(14, 14, 14, 14)
        root.setSpacing(10)

        header = QLabel("WinPulse Tray Utility")
        header.setObjectName("TitleHeading")
        root.addWidget(header)

        self.cpu_label = QLabel("CPU: 0%")
        self.cpu_bar = QProgressBar()
        self.ram_label = QLabel("RAM: 0%")
        self.ram_bar = QProgressBar()
        root.addWidget(self.cpu_label)
        root.addWidget(self.cpu_bar)
        root.addWidget(self.ram_label)
        root.addWidget(self.ram_bar)

        self.ram_alert_btn = QPushButton("High RAM (>85% for 30s): Close Top Hog")
        self.ram_alert_btn.setObjectName("DangerButton")
        self.ram_alert_btn.setVisible(False)
        self.ram_alert_btn.clicked.connect(self.close_top_hog_requested.emit)
        root.addWidget(self.ram_alert_btn)

        modes_row = QHBoxLayout()
        for mode_id, label in [("focus", "Focus"), ("meeting", "Meeting"), ("dev", "Dev Reset")]:
            btn = QPushButton(label)
            btn.clicked.connect(lambda _=False, m=mode_id: self.context_mode_requested.emit(m))
            modes_row.addWidget(btn)
        root.addLayout(modes_row)

        actions_row = QHBoxLayout()
        scan_btn = QPushButton("Scan & Clean")
        scan_btn.setObjectName("PrimaryButton")
        scan_btn.clicked.connect(self.quick_scan_requested.emit)
        open_btn = QPushButton("Open Dashboard")
        open_btn.clicked.connect(self.open_dashboard_requested.emit)
        actions_row.addWidget(scan_btn)
        actions_row.addWidget(open_btn)
        root.addLayout(actions_row)

    def update_metrics(self, cpu_pct: float, ram_pct: float, alert_active: bool, top_hog: str = "") -> None:
        self.cpu_label.setText(f"CPU: {cpu_pct:.0f}%")
        self.cpu_bar.setValue(int(cpu_pct))
        self.ram_label.setText(f"RAM: {ram_pct:.0f}%")
        self.ram_bar.setValue(int(ram_pct))
        if top_hog:
            self.ram_alert_btn.setText(f"High RAM (>85%): Close {top_hog}")
        self.ram_alert_btn.setVisible(alert_active)


class WinPulseTrayController:
    def __init__(self, parent: QWidget) -> None:
        self.tray = QSystemTrayIcon(create_tray_icon(False), parent)
        self.flyout = TrayFlyoutWidget()

        menu = QMenu(parent)
        self.open_action = QAction("Open Dashboard", parent)
        self.startup_action = QAction("Launch at Windows Startup", parent)
        self.startup_action.setCheckable(True)
        self.quit_action = QAction("Exit WinPulse", parent)
        menu.addAction(self.open_action)
        menu.addAction(self.startup_action)
        menu.addSeparator()
        menu.addAction(self.quit_action)

        self.tray.setContextMenu(menu)
        self.tray.setToolTip("WinPulse — System Monitor & Cleaner")
        self.tray.activated.connect(self._on_activated)
        self.tray.show()

    def _on_activated(self, reason: QSystemTrayIcon.ActivationReason) -> None:
        if reason == QSystemTrayIcon.ActivationReason.Trigger:
            pos = QCursor.pos()
            self.flyout.move(max(10, pos.x() - 300), max(10, pos.y() - 280))
            self.flyout.show()
            self.flyout.raise_()

    def set_ram_alert(self, alert_active: bool) -> None:
        self.tray.setIcon(create_tray_icon(alert_active))
`,
  },
  {
    path: 'winpulse/ui_dashboard.py',
    category: 'UI & Tray',
    description:
      'Main PyQt6 Split Cockpit with collapsible per-core CPU + peak frequency accordion, QTreeWidget scan preview, configurable CPU/RAM/Low-Disk alert thresholds, MSIX runtime identity, and Audit Log tab.',
    language: 'python',
    content: `from __future__ import annotations

import json
import os
import tempfile
import time
from pathlib import Path

import psutil
from PyQt6.QtCore import Qt, QThread, pyqtSignal
from PyQt6.QtWidgets import (
    QCheckBox,
    QComboBox,
    QDoubleSpinBox,
    QFormLayout,
    QFrame,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QListWidget,
    QListWidgetItem,
    QMainWindow,
    QMessageBox,
    QPlainTextEdit,
    QProgressBar,
    QPushButton,
    QScrollArea,
    QSpinBox,
    QStackedWidget,
    QTreeWidget,
    QTreeWidgetItem,
    QVBoxLayout,
    QWidget,
)

from winpulse.cleaner_worker import ADMIN_REQUIRED_TARGETS, ScanTargetReport, clean_targets, scan_targets
from winpulse.os_hooks import (
    apply_windows_backdrop,
    enumerate_grouped_apps,
    force_terminate_app,
    get_msix_identity,
    graceful_close_app,
    is_admin,
    launch_elevated_worker,
    list_startup_entries,
    run_quick_action,
    set_startup_enabled,
)
from winpulse.safety_filter import GroupedDesktopApp, build_scan_tree_model
from winpulse.settings_store import SettingsStore, get_appdata_dir, get_audit_logger


class TelemetryWorker(QThread):
    snapshot_ready = pyqtSignal(float, float, float, float, list, list, list, float, float, float)

    def __init__(self, get_whitelist) -> None:
        super().__init__()
        self._get_whitelist = get_whitelist
        self._running = True
        self._prev_io = psutil.disk_io_counters()
        self._prev_ts = time.monotonic()

    def run(self) -> None:
        while self._running:
            cpu = psutil.cpu_percent(interval=None)
            per_core = psutil.cpu_percent(interval=None, percpu=True)
            try:
                freqs = [round((f.current or 3400.0) / 1000.0, 2) for f in (psutil.cpu_freq(percpu=True) or [])]
            except Exception:
                freqs = []
            vm = psutil.virtual_memory()
            used_gb = (vm.total - vm.available) / (1024 ** 3)
            total_gb = vm.total / (1024 ** 3)
            try:
                drive_root = os.path.join(os.environ.get("SystemDrive", "C:"), os.sep)
                disk_free_gb = psutil.disk_usage(drive_root).free / (1024 ** 3)
            except Exception:
                disk_free_gb = 100.0

            now = time.monotonic()
            io = psutil.disk_io_counters()
            dt = max(0.1, now - self._prev_ts)
            read_mb_s = 0.0
            write_mb_s = 0.0
            if io and self._prev_io:
                read_mb_s = max(0.0, (io.read_bytes - self._prev_io.read_bytes) / (1024 * 1024 * dt))
                write_mb_s = max(0.0, (io.write_bytes - self._prev_io.write_bytes) / (1024 * 1024 * dt))
            self._prev_io = io
            self._prev_ts = now

            apps = enumerate_grouped_apps(self._get_whitelist())
            self.snapshot_ready.emit(
                cpu, vm.percent, used_gb, total_gb, apps, per_core, freqs, read_mb_s, write_mb_s, disk_free_gb
            )
            self.msleep(1500)

    def stop(self) -> None:
        self._running = False
        self.wait(2000)


class ScanWorker(QThread):
    scan_finished = pyqtSignal(list)

    def __init__(self, targets: list[str], dev_roots: list[str]) -> None:
        super().__init__()
        self.targets = targets
        self.dev_roots = dev_roots

    def run(self) -> None:
        reports = scan_targets(self.targets, self.dev_roots)
        self.scan_finished.emit(reports)


class CloseAppWorker(QThread):
    completed = pyqtSignal(object, bool, str)

    def __init__(self, app: GroupedDesktopApp) -> None:
        super().__init__()
        self.app = app

    def run(self) -> None:
        ok, msg = graceful_close_app(self.app, timeout_ms=3000)
        self.completed.emit(self.app, ok, msg)


class AppRowWidget(QWidget):
    end_task_clicked = pyqtSignal(object)
    force_kill_clicked = pyqtSignal(object)

    def __init__(self, app: GroupedDesktopApp, awaiting_force: bool = False) -> None:
        super().__init__()
        self.app = app
        layout = QHBoxLayout(self)
        layout.setContentsMargins(8, 6, 8, 6)
        layout.setSpacing(10)

        text_col = QVBoxLayout()
        text_col.setSpacing(2)
        uwp = " [UWP]" if app.is_uwp else ""
        title = QLabel(f"{app.display_name}{uwp}")
        title.setStyleSheet("font-weight: 600; color: #F1F5F9;")
        sub = QLabel(f"{app.exe_name} · {app.process_count} proc · {len(app.hwnds)} HWND")
        sub.setStyleSheet("font-size: 11px; color: #94A3B8;")
        text_col.addWidget(title)
        text_col.addWidget(sub)
        layout.addLayout(text_col, 1)

        ram_lbl = QLabel(f"{app.total_ram_mb:.0f} MB")
        ram_lbl.setObjectName("MetricMono")
        layout.addWidget(ram_lbl)

        if app.protection_tier == "whitelisted":
            shield_lbl = QLabel("Protected")
            shield_lbl.setStyleSheet("color: #34D399; font-weight: 600; padding-right: 6px;")
            layout.addWidget(shield_lbl)
        elif awaiting_force:
            btn = QPushButton("Force Kill")
            btn.setObjectName("DangerButton")
            btn.clicked.connect(lambda: self.force_kill_clicked.emit(self.app))
            layout.addWidget(btn)
        else:
            btn = QPushButton("End Task")
            btn.clicked.connect(lambda: self.end_task_clicked.emit(self.app))
            layout.addWidget(btn)


class WinPulseDashboard(QMainWindow):
    telemetry_for_tray = pyqtSignal(float, float, bool, str)

    def __init__(self) -> None:
        super().__init__()
        self.setWindowTitle("WinPulse")
        self.resize(1280, 820)
        self.store = SettingsStore()
        self.settings = self.store.load()
        self.logger = get_audit_logger()
        self.identity = get_msix_identity()
        self.latest_apps: list[GroupedDesktopApp] = []
        self.awaiting_force_keys: set[str] = set()
        self.last_scan_reports: list[ScanTargetReport] = []
        self.high_ram_since: float | None = None
        self.ram_alert_active = False
        self.core_peak_ghz: list[float] = []
        self.core_widgets: list[tuple[QProgressBar, QLabel]] = []
        self.active_workers: list[QThread] = []

        root = QWidget()
        root.setObjectName("RootCanvas")
        self.setCentralWidget(root)
        main_layout = QVBoxLayout(root)
        main_layout.setContentsMargins(20, 16, 20, 16)
        main_layout.setSpacing(14)

        nav_bar = QHBoxLayout()
        brand = QLabel("WinPulse")
        brand.setObjectName("TitleHeading")
        nav_bar.addWidget(brand)
        nav_bar.addStretch()

        self.stack = QStackedWidget()
        for idx, title in enumerate(["Cockpit", "Safeguards", "Startup & Alerts", "Audit Log"]):
            btn = QPushButton(title)
            btn.clicked.connect(lambda _=False, i=idx: self._switch_tab(i))
            nav_bar.addWidget(btn)
        main_layout.addLayout(nav_bar)

        self._build_cockpit_page()
        self._build_safeguards_page()
        self._build_startup_page()
        self._build_audit_page()
        main_layout.addWidget(self.stack)

        apply_windows_backdrop(int(self.winId()))

        self.telemetry = TelemetryWorker(lambda: self.settings.user_whitelist)
        self.telemetry.snapshot_ready.connect(self._on_telemetry)
        self.telemetry.start()

    def _switch_tab(self, index: int) -> None:
        self.stack.setCurrentIndex(index)
        if index == 3:
            self._refresh_audit_log()

    def _build_cockpit_page(self) -> None:
        page = QWidget()
        split = QHBoxLayout(page)
        split.setSpacing(16)

        left_col = QVBoxLayout()
        overview = QFrame()
        overview.setObjectName("PanelCard")
        ov_layout = QVBoxLayout(overview)
        self.cpu_label = QLabel("CPU Usage: 0%")
        self.cpu_bar = QProgressBar()
        self.ram_label = QLabel("RAM Usage: 0.0 / 0.0 GB")
        self.ram_bar = QProgressBar()
        self.disk_label = QLabel("Disk I/O: 0.0 MB/s read · 0.0 MB/s write")
        self.disk_label.setObjectName("MetricMono")
        self.threshold_alert_label = QLabel("")
        self.threshold_alert_label.setStyleSheet("color: #FBBF24; font-weight: 600;")
        self.threshold_alert_label.setVisible(False)

        ov_layout.addWidget(self.cpu_label)
        ov_layout.addWidget(self.cpu_bar)

        # Collapsible Per-Core CPU + Peak Frequency Accordion
        self.cores_toggle_btn = QPushButton("▸ Per-Core Load & Peak Clock Stats")
        self.cores_toggle_btn.setCheckable(True)
        self.cores_toggle_btn.toggled.connect(self._toggle_cores_panel)
        ov_layout.addWidget(self.cores_toggle_btn)

        self.cores_container = QWidget()
        self.cores_layout = QVBoxLayout(self.cores_container)
        self.cores_layout.setContentsMargins(6, 4, 6, 4)
        self.cores_layout.setSpacing(4)
        self.cores_container.setVisible(False)
        ov_layout.addWidget(self.cores_container)

        ov_layout.addWidget(self.ram_label)
        ov_layout.addWidget(self.ram_bar)
        ov_layout.addWidget(self.disk_label)
        ov_layout.addWidget(self.threshold_alert_label)

        qa_row = QHBoxLayout()
        for act_id, label in [
            ("flush_dns", "Flush DNS"),
            ("restart_explorer", "Restart Explorer"),
            ("clear_clipboard", "Clear Clipboard"),
        ]:
            b = QPushButton(label)
            b.clicked.connect(lambda _=False, a=act_id: self._trigger_quick_action(a))
            qa_row.addWidget(b)
        ov_layout.addLayout(qa_row)

        mode_row = QHBoxLayout()
        mode_row.addWidget(QLabel("Context Mode:"))
        for mode_id, label in [("focus", "Focus"), ("meeting", "Meeting"), ("dev", "Dev Reset")]:
            m_btn = QPushButton(label)
            m_btn.clicked.connect(lambda _=False, m=mode_id: self.apply_context_mode(m))
            mode_row.addWidget(m_btn)
        ov_layout.addLayout(mode_row)
        left_col.addWidget(overview)

        cleaner_card = QFrame()
        cleaner_card.setObjectName("PanelCard")
        cl_layout = QVBoxLayout(cleaner_card)
        cl_layout.addWidget(QLabel("Scan-to-Clean Storage"))

        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        chk_container = QWidget()
        chk_layout = QVBoxLayout(chk_container)

        self.target_checks: dict[str, QCheckBox] = {
            "user_temp": QCheckBox("User Temp (%TEMP%)"),
            "system_temp": QCheckBox("System Temp (Requires Admin)"),
            "prefetch": QCheckBox("Windows Prefetch (Optional — slows next launch)"),
            "chrome": QCheckBox("Google Chrome Caches (Local State)"),
            "edge": QCheckBox("Microsoft Edge Caches (Local State)"),
            "dev_caches": QCheckBox("Developer Caches (__pycache__, pytest, npm)"),
            "delivery_opt": QCheckBox("Delivery Optimization Cache (Requires Admin)"),
            "crash_dumps": QCheckBox("Windows & App Crash Dumps"),
            "windows_update": QCheckBox("Windows Update Download Cache (Requires Admin)"),
            "thumbcache": QCheckBox("Windows Thumbnail Cache (thumbcache_*.db)"),
            "recycle_bin": QCheckBox("Empty Recycle Bin (Irreversible)"),
        }
        self.target_checks["user_temp"].setChecked(self.settings.clean_user_temp)
        self.target_checks["system_temp"].setChecked(self.settings.clean_system_temp)
        self.target_checks["prefetch"].setChecked(self.settings.clean_prefetch)
        self.target_checks["prefetch"].setToolTip(
            "Clearing Prefetch frees little space and slows subsequent launches until rebuilt."
        )
        self.target_checks["chrome"].setChecked(self.settings.clean_chrome_cache)
        self.target_checks["edge"].setChecked(self.settings.clean_edge_cache)
        self.target_checks["dev_caches"].setChecked(self.settings.clean_dev_caches)
        self.target_checks["delivery_opt"].setChecked(self.settings.clean_delivery_opt)
        self.target_checks["crash_dumps"].setChecked(self.settings.clean_crash_dumps)
        self.target_checks["windows_update"].setChecked(self.settings.clean_windows_update)
        self.target_checks["thumbcache"].setChecked(self.settings.clean_thumbcache)
        self.target_checks["recycle_bin"].setChecked(self.settings.clean_recycle_bin)

        for box in self.target_checks.values():
            chk_layout.addWidget(box)
        scroll.setWidget(chk_container)
        cl_layout.addWidget(scroll, 1)

        # Expandable QTreeWidget Scan Preview
        self.scan_tree = QTreeWidget()
        self.scan_tree.setHeaderLabels(["Target / Discovered Path", "Size / Status"])
        self.scan_tree.setColumnWidth(0, 310)
        self.scan_tree.setMinimumHeight(130)
        cl_layout.addWidget(self.scan_tree, 1)

        self.scan_summary = QLabel("Click Scan System to inspect reclaimable folders.")
        self.scan_summary.setWordWrap(True)
        cl_layout.addWidget(self.scan_summary)

        btn_row = QHBoxLayout()
        self.scan_btn = QPushButton("Scan System")
        self.scan_btn.clicked.connect(self.run_scan)
        self.clean_btn = QPushButton("Confirm Clean")
        self.clean_btn.setObjectName("PrimaryButton")
        self.clean_btn.setEnabled(False)
        self.clean_btn.clicked.connect(self._confirm_and_clean)
        btn_row.addWidget(self.scan_btn)
        btn_row.addWidget(self.clean_btn)
        cl_layout.addLayout(btn_row)
        left_col.addWidget(cleaner_card, 1)
        split.addLayout(left_col, 5)

        right_card = QFrame()
        right_card.setObjectName("PanelCard")
        r_layout = QVBoxLayout(right_card)
        r_layout.addWidget(QLabel("Active App Manager (Win32 & UWP Grouped)"))

        self.search_input = QLineEdit()
        self.search_input.setPlaceholderText("Search visible desktop apps...")
        self.search_input.textChanged.connect(self._render_apps)
        r_layout.addWidget(self.search_input)

        self.app_list = QListWidget()
        r_layout.addWidget(self.app_list, 1)

        close_all_btn = QPushButton("Close All Non-Protected Apps")
        close_all_btn.setObjectName("DangerButton")
        close_all_btn.clicked.connect(self._close_all_apps)
        r_layout.addWidget(close_all_btn)
        split.addWidget(right_card, 6)

        self.stack.addWidget(page)

    def _toggle_cores_panel(self, checked: bool) -> None:
        self.cores_container.setVisible(checked)
        self.cores_toggle_btn.setText(
            ("▾ " if checked else "▸ ") + "Per-Core Load & Peak Clock Stats"
        )

    def _build_safeguards_page(self) -> None:
        page = QWidget()
        layout = QVBoxLayout(page)
        layout.addWidget(QLabel("Safeguard Whitelist (Excluded from Close All Apps)"))
        self.whitelist_view = QListWidget()
        for item in self.settings.user_whitelist:
            self.whitelist_view.addItem(item)
        layout.addWidget(self.whitelist_view)

        add_row = QHBoxLayout()
        self.whitelist_input = QLineEdit()
        self.whitelist_input.setPlaceholderText("Add executable (e.g. spotify.exe)")
        add_btn = QPushButton("Add Shield")
        add_btn.clicked.connect(self._add_whitelist_entry)
        add_row.addWidget(self.whitelist_input)
        add_row.addWidget(add_btn)
        layout.addLayout(add_row)
        self.stack.addWidget(page)

    def _build_startup_page(self) -> None:
        page = QWidget()
        layout = QVBoxLayout(page)

        pkg_text = (
            f"Runtime Identity: MSIX Packaged ({self.identity.package_full_name}) · {self.identity.startup_mechanism}"
            if self.identity.is_packaged
            else f"Runtime Identity: Unpackaged EXE · {self.identity.startup_mechanism}"
        )
        layout.addWidget(QLabel(pkg_text))

        self.startup_chk = QCheckBox(
            "Launch WinPulse at Windows Startup"
            if not self.identity.is_packaged
            else "StartupTask Managed via Windows Settings (WinPulseStartupTask)"
        )
        self.startup_chk.setChecked(self.settings.launch_at_startup)
        self.startup_chk.toggled.connect(self._toggle_startup)
        layout.addWidget(self.startup_chk)

        thresholds_card = QFrame()
        thresholds_card.setObjectName("PanelCard")
        form = QFormLayout(thresholds_card)
        self.cpu_thresh_spin = QSpinBox()
        self.cpu_thresh_spin.setRange(50, 99)
        self.cpu_thresh_spin.setValue(self.settings.cpu_alert_threshold_pct)
        self.cpu_thresh_spin.setSuffix("%")

        self.ram_thresh_spin = QSpinBox()
        self.ram_thresh_spin.setRange(50, 99)
        self.ram_thresh_spin.setValue(self.settings.ram_alert_threshold_pct)
        self.ram_thresh_spin.setSuffix("%")

        self.disk_thresh_spin = QDoubleSpinBox()
        self.disk_thresh_spin.setRange(1.0, 200.0)
        self.disk_thresh_spin.setValue(self.settings.low_disk_alert_gb)
        self.disk_thresh_spin.setSuffix(" GB free")

        save_thresh_btn = QPushButton("Save Alert Thresholds")
        save_thresh_btn.setObjectName("PrimaryButton")
        save_thresh_btn.clicked.connect(self._save_thresholds)

        form.addRow("CPU Alert Threshold:", self.cpu_thresh_spin)
        form.addRow("RAM Alert Threshold (30s):", self.ram_thresh_spin)
        form.addRow("Low Disk Alert Threshold:", self.disk_thresh_spin)
        form.addRow("", save_thresh_btn)
        layout.addWidget(thresholds_card)

        layout.addWidget(QLabel("Startup Impact Entries (HKCU & HKLM)"))
        self.startup_list = QListWidget()
        for entry in list_startup_entries():
            self.startup_list.addItem(f"[{entry['hive']}] {entry['name']} — {entry['command']}")
        layout.addWidget(self.startup_list)
        self.stack.addWidget(page)

    def _save_thresholds(self) -> None:
        self.settings.cpu_alert_threshold_pct = self.cpu_thresh_spin.value()
        self.settings.ram_alert_threshold_pct = self.ram_thresh_spin.value()
        self.settings.low_disk_alert_gb = round(self.disk_thresh_spin.value(), 1)
        self.store.save(self.settings)
        self.logger.info(
            "SETTINGS | thresholds cpu=%d%% ram=%d%% disk=%.1fGB",
            self.settings.cpu_alert_threshold_pct,
            self.settings.ram_alert_threshold_pct,
            self.settings.low_disk_alert_gb,
        )

    def _build_audit_page(self) -> None:
        page = QWidget()
        layout = QVBoxLayout(page)

        top = QHBoxLayout()
        top.addWidget(QLabel(r"Audit Log (%APPDATA%\\WinPulse\\audit.log)"))
        top.addStretch()
        self.audit_filter = QComboBox()
        self.audit_filter.addItems(["ALL", "CLEAN", "APP_CLOSE", "QUICK_ACTION", "SAFEGUARD", "STARTUP"])
        self.audit_filter.currentTextChanged.connect(self._refresh_audit_log)
        refresh_btn = QPushButton("Refresh")
        refresh_btn.clicked.connect(self._refresh_audit_log)
        top.addWidget(self.audit_filter)
        top.addWidget(refresh_btn)
        layout.addLayout(top)

        self.audit_text = QPlainTextEdit()
        self.audit_text.setReadOnly(True)
        layout.addWidget(self.audit_text)
        self.stack.addWidget(page)

    def _refresh_audit_log(self) -> None:
        log_path = get_appdata_dir() / "audit.log"
        if not log_path.exists():
            self.audit_text.setPlainText("No audit entries logged yet.")
            return
        cat = self.audit_filter.currentText()
        lines = log_path.read_text(encoding="utf-8", errors="replace").splitlines()
        if cat != "ALL":
            lines = [ln for ln in lines if cat in ln]
        self.audit_text.setPlainText("\\n".join(reversed(lines[-300:])))

    def _sync_core_widgets(self, per_core: list, freqs: list) -> None:
        if len(self.core_widgets) != len(per_core):
            while self.cores_layout.count():
                item = self.cores_layout.takeAt(0)
                if item and item.widget():
                    item.widget().deleteLater()
            self.core_widgets.clear()
            self.core_peak_ghz = [0.0] * len(per_core)
            for idx in range(len(per_core)):
                row = QWidget()
                r_lay = QHBoxLayout(row)
                r_lay.setContentsMargins(0, 0, 0, 0)
                r_lay.setSpacing(8)
                lbl = QLabel(f"Core {idx}")
                lbl.setFixedWidth(48)
                bar = QProgressBar()
                bar.setFixedHeight(6)
                stat = QLabel("0% · 0.00 GHz")
                stat.setObjectName("MetricMono")
                stat.setFixedWidth(185)
                r_lay.addWidget(lbl)
                r_lay.addWidget(bar, 1)
                r_lay.addWidget(stat)
                self.cores_layout.addWidget(row)
                self.core_widgets.append((bar, stat))

        for idx, pct in enumerate(per_core):
            freq = freqs[idx] if idx < len(freqs) else 3.40
            self.core_peak_ghz[idx] = max(self.core_peak_ghz[idx], freq)
            bar, stat = self.core_widgets[idx]
            bar.setValue(int(pct))
            stat.setText(f"{pct:4.0f}% · {freq:.2f}/{self.core_peak_ghz[idx]:.2f} GHz")

    def _on_telemetry(
        self,
        cpu: float,
        ram_pct: float,
        used_gb: float,
        total_gb: float,
        apps: list,
        per_core: list,
        freqs: list,
        read_mb_s: float,
        write_mb_s: float,
        disk_free_gb: float,
    ) -> None:
        self._sync_core_widgets(per_core, freqs)
        peak_ghz = max(self.core_peak_ghz) if self.core_peak_ghz else 0.0
        self.cpu_label.setText(f"CPU Usage: {cpu:.1f}% · {len(per_core)} Cores · Peak {peak_ghz:.2f} GHz")
        self.cpu_bar.setValue(int(cpu))
        self.ram_label.setText(f"RAM Usage: {used_gb:.1f} / {total_gb:.1f} GB ({ram_pct:.0f}%)")
        self.ram_bar.setValue(int(ram_pct))
        self.disk_label.setText(
            f"Disk I/O: {read_mb_s:.1f} MB/s R · {write_mb_s:.1f} MB/s W · {disk_free_gb:.1f} GB free"
        )

        alerts: list[str] = []
        if cpu >= self.settings.cpu_alert_threshold_pct:
            alerts.append(f"CPU >= {self.settings.cpu_alert_threshold_pct}%")
        if ram_pct >= self.settings.ram_alert_threshold_pct:
            alerts.append(f"RAM >= {self.settings.ram_alert_threshold_pct}%")
        if disk_free_gb <= self.settings.low_disk_alert_gb:
            alerts.append(f"Low Disk <= {self.settings.low_disk_alert_gb:.0f} GB")
        self.threshold_alert_label.setVisible(bool(alerts))
        if alerts:
            self.threshold_alert_label.setText("Threshold Alert: " + " · ".join(alerts))

        self.latest_apps = apps
        self._render_apps()

        now = time.monotonic()
        if ram_pct >= self.settings.ram_alert_threshold_pct:
            if self.high_ram_since is None:
                self.high_ram_since = now
            self.ram_alert_active = (now - self.high_ram_since) >= self.settings.ram_alert_sustained_sec
        else:
            self.high_ram_since = None
            self.ram_alert_active = False

        closable = [a for a in apps if a.protection_tier == "closable"]
        top_hog_name = closable[0].display_name if closable else ""
        self.telemetry_for_tray.emit(cpu, ram_pct, self.ram_alert_active, top_hog_name)

    def _render_apps(self) -> None:
        q = self.search_input.text().strip().lower()
        self.app_list.clear()
        for app in self.latest_apps:
            if q and q not in app.display_name.lower() and q not in app.exe_name.lower():
                continue
            item = QListWidgetItem(self.app_list)
            row = AppRowWidget(app, awaiting_force=(app.app_key in self.awaiting_force_keys))
            row.end_task_clicked.connect(self._graceful_close_single)
            row.force_kill_clicked.connect(self._force_kill_single)
            item.setSizeHint(row.sizeHint())
            self.app_list.addItem(item)
            self.app_list.setItemWidget(item, row)

    def _graceful_close_single(self, app: GroupedDesktopApp) -> None:
        worker = CloseAppWorker(app)
        worker.completed.connect(self._on_single_close_done)
        self.active_workers.append(worker)
        worker.start()

    def _on_single_close_done(self, app: GroupedDesktopApp, ok: bool, msg: str) -> None:
        self.logger.info("APP_CLOSE | ok=%s | %s", ok, msg)
        if not ok:
            self.awaiting_force_keys.add(app.app_key)
            self.scan_summary.setText(f"{msg} — click Force Kill on the row if needed.")
        else:
            self.awaiting_force_keys.discard(app.app_key)
            self.scan_summary.setText(msg)
        self._render_apps()

    def _force_kill_single(self, app: GroupedDesktopApp) -> None:
        reply = QMessageBox.warning(
            self,
            "Confirm Force Terminate",
            f"Force-terminating {app.display_name} may lose unsaved changes. Continue?",
            QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.Cancel,
        )
        if reply == QMessageBox.StandardButton.Yes:
            ok, msg = force_terminate_app(app)
            self.logger.warning("APP_FORCE_KILL | ok=%s | %s", ok, msg)
            self.awaiting_force_keys.discard(app.app_key)
            self.scan_summary.setText(msg)

    def close_top_hog(self) -> None:
        closable = [a for a in self.latest_apps if a.protection_tier == "closable"]
        if closable:
            self._graceful_close_single(closable[0])

    def apply_context_mode(self, mode_id: str) -> None:
        if mode_id == "focus":
            targets = {"chrome.exe", "msedge.exe", "discord.exe", "ms-teams.exe"}
            for app in self.latest_apps:
                if app.protection_tier == "closable" and app.exe_name.lower() in targets:
                    self._graceful_close_single(app)
            self.logger.info("SAFEGUARD | Activated Focus / Gaming Mode")
            self.scan_summary.setText("Focus Mode activated: closing browsers and chat apps gracefully.")
        elif mode_id == "meeting":
            for exe in ("ms-teams.exe", "chrome.exe"):
                if exe not in self.settings.user_whitelist:
                    self.settings.user_whitelist.append(exe)
            self.store.save(self.settings)
            self.logger.info("SAFEGUARD | Activated Meeting Mode")
            self.scan_summary.setText("Meeting Mode activated: shielded Teams & Chrome.")
        elif mode_id == "dev":
            self.target_checks["user_temp"].setChecked(True)
            self.target_checks["dev_caches"].setChecked(True)
            self.logger.info("SAFEGUARD | Activated Dev Reset Mode")
            self.scan_summary.setText("Dev Reset Mode ready: queued User Temp and Developer Caches.")

    def _selected_targets(self) -> list[str]:
        return [tid for tid, box in self.target_checks.items() if box.isChecked()]

    def run_scan(self) -> None:
        targets = self._selected_targets()
        if not targets:
            return
        self.scan_btn.setEnabled(False)
        self.scan_summary.setText("Scanning selected folders, Local State profiles, and dev caches...")
        self.scan_worker = ScanWorker(targets, self.settings.dev_workspace_roots)
        self.scan_worker.scan_finished.connect(self._on_scan_done)
        self.scan_worker.start()

    def _on_scan_done(self, reports: list[ScanTargetReport]) -> None:
        self.last_scan_reports = reports
        self.scan_btn.setEnabled(True)
        self.scan_tree.clear()

        for node in build_scan_tree_model(reports):
            parent_item = QTreeWidgetItem([node.title, f"{node.size_mb:.1f} MB ({node.status_note})"])
            for child in node.children:
                parent_item.addChild(QTreeWidgetItem([child.label, child.detail]))
            self.scan_tree.addTopLevelItem(parent_item)

        total_mb = sum(r.estimated_bytes for r in reports) / (1024 * 1024)
        self.scan_summary.setText(f"Scan Ready: {total_mb:.1f} MB reclaimable across {len(reports)} target(s)")
        self.clean_btn.setEnabled(True)

    def _confirm_and_clean(self) -> None:
        targets = self._selected_targets()
        if "recycle_bin" in targets:
            reply = QMessageBox.warning(
                self,
                "Confirm Irreversible Clean",
                "Emptying the Windows Recycle Bin is permanent and cannot be undone. Proceed?",
                QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.Cancel,
            )
            if reply != QMessageBox.StandardButton.Yes:
                return

        admin_targets = [t for t in targets if t in ADMIN_REQUIRED_TARGETS]
        standard_targets = [t for t in targets if t not in ADMIN_REQUIRED_TARGETS]

        outcome = clean_targets(standard_targets, allow_locked_browser_skip=False, dev_roots=self.settings.dev_workspace_roots)
        freed = outcome.freed_bytes

        if admin_targets and not is_admin():
            fd, res_path = tempfile.mkstemp(prefix="wp_elev_", suffix=".json")
            os.close(fd)
            if launch_elevated_worker(admin_targets, res_path):
                time.sleep(1.5)
                try:
                    elev_data = json.loads(Path(res_path).read_text(encoding="utf-8"))
                    freed += int(elev_data.get("freed_bytes", 0))
                except Exception:
                    pass
        elif admin_targets:
            elev_outcome = clean_targets(admin_targets, allow_locked_browser_skip=True, dev_roots=self.settings.dev_workspace_roots)
            freed += elev_outcome.freed_bytes

        self.settings.lifetime_freed_bytes += freed
        self.store.save(self.settings)
        self.scan_summary.setText(
            f"Cleaned {freed / (1024 * 1024):.1f} MB (skipped {outcome.skipped_locked} locked, {outcome.skipped_reparse} reparse)."
        )
        self.clean_btn.setEnabled(False)

    def _close_all_apps(self) -> None:
        closable = [a for a in self.latest_apps if a.protection_tier == "closable"]
        if not closable:
            return
        reply = QMessageBox.warning(
            self,
            "Confirm Close All Apps",
            f"Send graceful WM_CLOSE to {len(closable)} app(s)? Unsaved changes may be lost if forced later.",
            QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.Cancel,
        )
        if reply != QMessageBox.StandardButton.Yes:
            return

        for app in closable:
            self._graceful_close_single(app)

    def _add_whitelist_entry(self) -> None:
        val = self.whitelist_input.text().strip().lower()
        if val and val not in self.settings.user_whitelist:
            self.settings.user_whitelist.append(val)
            self.store.save(self.settings)
            self.whitelist_view.addItem(val)
            self.whitelist_input.clear()

    def _toggle_startup(self, checked: bool) -> None:
        ok, msg = set_startup_enabled(checked, self.settings.start_minimized_tray)
        if ok:
            self.settings.launch_at_startup = checked
            self.store.save(self.settings)
            self.scan_summary.setText(msg)

    def _trigger_quick_action(self, action_id: str) -> None:
        ok, msg = run_quick_action(action_id)
        self.logger.info("QUICK_ACTION | %s | ok=%s | %s", action_id, ok, msg)
        self.scan_summary.setText(msg)

    def closeEvent(self, event) -> None:
        self.telemetry.stop()
        super().closeEvent(event)
`,
  },
  {
    path: 'winpulse/main.py',
    category: 'UI & Tray',
    description:
      'Application entry point wiring tray flyout signals (Context Modes, Close Top Hog, 30s RAM alert), --clean-elevated UAC worker, and OFL font registration.',
    language: 'python',
    content: `from __future__ import annotations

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
    parser.add_argument("--targets", default="", help="Comma-separated cleaner target IDs")
    parser.add_argument("--result-file", default="", help="JSON path for elevated clean summary")
    parser.add_argument("--minimized", action="store_true", help="Start minimized to system tray")
    args = parser.parse_args()

    if args.clean_elevated:
        return run_elevated_cli(args.targets, args.result_file)

    app = QApplication(sys.argv)
    app.setApplicationName("WinPulse")
    app.setStyleSheet(FLUENT_DARK_QSS)
    register_bundled_fonts()

    window = WinPulseDashboard()
    tray = WinPulseTrayController(window)

    tray.open_action.triggered.connect(window.showNormal)
    tray.flyout.open_dashboard_requested.connect(window.showNormal)
    tray.flyout.quick_scan_requested.connect(lambda: (window.showNormal(), window.run_scan()))
    tray.flyout.context_mode_requested.connect(window.apply_context_mode)
    tray.flyout.close_top_hog_requested.connect(window.close_top_hog)
    tray.quit_action.triggered.connect(app.quit)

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
`,
  },
];
