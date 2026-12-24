from __future__ import annotations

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

from winpulse.cleaner_worker import (
    ADMIN_REQUIRED_TARGETS,
    CleanerCancelled,
    ScanManifest,
    ScanTargetReport,
    clean_manifest,
    scan_manifest,
)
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
from winpulse.settings_store import SettingsStore, get_audit_logger


class TelemetryWorker(QThread):
    snapshot_ready = pyqtSignal(float, float, float, float, list, list, list, float, float, float)

    def __init__(self, get_whitelist) -> None:
        super().__init__()
        self._get_whitelist = get_whitelist
        self._prev_io = psutil.disk_io_counters()
        self._prev_ts = time.monotonic()
        self._last_apps: list[GroupedDesktopApp] = []

    def run(self) -> None:
        iteration = 0
        while not self.isInterruptionRequested():
            try:
                cpu = psutil.cpu_percent(interval=None)
                per_core = psutil.cpu_percent(interval=None, percpu=True)
                try:
                    freqs = [
                        round(item.current / 1000.0, 2)
                        for item in (psutil.cpu_freq(percpu=True) or [])
                        if item.current
                    ]
                except (OSError, psutil.Error):
                    freqs = []
                vm = psutil.virtual_memory()
                used_gb = (vm.total - vm.available) / (1024 ** 3)
                total_gb = vm.total / (1024 ** 3)
                system_drive = os.environ.get("SystemDrive")
                drive_root = f"{system_drive}{os.sep}" if system_drive else str(Path.home().anchor)
                try:
                    disk_free_gb = psutil.disk_usage(drive_root).free / (1024 ** 3)
                except (OSError, psutil.Error):
                    disk_free_gb = -1.0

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

                # Expensive window/process enumeration is less frequent than metrics.
                if iteration % 4 == 0:
                    self._last_apps = enumerate_grouped_apps(list(self._get_whitelist()))
                self.snapshot_ready.emit(
                    cpu,
                    vm.percent,
                    used_gb,
                    total_gb,
                    self._last_apps,
                    per_core,
                    freqs,
                    read_mb_s,
                    write_mb_s,
                    disk_free_gb,
                )
                iteration += 1
                for _ in range(6):
                    if self.isInterruptionRequested():
                        return
                    self.msleep(250)
            except Exception as exc:
                # A telemetry adapter failure must not silently kill the QThread.
                self.logger_message(f"{type(exc).__name__}: {exc}")
                for _ in range(6):
                    if self.isInterruptionRequested():
                        return
                    self.msleep(250)

    def logger_message(self, message: str) -> None:
        # Keep telemetry failures visible without touching Qt widgets from this thread.
        print(f"WinPulse telemetry: {message}")

    def stop(self) -> None:
        self.requestInterruption()
        self.wait()


class ScanWorker(QThread):
    scan_finished = pyqtSignal(int, object)
    failed = pyqtSignal(int, str)

    def __init__(self, targets: list[str], dev_roots: list[str], generation: int) -> None:
        super().__init__()
        self.targets = targets
        self.dev_roots = dev_roots
        self.generation = generation

    def run(self) -> None:
        try:
            manifest = scan_manifest(
                self.targets,
                self.dev_roots,
                cancel_check=self.isInterruptionRequested,
            )
        except CleanerCancelled:
            return
        except Exception as exc:
            self.failed.emit(self.generation, f"{type(exc).__name__}: {exc}")
        else:
            self.scan_finished.emit(self.generation, manifest)


class CloseAppWorker(QThread):
    completed = pyqtSignal(object, bool, str)

    def __init__(self, app: GroupedDesktopApp, user_whitelist: list[str]) -> None:
        super().__init__()
        self.app = app
        self.user_whitelist = user_whitelist

    def run(self) -> None:
        try:
            ok, msg = graceful_close_app(
                self.app,
                timeout_ms=3000,
                user_whitelist=self.user_whitelist,
            )
        except Exception as exc:
            ok, msg = False, f"{type(exc).__name__}: {exc}"
        self.completed.emit(self.app, ok, msg)


