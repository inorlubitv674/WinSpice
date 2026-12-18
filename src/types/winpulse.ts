export type NavTab = 'cockpit' | 'safeguards' | 'tray' | 'startup' | 'native';

export type ContextModeId = 'normal' | 'focus' | 'meeting' | 'dev';

export interface DesktopApp {
  id: string;
  displayName: string;
  exeName: string;
  exePath: string;
  processCount: number;
  ramMb: number;
  hwndCount: number;
  isUwp: boolean;
  hasUnsavedWork?: boolean;
  category: 'browser' | 'dev' | 'chat' | 'media' | 'utility';
  closeState?: 'idle' | 'closing_graceful' | 'awaiting_force';
}

export interface ScanPreviewItem {
  path: string;
  sizeMb: number;
  kind: 'dir' | 'file' | 'reparse_skipped' | 'locked';
}

export interface CleanTarget {
  id: string;
  label: string;
  pathHint: string;
  enabled: boolean;
  requiresAdmin: boolean;
  irreversible?: boolean;
  defaultUncheckedTooltip?: string;
  browserExe?: string;
  profiles?: string[];
  estimatedMb: number;
  fileCount: number;
  lockedFiles: number;
  reparsePoints: number;
  previewItems: ScanPreviewItem[];
}

export interface StartupEntry {
  id: string;
  name: string;
  command: string;
  hive: 'HKCU' | 'HKLM';
  impact: 'High' | 'Medium' | 'Low';
  enabled: boolean;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ACTION';
  category: 'CLEAN' | 'APP_CLOSE' | 'UAC' | 'QUICK_ACTION' | 'SAFEGUARD' | 'STARTUP';
  message: string;
}

export interface ScanReport {
  scannedAt: string;
  targets: CleanTarget[];
  totalReclaimableMb: number;
  totalFiles: number;
  totalReparseSkipped: number;
  blockedBrowsers: string[];
  requiresAdminClean: boolean;
}

export interface AlertThresholds {
  cpuAlertPct: number;
  ramAlertPct: number;
  lowDiskAlertGb: number;
}
