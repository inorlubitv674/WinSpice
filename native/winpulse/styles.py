FLUENT_DARK_QSS = """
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
