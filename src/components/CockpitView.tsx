import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  ChevronDown,
  ChevronRight,
  Clipboard,
  File,
  Folder,
  HardDrive,
  Info,
  Lock,
  MemoryStick,
  Monitor,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Terminal,
  Trash2,
  Wifi,
  XCircle,
} from 'lucide-react';
import type {
  CleanTarget,
  ContextModeId,
  DesktopApp,
  ScanReport,
} from '../types/winpulse';
import { isClosableApp, protectionTierForApp } from '../utils/protection';
import { PREVIEW_POLL_INTERVAL_MS } from '../data/constants';

interface CockpitViewProps {
  cpuPct: number;
  perCoreCpu: number[];
  perCoreFreqGhz: number[];
  perCorePeakFreqGhz: number[];
  cpuHistory: number[];
  ramUsedGb: number;
  ramTotalGb: number;
  ramPct: number;
  diskReadMbS: number;
  diskWriteMbS: number;
  diskFreeGb: number | null;
  cpuAlertPct: number;
  ramAlertPct: number;
  lowDiskAlertGb: number;
  cpuAlertActive: boolean;
  ramAlertActive: boolean;
  diskAlertActive: boolean;
  simulateRamSpike: boolean;
  onToggleRamSpike: () => void;
  simulateLowDisk: boolean;
  onToggleLowDisk: () => void;
  msixPackagedMode: boolean;
  onOpenSettings: () => void;
  contextMode: ContextModeId;
  onApplyContextMode: (mode: ContextModeId) => void;
  onQuickAction: (action: 'flush_dns' | 'restart_explorer' | 'clear_clipboard') => void;
  apps: DesktopApp[];
  whitelist: string[];
  onGracefulCloseApp: (appId: string) => void;
  onForceTerminateApp: (appId: string) => void;
  onCloseAllApps: () => void;
  onResetDemoApps: () => void;
  targets: CleanTarget[];
  onToggleTarget: (targetId: string) => void;
  scanReport: ScanReport | null;
  isScanning: boolean;
  isCleaning: boolean;
  lastCleanSummary: string | null;
  lifetimeFreedMb: number;
  onScanSystem: () => void;
  onCloseRunningBrowsersAndRescan: () => void;
  onExecuteClean: () => void;
}

type SortKey = 'ram' | 'name' | 'processes';

function formatSize(mb: number): string {
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  return `${mb.toFixed(0)} MB`;
}

function peakText(values: number[]): string {
  return values.length ? `${Math.max(...values).toFixed(2)} GHz` : 'n/a';
}

