import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppNavigation } from './components/AppNavigation';
import { CockpitView } from './components/CockpitView';
import { SafeguardsView } from './components/SafeguardsView';
import { StartupAuditView } from './components/StartupAuditView';
import { TopBar } from './components/TopBar';
import { TrayModesView } from './components/TrayModesView';
import {
  DEFAULT_USER_WHITELIST,
  INITIAL_AUDIT_LOGS,
  INITIAL_CLEAN_TARGETS,
  INITIAL_DESKTOP_APPS,
  INITIAL_STARTUP_ENTRIES,
} from './data/initialState';
import { APP_VERSION, PREVIEW_MODE_LABEL, PREVIEW_POLL_INTERVAL_MS } from './data/constants';
import type {
  AlertThresholds,
  AuditLogEntry,
  CleanTarget,
  ContextModeId,
  DesktopApp,
  NavTab,
  ScanReport,
} from './types/winpulse';
import { isClosableApp } from './utils/protection';

const STORAGE_KEY = 'winpulse_preview_v2';
const RAM_ALERT_SUSTAINED_MS = 30_000;

const PAGE_META: Record<NavTab, { eyebrow: string; title: string; description: string }> = {
  cockpit: {
    eyebrow: 'Monitor',
    title: 'Processes & performance',
    description: 'A Task Manager–style view of simulated CPU, memory, disk, and active applications.',
  },
  safeguards: {
    eyebrow: 'Protection',
    title: 'Process safeguards',
    description: 'Manage the applications that WinPulse keeps out of destructive actions.',
  },
  tray: {
    eyebrow: 'Automation',
    title: 'Quick modes',
    description: 'Preview context profiles and the system tray experience.',
  },
  startup: {
    eyebrow: 'Configuration',
    title: 'Startup & audit',
    description: 'Review startup preferences, alert thresholds, and simulated audit events.',
  },
  native: {
    eyebrow: 'Windows package',
    title: 'Native application files',
    description: 'Inspect the Python, Win32, and packaging sources used to build the Windows app.',
  },
};
const NativeAppView = lazy(async () => {
  const module = await import('./components/NativeAppView');
  return { default: module.NativeAppView };
});

interface StoredPrefs {
  whitelist: string[];
  launchAtStartup: boolean;
  startMinimized: boolean;
  lifetimeFreedMb: number;
  cpuAlertPct: number;
  ramAlertPct: number;
  lowDiskAlertGb: number;
  msixPackagedMode: boolean;
}

const DEFAULT_PREFS: StoredPrefs = {
  whitelist: DEFAULT_USER_WHITELIST,
  launchAtStartup: false,
  startMinimized: false,
  lifetimeFreedMb: 0,
  cpuAlertPct: 90,
  ramAlertPct: 85,
  lowDiskAlertGb: 20,
  msixPackagedMode: false,
};

function finiteNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : fallback;
}

function loadPrefs(): { prefs: StoredPrefs; warning: string | null } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { prefs: DEFAULT_PREFS, warning: null };
    const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('preferences must be a JSON object');
    }
    const whitelist = Array.isArray(parsed.whitelist)
      ? parsed.whitelist.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : DEFAULT_USER_WHITELIST;
    return {
      prefs: {
        whitelist,
        launchAtStartup: parsed.launchAtStartup === true,
        startMinimized: parsed.startMinimized === true,
        // This is a browser demo, never a fabricated lifetime savings total.
        lifetimeFreedMb: 0,
        cpuAlertPct: finiteNumber(parsed.cpuAlertPct, 90, 50, 99),
        ramAlertPct: finiteNumber(parsed.ramAlertPct, 85, 50, 99),
        lowDiskAlertGb: finiteNumber(parsed.lowDiskAlertGb, 20, 2, 500),
        msixPackagedMode: parsed.msixPackagedMode === true,
      },
      warning: null,
    };
  } catch (error) {
    return {
      prefs: DEFAULT_PREFS,
      warning: `Saved preview preferences were invalid (${error instanceof Error ? error.message : 'storage error'}); safe defaults are active.`,
    };
  }
}

