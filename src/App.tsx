import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CockpitView } from './components/CockpitView';
import { NativeAppView } from './components/NativeAppView';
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
import { downloadNativeBundleZip } from './native/zipExporter';
import type {
  AlertThresholds,
  AuditLogEntry,
  CleanTarget,
  ContextModeId,
  DesktopApp,
  NavTab,
  ScanReport,
} from './types/winpulse';

const STORAGE_KEY = 'winpulse_preview_v1';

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

function loadPrefs(): StoredPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
      return {
        whitelist: Array.isArray(parsed.whitelist) ? parsed.whitelist : DEFAULT_USER_WHITELIST,
        launchAtStartup: Boolean(parsed.launchAtStartup),
        startMinimized: Boolean(parsed.startMinimized),
        lifetimeFreedMb: typeof parsed.lifetimeFreedMb === 'number' ? parsed.lifetimeFreedMb : 1420,
        cpuAlertPct: typeof parsed.cpuAlertPct === 'number' ? parsed.cpuAlertPct : 90,
        ramAlertPct: typeof parsed.ramAlertPct === 'number' ? parsed.ramAlertPct : 85,
        lowDiskAlertGb: typeof parsed.lowDiskAlertGb === 'number' ? parsed.lowDiskAlertGb : 20,
        msixPackagedMode: Boolean(parsed.msixPackagedMode),
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return {
    whitelist: DEFAULT_USER_WHITELIST,
    launchAtStartup: false,
    startMinimized: false,
    lifetimeFreedMb: 1420,
    cpuAlertPct: 90,
    ramAlertPct: 85,
    lowDiskAlertGb: 20,
    msixPackagedMode: false,
  };
}