class ForceKillWorker(QThread):
    completed = pyqtSignal(object, bool, str)

    def __init__(self, app: GroupedDesktopApp, user_whitelist: list[str]) -> None:
        super().__init__()
        self.app = app
        self.user_whitelist = user_whitelist

    def run(self) -> None:
        try:
            ok, msg = force_terminate_app(self.app, user_whitelist=self.user_whitelist)
        except Exception as exc:
            ok, msg = False, f"{type(exc).__name__}: {exc}"
        self.completed.emit(self.app, ok, msg)


class QuickActionWorker(QThread):
    completed = pyqtSignal(str, bool, str)

    def __init__(self, action: str) -> None:
        super().__init__()
        self.action = action

    def run(self) -> None:
        try:
            ok, msg = run_quick_action(self.action)
        except Exception as exc:
            ok, msg = False, f"{type(exc).__name__}: {exc}"
        self.completed.emit(self.action, ok, msg)


class CleanWorker(QThread):
    completed = pyqtSignal(int, object)
    failed = pyqtSignal(int, str)

    def __init__(self, manifest: ScanManifest, generation: int) -> None:
        super().__init__()
        self.manifest = manifest
        self.generation = generation

    @staticmethod
    def _merge(target, additional) -> None:
        target.freed_bytes += additional.freed_bytes
        target.deleted_files += additional.deleted_files
        target.skipped_locked += additional.skipped_locked
        target.skipped_reparse += additional.skipped_reparse
        target.skipped_permission += additional.skipped_permission
        target.skipped_other += additional.skipped_other
        target.errors.extend(additional.errors)
        target.blocked.extend(additional.blocked)

    def _run_elevated(self, targets: list[str]):
        from winpulse.cleaner_worker import CleanOutcome

        outcome = CleanOutcome()
        result_fd, result_name = tempfile.mkstemp(prefix="wp_elev_result_", suffix=".json")
        os.close(result_fd)
        manifest_fd, manifest_name = tempfile.mkstemp(prefix="wp_elev_manifest_", suffix=".json")
        result_path = Path(result_name)
        manifest_path = Path(manifest_name)
        try:
            with os.fdopen(manifest_fd, "w", encoding="utf-8") as handle:
                import json as manifest_json
                manifest_json.dump(self.manifest.filtered(targets).to_dict(), handle)
                handle.flush()
                os.fsync(handle.fileno())
            if not launch_elevated_worker(targets, str(result_path), str(manifest_path)):
                outcome.errors.append("Could not launch the elevated cleanup worker")
                return outcome
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline and not self.isInterruptionRequested():
                try:
                    if result_path.stat().st_size:
                        data = json.loads(result_path.read_text(encoding="utf-8"))
                        if not isinstance(data, dict):
                            raise ValueError("Elevated result is not an object")
                        elevated = CleanOutcome(
                            freed_bytes=int(data.get("freed_bytes", 0)),
                            deleted_files=int(data.get("deleted_files", 0)),
                            skipped_locked=int(data.get("skipped_locked", 0)),
                            skipped_reparse=int(data.get("skipped_reparse", 0)),
                            skipped_permission=int(data.get("skipped_permission", 0)),
                            skipped_other=int(data.get("skipped_other", 0)),
                            errors=[str(item) for item in data.get("errors", [])],
                            blocked=[str(item) for item in data.get("blocked", [])],
                        )
                        return elevated
                except (OSError, ValueError, TypeError, json.JSONDecodeError):
                    pass
                time.sleep(0.25)
            outcome.errors.append("Elevated cleanup worker timed out")
            return outcome
        finally:
            for path in (result_path, manifest_path):
                try:
                    path.unlink()
                except OSError:
                    pass

    def run(self) -> None:
        from winpulse.cleaner_worker import CleanOutcome

        try:
            target_ids = [report.target_id for report in self.manifest.reports]
            admin_targets = [target for target in target_ids if target in ADMIN_REQUIRED_TARGETS]
            standard_targets = [target for target in target_ids if target not in ADMIN_REQUIRED_TARGETS]
            outcome = CleanOutcome()
            if standard_targets:
                self._merge(
                    outcome,
                    clean_manifest(
                        self.manifest,
                        standard_targets,
                        cancel_check=self.isInterruptionRequested,
                    ),
                )
            if admin_targets:
                if is_admin():
                    elevated = clean_manifest(
                        self.manifest,
                        admin_targets,
                        cancel_check=self.isInterruptionRequested,
                    )
                else:
                    elevated = self._run_elevated(admin_targets)
                self._merge(outcome, elevated)
        except CleanerCancelled:
            return
        except Exception as exc:
            self.failed.emit(self.generation, f"{type(exc).__name__}: {exc}")
        else:
            self.completed.emit(self.generation, outcome)