function nowTime(): string {
  return new Date().toTimeString().slice(0, 8);
}

function cloneTargets(targets: CleanTarget[]): CleanTarget[] {
  return targets.map((target) => ({
    ...target,
    profiles: target.profiles ? [...target.profiles] : undefined,
    previewItems: target.previewItems.map((item) => ({ ...item })),
  }));
}

export default function App() {
  const initial = useMemo(() => loadPrefs(), []);
  const [activeTab, setActiveTab] = useState<NavTab>('cockpit');
  const [apps, setApps] = useState<DesktopApp[]>(() => INITIAL_DESKTOP_APPS.map((app) => ({ ...app })));
  const [whitelist, setWhitelist] = useState<string[]>(initial.prefs.whitelist);
  const [targets, setTargets] = useState<CleanTarget[]>(() => cloneTargets(INITIAL_CLEAN_TARGETS));
  const [scanReport, setScanReport] = useState<ScanReport | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isCleaning, setIsCleaning] = useState(false);
  const [lastCleanSummary, setLastCleanSummary] = useState<string | null>(null);
  const [lifetimeFreedMb] = useState(0);
  const [contextMode, setContextMode] = useState<ContextModeId>('normal');
  const [launchAtStartup, setLaunchAtStartup] = useState(initial.prefs.launchAtStartup);
  const [startMinimized, setStartMinimized] = useState(initial.prefs.startMinimized);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(INITIAL_AUDIT_LOGS);
  const [simulateRamSpike, setSimulateRamSpike] = useState(false);
  const [simulateLowDisk, setSimulateLowDisk] = useState(false);
  const [msixPackagedMode, setMsixPackagedMode] = useState(initial.prefs.msixPackagedMode);
  const [thresholds, setThresholds] = useState<AlertThresholds>({
    cpuAlertPct: initial.prefs.cpuAlertPct,
    ramAlertPct: initial.prefs.ramAlertPct,
    lowDiskAlertGb: initial.prefs.lowDiskAlertGb,
  });
  const [cpuPct, setCpuPct] = useState(28);
  const [perCoreCpu, setPerCoreCpu] = useState<number[]>([34, 22, 41, 18, 29, 25, 31, 24]);
  const [perCoreFreqGhz, setPerCoreFreqGhz] = useState<number[]>([3.85, 3.62, 3.98, 3.54, 3.75, 3.68, 3.79, 3.66]);
  const [perCorePeakFreqGhz, setPerCorePeakFreqGhz] = useState<number[]>([4.62, 4.35, 4.88, 4.18, 4.54, 4.41, 4.7, 4.32]);
  const [diskReadMbS, setDiskReadMbS] = useState(14.2);
  const [diskWriteMbS, setDiskWriteMbS] = useState(6.8);
  const [cpuHistory, setCpuHistory] = useState<number[]>([22, 24, 29, 27, 31, 26, 25, 34, 30, 28, 29, 26, 24, 28, 32, 27, 25, 28]);
  const [ramAlertActive, setRamAlertActive] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(initial.warning);

  const appsRef = useRef(apps);
  const targetsRef = useRef(targets);
  const whitelistRef = useRef(whitelist);
  appsRef.current = apps;
  targetsRef.current = targets;
  whitelistRef.current = whitelist;
  const mountedRef = useRef(true);
  const toastTimerRef = useRef<number | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const scanGenerationRef = useRef(0);
  const cleanGenerationRef = useRef(0);
  const cleaningRef = useRef(false);
  const operationTimersRef = useRef<Set<number>>(new Set());
  const highRamSinceRef = useRef<number | null>(null);

  const ramTotalGb = 32;
  const appRamGb = useMemo(() => apps.reduce((sum, app) => sum + app.ramMb, 0) / 1024 + 8.4, [apps]);
  const ramUsedGb = simulateRamSpike ? Math.max(28.4, appRamGb) : Math.min(31.2, appRamGb);
  const ramPct = (ramUsedGb / ramTotalGb) * 100;
  // Unknown is honest; only the explicit low-disk demo supplies a number.
  const diskFreeGb = simulateLowDisk ? Math.max(0, Number((thresholds.lowDiskAlertGb - 4.2).toFixed(1))) : null;
  const cpuAlertActive = cpuPct >= thresholds.cpuAlertPct;
  const ramAboveThreshold = ramPct >= thresholds.ramAlertPct;
  const diskAlertActive = diskFreeGb !== null && diskFreeGb <= thresholds.lowDiskAlertGb;

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  const schedule = useCallback((callback: () => void, delay: number) => {
    const id = window.setTimeout(() => {
      operationTimersRef.current.delete(id);
      if (mountedRef.current) callback();
    }, delay);
    operationTimersRef.current.add(id);
    return id;
  }, []);

  const appendLog = useCallback((level: AuditLogEntry['level'], category: AuditLogEntry['category'], message: string) => {
    setAuditLogs((previous) => [{
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowTime(), level, category, message,
    }, ...previous]);
  }, []);

  const invalidateScan = useCallback(() => {
    scanGenerationRef.current += 1;
    cleanGenerationRef.current += 1;
    cleaningRef.current = false;
    setIsCleaning(false);
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      operationTimersRef.current.delete(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    setIsScanning(false);
    setScanReport(null);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      scanGenerationRef.current += 1;
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (scanTimerRef.current !== null) window.clearTimeout(scanTimerRef.current);
      operationTimersRef.current.forEach((id) => window.clearTimeout(id));
      operationTimersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        whitelist, launchAtStartup, startMinimized, lifetimeFreedMb: 0,
        cpuAlertPct: thresholds.cpuAlertPct, ramAlertPct: thresholds.ramAlertPct,
        lowDiskAlertGb: thresholds.lowDiskAlertGb, msixPackagedMode,
      }));
    } catch {
      setStorageWarning('Preview preferences could not be saved in this browser; changes remain session-only.');
    }
  }, [whitelist, launchAtStartup, startMinimized, thresholds, msixPackagedMode]);

  useEffect(() => {
    const id = window.setInterval(() => {
      const baseline = simulateRamSpike ? 68 : 18 + appsRef.current.length * 1.4;
      const nextCores = Array.from({ length: 8 }, (_, index) => {
        const variance = (Math.random() - 0.45) * 24 + (index % 2 === 0 ? 5 : -4);
        return Math.round(Math.max(4, Math.min(98, baseline + variance)));
      });
      const average = nextCores.reduce((sum, value) => sum + value, 0) / nextCores.length;
      const frequencies = nextCores.map((value) => Number((3.2 + (value / 100) * 1.9).toFixed(2)));
      setPerCoreCpu(nextCores);
      setPerCoreFreqGhz(frequencies);
      setPerCorePeakFreqGhz((previous) => frequencies.map((frequency, index) => Number(Math.max(previous[index] ?? 0, frequency).toFixed(2))));
      setCpuPct(average);
      setCpuHistory((history) => [...history.slice(-19), Math.round(average)]);
      setDiskReadMbS(Number((4 + Math.random() * (isScanning ? 190 : 28)).toFixed(1)));
      setDiskWriteMbS(Number((2 + Math.random() * (isCleaning ? 140 : 14)).toFixed(1)));
    }, PREVIEW_POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [simulateRamSpike, isScanning, isCleaning]);

  useEffect(() => {
    if (!ramAboveThreshold) {
      highRamSinceRef.current = null;
      setRamAlertActive(false);
      return;
    }
    if (highRamSinceRef.current === null) highRamSinceRef.current = Date.now();
    const remaining = Math.max(0, RAM_ALERT_SUSTAINED_MS - (Date.now() - highRamSinceRef.current));
    const id = window.setTimeout(() => setRamAlertActive(true), remaining);
    return () => window.clearTimeout(id);
  }, [ramAboveThreshold, thresholds.ramAlertPct]);

  const runScan = useCallback((currentApps: DesktopApp[], currentTargets: CleanTarget[]) => {
    if (cleaningRef.current) return;
    const enabled = currentTargets.filter((target) => target.enabled);
    if (!enabled.length) return;
    invalidateScan();
    const generation = scanGenerationRef.current;
    setIsScanning(true);
    setLastCleanSummary(null);
    scanTimerRef.current = schedule(() => {
      scanTimerRef.current = null;
      if (generation !== scanGenerationRef.current) return;
      const snapshot = cloneTargets(enabled);
      const running = new Set(currentApps.map((app) => app.exeName.toLowerCase()));
      const blocked = snapshot.filter((target) => target.browserExe && running.has(target.browserExe.toLowerCase())).map((target) => target.label);
      const report: ScanReport = {
        scannedAt: nowTime(), targets: snapshot,
        totalReclaimableMb: snapshot.reduce((sum, target) => sum + target.estimatedMb, 0),
        totalFiles: snapshot.reduce((sum, target) => sum + target.fileCount, 0),
        totalReparseSkipped: snapshot.reduce((sum, target) => sum + target.reparsePoints, 0),
        blockedBrowsers: blocked,
        requiresAdminClean: snapshot.some((target) => target.requiresAdmin),
        errors: [], manifestId: generation, isPreview: true,
      };
      setScanReport(report);
      setIsScanning(false);
      appendLog('INFO', 'CLEAN', `Preview scan snapshot ${generation} created; no operating-system files were inspected.`);
    }, 450);
  }, [appendLog, invalidateScan, schedule]);

  const handleToggleTarget = (targetId: string) => {
    invalidateScan();
    setLastCleanSummary(null);
    setTargets((previous) => previous.map((target) => target.id === targetId ? { ...target, enabled: !target.enabled } : target));
  };

  const handleCloseRunningBrowsersAndRescan = () => {
    runScan(appsRef.current, targetsRef.current);
    showToast('Preview rescan only: no browser was closed');
  };

  const handleExecuteClean = () => {
    if (!scanReport || cleaningRef.current || scanReport.manifestId !== scanGenerationRef.current) {
      showToast('Run a fresh scan before cleaning');
      return;
    }
    const manifestId = scanReport.manifestId;
    const snapshot = cloneTargets(scanReport.targets);
    const cleanGeneration = cleanGenerationRef.current + 1;
    cleanGenerationRef.current = cleanGeneration;
    cleaningRef.current = true;
    setIsCleaning(true);
    schedule(() => {
      if (cleanGeneration !== cleanGenerationRef.current) return;
      cleaningRef.current = false;
      setIsCleaning(false);
      if (manifestId !== scanGenerationRef.current) {
        setLastCleanSummary('Preview transaction cancelled because the scan selection changed.');
        return;
      }
      const running = new Set(appsRef.current.map((app) => app.exeName.toLowerCase()));
      const blockedNow = snapshot.filter((target) => target.browserExe && running.has(target.browserExe.toLowerCase())).map((target) => target.label);
      const summary = `Preview transaction ${manifestId} validated; no files were deleted and no bytes were freed.${blockedNow.length ? ` Blocked running browsers: ${blockedNow.join(', ')}.` : ''}`;
      setLastCleanSummary(summary);
      setScanReport(null);
      appendLog('WARN', 'CLEAN', summary);
      showToast('Preview only: no operating-system cleanup performed');
    }, 550);
  };

  const handleGracefulCloseApp = (appId: string) => {
    const targetApp = appsRef.current.find((app) => app.id === appId);
    if (!targetApp || !isClosableApp(targetApp, whitelistRef.current) || (targetApp.closeState && targetApp.closeState !== 'idle')) return;
    setApps((previous) => previous.map((app) => app.id === appId ? { ...app, closeState: 'closing_graceful' } : app));
    schedule(() => {
      const current = appsRef.current.find((app) => app.id === appId);
      if (!current) return;
      if (current.hasUnsavedWork) {
        setApps((previous) => previous.map((app) => app.id === appId ? { ...app, closeState: 'awaiting_force' } : app));
        appendLog('WARN', 'APP_CLOSE', `Preview simulation: ${current.displayName} remains open with unsaved work; no WM_CLOSE was sent.`);
        showToast(`${current.displayName}: preview simulation only`);
      } else {
        setApps((previous) => previous.filter((app) => app.id !== appId));
        appendLog('INFO', 'APP_CLOSE', `Preview simulation removed ${current.displayName}; no operating-system process was terminated.`);
        showToast(`Preview simulation only: ${current.displayName}`);
      }
    }, 650);
  };

  const handleForceTerminateApp = (appId: string) => {
    const targetApp = appsRef.current.find((app) => app.id === appId);
    if (!targetApp || targetApp.closeState !== 'awaiting_force' || !isClosableApp(targetApp, whitelistRef.current)) return;
    const confirmed = window.confirm(`Preview only: simulate force termination of ${targetApp.displayName}? No Windows process will be terminated.`);
    if (!confirmed) return;
    setApps((previous) => previous.map((app) => app.id === appId ? { ...app, closeState: 'force_terminating' } : app));
    schedule(() => {
      const current = appsRef.current.find((app) => app.id === appId);
      if (!current || current.closeState !== 'force_terminating' || !isClosableApp(current, whitelistRef.current)) return;
      setApps((previous) => previous.filter((app) => app.id !== appId));
      appendLog('WARN', 'APP_CLOSE', `Preview simulation force-removed ${current.displayName}; TerminateProcess was not called.`);
      showToast('Preview simulation only: no process was terminated');
    }, 250);
  };

  const handleCloseAllApps = () => {
    const closable = appsRef.current.filter((app) => isClosableApp(app, whitelistRef.current));
    if (!closable.length) return;
    appendLog('WARN', 'APP_CLOSE', `Preview simulation requested WM_CLOSE for ${closable.length} app(s); no OS messages were sent.`);
    closable.forEach((app) => handleGracefulCloseApp(app.id));
  };

  const handleApplyContextMode = (mode: ContextModeId) => {
    setContextMode(mode);
    if (mode === 'focus') {
      const names = new Set(['chrome.exe', 'msedge.exe', 'discord.exe', 'ms-teams.exe']);
      const selected = appsRef.current.filter((app) => isClosableApp(app, whitelistRef.current) && names.has(app.exeName.toLowerCase()));
      if (selected.length && !window.confirm(`Preview only: simulate graceful close for ${selected.length} app(s)? No OS action will occur.`)) return;
      selected.forEach((app) => handleGracefulCloseApp(app.id));
      appendLog('WARN', 'SAFEGUARD', 'Preview Focus mode applied as a simulation; no processes were closed.');
    } else if (mode === 'meeting') {
      setWhitelist((previous) => Array.from(new Set([...previous, 'ms-teams.exe', 'chrome.exe', 'msedge.exe'])));
      appendLog('INFO', 'SAFEGUARD', 'Preview Meeting mode shielded Teams, Chrome, and Edge; no apps were closed.');
    } else if (mode === 'dev') {
      invalidateScan();
      setTargets((previous) => previous.map((target) => target.id === 'user_temp' || target.id === 'dev_caches' ? { ...target, enabled: true } : target));
      appendLog('INFO', 'SAFEGUARD', 'Preview Dev Reset queued User Temp and Developer Caches; no files were deleted.');
    }
    showToast(`${mode === 'normal' ? 'Standard' : mode} preview mode applied`);
  };

  const handleQuickAction = (action: 'flush_dns' | 'restart_explorer' | 'clear_clipboard') => {
    const message = `Preview only: ${action} was not executed on Windows.`;
    appendLog('WARN', 'QUICK_ACTION', message);
    showToast(message);
  };

  const handleDownloadBundle = async () => {
    setDownloadingZip(true);
    try {
      const { downloadNativeBundleZip } = await import('./native/zipExporter');
      await downloadNativeBundleZip();
      appendLog('INFO', 'STARTUP', 'Exported the native source/preview ZIP; the Windows installer is a separate .exe download.');
      showToast('Downloaded native source ZIP');
    } catch (error) {
      appendLog('ERROR', 'STARTUP', `ZIP export failed: ${error instanceof Error ? error.message : 'unknown error'}`);
      showToast('Failed to generate ZIP archive');
    } finally {
      setDownloadingZip(false);
    }
  };

  const toggleStartup = () => {
    if (msixPackagedMode) {
      showToast('MSIX StartupTask must be managed in Windows Settings');
      return;
    }
    const next = !launchAtStartup;
    setLaunchAtStartup(next);
    const message = `Preview startup preference ${next ? 'enabled' : 'disabled'}; no registry value was changed.`;
    appendLog('WARN', 'STARTUP', message);
    showToast(message);
  };

  const topHogApp = useMemo(() => [...apps]
    .filter((app) => isClosableApp(app, whitelist))
    .sort((a, b) => b.ramMb - a.ramMb)[0] ?? null, [apps, whitelist]);

  const sharedStartupProps = {
    launchAtStartup,
    startMinimized,
    onToggleStartup: toggleStartup,
    onToggleStartMinimized: () => {
      setStartMinimized((value) => !value);
      appendLog('WARN', 'STARTUP', 'Preview start-minimized preference changed; no startup command was written.');
    },
    msixPackagedMode,
  };

  return (
    <div className="app-shell">
      <TopBar activeTab={activeTab} onSelectTab={setActiveTab} onDownloadBundle={handleDownloadBundle} downloading={downloadingZip} />
      <div className="app-layout">
        <AppNavigation activeTab={activeTab} onSelectTab={setActiveTab} />
        <main className="app-main">
          <div className="preview-banner">
            <span className="preview-banner-dot" aria-hidden="true" />
            <span>{PREVIEW_MODE_LABEL} · v{APP_VERSION} · no OS process, file, registry, clipboard, or Windows service action is performed here.</span>
          </div>
          {storageWarning && <div role="alert" className="storage-alert">{storageWarning}</div>}

          <div className="app-content">
            <div className="page-heading">
              <div>
                <p className="page-eyebrow">{PAGE_META[activeTab].eyebrow}</p>
                <h1>{PAGE_META[activeTab].title}</h1>
                <p>{PAGE_META[activeTab].description}</p>
              </div>
              <div className="page-heading-actions">
                <span className="status-pill status-preview"><span className="status-dot" aria-hidden="true" /> Demo data</span>
                {activeTab === 'cockpit' && (
                  <button type="button" className="button button-secondary" onClick={() => setActiveTab('startup')}>
                    Alert settings
                  </button>
                )}
              </div>
            </div>
        {activeTab === 'cockpit' && (
          <CockpitView
            cpuPct={cpuPct} perCoreCpu={perCoreCpu} perCoreFreqGhz={perCoreFreqGhz}
            perCorePeakFreqGhz={perCorePeakFreqGhz} cpuHistory={cpuHistory}
            ramUsedGb={ramUsedGb} ramTotalGb={ramTotalGb} ramPct={ramPct}
            diskReadMbS={diskReadMbS} diskWriteMbS={diskWriteMbS} diskFreeGb={diskFreeGb}
            cpuAlertPct={thresholds.cpuAlertPct} ramAlertPct={thresholds.ramAlertPct}
            lowDiskAlertGb={thresholds.lowDiskAlertGb} cpuAlertActive={cpuAlertActive}
            ramAlertActive={ramAlertActive} diskAlertActive={diskAlertActive}
            simulateRamSpike={simulateRamSpike} onToggleRamSpike={() => setSimulateRamSpike((value) => !value)}
            simulateLowDisk={simulateLowDisk} onToggleLowDisk={() => setSimulateLowDisk((value) => !value)}
            msixPackagedMode={msixPackagedMode} onOpenSettings={() => setActiveTab('startup')}
            contextMode={contextMode} onApplyContextMode={handleApplyContextMode}
            onQuickAction={handleQuickAction} apps={apps} whitelist={whitelist}
            onGracefulCloseApp={handleGracefulCloseApp} onForceTerminateApp={handleForceTerminateApp}
            onCloseAllApps={handleCloseAllApps}
            onResetDemoApps={() => { invalidateScan(); setApps(INITIAL_DESKTOP_APPS.map((app) => ({ ...app }))); showToast('Demo apps reset; no OS state changed'); }}
            targets={targets} onToggleTarget={handleToggleTarget} scanReport={scanReport}
            isScanning={isScanning} isCleaning={isCleaning} lastCleanSummary={lastCleanSummary}
            lifetimeFreedMb={lifetimeFreedMb} onScanSystem={() => runScan(apps, targets)}
            onCloseRunningBrowsersAndRescan={handleCloseRunningBrowsersAndRescan}
            onExecuteClean={handleExecuteClean}
          />
        )}

        {activeTab === 'safeguards' && (
          <SafeguardsView
            whitelist={whitelist} apps={apps}
            onAddWhitelist={(exe) => {
              const normalized = exe.trim().toLowerCase();
              if (!/^[a-z0-9_. -]+\.exe$/.test(normalized)) {
                showToast('Enter a valid executable name, not a path');
                return;
              }
              setWhitelist((previous) => previous.some((item) => item.toLowerCase() === normalized) ? previous : [...previous, normalized]);
              appendLog('INFO', 'SAFEGUARD', `Preview whitelist added ${normalized}; no OS policy was changed.`);
            }}
            onRemoveWhitelist={(exe) => setWhitelist((previous) => previous.filter((item) => item.toLowerCase() !== exe.toLowerCase()))}
            onResetWhitelist={() => setWhitelist(DEFAULT_USER_WHITELIST)}
          />
        )}

        {activeTab === 'tray' && (
          <TrayModesView
            cpuPct={cpuPct} ramPct={ramPct} ramAlertPct={thresholds.ramAlertPct}
            ramAlertActive={ramAlertActive} simulateRamSpike={simulateRamSpike}
            onToggleRamSpike={() => setSimulateRamSpike((value) => !value)} topHogApp={topHogApp}
            onCloseTopHog={() => { if (topHogApp) handleGracefulCloseApp(topHogApp.id); }}
            contextMode={contextMode} onApplyContextMode={handleApplyContextMode}
            launchAtStartup={launchAtStartup} onToggleStartup={toggleStartup}
            onQuickScan={() => { setActiveTab('cockpit'); runScan(apps, targets); }}
            onOpenCockpit={() => setActiveTab('cockpit')}
          />
        )}

        {activeTab === 'startup' && (
          <StartupAuditView
            {...sharedStartupProps}
            onToggleMsixPackagedMode={() => {
              setMsixPackagedMode((value) => !value);
              appendLog('INFO', 'STARTUP', 'Preview package identity mode changed; GetCurrentPackageFullName was not called.');
              showToast('Preview identity simulation only');
            }}
            thresholds={thresholds}
            onSaveThresholds={(next) => {
              setThresholds(next);
              appendLog('INFO', 'SAFEGUARD', `Saved preview thresholds: CPU >= ${next.cpuAlertPct}%, RAM >= ${next.ramAlertPct}%, low disk <= ${next.lowDiskAlertGb} GB.`);
              showToast('Saved preview thresholds');
            }}
            onResetThresholds={() => setThresholds({ cpuAlertPct: 90, ramAlertPct: 85, lowDiskAlertGb: 20 })}
            startupEntries={INITIAL_STARTUP_ENTRIES} auditLogs={auditLogs} onClearLogs={() => setAuditLogs([])}
          />
        )}

        {activeTab === 'native' && (
          <Suspense fallback={<p className="p-6 text-sm text-slate-400">Loading native source inspector...</p>}>
            <NativeAppView onDownloadBundle={handleDownloadBundle} downloading={downloadingZip} />
          </Suspense>
        )}
          </div>
        </main>
      </div>

      {toast && <div role="status" className="app-toast">{toast}</div>}
    </div>
  );
}
