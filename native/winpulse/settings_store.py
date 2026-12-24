from __future__ import annotations

import json
import logging
import math
import os
import tempfile
from dataclasses import asdict, dataclass, field
from logging.handlers import RotatingFileHandler
from pathlib import Path

from winpulse.safety_filter import DEFAULT_USER_SAFEGUARDS


@dataclass
class WinPulseSettings:
    user_whitelist: list[str] = field(default_factory=lambda: list(DEFAULT_USER_SAFEGUARDS))
    dev_workspace_roots: list[str] = field(default_factory=lambda: [str(Path.home() / "Projects")])
    clean_user_temp: bool = True
    clean_system_temp: bool = False
    clean_prefetch: bool = False
    clean_chrome_cache: bool = True
    clean_edge_cache: bool = True
    clean_other_chromium: bool = False
    clean_dev_caches: bool = False
    clean_delivery_opt: bool = False
    clean_crash_dumps: bool = False
    clean_windows_update: bool = False
    clean_thumbcache: bool = False
    clean_recycle_bin: bool = False
    launch_at_startup: bool = False
    start_minimized_tray: bool = False
    cpu_alert_threshold_pct: int = 90
    ram_alert_threshold_pct: int = 85
    ram_alert_sustained_sec: int = 30
    low_disk_alert_gb: float = 20.0
    lifetime_freed_bytes: int = 0


_BOOL_FIELDS = (
    "clean_user_temp",
    "clean_system_temp",
    "clean_prefetch",
    "clean_chrome_cache",
    "clean_edge_cache",
    "clean_other_chromium",
    "clean_dev_caches",
    "clean_delivery_opt",
    "clean_crash_dumps",
    "clean_windows_update",
    "clean_thumbcache",
    "clean_recycle_bin",
    "launch_at_startup",
    "start_minimized_tray",
)


def validate_settings(settings: WinPulseSettings) -> None:
    """Reject malformed settings instead of allowing them to reach OS operations."""
    for name in ("user_whitelist", "dev_workspace_roots"):
        value = getattr(settings, name)
        if not isinstance(value, list) or any(not isinstance(item, str) or not item.strip() for item in value):
            raise ValueError(f"{name} must be a list of non-empty strings")
        if any("\x00" in item for item in value):
            raise ValueError(f"{name} contains a null character")
    if any(not Path(item).is_absolute() for item in settings.dev_workspace_roots):
        raise ValueError("dev_workspace_roots must contain absolute paths")
    for name in _BOOL_FIELDS:
        if type(getattr(settings, name)) is not bool:
            raise ValueError(f"{name} must be a boolean")
    for name in ("cpu_alert_threshold_pct", "ram_alert_threshold_pct"):
        value = getattr(settings, name)
        if type(value) is not int or not 1 <= value <= 100:
            raise ValueError(f"{name} must be an integer from 1 to 100")
    if type(settings.ram_alert_sustained_sec) is not int or settings.ram_alert_sustained_sec < 0:
        raise ValueError("ram_alert_sustained_sec must be a non-negative integer")
    if isinstance(settings.low_disk_alert_gb, bool) or not isinstance(settings.low_disk_alert_gb, (int, float)):
        raise ValueError("low_disk_alert_gb must be numeric")
    if not math.isfinite(settings.low_disk_alert_gb) or settings.low_disk_alert_gb <= 0:
        raise ValueError("low_disk_alert_gb must be a finite positive number")
    if type(settings.lifetime_freed_bytes) is not int or settings.lifetime_freed_bytes < 0:
        raise ValueError("lifetime_freed_bytes must be a non-negative integer")


def get_appdata_dir() -> Path:
    base = os.environ.get("APPDATA")
    if not base:
        base = str(Path.home() / "AppData" / "Roaming")
    app_dir = Path(base) / "WinPulse"
    app_dir.mkdir(parents=True, exist_ok=True)
    return app_dir


class SettingsStore:
    def __init__(self, config_dir: Path | None = None) -> None:
        self.config_dir = config_dir or get_appdata_dir()
        self.config_dir.mkdir(parents=True, exist_ok=True)
        self.settings_path = self.config_dir / "settings.json"
        self.load_warning: str | None = None

    def load(self) -> WinPulseSettings:
        self.load_warning = None
        if not self.settings_path.exists():
            return WinPulseSettings()
        try:
            raw = json.loads(self.settings_path.read_text(encoding="utf-8"))
            if not isinstance(raw, dict):
                raise ValueError("settings root must be a JSON object")
            defaults = asdict(WinPulseSettings())
            merged = {key: raw.get(key, value) for key, value in defaults.items()}
            settings = WinPulseSettings(**merged)
            validate_settings(settings)
            return settings
        except (OSError, json.JSONDecodeError, TypeError, ValueError) as exc:
            self.load_warning = f"Settings could not be loaded; safe defaults are active: {exc}"
            logging.getLogger(__name__).warning(self.load_warning)
            return WinPulseSettings()

    def save(self, settings: WinPulseSettings) -> None:
        validate_settings(settings)
        payload = json.dumps(asdict(settings), indent=2)
        fd, tmp_path = tempfile.mkstemp(prefix="settings_", suffix=".tmp", dir=str(self.config_dir))
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                handle.write(payload)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_path, self.settings_path)
        finally:
            try:
                if os.path.exists(tmp_path):
                    os.unlink(tmp_path)
            except OSError:
                pass


def get_audit_logger(config_dir: Path | None = None) -> logging.Logger:
    log_dir = config_dir or get_appdata_dir()
    log_dir.mkdir(parents=True, exist_ok=True)
    log_path = log_dir / "audit.log"
    logger = logging.getLogger("winpulse.audit")
    logger.setLevel(logging.INFO)
    logger.propagate = False
    if not logger.handlers:
        try:
            handler = RotatingFileHandler(
                log_path,
                maxBytes=5 * 1024 * 1024,
                backupCount=3,
                encoding="utf-8",
            )
        except OSError:
            # A logging failure must not turn into a successful-clean report or
            # prevent the rest of the application from starting.
            logger.addHandler(logging.NullHandler())
        else:
            handler.setFormatter(logging.Formatter("%(asctime)s | %(levelname)s | %(message)s"))
            logger.addHandler(handler)
    return logger
