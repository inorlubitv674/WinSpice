import type { CleanTarget, ScanPreviewItem } from '../types/winpulse';

const item = (path: string, sizeMb: number, kind: ScanPreviewItem['kind'] = 'dir'): ScanPreviewItem => ({
  path,
  sizeMb,
  kind,
});

/**
 * Display-only definitions for the browser preview. IDs and browser process
 * names mirror native/winpulse/cleaner_worker.py; these estimates are never
 * reported as bytes actually freed by an operating-system clean.
 */
export const INITIAL_CLEAN_TARGETS: CleanTarget[] = [
  {
    id: 'user_temp', label: 'User Temp', pathHint: '%TEMP% (AppData\\Local\\Temp)',
    enabled: true, requiresAdmin: false, estimatedMb: 1184, fileCount: 412,
    lockedFiles: 14, reparsePoints: 2,
    previewItems: [
      item('%TEMP%\\pip-build-env-98a1', 612), item('%TEMP%\\vscode-typescript-logs', 318),
      item('%TEMP%\\installer_payload.tmp', 254, 'file'), item('%TEMP%\\aria-debug-4102.log', 0, 'locked'),
      item('%TEMP%\\wsl-junction-link', 0, 'reparse_skipped'),
    ],
  },
  {
    id: 'system_temp', label: 'System Temp', pathHint: '%WINDIR%\\Temp',
    enabled: false, requiresAdmin: true, estimatedMb: 462, fileCount: 96,
    lockedFiles: 6, reparsePoints: 1,
    previewItems: [item('%WINDIR%\\Temp\\WinSAT_trace.etl', 290, 'file'), item('%WINDIR%\\Temp\\cab_8412_1', 172), item('%WINDIR%\\Temp\\MpCmdRun.log', 0, 'locked')],
  },
  {
    id: 'prefetch', label: 'Windows Prefetch', pathHint: '%WINDIR%\\Prefetch',
    enabled: false, requiresAdmin: true,
    defaultUncheckedTooltip: 'Optional: clearing Prefetch frees little space and slows subsequent launches until Windows rebuilds it.',
    estimatedMb: 42, fileCount: 128, lockedFiles: 0, reparsePoints: 0,
    previewItems: [item('%WINDIR%\\Prefetch\\CHROME.EXE-8F41.pf', 18, 'file'), item('%WINDIR%\\Prefetch\\CODE.EXE-41A9.pf', 24, 'file')],
  },
  {
    id: 'chrome', label: 'Google Chrome Caches', pathHint: 'Local State profiles (Cache_Data, Code Cache, GPUCache)',
    enabled: true, requiresAdmin: false, browserExe: 'chrome.exe', profiles: ['Default', 'Profile 1', 'Work'],
    estimatedMb: 685, fileCount: 1840, lockedFiles: 0, reparsePoints: 0,
    previewItems: [item('Default\\Cache\\Cache_Data', 342), item('Profile 1\\Code Cache', 205), item('Work\\GPUCache', 138)],
  },
  {
    id: 'edge', label: 'Microsoft Edge Caches', pathHint: 'Local State profiles (Cache_Data, Code Cache, GPUCache)',
    enabled: true, requiresAdmin: false, browserExe: 'msedge.exe', profiles: ['Default', 'Profile 1'],
    estimatedMb: 310, fileCount: 920, lockedFiles: 0, reparsePoints: 0,
    previewItems: [item('Default\\Cache\\Cache_Data', 215), item('Profile 1\\GPUCache', 95)],
  },
  {
    id: 'brave', label: 'Brave Caches', pathHint: 'Local State profiles (Cache_Data, Code Cache, GPUCache)',
    enabled: false, requiresAdmin: false, browserExe: 'brave.exe', profiles: ['Default'],
    estimatedMb: 120, fileCount: 300, lockedFiles: 0, reparsePoints: 0,
    previewItems: [item('Default\\Cache\\Cache_Data', 120)],
  },
  {
    id: 'vivaldi', label: 'Vivaldi Caches', pathHint: 'Local State profiles (Cache_Data, Code Cache, GPUCache)',
    enabled: false, requiresAdmin: false, browserExe: 'vivaldi.exe', profiles: ['Default'],
    estimatedMb: 90, fileCount: 220, lockedFiles: 0, reparsePoints: 0,
    previewItems: [item('Default\\Cache\\Cache_Data', 90)],
  },
  {
    id: 'opera', label: 'Opera Caches', pathHint: 'Local State profiles (Cache_Data, Code Cache, GPUCache)',
    enabled: false, requiresAdmin: false, browserExe: 'opera.exe', profiles: ['Default'],
    estimatedMb: 75, fileCount: 180, lockedFiles: 0, reparsePoints: 0,
    previewItems: [item('Default\\Cache\\Cache_Data', 75)],
  },
  {
    id: 'dev_caches', label: 'Developer Caches (__pycache__, pytest, npm)', pathHint: 'Configured workspace roots & npm cache',
    enabled: false, requiresAdmin: false, estimatedMb: 940, fileCount: 2410,
    lockedFiles: 0, reparsePoints: 1,
    previewItems: [item('%LOCALAPPDATA%\\npm-cache\\_cacache', 540), item('Projects\\api-service\\__pycache__', 112), item('Projects\\web-ui\\node_modules\\.cache', 288), item('Projects\\shared-symlink', 0, 'reparse_skipped')],
  },
  {
    id: 'delivery_opt', label: 'Windows Delivery Optimization', pathHint: '%WINDIR%\\SoftwareDistribution\\DeliveryOptimization\\Cache',
    enabled: false, requiresAdmin: true, estimatedMb: 780, fileCount: 34,
    lockedFiles: 2, reparsePoints: 0,
    previewItems: [item('DeliveryOptimization\\Cache\\49f1a0c2', 520), item('DeliveryOptimization\\Cache\\88d29b11', 260)],
  },
  {
    id: 'crash_dumps', label: 'Windows & App Crash Dumps', pathHint: '%LOCALAPPDATA%\\CrashDumps & %WINDIR%\\Minidump',
    enabled: false, requiresAdmin: true, estimatedMb: 345, fileCount: 9,
    lockedFiles: 0, reparsePoints: 0,
    previewItems: [item('%LOCALAPPDATA%\\CrashDumps\\node.exe.14820.dmp', 217, 'file'), item('%WINDIR%\\Minidump\\121726-11420-01.dmp', 128, 'file')],
  },
  {
    id: 'windows_update', label: 'Windows Update Download Cache', pathHint: '%WINDIR%\\SoftwareDistribution\\Download',
    enabled: false, requiresAdmin: true,
    defaultUncheckedTooltip: 'Optional: active update files may be locked and are skipped automatically.',
    estimatedMb: 1320, fileCount: 214, lockedFiles: 8, reparsePoints: 0,
    previewItems: [item('SoftwareDistribution\\Download\\7c92a418...', 890), item('SoftwareDistribution\\Download\\3b10f822...', 430), item('SoftwareDistribution\\Download\\wuau_lock.edb', 0, 'locked')],
  },
  {
    id: 'thumbcache', label: 'Windows Thumbnail Cache', pathHint: '%LOCALAPPDATA%\\Microsoft\\Windows\\Explorer\\thumbcache_*.db',
    enabled: false, requiresAdmin: false, estimatedMb: 492, fileCount: 18,
    lockedFiles: 2, reparsePoints: 0,
    previewItems: [item('Explorer\\thumbcache_256.db', 312, 'file'), item('Explorer\\thumbcache_1024.db', 180, 'file')],
  },
  {
    id: 'recycle_bin', label: 'Windows Recycle Bin', pathHint: 'Shell API SHEmptyRecycleBinW',
    enabled: false, requiresAdmin: false, irreversible: true, estimatedMb: 840, fileCount: 64,
    lockedFiles: 0, reparsePoints: 0,
    previewItems: [item('$Recycle.Bin\\build-artifacts-old.zip', 590, 'file'), item('$Recycle.Bin\\screen-recording-04.mp4', 250, 'file')],
  },
];