class AppRowWidget(QWidget):
    end_task_clicked = pyqtSignal(object)
    force_kill_clicked = pyqtSignal(object)

    def __init__(
        self,
        app: GroupedDesktopApp,
        awaiting_force: bool = False,
        closing: bool = False,
    ) -> None:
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

        if closing:
            closing_lbl = QLabel("Closing...")
            closing_lbl.setStyleSheet("color: #60CDFF; padding-right: 6px;")
            layout.addWidget(closing_lbl)
        elif app.protection_tier in {"system", "whitelisted"}:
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
        self.settings_warning = self.store.load_warning
        self.logger = get_audit_logger(self.store.config_dir)
        self.identity = get_msix_identity()
        self.latest_apps: list[GroupedDesktopApp] = []
        self.awaiting_force_keys: set[str] = set()
        self.awaiting_force_signatures: dict[str, tuple] = {}
        self.last_scan_reports: list[ScanTargetReport] = []
        self.last_scan_manifest: ScanManifest | None = None
        self.scan_generation = 0
        self.clean_generation = 0
        self.high_ram_since: float | None = None
        self.ram_alert_active = False
        self.core_peak_ghz: list[float] = []
        self.core_widgets: list[tuple[QProgressBar, QLabel]] = []
        self.active_workers: set[QThread] = set()
        self.closing_keys: set[str] = set()
        self.scan_worker: ScanWorker | None = None
        self.clean_worker: CleanWorker | None = None
        self._shutting_down = False
        self._last_rendered_apps: list[GroupedDesktopApp] = []

        root = QWidget()
        root.setObjectName("RootCanvas")
        self.setCentralWidget(root)
        main_layout = QVBoxLayout(root)
        main_layout.setContentsMargins(20, 16, 20, 16)
        main_layout.setSpacing(14)

        nav_bar = QHBoxLayout()
        nav_bar.setSpacing(8)
        brand = QLabel("WinPulse")
        brand.setObjectName("TitleHeading")
        subtitle = QLabel("System monitor & PC cleaner")
        subtitle.setObjectName("SubtitleHeading")
        nav_bar.addWidget(brand)
        nav_bar.addWidget(subtitle)
        nav_bar.addStretch()

        self.stack = QStackedWidget()
        self.nav_buttons: list[QPushButton] = []
        for idx, title in enumerate(["Processes", "Safeguards", "Startup & alerts", "Audit log"]):
            btn = QPushButton(title)
            btn.setObjectName("NavButton")
            btn.setCheckable(True)
            btn.clicked.connect(lambda _=False, i=idx: self._switch_tab(i))
            self.nav_buttons.append(btn)
            nav_bar.addWidget(btn)
        self.nav_buttons[0].setChecked(True)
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
        for button_index, button in enumerate(self.nav_buttons):
            button.setChecked(button_index == index)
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
            "brave": QCheckBox("Brave Caches (Local State)"),
            "vivaldi": QCheckBox("Vivaldi Caches (Local State)"),
            "opera": QCheckBox("Opera Caches (Local State)"),
            "dev_caches": QCheckBox("Developer Caches (__pycache__, pytest, npm)"),
            "delivery_opt": QCheckBox("Delivery Optimization Cache (Requires Admin)"),
            "crash_dumps": QCheckBox("Windows & App Crash Dumps (Requires Admin)"),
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
        for browser_target in ("brave", "vivaldi", "opera"):
            self.target_checks[browser_target].setChecked(self.settings.clean_other_chromium)
        self.target_checks["dev_caches"].setChecked(self.settings.clean_dev_caches)
        self.target_checks["delivery_opt"].setChecked(self.settings.clean_delivery_opt)
        self.target_checks["crash_dumps"].setChecked(self.settings.clean_crash_dumps)
        self.target_checks["windows_update"].setChecked(self.settings.clean_windows_update)
        self.target_checks["thumbcache"].setChecked(self.settings.clean_thumbcache)
        self.target_checks["recycle_bin"].setChecked(self.settings.clean_recycle_bin)

        for box in self.target_checks.values():
            box.toggled.connect(self._invalidate_scan)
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

        if not self.identity.is_known:
            pkg_text = "Runtime Identity: Unknown — startup controls disabled"
        elif self.identity.is_packaged:
            pkg_text = f"Runtime Identity: MSIX Packaged ({self.identity.package_full_name}) · {self.identity.startup_mechanism}"
        else:
            pkg_text = f"Runtime Identity: Unpackaged EXE · {self.identity.startup_mechanism}"
        layout.addWidget(QLabel(pkg_text))

        self.startup_chk = QCheckBox(
            "Launch WinPulse at Windows Startup"
            if not self.identity.is_packaged
            else "StartupTask Managed via Windows Settings (WinPulseStartupTask)"
        )
        self.startup_chk.setChecked(self.settings.launch_at_startup and self.identity.is_known and not self.identity.is_packaged)
        self.startup_chk.setEnabled(self.identity.is_known and not self.identity.is_packaged)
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

        if self.settings_warning:
            warning = QLabel(self.settings_warning)
            warning.setStyleSheet("color: #FBBF24;")
            warning.setWordWrap(True)
            layout.addWidget(warning)
        layout.addWidget(QLabel("Startup Impact Entries (HKCU & HKLM)"))
        self.startup_list = QListWidget()
        for entry in list_startup_entries():
            self.startup_list.addItem(f"[{entry['hive']}] {entry['name']} — {entry['command']}")
        layout.addWidget(self.startup_list)
        self.stack.addWidget(page)

    def _persist_settings(self) -> bool:
        try:
            self.store.save(self.settings)
        except (OSError, ValueError) as exc:
            self.settings_warning = f"Settings were not saved: {exc}"
            self.logger.error("SETTINGS_SAVE_FAILED | %s", exc)
            self.scan_summary.setText(self.settings_warning)
            return False
        self.settings_warning = None
        return True

    def _save_thresholds(self) -> None:
        self.settings.cpu_alert_threshold_pct = self.cpu_thresh_spin.value()
        self.settings.ram_alert_threshold_pct = self.ram_thresh_spin.value()
        self.settings.low_disk_alert_gb = round(self.disk_thresh_spin.value(), 1)
        if not self._persist_settings():
            return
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
        top.addWidget(QLabel(r"Audit Log (%APPDATA%\WinPulse\audit.log)"))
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
        log_path = self.store.config_dir / "audit.log"
        if not log_path.exists():
            self.audit_text.setPlainText("No audit entries logged yet.")
            return
        cat = self.audit_filter.currentText()
        lines = log_path.read_text(encoding="utf-8", errors="replace").splitlines()
        if cat != "ALL":
            lines = [ln for ln in lines if cat in ln]
        self.audit_text.setPlainText("\n".join(reversed(lines[-300:])))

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
            freq = freqs[idx] if idx < len(freqs) else None
            if freq is not None:
                self.core_peak_ghz[idx] = max(self.core_peak_ghz[idx], freq)
            bar, stat = self.core_widgets[idx]
            bar.setValue(int(pct))
            freq_text = f"{freq:.2f}" if freq is not None else "n/a"
            peak = self.core_peak_ghz[idx]
            peak_text = f"{peak:.2f}" if peak else "n/a"
            stat.setText(f"{pct:4.0f}% · {freq_text}/{peak_text} GHz")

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
        disk_text = f"{disk_free_gb:.1f} GB free" if disk_free_gb >= 0 else "unknown"
        self.disk_label.setText(
            f"Disk I/O: {read_mb_s:.1f} MB/s R · {write_mb_s:.1f} MB/s W · {disk_text}"
        )

        alerts: list[str] = []
        if cpu >= self.settings.cpu_alert_threshold_pct:
            alerts.append(f"CPU >= {self.settings.cpu_alert_threshold_pct}%")
        if ram_pct >= self.settings.ram_alert_threshold_pct:
            alerts.append(f"RAM >= {self.settings.ram_alert_threshold_pct}%")
        if 0 <= disk_free_gb <= self.settings.low_disk_alert_gb:
            alerts.append(f"Low Disk <= {self.settings.low_disk_alert_gb:.0f} GB")
        self.threshold_alert_label.setVisible(bool(alerts))
        if alerts:
            self.threshold_alert_label.setText("Threshold Alert: " + " · ".join(alerts))

        for key, signature in list(self.awaiting_force_signatures.items()):
            current = next((app for app in apps if app.app_key == key), None)
            if current is None or self._app_identity_signature(current) != signature:
                self.awaiting_force_signatures.pop(key, None)
                self.awaiting_force_keys.discard(key)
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

    def _invalidate_scan(self, _checked: bool = False) -> None:
        self.scan_generation += 1
        self.last_scan_reports = []
        self.last_scan_manifest = None
        self.scan_tree.clear()
        self.clean_btn.setEnabled(False)

    def _set_target_checks_enabled(self, enabled: bool) -> None:
        for box in self.target_checks.values():
            box.setEnabled(enabled)

    def _track_worker(self, worker: QThread) -> None:
        self.active_workers.add(worker)

        def on_finished(current=worker) -> None:
            self.active_workers.discard(current)
            # Clear Python references before Qt deletes the C++ QThread object;
            # otherwise a later isRunning() call can access a dead wrapper.
            if isinstance(current, ScanWorker) and self.scan_worker is current:
                self.scan_worker = None
            if isinstance(current, CleanWorker) and self.clean_worker is current:
                self.clean_worker = None

        worker.finished.connect(on_finished)
        worker.finished.connect(worker.deleteLater)
        worker.start()

    @staticmethod
    def _app_identity_signature(app: GroupedDesktopApp) -> tuple:
        identities = tuple(sorted(
            (identity.pid, identity.exe_path, identity.create_time)
            for identity in app.identities
        ))
        windows = tuple(sorted(app.window_pids.items()))
        return identities, windows

    def _remove_completed_app(self, completed: GroupedDesktopApp) -> None:
        signature = self._app_identity_signature(completed)
        self.latest_apps = [
            item for item in self.latest_apps
            if not (item.app_key == completed.app_key and self._app_identity_signature(item) == signature)
        ]

    def _render_apps(self, *_args) -> None:
        query = self.search_input.text().strip().casefold()
        signature = (
            query,
            tuple(
                (
                    app.app_key,
                    self._app_identity_signature(app),
                    app.protection_tier,
                    app.total_ram_mb,
                    app.process_count,
                    len(app.hwnds),
                    app.app_key in self.awaiting_force_keys,
                    app.app_key in self.closing_keys,
                )
                for app in self.latest_apps
            ),
        )
        if signature == getattr(self, "_last_render_signature", None):
            return
        self._last_render_signature = signature
        self.app_list.clear()
        for app in self.latest_apps:
            if query and query not in app.display_name.casefold() and query not in app.exe_name.casefold():
                continue
            item = QListWidgetItem()
            self.app_list.addItem(item)
            row = AppRowWidget(
                app,
                awaiting_force=app.app_key in self.awaiting_force_keys,
                closing=app.app_key in self.closing_keys,
            )
            row.end_task_clicked.connect(self._graceful_close_single)
            row.force_kill_clicked.connect(self._force_kill_single)
            item.setSizeHint(row.sizeHint())
            self.app_list.setItemWidget(item, row)

    def _graceful_close_single(self, app: GroupedDesktopApp) -> None:
        if app.protection_tier != "closable" or app.app_key in self.closing_keys:
            return
        self.closing_keys.add(app.app_key)
        worker = CloseAppWorker(app, list(self.settings.user_whitelist))
        worker.completed.connect(self._on_single_close_done)
        self._track_worker(worker)
        self._render_apps()

    def _on_single_close_done(self, app: GroupedDesktopApp, ok: bool, msg: str) -> None:
        self.closing_keys.discard(app.app_key)
        self.logger.info("APP_CLOSE | ok=%s | %s", ok, msg)
        if ok:
            self.awaiting_force_keys.discard(app.app_key)
            self.awaiting_force_signatures.pop(app.app_key, None)
            self._remove_completed_app(app)
            self.scan_summary.setText(msg)
        else:
            # Only a timeout offers Force Kill. Access/errors must not look like
            # an unsaved-work prompt.
            if "did not exit" in msg:
                self.awaiting_force_keys.add(app.app_key)
                self.awaiting_force_signatures[app.app_key] = self._app_identity_signature(app)
            self.scan_summary.setText(msg)
        self._render_apps()

    def _force_kill_single(self, app: GroupedDesktopApp) -> None:
        if app.app_key in self.closing_keys:
            return
        if (
            app.app_key in self.awaiting_force_keys
            and self.awaiting_force_signatures.get(app.app_key) != self._app_identity_signature(app)
        ):
            self.awaiting_force_keys.discard(app.app_key)
            self.awaiting_force_signatures.pop(app.app_key, None)
            self._render_apps()
            return
        reply = QMessageBox.warning(
            self,
            "Confirm Force Terminate",
            f"Force-terminating {app.display_name} may lose unsaved changes. Continue?",
            QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.Cancel,
        )
        if reply != QMessageBox.StandardButton.Yes:
            return
        self.closing_keys.add(app.app_key)
        worker = ForceKillWorker(app, list(self.settings.user_whitelist))
        worker.completed.connect(self._on_force_kill_done)
        self._track_worker(worker)

    def _on_force_kill_done(self, app: GroupedDesktopApp, ok: bool, msg: str) -> None:
        self.closing_keys.discard(app.app_key)
        self.logger.warning("APP_FORCE_KILL | ok=%s | %s", ok, msg)
        if ok:
            self.awaiting_force_keys.discard(app.app_key)
            self.awaiting_force_signatures.pop(app.app_key, None)
            self._remove_completed_app(app)
        self.scan_summary.setText(msg)
        self._render_apps()

    def close_top_hog(self) -> None:
        closable = [app for app in self.latest_apps if app.protection_tier == "closable"]
        if closable:
            self._graceful_close_single(closable[0])

    def apply_context_mode(self, mode_id: str) -> None:
        if mode_id == "focus":
            targets = {"chrome.exe", "msedge.exe", "discord.exe", "ms-teams.exe"}
            apps = [
                app for app in self.latest_apps
                if app.protection_tier == "closable" and app.exe_name.casefold() in targets
            ]
            if not apps:
                return
            reply = QMessageBox.question(
                self,
                "Confirm Focus Mode",
                f"Send WM_CLOSE to {len(apps)} app(s)? Unsaved work may require review.",
                QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.Cancel,
            )
            if reply != QMessageBox.StandardButton.Yes:
                return
            for app in apps:
                self._graceful_close_single(app)
            self.logger.info("SAFEGUARD | Activated Focus / Gaming Mode")
        elif mode_id == "meeting":
            existing = {item.casefold() for item in self.settings.user_whitelist}
            for exe in ("ms-teams.exe", "chrome.exe"):
                if exe not in existing:
                    self.settings.user_whitelist.append(exe)
                    existing.add(exe)
            if self._persist_settings():
                self.logger.info("SAFEGUARD | Activated Meeting Mode")
        elif mode_id == "dev":
            self.target_checks["user_temp"].setChecked(True)
            self.target_checks["dev_caches"].setChecked(True)
            self.logger.info("SAFEGUARD | Activated Dev Reset Mode")
        self.scan_summary.setText(f"Context mode {mode_id} applied")

    def _selected_targets(self) -> list[str]:
        return [target_id for target_id, box in self.target_checks.items() if box.isChecked()]

    def run_scan(self) -> None:
        if self._shutting_down or (self.scan_worker and self.scan_worker.isRunning()):
            return
        if self.clean_worker and self.clean_worker.isRunning():
            return
        targets = self._selected_targets()
        if not targets:
            return
        self.scan_generation += 1
        generation = self.scan_generation
        self.last_scan_reports = []
        self.last_scan_manifest = None
        self.clean_btn.setEnabled(False)
        self.scan_btn.setEnabled(False)
        self._set_target_checks_enabled(False)
        self.scan_summary.setText("Scanning selected folders and caches...")
        worker = ScanWorker(targets, list(self.settings.dev_workspace_roots), generation)
        self.scan_worker = worker
        worker.scan_finished.connect(self._on_scan_done)
        worker.failed.connect(self._on_scan_failed)
        self._track_worker(worker)

    def _on_scan_done(self, generation: int, manifest: ScanManifest) -> None:
        if generation != self.scan_generation or self._shutting_down:
            return
        self.last_scan_manifest = manifest
        reports = manifest.reports
        self.last_scan_reports = reports
        self.scan_btn.setEnabled(True)
        self._set_target_checks_enabled(True)
        self.scan_tree.clear()
        for node in build_scan_tree_model(reports):
            parent = QTreeWidgetItem([node.title, f"{node.size_mb:.1f} MB ({node.status_note})"])
            for child in node.children:
                parent.addChild(QTreeWidgetItem([child.label, child.detail]))
            self.scan_tree.addTopLevelItem(parent)
        total_mb = sum(report.estimated_bytes for report in reports) / (1024 * 1024)
        error_count = sum(len(report.errors) for report in reports)
        self.scan_summary.setText(
            f"Scan Ready: {total_mb:.1f} MB across {len(reports)} target(s); {error_count} error(s)"
            + (" — resolve scan errors before cleaning" if error_count else "")
        )
        self.clean_btn.setEnabled(bool(reports) and error_count == 0)

    def _on_scan_failed(self, generation: int, message: str) -> None:
        if generation != self.scan_generation or self._shutting_down:
            return
        self.scan_btn.setEnabled(True)
        self._set_target_checks_enabled(True)
        self.clean_btn.setEnabled(False)
        self.scan_summary.setText(f"Scan failed: {message}")
        self.logger.error("SCAN_FAILED | %s", message)

    def _confirm_and_clean(self) -> None:
        if self._shutting_down or (self.clean_worker and self.clean_worker.isRunning()):
            return
        # Clean exactly what was scanned, not whatever happens to be checked now.
        manifest = self.last_scan_manifest
        if manifest is None:
            return
        targets = [report.target_id for report in manifest.reports]
        if not targets:
            return
        if "recycle_bin" in targets:
            reply = QMessageBox.warning(
                self,
                "Confirm Irreversible Clean",
                "Emptying the Windows Recycle Bin is permanent and cannot be undone. Proceed?",
                QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.Cancel,
            )
            if reply != QMessageBox.StandardButton.Yes:
                return
        self.clean_generation += 1
        generation = self.clean_generation
        self.scan_btn.setEnabled(False)
        self.clean_btn.setEnabled(False)
        self._set_target_checks_enabled(False)
        self.scan_summary.setText("Cleaning selected targets...")
        worker = CleanWorker(manifest, generation)
        self.clean_worker = worker
        worker.completed.connect(self._on_clean_done)
        worker.failed.connect(self._on_clean_failed)
        self._track_worker(worker)

    def _on_clean_done(self, generation: int, outcome) -> None:
        if generation != self.clean_generation or self._shutting_down:
            return
        self.settings.lifetime_freed_bytes += outcome.freed_bytes
        if not self._persist_settings():
            outcome.errors.append(self.settings_warning or "Could not save settings")
        summary = (
            f"Freed {outcome.freed_bytes / (1024 * 1024):.1f} MB; "
            f"locked={outcome.skipped_locked}, permission={outcome.skipped_permission}, "
            f"reparse={outcome.skipped_reparse}, errors={len(outcome.errors)}"
        )
        if outcome.blocked:
            summary += f"; blocked={', '.join(outcome.blocked)}"
        self.scan_summary.setText(summary)
        self.logger.info("CLEAN_UI | %s", summary)
        for error in outcome.errors:
            self.logger.error("CLEAN_ERROR | %s", error)
        self.scan_btn.setEnabled(True)
        self._set_target_checks_enabled(True)
        self.clean_btn.setEnabled(False)
        self.last_scan_reports = []
        self.last_scan_manifest = None

    def _on_clean_failed(self, generation: int, message: str) -> None:
        if generation != self.clean_generation or self._shutting_down:
            return
        self.scan_summary.setText(f"Clean failed: {message}")
        self.logger.error("CLEAN_FAILED | %s", message)
        self.scan_btn.setEnabled(True)
        self._set_target_checks_enabled(True)
        self.clean_btn.setEnabled(False)

    def _close_all_apps(self) -> None:
        closable = [app for app in self.latest_apps if app.protection_tier == "closable"]
        if not closable:
            return
        reply = QMessageBox.warning(
            self,
            "Confirm Close All Apps",
            f"Send graceful WM_CLOSE to {len(closable)} app(s)? Unsaved changes may require review.",
            QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.Cancel,
        )
        if reply == QMessageBox.StandardButton.Yes:
            for app in closable:
                self._graceful_close_single(app)

    def _add_whitelist_entry(self) -> None:
        value = self.whitelist_input.text().strip().casefold()
        if value and "/" not in value and "\\" not in value and value not in self.settings.user_whitelist:
            self.settings.user_whitelist.append(value)
            if self._persist_settings():
                self.whitelist_view.addItem(value)
                self.whitelist_input.clear()
            else:
                self.settings.user_whitelist.remove(value)

    def _toggle_startup(self, checked: bool) -> None:
        previous = self.settings.launch_at_startup
        ok, message = set_startup_enabled(checked, self.settings.start_minimized_tray)
        if not ok:
            self.startup_chk.blockSignals(True)
            self.startup_chk.setChecked(previous)
            self.startup_chk.blockSignals(False)
            self.scan_summary.setText(message)
            self.logger.warning("STARTUP_ERROR | %s", message)
            return
        self.settings.launch_at_startup = checked
        if not self._persist_settings():
            # Do not leave the registry and saved/UI preference disagreeing.
            self.settings.launch_at_startup = previous
            rollback_ok, rollback_message = set_startup_enabled(previous, self.settings.start_minimized_tray)
            detail = message if rollback_ok else f"{message}; startup rollback also failed: {rollback_message}"
            self.startup_chk.blockSignals(True)
            self.startup_chk.setChecked(previous)
            self.startup_chk.blockSignals(False)
            self.scan_summary.setText(detail)
            self.logger.error("STARTUP_ROLLBACK | %s", detail)
            return
        self.scan_summary.setText(message)

    def toggle_startup_from_tray(self) -> None:
        self._toggle_startup(not self.settings.launch_at_startup)

    def _trigger_quick_action(self, action_id: str) -> None:
        if any(isinstance(worker, QuickActionWorker) and worker.isRunning() for worker in self.active_workers):
            return
        worker = QuickActionWorker(action_id)
        worker.completed.connect(self._on_quick_action_done)
        self._track_worker(worker)

    def _on_quick_action_done(self, action: str, ok: bool, message: str) -> None:
        self.logger.info("QUICK_ACTION | ok=%s | %s | %s", ok, action, message)
        self.scan_summary.setText(message)

    def shutdown(self) -> None:
        if self._shutting_down:
            return
        self._shutting_down = True
        self.telemetry.stop()
        for worker in list(self.active_workers):
            worker.requestInterruption()
        for worker in list(self.active_workers):
            worker.wait()

    def closeEvent(self, event) -> None:
        self.shutdown()
        super().closeEvent(event)