function nowTime(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

export default function App() {
  const initialPrefs = useMemo(() => loadPrefs(), []);
  const [activeTab, setActiveTab] = useState<NavTab>('cockpit');
  const [apps, setApps] = useState<DesktopApp[]>(INITIAL_DESKTOP_APPS);
  const [whitelist, setWhitelist] = useState<string[]>(initialPrefs.whitelist);
  const [targets, setTargets] = useState<CleanTarget[]>(INITIAL_CLEAN_TARGETS);
  const [scanReport, setScanReport] = useState<ScanReport | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isCleaning, setIsCleaning] = useState(false);
  const [lastCleanSummary, setLastCleanSummary] = useState<string | null>(null);
  const [lifetimeFreedMb, setLifetimeFreedMb] = useState<number>(initialPrefs.lifetimeFreedMb);
  const [contextMode, setContextMode] = useState<ContextModeId>('normal');
  const [launchAtStartup, setLaunchAtStartup] = useState(initialPrefs.launchAtStartup);
  const [startMinimized, setStartMinimized] = useState(initialPrefs.startMinimized);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(INITIAL_AUDIT_LOGS);
  const [simulateRamSpike, setSimulateRamSpike] = useState(false);
  const [simulateLowDisk, setSimulateLowDisk] = useState(false);
  const [msixPackagedMode, setMsixPackagedMode] = useState(initialPrefs.msixPackagedMode);
  const [thresholds, setThresholds] = useState<AlertThresholds>({
    cpuAlertPct: initialPrefs.cpuAlertPct,
    ramAlertPct: initialPrefs.ramAlertPct,
    lowDiskAlertGb: initialPrefs.lowDiskAlertGb,
  });
  const [cpuPct, setCpuPct] = useState(28);
  const [perCoreCpu, setPerCoreCpu] = useState<number[]>([34, 22, 41, 18, 29, 25, 31, 24]);
  const [perCoreFreqGhz, setPerCoreFreqGhz] = useState<number[]>([
    3.85, 3.62, 3.98, 3.54, 3.75, 3.68, 3.79, 3.66,
  ]);
  const [perCorePeakFreqGhz, setPerCorePeakFreqGhz] = useState<number[]>([
    4.62, 4.35, 4.88, 4.18, 4.54, 4.41, 4.70, 4.32,
  ]);
  const [diskReadMbS, setDiskReadMbS] = useState(14.2);
  const [diskWriteMbS, setDiskWriteMbS] = useState(6.8);
  const [cpuHistory, setCpuHistory] = useState<number[]>([
    22, 24, 29, 27, 31, 26, 25, 34, 30, 28, 29, 26, 24, 28, 32, 27, 25, 28,
  ]);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const ramTotalGb = 32;
  const appRamGb = useMemo(
    () => apps.reduce((sum, a) => sum + a.ramMb, 0) / 1024 + 8.4,
    [apps]
  );
  const ramUsedGb = simulateRamSpike ? Math.max(28.4, appRamGb) : Math.min(31.2, appRamGb);
  const ramPct = (ramUsedGb / ramTotalGb) * 100;
  const diskFreeGb = simulateLowDisk
    ? Math.max(6.4, Number((thresholds.lowDiskAlertGb - 4.2).toFixed(1)))
    : Number((64.2 + Math.max(0, lifetimeFreedMb - 1420) / 1024).toFixed(1));
  const cpuAlertActive = cpuPct >= thresholds.cpuAlertPct;
  const ramAlertActive = ramPct >= thresholds.ramAlertPct;
  const diskAlertActive = diskFreeGb <= thresholds.lowDiskAlertGb;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  const appendLog = useCallback(
    (
      level: AuditLogEntry['level'],
      category: AuditLogEntry['category'],
      message: string
    ) => {
      setAuditLogs((prev) => [
        {
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: nowTime(),
          level,
          category,
          message,
        },
        ...prev,
      ]);
    },
    []
  );

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          whitelist,
          launchAtStartup,
          startMinimized,
          lifetimeFreedMb,
          cpuAlertPct: thresholds.cpuAlertPct,
          ramAlertPct: thresholds.ramAlertPct,
          lowDiskAlertGb: thresholds.lowDiskAlertGb,
          msixPackagedMode,
        })
      );
    } catch {
      // Ignore storage write errors
    }
  }, [whitelist, launchAtStartup, startMinimized, lifetimeFreedMb, thresholds, msixPackagedMode]);

  useEffect(() => {
    const id = window.setInterval(() => {
      const baseline = simulateRamSpike ? 68 : 18 + apps.length * 1.4;
      const nextCores = Array.from({ length: 8 }, (_, idx) => {
        const variance = (Math.random() - 0.45) * 24 + (idx % 2 === 0 ? 5 : -4);
        return Math.round(Math.max(4, Math.min(98, baseline + variance)));
      });
      const avgCpu = nextCores.reduce((s, v) => s + v, 0) / nextCores.length;
      const nextFreqs = nextCores.map((u) => Number((3.2 + (u / 100) * 1.9).toFixed(2)));
      setPerCoreCpu(nextCores);
      setPerCoreFreqGhz(nextFreqs);
      setPerCorePeakFreqGhz((prevPeaks) =>
        nextFreqs.map((f, i) => Number(Math.max(prevPeaks[i] ?? 3.4, f).toFixed(2)))
      );
      setCpuPct(avgCpu);
      setCpuHistory((hist) => [...hist.slice(-19), Math.round(avgCpu)]);
      setDiskReadMbS(Number((4 + Math.random() * (isScanning ? 190 : 28)).toFixed(1)));
      setDiskWriteMbS(Number((2 + Math.random() * (isCleaning ? 140 : 14)).toFixed(1)));
    }, 1500);
    return () => window.clearInterval(id);
  }, [apps.length, simulateRamSpike, isScanning, isCleaning]);

  const handleToggleTarget = (targetId: string) => {
    setTargets((prev) =>
      prev.map((t) => (t.id === targetId ? { ...t, enabled: !t.enabled } : t))
    );
    setScanReport(null);
  };

  const runScan = useCallback(
    (currentApps: DesktopApp[], currentTargets: CleanTarget[]) => {
      setIsScanning(true);
      setLastCleanSummary(null);
      window.setTimeout(() => {
        const enabled = currentTargets.filter((t) => t.enabled);
        const runningSet = new Set(currentApps.map((a) => a.exeName.toLowerCase()));
        const blockedBrowsers = enabled
          .filter((t) => t.browserExe && runningSet.has(t.browserExe.toLowerCase()))
          .map((t) => t.label);
        const totalReclaimableMb = enabled.reduce((s, t) => s + t.estimatedMb, 0);
        const totalFiles = enabled.reduce((s, t) => s + t.fileCount, 0);
        const totalReparseSkipped = enabled.reduce((s, t) => s + t.reparsePoints, 0);
        const requiresAdminClean = enabled.some((t) => t.requiresAdmin);

        setScanReport({
          scannedAt: nowTime(),
          targets: enabled,
          totalReclaimableMb,
          totalFiles,
          totalReparseSkipped,
          blockedBrowsers,
          requiresAdminClean,
        });
        setIsScanning(false);
        appendLog(
          'INFO',
          'CLEAN',
          `Scanned ${enabled.length} targets: ${totalReclaimableMb} MB reclaimable, ${totalReparseSkipped} reparse points skipped.`
        );
      }, 450);
    },
    [appendLog]
  );

  const handleCloseRunningBrowsersAndRescan = () => {
    const blockedExes = new Set(
      targets
        .filter((t) => t.enabled && t.browserExe)
        .map((t) => t.browserExe!.toLowerCase())
    );
    const updatedApps = apps.filter((a) => !blockedExes.has(a.exeName.toLowerCase()));
    setApps(updatedApps);
    appendLog(
      'ACTION',
      'APP_CLOSE',
      'Closed running browsers gracefully via WM_CLOSE before cache clean.'
    );
    showToast('Closed running browsers gracefully');
    runScan(updatedApps, targets);
  };

  const handleExecuteClean = (skipRunningBrowsers: boolean) => {
    setIsCleaning(true);
    window.setTimeout(() => {
      const runningSet = new Set(apps.map((a) => a.exeName.toLowerCase()));
      let freedMb = 0;
      let lockedSkipped = 0;
      let reparseSkipped = 0;
      let adminUsed = false;
      const skippedBrowsers: string[] = [];

      const nextTargets = targets.map((t) => {
        if (!t.enabled) return t;
        const isBrowserRunning = Boolean(
          t.browserExe && runningSet.has(t.browserExe.toLowerCase())
        );
        if (isBrowserRunning) {
          if (skipRunningBrowsers) {
            const partial = Math.round(t.estimatedMb * 0.35);
            freedMb += partial;
            lockedSkipped += 42;
            return { ...t, estimatedMb: Math.max(0, t.estimatedMb - partial) };
          }
          skippedBrowsers.push(t.label);
          return t;
        }
        if (t.requiresAdmin) adminUsed = true;
        freedMb += t.estimatedMb;
        lockedSkipped += t.lockedFiles;
        reparseSkipped += t.reparsePoints;
        return { ...t, estimatedMb: 0, fileCount: 0 };
      });

      setTargets(nextTargets);
      setLifetimeFreedMb((prev) => prev + freedMb);
      setScanReport(null);
      setIsCleaning(false);

      const summary = `Freed ${freedMb >= 1024 ? `${(freedMb / 1024).toFixed(2)} GB` : `${freedMb} MB`} · Skipped ${lockedSkipped} locked (WinError 32) & ${reparseSkipped} reparse points${
        skippedBrowsers.length ? ` · Blocked running: ${skippedBrowsers.join(', ')}` : ''
      }`;
      setLastCleanSummary(summary);
      if (adminUsed) {
        appendLog(
          'ACTION',
          'UAC',
          'Executed headless elevated worker (--clean-elevated) for admin-restricted caches.'
        );
      }
      appendLog('ACTION', 'CLEAN', summary);
      showToast(`Cleaned ${freedMb >= 1024 ? `${(freedMb / 1024).toFixed(2)} GB` : `${freedMb} MB`}`);
    }, 550);
  };

  const handleGracefulCloseApp = (appId: string) => {
    const targetApp = apps.find((a) => a.id === appId);
    if (!targetApp) return;

    setApps((prev) =>
      prev.map((a) => (a.id === appId ? { ...a, closeState: 'closing_graceful' } : a))
    );

    window.setTimeout(() => {
      if (targetApp.hasUnsavedWork) {
        setApps((prev) =>
          prev.map((a) => (a.id === appId ? { ...a, closeState: 'awaiting_force' } : a))
        );
        appendLog(
          'WARN',
          'APP_CLOSE',
          `${targetApp.displayName} did not exit after 3s WM_CLOSE (unsaved prompt open). Awaiting explicit Force Kill.`
        );
        showToast(`${targetApp.displayName} has unsaved changes — Force Kill required`);
      } else {
        setApps((prev) => prev.filter((a) => a.id !== appId));
        appendLog(
          'ACTION',
          'APP_CLOSE',
          `Closed ${targetApp.displayName} (${targetApp.processCount} processes) gracefully via WM_CLOSE.`
        );
        showToast(`Closed ${targetApp.displayName}`);
      }
    }, 650);
  };

  const handleForceTerminateApp = (appId: string) => {
    const targetApp = apps.find((a) => a.id === appId);
    if (!targetApp) return;
    setApps((prev) => prev.filter((a) => a.id !== appId));
    appendLog(
      'WARN',
      'APP_CLOSE',
      `Force-terminated ${targetApp.displayName} (${targetApp.exeName}) via TerminateProcess after user confirmation.`
    );
    showToast(`Force-terminated ${targetApp.displayName}`);
  };

  const handleCloseAllApps = () => {
    const wl = new Set(whitelist.map((w) => w.toLowerCase()));
    const closable = apps.filter((a) => !wl.has(a.exeName.toLowerCase()));
    const unsavedIds = new Set(closable.filter((a) => a.hasUnsavedWork).map((a) => a.id));

    setApps((prev) =>
      prev
        .filter((a) => wl.has(a.exeName.toLowerCase()) || unsavedIds.has(a.id))
        .map((a) => (unsavedIds.has(a.id) ? { ...a, closeState: 'awaiting_force' } : a))
    );

    const closedCount = closable.length - unsavedIds.size;
    appendLog(
      'ACTION',
      'APP_CLOSE',
      `Close All Apps sent WM_CLOSE: ${closedCount} exited gracefully, ${unsavedIds.size} paused for unsaved work, ${apps.length - closable.length} protected kept open.`
    );
    showToast(`Closed ${closedCount} apps · ${apps.length - closable.length} protected kept open`);
  };

  const handleApplyContextMode = (mode: ContextModeId) => {
    setContextMode(mode);
    if (mode === 'focus') {
      const targetExes = new Set(['chrome.exe', 'msedge.exe', 'discord.exe', 'ms-teams.exe']);
      const wl = new Set(whitelist.map((w) => w.toLowerCase()));
      setApps((prev) =>
        prev.filter((a) => wl.has(a.exeName.toLowerCase()) || !targetExes.has(a.exeName.toLowerCase()))
      );
      appendLog('ACTION', 'SAFEGUARD', 'Activated Focus / Gaming Mode: closed browsers & chat apps.');
      showToast('Focus / Gaming Mode activated');
    } else if (mode === 'meeting') {
      setWhitelist((prev) => {
        const next = new Set(prev);
        next.add('ms-teams.exe');
        next.add('chrome.exe');
        return Array.from(next);
      });
      setApps((prev) => prev.filter((a) => a.exeName.toLowerCase() !== 'spotify.exe'));
      appendLog('ACTION', 'SAFEGUARD', 'Activated Meeting Mode: shielded Teams/Chrome, closed Spotify.');
      showToast('Meeting Mode activated');
    } else if (mode === 'dev') {
      setWhitelist((prev) => {
        const next = new Set(prev);
        next.add('Code.exe');
        next.add('WindowsTerminal.exe');
        return Array.from(next);
      });
      setTargets((prev) =>
        prev.map((t) =>
          t.id === 'user_temp' || t.id === 'dev_caches' ? { ...t, enabled: true } : t
        )
      );
      appendLog(
        'ACTION',
        'SAFEGUARD',
        'Activated Dev Reset: protected IDE/Terminal and queued User Temp + Developer Caches.'
      );
      showToast('Dev Reset Mode activated');
    } else {
      showToast('Switched to Standard Mode');
    }
  };

  const handleQuickAction = (action: 'flush_dns' | 'restart_explorer' | 'clear_clipboard') => {
    const labelMap = {
      flush_dns: 'Executed ipconfig /flushdns — DNS resolver cache flushed.',
      restart_explorer: 'Restarted explorer.exe cleanly without disrupting open apps.',
      clear_clipboard: 'Cleared Windows clipboard history and active buffers.',
    };
    appendLog('ACTION', 'QUICK_ACTION', labelMap[action]);
    showToast(labelMap[action]);
  };

  const handleDownloadBundle = async () => {
    setDownloadingZip(true);
    try {
      await downloadNativeBundleZip();
      appendLog('INFO', 'STARTUP', 'Exported WinPulse-Windows-PyQt6.zip with MSIX & Inno scripts.');
      showToast('Downloaded WinPulse-Windows-PyQt6.zip');
    } catch {
      showToast('Failed to generate ZIP archive');
    } finally {
      setDownloadingZip(false);
    }
  };

  const topHogApp = useMemo(() => {
    const wl = new Set(whitelist.map((w) => w.toLowerCase()));
    return (
      [...apps]
        .filter((a) => !wl.has(a.exeName.toLowerCase()))
        .sort((a, b) => b.ramMb - a.ramMb)[0] ?? null
    );
  }, [apps, whitelist]);

  return (
    <div className="min-h-screen bg-[#000000] text-[#F1F5F9]">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onDownloadBundle={handleDownloadBundle}
        downloading={downloadingZip}
      />

      <main className="mx-auto max-w-[1400px] bg-[#000000] px-6 py-6">
        {activeTab === 'cockpit' && (
          <CockpitView
            cpuPct={cpuPct}
            perCoreCpu={perCoreCpu}
            perCoreFreqGhz={perCoreFreqGhz}
            perCorePeakFreqGhz={perCorePeakFreqGhz}
            cpuHistory={cpuHistory}
            ramUsedGb={ramUsedGb}
            ramTotalGb={ramTotalGb}
            ramPct={ramPct}
            diskReadMbS={diskReadMbS}
            diskWriteMbS={diskWriteMbS}
            diskFreeGb={diskFreeGb}
            cpuAlertPct={thresholds.cpuAlertPct}
            ramAlertPct={thresholds.ramAlertPct}
            lowDiskAlertGb={thresholds.lowDiskAlertGb}
            cpuAlertActive={cpuAlertActive}
            ramAlertActive={ramAlertActive}
            diskAlertActive={diskAlertActive}
            simulateRamSpike={simulateRamSpike}
            onToggleRamSpike={() => setSimulateRamSpike((v) => !v)}
            simulateLowDisk={simulateLowDisk}
            onToggleLowDisk={() => setSimulateLowDisk((v) => !v)}
            msixPackagedMode={msixPackagedMode}
            onOpenSettings={() => setActiveTab('startup')}
            contextMode={contextMode}
            onApplyContextMode={handleApplyContextMode}
            onQuickAction={handleQuickAction}
            apps={apps}
            whitelist={whitelist}
            onGracefulCloseApp={handleGracefulCloseApp}
            onForceTerminateApp={handleForceTerminateApp}
            onCloseAllApps={handleCloseAllApps}
            onResetDemoApps={() => {
              setApps(INITIAL_DESKTOP_APPS);
              showToast('Restored sample desktop apps');
            }}
            targets={targets}
            onToggleTarget={handleToggleTarget}
            scanReport={scanReport}
            isScanning={isScanning}
            isCleaning={isCleaning}
            lastCleanSummary={lastCleanSummary}
            lifetimeFreedMb={lifetimeFreedMb}
            onScanSystem={() => runScan(apps, targets)}
            onCloseRunningBrowsersAndRescan={handleCloseRunningBrowsersAndRescan}
            onExecuteClean={handleExecuteClean}
          />
        )}

        {activeTab === 'safeguards' && (
          <SafeguardsView
            whitelist={whitelist}
            apps={apps}
            onAddWhitelist={(exe) => {
              setWhitelist((prev) =>
                prev.some((p) => p.toLowerCase() === exe.toLowerCase()) ? prev : [...prev, exe]
              );
              appendLog('INFO', 'SAFEGUARD', `Added ${exe} to User Safeguard Whitelist.`);
              showToast(`Protected ${exe}`);
            }}
            onRemoveWhitelist={(exe) => {
              setWhitelist((prev) => prev.filter((p) => p.toLowerCase() !== exe.toLowerCase()));
              appendLog('INFO', 'SAFEGUARD', `Removed ${exe} from User Safeguard Whitelist.`);
            }}
            onResetWhitelist={() => {
              setWhitelist(DEFAULT_USER_WHITELIST);
              appendLog('INFO', 'SAFEGUARD', 'Restored default developer Safeguard Whitelist.');
              showToast('Restored default safeguards');
            }}
          />
        )}

        {activeTab === 'tray' && (
          <TrayModesView
            cpuPct={cpuPct}
            ramPct={ramPct}
            ramAlertPct={thresholds.ramAlertPct}
            ramAlertActive={ramAlertActive}
            simulateRamSpike={simulateRamSpike}
            onToggleRamSpike={() => setSimulateRamSpike((v) => !v)}
            topHogApp={topHogApp}
            onCloseTopHog={() => {
              if (topHogApp) {
                handleGracefulCloseApp(topHogApp.id);
                setSimulateRamSpike(false);
              }
            }}
            contextMode={contextMode}
            onApplyContextMode={handleApplyContextMode}
            launchAtStartup={launchAtStartup}
            onToggleStartup={() => {
              setLaunchAtStartup((v) => {
                const next = !v;
                appendLog(
                  'INFO',
                  'STARTUP',
                  msixPackagedMode
                    ? `${next ? 'Enabled' : 'Disabled'} MSIX StartupTask (WinPulseStartupTask).`
                    : `${next ? 'Enabled' : 'Disabled'} HKCU\\...\\Run\\WinPulse startup entry.`
                );
                return next;
              });
            }}
            onQuickScan={() => {
              setActiveTab('cockpit');
              runScan(apps, targets);
            }}
            onOpenCockpit={() => setActiveTab('cockpit')}
          />
        )}

        {activeTab === 'startup' && (
          <StartupAuditView
            launchAtStartup={launchAtStartup}
            startMinimized={startMinimized}
            onToggleStartup={() => {
              setLaunchAtStartup((v) => {
                const next = !v;
                appendLog(
                  'INFO',
                  'STARTUP',
                  msixPackagedMode
                    ? `${next ? 'Enabled' : 'Disabled'} MSIX StartupTask (WinPulseStartupTask).`
                    : `${next ? 'Registered' : 'Removed'} HKCU\\...\\Run\\WinPulse.`
                );
                showToast(next ? 'Startup enabled' : 'Startup disabled');
                return next;
              });
            }}
            onToggleStartMinimized={() => setStartMinimized((v) => !v)}
            msixPackagedMode={msixPackagedMode}
            onToggleMsixPackagedMode={() => {
              setMsixPackagedMode((v) => {
                const next = !v;
                appendLog(
                  'INFO',
                  'STARTUP',
                  next
                    ? 'GetCurrentPackageFullName detected MSIX identity: WinPulse.Desktop_1.2.0.0_x64__8wekyb3d8bbwe.'
                    : 'Switched to unpackaged EXE runtime (APPMODEL_ERROR_NO_PACKAGE 15700).'
                );
                showToast(next ? 'MSIX packaged identity active' : 'Unpackaged EXE runtime active');
                return next;
              });
            }}
            thresholds={thresholds}
            onSaveThresholds={(next) => {
              setThresholds(next);
              appendLog(
                'INFO',
                'SAFEGUARD',
                `Updated alert thresholds: CPU >= ${next.cpuAlertPct}%, RAM >= ${next.ramAlertPct}%, Low Disk <= ${next.lowDiskAlertGb} GB.`
              );
              showToast('Saved alert thresholds');
            }}
            onResetThresholds={() => {
              const defaults = { cpuAlertPct: 90, ramAlertPct: 85, lowDiskAlertGb: 20 };
              setThresholds(defaults);
              appendLog('INFO', 'SAFEGUARD', 'Restored default alert thresholds (90% CPU / 85% RAM / 20 GB Disk).');
              showToast('Restored default alert thresholds');
            }}
            startupEntries={INITIAL_STARTUP_ENTRIES}
            auditLogs={auditLogs}
            onClearLogs={() => setAuditLogs([])}
          />
        )}

        {activeTab === 'native' && (
          <NativeAppView onDownloadBundle={handleDownloadBundle} downloading={downloadingZip} />
        )}
      </main>

      {toast && (
        <div
          role="status"
          className="fixed right-6 bottom-6 z-50 rounded-md border border-[#60CDFF]/40 bg-[#1A1D24] px-4 py-2.5 text-xs font-medium text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
