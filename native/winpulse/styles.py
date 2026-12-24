FLUENT_DARK_QSS = """
QMainWindow, QWidget#RootCanvas {
    background-color: #080b12;
    color: #E7EEF8;
    font-family: "Segoe UI Variable", "Segoe UI", sans-serif;
    font-size: 13px;
}

QFrame#PanelCard {
    background-color: #111722;
    border: 1px solid rgba(148, 163, 184, 0.15);
    border-radius: 12px;
}

QLabel#TitleHeading {
    font-family: "Segoe UI Variable Display", "Segoe UI", sans-serif;
    font-size: 18px;
    font-weight: 600;
    color: #F1F5FB;
}

QLabel#SubtitleHeading {
    color: #8E9EB3;
    font-size: 11px;
}

QLabel#MetricMono {
    font-family: "Cascadia Mono", "JetBrains Mono", "Consolas", monospace;
    font-size: 12px;
    color: #D5E0ED;
}

QPushButton {
    background-color: #182231;
    color: #D5E0ED;
    border: 1px solid rgba(148, 163, 184, 0.18);
    border-radius: 8px;
    padding: 7px 13px;
    font-weight: 500;
}

QPushButton:hover {
    background-color: #22314A;
    border-color: rgba(98, 217, 255, 0.35);
    color: #F1F5FB;
}

QPushButton:pressed {
    background-color: #101A28;
}

QPushButton#NavButton {
    background-color: transparent;
    border: none;
    color: #8E9EB3;
    padding: 8px 12px;
}

QPushButton#NavButton:hover {
    background-color: rgba(148, 163, 184, 0.07);
    color: #E7EEF8;
}

QPushButton#NavButton:checked {
    background-color: rgba(98, 217, 255, 0.12);
    color: #8CE5FF;
}

QPushButton#PrimaryButton {
    background-color: #62D9FF;
    color: #07131C;
    border: none;
    font-weight: 600;
}

QPushButton#PrimaryButton:hover {
    background-color: #8CE5FF;
}

QPushButton#DangerButton {
    background-color: rgba(251, 113, 133, 0.12);
    color: #FDA4AF;
    border: 1px solid rgba(251, 113, 133, 0.35);
}

QPushButton#DangerButton:hover {
    background-color: rgba(251, 113, 133, 0.2);
    color: #FECDD3;
}

QLineEdit, QComboBox, QPlainTextEdit, QSpinBox, QDoubleSpinBox {
    background-color: #0D141F;
    color: #E7EEF8;
    border: 1px solid rgba(148, 163, 184, 0.22);
    border-radius: 7px;
    padding: 6px 10px;
    selection-background-color: #62D9FF;
    selection-color: #07131C;
}

QLineEdit:focus, QComboBox:focus, QPlainTextEdit:focus, QSpinBox:focus, QDoubleSpinBox:focus {
    border-color: #62D9FF;
}

QListWidget, QTreeWidget {
    background-color: #0D141F;
    alternate-background-color: #101824;
    border: 1px solid rgba(148, 163, 184, 0.13);
    border-radius: 9px;
    outline: none;
}

QListWidget::item, QTreeWidget::item {
    padding: 6px;
    border-bottom: 1px solid rgba(148, 163, 184, 0.07);
}

QListWidget::item:selected, QTreeWidget::item:selected {
    background-color: rgba(98, 217, 255, 0.12);
    color: #E7EEF8;
}

QHeaderView::section {
    background-color: #111722;
    color: #8E9EB3;
    border: none;
    border-bottom: 1px solid rgba(148, 163, 184, 0.15);
    padding: 7px 9px;
    font-size: 11px;
    font-weight: 600;
}

QCheckBox {
    spacing: 8px;
    color: #C5D1DF;
}

QCheckBox::indicator {
    width: 15px;
    height: 15px;
}

QProgressBar {
    background-color: #0D141F;
    border: none;
    border-radius: 5px;
    height: 8px;
    text-align: center;
}

QProgressBar::chunk {
    background-color: #62D9FF;
    border-radius: 5px;
}

QScrollBar:vertical {
    background: transparent;
    width: 9px;
    margin: 2px;
}

QScrollBar::handle:vertical {
    background: rgba(148, 163, 184, 0.25);
    min-height: 24px;
    border-radius: 5px;
}

QScrollBar::handle:vertical:hover {
    background: rgba(148, 163, 184, 0.4);
}

QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical {
    height: 0;
}

QToolTip {
    background-color: #182231;
    color: #E7EEF8;
    border: 1px solid rgba(148, 163, 184, 0.25);
    padding: 6px;
}
"""