function Sparkline({ values }: { values: number[] }) {
  const width = 160;
  const height = 28;
  const points = values
    .map((v, i) => {
      const x = (i / Math.max(1, values.length - 1)) * width;
      const y = height - (Math.min(100, Math.max(0, v)) / 100) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0">
      <polyline
        fill="none"
        stroke="#60CDFF"
        strokeWidth="1.75"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={points}
      />
    </svg>
  );
}

interface MetricCardProps {
  label: string;
  value: string;
  detail: string;
  icon: ReactNode;
  progress?: number;
  warning?: boolean;
}

function MetricCard({ label, value, detail, icon, progress, warning = false }: MetricCardProps) {
  const normalizedProgress = progress === undefined ? undefined : Math.max(0, Math.min(100, progress));
  return (
    <article className={`metric-card ${warning ? 'is-warning' : ''}`}>
      <div className="metric-card-top">
        <span className="metric-icon">{icon}</span>
        <span className="metric-label">{label}</span>
        <span className="metric-live">DEMO</span>
      </div>
      <div className="metric-value">{value}</div>
      <p className="metric-detail">{detail}</p>
      {normalizedProgress !== undefined && (
        <div className="metric-track" aria-hidden="true">
          <div className="metric-fill" style={{ width: `${normalizedProgress}%` }} />
        </div>
      )}
    </article>
  );
}

export function CockpitView({
  cpuPct,
  perCoreCpu,
  perCoreFreqGhz,
  perCorePeakFreqGhz,
  cpuHistory,
  ramUsedGb,
  ramTotalGb,
  ramPct,
  diskReadMbS,
  diskWriteMbS,
  diskFreeGb,
  cpuAlertPct,
  ramAlertPct,
  lowDiskAlertGb,
  cpuAlertActive,
  ramAlertActive,
  diskAlertActive,
  simulateRamSpike,
  onToggleRamSpike,
  simulateLowDisk,
  onToggleLowDisk,
  msixPackagedMode,
  onOpenSettings,
  contextMode,
  onApplyContextMode,
  onQuickAction,
  apps,
  whitelist,
  onGracefulCloseApp,
  onForceTerminateApp,
  onCloseAllApps,
  onResetDemoApps,
  targets,
  onToggleTarget,
  scanReport,
  isScanning,
  isCleaning,
  lastCleanSummary,
  lifetimeFreedMb,
  onScanSystem,
  onCloseRunningBrowsersAndRescan,
  onExecuteClean,
}: CockpitViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('ram');
  const [expandedTargets, setExpandedTargets] = useState<Record<string, boolean>>({});
  const [coresExpanded, setCoresExpanded] = useState(false);
  const [showCleanModal, setShowCleanModal] = useState(false);
  const [recycleDoubleConfirmed, setRecycleDoubleConfirmed] = useState(false);
  const [showPanicModal, setShowPanicModal] = useState(false);

  const runningExes = useMemo(
    () => new Set(apps.map((a) => a.exeName.toLowerCase())),
    [apps]
  );

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = apps.filter(
      (a) =>
        !q ||
        a.displayName.toLowerCase().includes(q) ||
        a.exeName.toLowerCase().includes(q)
    );
    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.displayName.localeCompare(b.displayName);
      if (sortBy === 'processes') return b.processCount - a.processCount;
      return b.ramMb - a.ramMb;
    });
  }, [apps, searchQuery, sortBy]);

  const closableApps = useMemo(
    () => apps.filter((app) => isClosableApp(app, whitelist)),
    [apps, whitelist]
  );

  const protectedApps = useMemo(
    () => apps.filter((app) => !isClosableApp(app, whitelist)),
    [apps, whitelist]
  );

  const selectedTargets = useMemo(() => targets.filter((target) => target.enabled), [targets]);
  const cleanTargets = scanReport?.targets ?? [];
  const hasRecycleSelected = cleanTargets.some((target) => target.id === 'recycle_bin');
  const hasAdminSelected = cleanTargets.some((target) => target.requiresAdmin);
  const blockedSelectedBrowsers = cleanTargets.filter(
    (target) => target.browserExe && runningExes.has(target.browserExe.toLowerCase())
  );

  const standbyGb = Math.max(0.4, (ramTotalGb - ramUsedGb) * 0.38);
  const freeGb = Math.max(0, ramTotalGb - ramUsedGb - standbyGb);

  const toggleExpandTarget = (id: string) => {
    setExpandedTargets((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const openConfirmCleanModal = () => {
    setRecycleDoubleConfirmed(false);
    setShowCleanModal(true);
  };

  return (
    <div className="cockpit-view space-y-5">
      <div className="metric-grid" role="group" aria-label="Simulated system metrics">
        <MetricCard
          label="CPU"
          value={`${cpuPct.toFixed(0)}%`}
          detail={`${perCoreCpu.length} logical cores · peak ${peakText(perCorePeakFreqGhz)}`}
          icon={<Cpu size={15} strokeWidth={1.8} aria-hidden="true" />}
          progress={cpuPct}
          warning={cpuAlertActive}
        />
        <MetricCard
          label="Memory"
          value={`${ramPct.toFixed(0)}%`}
          detail={`${ramUsedGb.toFixed(1)} of ${ramTotalGb.toFixed(0)} GB used`}
          icon={<MemoryStick size={15} strokeWidth={1.8} aria-hidden="true" />}
          progress={ramPct}
          warning={ramAlertActive}
        />
        <MetricCard
          label="Disk I/O"
          value={`${(diskReadMbS + diskWriteMbS).toFixed(1)} MB/s`}
          detail={`${diskReadMbS.toFixed(1)} read · ${diskWriteMbS.toFixed(1)} write`}
          icon={<HardDrive size={15} strokeWidth={1.8} aria-hidden="true" />}
          warning={diskAlertActive}
        />
        <MetricCard
          label="Active apps"
          value={`${apps.length}`}
          detail={`${closableApps.length} closable · ${protectedApps.length} protected`}
          icon={<Shield size={15} strokeWidth={1.8} aria-hidden="true" />}
        />
      </div>

      {/* Top Telemetry (Per-Core CPU, Memory Breakdown, Disk I/O) & Quick Actions Strip */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-lg border border-white/[0.08] bg-[#1A1D24] p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-3.5">
            <div>
              <h1 className="card-title">Performance overview</h1>
              <p className="text-xs text-slate-400">
                Demo telemetry · {(PREVIEW_POLL_INTERVAL_MS / 1000).toFixed(0)}s polling ·{' '}
                {msixPackagedMode ? 'MSIX identity simulation' : 'Unpackaged identity simulation'} ·
                Lifetime freed (preview){' '}
                <span className="font-mono tabular-nums text-[#60CDFF]">
                  {formatSize(lifetimeFreedMb)}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onToggleRamSpike}
                className={`rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors duration-150 ${
                  simulateRamSpike
                    ? 'border-[#FBBF24]/50 bg-[#FBBF24]/15 text-[#FBBF24]'
                    : 'border-white/[0.1] bg-[#222630] text-slate-300 hover:text-white'
                }`}
              >
                {simulateRamSpike ? 'Reset Workload' : `Test >${ramAlertPct}% RAM`}
              </button>
              <button
                type="button"
                onClick={onToggleLowDisk}
                className={`rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors duration-150 ${
                  simulateLowDisk
                    ? 'border-[#FBBF24]/50 bg-[#FBBF24]/15 text-[#FBBF24]'
                    : 'border-white/[0.1] bg-[#222630] text-slate-300 hover:text-white'
                }`}
              >
                {simulateLowDisk ? 'Reset Disk' : `Test <${lowDiskAlertGb} GB Disk`}
              </button>
            </div>
          </div>

          {(cpuAlertActive || ramAlertActive || diskAlertActive) && (
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#FBBF24]/35 bg-[#FBBF24]/10 px-3 py-2 text-xs text-[#FDE68A]">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" aria-hidden="true" />
                <span>
                  Threshold alert:{' '}
                  {[
                    cpuAlertActive ? `CPU >= ${cpuAlertPct}%` : null,
                    ramAlertActive ? `RAM >= ${ramAlertPct}%` : null,
                    diskAlertActive ? `System drive free <= ${lowDiskAlertGb} GB` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenSettings}
                className="font-medium text-[#60CDFF] hover:underline"
              >
                Adjust thresholds
              </button>
            </div>
          )}

          <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">
            {/* CPU + Collapsible Per-Core Accordion */}
            <div>
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-medium text-slate-300">CPU Utilization (8 Cores)</span>
                <span
                  className={`font-mono text-sm font-semibold tabular-nums ${
                    cpuAlertActive ? 'text-[#FBBF24]' : 'text-white'
                  }`}
                >
                  {cpuPct.toFixed(0)}%
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#111318]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    cpuAlertActive ? 'bg-[#FBBF24]' : 'bg-[#60CDFF]'
                  }`}
                  style={{ width: `${Math.min(100, cpuPct)}%` }}
                />
              </div>

              <div className="mt-2.5 flex items-center justify-between">
                <span className="text-xs text-slate-500">
                  30s history · Peak{' '}
                  <span className="font-mono tabular-nums text-slate-300">
                    {peakText(perCorePeakFreqGhz)}
                  </span>
                </span>
                <Sparkline values={cpuHistory} />
              </div>

              {/* Expandable / Collapsible Individual Core Telemetry Accordion */}
              <div className="mt-3 rounded-md border border-white/[0.07] bg-[#13161C]">
                <button
                  type="button"
                  aria-expanded={coresExpanded}
                  onClick={() => setCoresExpanded((prev) => !prev)}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-white/[0.03] focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
                >
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
                    {coresExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5 text-[#60CDFF]" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    )}
                    <span>Per-Core Load &amp; Clock Stats</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-400">
                    Avg {(perCoreFreqGhz.reduce((s, f) => s + f, 0) / Math.max(1, perCoreFreqGhz.length)).toFixed(2)} GHz · Peak {peakText(perCorePeakFreqGhz)}
                  </span>
                </button>

                {coresExpanded && (
                  <div className="space-y-2 border-t border-white/[0.06] px-3 py-2.5">
                    {perCoreCpu.map((val, idx) => {
                      const freq = perCoreFreqGhz[idx];
                      const peak = perCorePeakFreqGhz[idx];
                      const highCore = val >= 80;
                      return (
                        <div key={idx} className="grid grid-cols-12 items-center gap-2 text-[11px]">
                          <span className="col-span-2 font-mono font-medium text-slate-400">
                            Core {idx}
                          </span>
                          <div className="col-span-4 h-1.5 overflow-hidden rounded-full bg-[#1C2029]">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                highCore ? 'bg-[#FBBF24]' : 'bg-[#60CDFF]'
                              }`}
                              style={{ width: `${Math.min(100, Math.max(4, val))}%` }}
                            />
                          </div>
                          <span
                            className={`col-span-2 text-right font-mono tabular-nums ${
                              highCore ? 'text-[#FBBF24]' : 'text-slate-200'
                            }`}
                          >
                            {val.toFixed(0)}%
                          </span>
                          <span className="col-span-4 text-right font-mono tabular-nums text-slate-400">
                            {freq === undefined ? 'n/a' : `${freq.toFixed(2)}`} / <span className="text-slate-200">{peak === undefined ? 'n/a' : `${peak.toFixed(2)} GHz`}</span>
                          </span>
                        </div>
                      );
                    })}
                    <div className="flex items-center justify-between border-t border-white/[0.05] pt-2 text-[11px] text-slate-500">
                      <span>Demo clock values</span>
                      <span className="font-mono tabular-nums">
                        Live / Peak GHz per logical core
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* RAM Breakdown + Disk I/O */}
            <div className="flex flex-col justify-between">
              <div>
                <div className="flex items-baseline justify-between text-xs">
                  <span className="font-medium text-slate-300">Physical Memory</span>
                  <span
                    className={`font-mono text-sm font-semibold tabular-nums ${
                      ramAlertActive ? 'text-[#FBBF24]' : 'text-white'
                    }`}
                  >
                    {ramUsedGb.toFixed(1)} / {ramTotalGb.toFixed(0)} GB ({ramPct.toFixed(0)}%)
                  </span>
                </div>
                <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-[#111318]">
                  <div
                    className={`h-full transition-all duration-300 ${
                      ramAlertActive ? 'bg-[#FBBF24]' : 'bg-[#60CDFF]'
                    }`}
                    style={{ width: `${Math.min(100, (ramUsedGb / ramTotalGb) * 100)}%` }}
                  />
                  <div
                    className="h-full bg-slate-600/70 transition-all duration-300"
                    style={{ width: `${Math.min(100, (standbyGb / ramTotalGb) * 100)}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-400">
                  <span>In use: {ramUsedGb.toFixed(1)} GB</span>
                  <span>Standby: {standbyGb.toFixed(1)} GB</span>
                  <span>Free: {freeGb.toFixed(1)} GB</span>
                </div>
              </div>

              <div className="mt-4 rounded-md border border-white/[0.06] bg-[#13161C] px-3 py-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-300">
                    <HardDrive
                      className={`h-3.5 w-3.5 ${
                        diskAlertActive ? 'text-[#FBBF24]' : 'text-[#60CDFF]'
                      }`}
                      aria-hidden="true"
                    />
                    Demo Disk I/O
                  </span>
                  <span className="font-mono text-xs tabular-nums text-slate-200">
                    {diskReadMbS.toFixed(1)} MB/s R · {diskWriteMbS.toFixed(1)} MB/s W
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between border-t border-white/[0.05] pt-1.5 text-[11px]">
                  <span className="text-slate-400">
                    System drive free (alert &le; {lowDiskAlertGb.toFixed(0)} GB)
                  </span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      diskAlertActive ? 'text-[#FBBF24]' : 'text-slate-200'
                    }`}
                  >
                    {diskFreeGb === null ? 'unavailable' : `${diskFreeGb.toFixed(1)} GB`}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Quick Actions & Context Modes */}
        <div className="flex flex-col justify-between rounded-lg border border-white/[0.08] bg-[#1A1D24] p-5 lg:col-span-5">
          <div>
            <h2 className="card-title">Quick actions</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Buttons explain that the browser cannot execute Windows OS utilities
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => onQuickAction('flush_dns')}
                className="flex flex-col items-start gap-1.5 rounded-md border border-white/[0.08] bg-[#222630] p-2.5 text-left text-xs font-medium text-slate-200 transition-colors hover:border-[#60CDFF]/40 hover:text-white"
              >
                <Wifi className="h-3.5 w-3.5 text-[#60CDFF]" aria-hidden="true" />
                <span>Flush DNS</span>
              </button>
              <button
                type="button"
                onClick={() => onQuickAction('restart_explorer')}
                className="flex flex-col items-start gap-1.5 rounded-md border border-white/[0.08] bg-[#222630] p-2.5 text-left text-xs font-medium text-slate-200 transition-colors hover:border-[#60CDFF]/40 hover:text-white"
              >
                <RefreshCw className="h-3.5 w-3.5 text-[#60CDFF]" aria-hidden="true" />
                <span>Restart Shell</span>
              </button>
              <button
                type="button"
                onClick={() => onQuickAction('clear_clipboard')}
                className="flex flex-col items-start gap-1.5 rounded-md border border-white/[0.08] bg-[#222630] p-2.5 text-left text-xs font-medium text-slate-200 transition-colors hover:border-[#60CDFF]/40 hover:text-white"
              >
                <Clipboard className="h-3.5 w-3.5 text-[#60CDFF]" aria-hidden="true" />
                <span>Clear Clipboard</span>
              </button>
            </div>
          </div>

          <div className="mt-4 border-t border-white/[0.06] pt-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">Context Mode</span>
              <span className="text-xs text-slate-500">Applies safeguard rules</span>
            </div>
            <div className="mt-2 grid grid-cols-4 gap-1.5 rounded-md bg-[#111318] p-1">
              {(
                [
                  { id: 'normal', label: 'Standard' },
                  { id: 'focus', label: 'Focus' },
                  { id: 'meeting', label: 'Meeting' },
                  { id: 'dev', label: 'Dev Reset' },
                ] as { id: ContextModeId; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onApplyContextMode(m.id)}
                  className={`rounded px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    contextMode === m.id
                      ? 'bg-[#222630] text-[#60CDFF]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Split Utility Cockpit: Left = Scan-First Cleaner with Expandable File Trees, Right = Grouped Active App Manager */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
        {/* Left Pane: Scan-to-Clean */}
        <div className="flex flex-col rounded-lg border border-white/[0.08] bg-[#1A1D24] p-5 lg:col-span-5 lg:h-[660px]">
          <div className="flex shrink-0 items-center justify-between gap-4 border-b border-white/[0.06] pb-3.5">
            <div>
              <h2 className="card-title">Storage cleanup</h2>
              <p className="text-xs text-slate-400">
                Scan → Expand paths → Confirm before deletion
              </p>
            </div>
          </div>

          <div className="mt-3 min-h-0 flex-1 divide-y divide-white/[0.05] overflow-y-auto pr-1">
            {targets.map((target) => {
              const browserRunning = Boolean(
                target.browserExe && runningExes.has(target.browserExe.toLowerCase())
              );
              const isExpanded = Boolean(expandedTargets[target.id]);
              return (
                <div key={target.id} className="py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <label className="flex flex-1 cursor-pointer items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={target.enabled}
                        disabled={isScanning || isCleaning}
                        onChange={() => onToggleTarget(target.id)}
                        className="mt-0.5 h-4 w-4 rounded border-white/20 bg-[#111318] accent-[#60CDFF]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-slate-100">
                          <span>{target.label}</span>
                          {target.defaultUncheckedTooltip && (
                            <span
                              title={target.defaultUncheckedTooltip}
                              className="inline-flex items-center gap-1 text-xs font-normal text-[#FBBF24]"
                            >
                              <Info className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Optional</span>
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {target.pathHint}
                          {target.requiresAdmin && ' · Admin UAC'}
                          {target.irreversible && ' · Irreversible'}
                        </p>
                        {target.profiles && (
                          <p className="mt-0.5 text-xs text-slate-500">
                            Profiles: {target.profiles.join(', ')}
                            {browserRunning && (
                              <span className="text-[#FBBF24]"> · Blocked (running)</span>
                            )}
                          </p>
                        )}
                      </div>
                    </label>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono text-xs font-medium tabular-nums text-slate-300">
                        {formatSize(target.estimatedMb)}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleExpandTarget(target.id)}
                        aria-label={`Inspect ${target.label} paths`}
                        className="rounded p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-2 ml-6 space-y-1 rounded border border-white/[0.06] bg-[#111318] p-2.5">
                      {target.previewItems.map((item) => (
                        <div
                          key={item.path}
                          className="flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-slate-300">
                            {item.kind === 'dir' ? (
                              <Folder className="h-3 w-3 shrink-0 text-[#60CDFF]" aria-hidden="true" />
                            ) : (
                              <File className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                            )}
                            <span className="truncate">{item.path}</span>
                          </span>
                          <span className="font-mono tabular-nums shrink-0">
                            {item.kind === 'reparse_skipped' ? (
                              <span className="text-[#FBBF24]">REPARSE SKIPPED</span>
                            ) : item.kind === 'locked' ? (
                              <span className="text-slate-500">LOCKED</span>
                            ) : (
                              <span className="text-slate-400">{formatSize(item.sizeMb)}</span>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Scan Summary & Running Browser Guard */}
          <div className="mt-4 shrink-0 rounded-md border border-white/[0.07] bg-[#13161C] p-3.5">
            {!scanReport && !lastCleanSummary && (
              <p className="text-xs text-slate-400">
                Select targets above and run <strong className="text-slate-200">Scan Preview</strong>{' '}
                to preview demo estimates, reparse points, and expandable file trees. No files are inspected.
              </p>
            )}

            {scanReport && (
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#60CDFF]">
                    Preview scan ready ({scanReport.scannedAt})
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-white">
                    {formatSize(scanReport.totalReclaimableMb)} demo estimate
                  </span>
                </div>
                <p className="text-slate-400">
                  {scanReport.totalFiles.toLocaleString()} demo files in snapshot ·{' '}
                  {scanReport.totalReparseSkipped} demo reparse points skipped
                  {scanReport.requiresAdminClean && ' · UAC required by native app'}
                </p>
                {scanReport.errors.length > 0 && (
                  <p className="rounded border border-[#F87171]/30 bg-[#F87171]/10 p-2 text-[#FCA5A5]">
                    Scan errors: {scanReport.errors.join('; ')}
                  </p>
                )}
                {scanReport.blockedBrowsers.length > 0 && (
                  <div className="mt-2 rounded border border-[#FBBF24]/30 bg-[#FBBF24]/10 p-2.5 text-[#FDE68A]">
                    <p className="font-medium">
                      Running browsers detected: {scanReport.blockedBrowsers.join(', ')}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#FDE68A]/85">
                      Running browsers block their cache target; no partial clean or bypass is allowed.
                    </p>
                    <button
                      type="button"
                      onClick={onCloseRunningBrowsersAndRescan}
                      className="mt-2 rounded bg-[#FBBF24] px-2.5 py-1 text-[11px] font-semibold text-[#111318] hover:bg-[#FCD34D]"
                    >
                      Rescan preview only (OS close unavailable)
                    </button>
                  </div>
                )}
              </div>
            )}

            {lastCleanSummary && (
              <div className={`mt-2 flex items-start gap-2 text-xs ${lastCleanSummary.startsWith('Preview') ? 'text-[#FBBF24]' : 'text-[#34D399]'}`}>
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{lastCleanSummary}</span>
              </div>
            )}
          </div>

          <div className="mt-4 flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={onScanSystem}
              disabled={isScanning || isCleaning || selectedTargets.length === 0}
              className="flex-1 rounded-md border border-white/[0.12] bg-[#222630] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#2B303D] disabled:opacity-50"
            >
              {isScanning ? 'Scanning preview...' : 'Scan Preview'}
            </button>
            <button
              type="button"
              onClick={openConfirmCleanModal}
              disabled={!scanReport || isCleaning || selectedTargets.length === 0}
              className="flex-1 rounded-md bg-[#60CDFF] px-4 py-2 text-xs font-semibold text-[#0B1117] transition-colors hover:bg-[#7DD8FF] disabled:opacity-40"
            >
              {isCleaning ? 'Checking transaction...' : 'Confirm Preview Clean'}
            </button>
          </div>
        </div>

        {/* Right Pane: Grouped Active App Manager */}
        <div className="flex flex-col rounded-lg border border-white/[0.08] bg-[#1A1D24] p-5 lg:col-span-7 lg:h-[660px]">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3.5">
            <div>
              <h2 className="card-title">Active processes</h2>
              <p className="text-xs text-slate-400">
                Demo Win32 &amp; UWP apps · protection policy mirrors the native app; no live window enumeration here
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onResetDemoApps}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#222630] px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Reset Apps
              </button>
              <button
                type="button"
                onClick={() => setShowPanicModal(true)}
                disabled={closableApps.length === 0}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#F87171]/35 bg-[#F87171]/12 px-3 py-1.5 text-xs font-semibold text-[#FCA5A5] transition-colors hover:bg-[#F87171]/20 disabled:opacity-40"
              >
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Close All Apps ({closableApps.length})
              </button>
            </div>
          </div>

          <div className="mt-3.5 flex shrink-0 flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search visible desktop apps or executables..."
                className="w-full rounded-md border border-white/[0.08] bg-[#111318] py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1 rounded-md bg-[#111318] p-1">
              {(
                [
                  { id: 'ram', label: 'Memory' },
                  { id: 'name', label: 'Name' },
                  { id: 'processes', label: 'Processes' },
                ] as { id: SortKey; label: string }[]
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSortBy(s.id)}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                    sortBy === s.id
                      ? 'bg-[#222630] text-[#60CDFF]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="process-table-header">
            <span>Application</span>
            <span>Memory</span>
            <span>Status / action</span>
          </div>
          <div className="process-table mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
            {filteredApps.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-sm text-slate-300">No matching desktop applications</p>
                <p className="mt-1 text-xs text-slate-500">
                  Clear your search filter or click Reset Apps to restore sample desktop tasks.
                </p>
              </div>
            ) : (
              filteredApps.map((app) => {
                const protectionTier = protectionTierForApp(app, whitelist);
                const isProtected = protectionTier !== 'closable';
                return (
                  <div
                    key={app.id}
                    className="process-row"
                  >
                    <div className="process-row-name min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`app-avatar app-avatar-${app.category}`} title={app.exePath}>
                          <Monitor size={14} strokeWidth={1.8} aria-hidden="true" />
                        </span>
                        <span className="truncate text-sm font-medium text-slate-100">
                          {app.displayName}
                        </span>
                        {app.isUwp && (
                          <span className="text-[11px] font-medium text-[#60CDFF]">UWP</span>
                        )}
                        {app.hasUnsavedWork && (
                          <span className="text-[11px] font-medium text-[#FBBF24]">
                            Unsaved draft
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-slate-500">
                        <span className="font-mono">{app.exeName}</span>
                        {' · '}
                        <span className="tabular-nums">
                          {app.processCount} {app.processCount === 1 ? 'process' : 'processes'}
                        </span>
                        {' · '}
                        <span className="tabular-nums">{app.hwndCount} HWND</span>
                      </p>
                    </div>

                    <div className="process-row-metrics">
                      <span className="process-memory">
                        <span className="process-memory-value">{formatSize(app.ramMb)}</span>
                        <span className="process-memory-track" aria-hidden="true">
                          <span style={{ width: `${Math.min(100, (app.ramMb / 1600) * 100)}%` }} />
                        </span>
                      </span>

                      {isProtected ? (
                        <span
                          title={protectionTier === 'system' ? 'Critical system, elevated, or unverified identity' : 'User safeguard whitelist'}
                          className="inline-flex w-28 items-center justify-end gap-1.5 text-xs font-medium text-[#34D399]"
                        >
                          <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{protectionTier === 'system' ? 'System' : 'Protected'}</span>
                        </span>
                      ) : app.closeState === 'closing_graceful' ? (
                        <span className="w-28 text-right text-xs text-[#60CDFF]">
                          Preview close...
                        </span>
                      ) : app.closeState === 'force_terminating' ? (
                        <span className="w-28 text-right text-xs text-[#FCA5A5]">Preview force...</span>
                      ) : app.closeState === 'awaiting_force' ? (
                        <button
                          type="button"
                          onClick={() => onForceTerminateApp(app.id)}
                          className="w-28 rounded border border-[#F87171]/50 bg-[#F87171]/15 px-2.5 py-1 text-xs font-semibold text-[#FCA5A5] hover:bg-[#F87171]/25"
                        >
                          Simulate Force
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onGracefulCloseApp(app.id)}
                          className="w-28 rounded border border-white/[0.1] bg-[#222630] px-3 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-white/20 hover:bg-[#2C313E] hover:text-white"
                        >
                          End Task
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>

      {/* Confirm Clean Modal */}
      {showCleanModal && scanReport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-clean-title"
        >
          <div className="w-full max-w-lg rounded-lg border border-white/[0.12] bg-[#1A1D24] p-6">
            <h3 id="confirm-clean-title" className="text-base font-semibold text-white">
              Confirm Cleanup Action
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              Review the immutable preview snapshot. This browser cannot delete files.
            </p>

            <div className="mt-4 max-h-48 divide-y divide-white/[0.06] overflow-y-auto rounded-md border border-white/[0.08] bg-[#111318] px-3">
              {cleanTargets.map((t) => (
                <div key={t.id} className="flex items-center justify-between py-2 text-xs">
                  <span className="text-slate-200">
                    {t.label}
                    {t.requiresAdmin && (
                      <span className="ml-1.5 text-[#FBBF24]">(Elevated UAC)</span>
                    )}
                  </span>
                  <span className="font-mono tabular-nums text-slate-300">
                    {formatSize(t.estimatedMb)}
                  </span>
                </div>
              ))}
            </div>

            {hasAdminSelected && (
              <div className="mt-3 flex items-start gap-2 rounded-md border border-[#60CDFF]/25 bg-[#60CDFF]/10 p-2.5 text-xs text-[#BAE6FD]">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  In the Windows app, admin targets use a manifest-bound headless UAC worker (
                  <code className="font-mono">--clean-elevated</code>) via{' '}
                  <code className="font-mono">ShellExecuteW(&quot;runas&quot;)</code>. Nothing is elevated here.
                </span>
              </div>
            )}

            {blockedSelectedBrowsers.length > 0 && (
              <div className="mt-3 rounded-md border border-[#FBBF24]/30 bg-[#FBBF24]/10 p-3 text-xs text-[#FDE68A]">
                <p className="font-medium">
                  Running browser lock: {blockedSelectedBrowsers.map((b) => b.label).join(', ')}
                </p>
                <p className="mt-2 text-[11px]">The target is blocked. There is no partial-clean or locked-file bypass.</p>
              </div>
            )}

            {hasRecycleSelected && (
              <div className="mt-3 rounded-md border border-[#F87171]/35 bg-[#F87171]/10 p-3 text-xs text-[#FECACA]">
                <div className="flex items-center gap-1.5 font-semibold">
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Irreversible Recycle Bin Purge</span>
                </div>
                <label className="mt-2 flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={recycleDoubleConfirmed}
                    onChange={(e) => setRecycleDoubleConfirmed(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#F87171]"
                  />
                  <span>
                    I understand emptying the Recycle Bin via SHEmptyRecycleBinW cannot be undone.
                  </span>
                </label>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowCleanModal(false)}
                className="rounded-md border border-white/[0.1] bg-[#222630] px-4 py-2 text-xs font-medium text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={hasRecycleSelected && !recycleDoubleConfirmed}
                onClick={() => {
                  setShowCleanModal(false);
                  onExecuteClean();
                }}
                className="rounded-md bg-[#60CDFF] px-4 py-2 text-xs font-semibold text-[#0B1117] hover:bg-[#7DD8FF] disabled:opacity-40"
              >
                Validate Preview Transaction
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Guarded Close All Apps Confirmation Modal */}
      {showPanicModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="panic-modal-title"
        >
          <div className="w-full max-w-lg rounded-lg border border-white/[0.12] bg-[#1A1D24] p-6">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#FBBF24]" aria-hidden="true" />
              <div>
                <h3 id="panic-modal-title" className="text-base font-semibold text-white">
                  Confirm Close All Non-Protected Apps
                </h3>
                <p className="mt-1 text-xs text-slate-300">
                  Preview simulation only: no <code className="font-mono">WM_CLOSE</code> request is sent.
                  The native Windows app uses a 3-second grace window and verified process identities.
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-white/[0.08] bg-[#111318] p-3">
                <p className="text-xs font-semibold text-[#FCA5A5]">
                  Closing Gracefully ({closableApps.length})
                </p>
                <ul className="mt-2 space-y-1 text-xs text-slate-300">
                  {closableApps.map((a) => (
                    <li key={a.id} className="truncate">
                      {a.displayName}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-md border border-white/[0.08] bg-[#111318] p-3">
                <p className="text-xs font-semibold text-[#34D399]">
                  Protected &amp; Kept Open ({protectedApps.length})
                </p>
                <ul className="mt-2 space-y-1 text-xs text-slate-400">
                  {protectedApps.map((a) => (
                    <li key={a.id} className="truncate">
                      {a.displayName}
                    </li>
                  ))}
                  <li className="truncate text-slate-500">+ Core Windows &amp; ApplicationFrameHost</li>
                </ul>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowPanicModal(false)}
                className="rounded-md border border-white/[0.1] bg-[#222630] px-4 py-2 text-xs font-medium text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPanicModal(false);
                  onCloseAllApps();
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#F87171] px-4 py-2 text-xs font-semibold text-[#111318] hover:bg-[#FCA5A5]"
              >
                <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                Simulate WM_CLOSE for {closableApps.length} Apps
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
