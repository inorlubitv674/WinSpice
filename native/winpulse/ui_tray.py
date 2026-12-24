from __future__ import annotations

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
    accent = QColor("#FBBF24") if ram_alert else QColor("#62D9FF")
    painter.setBrush(QColor("#111722"))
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
        self._last_ram_alert: bool | None = None
        self.tray.show()

    def _on_activated(self, reason: QSystemTrayIcon.ActivationReason) -> None:
        if reason == QSystemTrayIcon.ActivationReason.Trigger:
            pos = QCursor.pos()
            self.flyout.move(max(10, pos.x() - 300), max(10, pos.y() - 280))
            self.flyout.show()
            self.flyout.raise_()

    def set_ram_alert(self, alert_active: bool) -> None:
        if self._last_ram_alert == alert_active:
            return
        self._last_ram_alert = alert_active
        self.tray.setIcon(create_tray_icon(alert_active))
