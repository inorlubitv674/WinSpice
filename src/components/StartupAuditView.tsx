import { useEffect, useMemo, useState } from 'react';
import { Bell, FileText, Package, Power, RotateCcw, Trash2 } from 'lucide-react';
import type { AlertThresholds, AuditLogEntry, StartupEntry } from '../types/winpulse';
import { APP_VERSION, MSIX_PACKAGE_ID } from '../data/constants';

interface StartupAuditViewProps {
  launchAtStartup: boolean;
  startMinimized: boolean;
  onToggleStartup: () => void;
  onToggleStartMinimized: () => void;
  msixPackagedMode: boolean;
  onToggleMsixPackagedMode: () => void;
  thresholds: AlertThresholds;
  onSaveThresholds: (next: AlertThresholds) => void;
  onResetThresholds: () => void;
  startupEntries: StartupEntry[];
  auditLogs: AuditLogEntry[];
  onClearLogs: () => void;
}

export function StartupAuditView({
  launchAtStartup,
  startMinimized,
  onToggleStartup,
  onToggleStartMinimized,
  msixPackagedMode,
  onToggleMsixPackagedMode,
  thresholds,
  onSaveThresholds,
  onResetThresholds,
  startupEntries,
  auditLogs,
  onClearLogs,
}: StartupAuditViewProps) {
  const [logFilter, setLogFilter] = useState<'ALL' | AuditLogEntry['category']>('ALL');
  const [cpuInput, setCpuInput] = useState(thresholds.cpuAlertPct);
  const [ramInput, setRamInput] = useState(thresholds.ramAlertPct);
  const [diskInput, setDiskInput] = useState(thresholds.lowDiskAlertGb);

  useEffect(() => {
    setCpuInput(thresholds.cpuAlertPct);
    setRamInput(thresholds.ramAlertPct);
    setDiskInput(thresholds.lowDiskAlertGb);
  }, [thresholds]);

  const filteredLogs = useMemo(() => {
    if (logFilter === 'ALL') return auditLogs;
    return auditLogs.filter((l) => l.category === logFilter);
  }, [auditLogs, logFilter]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveThresholds({
      cpuAlertPct: Math.max(50, Math.min(99, Math.round(cpuInput || 90))),
      ramAlertPct: Math.max(50, Math.min(99, Math.round(ramInput || 85))),
      lowDiskAlertGb: Math.max(2, Math.min(500, Number((diskInput || 20).toFixed(1)))),
    });
  };

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      {/* Startup Configuration, MSIX Identity & Alert Thresholds */}
      <section className="space-y-5 rounded-lg border border-white/[0.08] bg-[#1A1D24] p-5 lg:col-span-5">
        <div className="border-b border-white/[0.06] pb-4">
          <h1 className="text-base font-semibold text-white">
            Startup, Identity Simulation &amp; Thresholds
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Preview only: the native Windows app uses <code className="font-mono">GetCurrentPackageFullName</code>
            to route between <code className="font-mono">HKCU\...\Run</code> and MSIX{' '}
            <code className="font-mono">StartupTask</code>. This screen does not call either API.
          </p>
        </div>

        {/* MSIX Package Identity & Runtime Detection */}
        <div className="rounded-md border border-white/[0.08] bg-[#13161C] p-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Package className="mt-0.5 h-4 w-4 shrink-0 text-[#60CDFF]" aria-hidden="true" />
              <div>
                <p className="text-xs font-semibold text-white">
                  MSIX Package Identity Simulation
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                  {msixPackagedMode
                    ? `Simulated packaged · ${MSIX_PACKAGE_ID}`
                    : 'Simulated unpackaged · no package API call'}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  {msixPackagedMode
                    ? 'Startup managed by AppxManifest StartupTask (WinPulseStartupTask).'
                    : 'Startup managed directly via HKCU\\...\\Run without admin elevation.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleMsixPackagedMode}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                msixPackagedMode
                  ? 'border-[#60CDFF]/50 bg-[#60CDFF]/15 text-[#60CDFF]'
                  : 'border-white/[0.1] bg-[#222630] text-slate-300 hover:text-white'
              }`}
            >
              {msixPackagedMode ? 'Simulate EXE' : 'Simulate MSIX'}
            </button>
          </div>
        </div>

        {/* Startup Checkboxes */}
        <div className="space-y-3 rounded-md border border-white/[0.08] bg-[#13161C] p-3.5">
          <label className="flex cursor-pointer items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Power className="h-4 w-4 text-[#60CDFF]" aria-hidden="true" />
              <div>
                <p className="text-xs font-semibold text-white">Preview Launch-at-Startup Preference</p>
                <p className="text-[11px] text-slate-500">
                  {msixPackagedMode
                    ? 'Managed by Windows Settings in the native MSIX app'
                    : 'Preview preference only · no HKCU Run value written'}
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={launchAtStartup}
              disabled={msixPackagedMode}
              onChange={onToggleStartup}
              className="h-4 w-4 accent-[#60CDFF]"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
            <div>
              <p className="text-xs font-medium text-slate-200">Start Minimized to System Tray</p>
              <p className="text-[11px] text-slate-500">Preview preference only; does not rewrite a startup command</p>
            </div>
            <input
              type="checkbox"
              checked={startMinimized}
              onChange={onToggleStartMinimized}
              className="h-4 w-4 accent-[#60CDFF]"
            />
          </label>
        </div>

        {/* Configurable CPU, RAM, and Low Disk Alert Thresholds */}
        <form
          onSubmit={handleSave}
          className="rounded-md border border-white/[0.08] bg-[#13161C] p-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#60CDFF]" aria-hidden="true" />
              <h2 className="text-xs font-semibold text-white">System Alert Thresholds</h2>
            </div>
            <span className="font-mono text-[11px] text-slate-500">preview localStorage · v{APP_VERSION}</span>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2.5">
            <label className="block">
              <span className="block text-[11px] text-slate-400">CPU Alert (%)</span>
              <input
                type="number"
                min={50}
                max={99}
                value={cpuInput}
                onChange={(e) => setCpuInput(Number(e.target.value))}
                className="mt-1 w-full rounded border border-white/[0.1] bg-[#0B0D11] px-2.5 py-1.5 font-mono text-xs tabular-nums text-white focus:border-[#60CDFF] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] text-slate-400">RAM Alert (%)</span>
              <input
                type="number"
                min={50}
                max={99}
                value={ramInput}
                onChange={(e) => setRamInput(Number(e.target.value))}
                className="mt-1 w-full rounded border border-white/[0.1] bg-[#0B0D11] px-2.5 py-1.5 font-mono text-xs tabular-nums text-white focus:border-[#60CDFF] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] text-slate-400">Low Disk (GB)</span>
              <input
                type="number"
                min={2}
                max={500}
                step={0.5}
                value={diskInput}
                onChange={(e) => setDiskInput(Number(e.target.value))}
                className="mt-1 w-full rounded border border-white/[0.1] bg-[#0B0D11] px-2.5 py-1.5 font-mono text-xs tabular-nums text-white focus:border-[#60CDFF] focus:outline-none"
              />
            </label>
          </div>

          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onResetThresholds}
              className="inline-flex items-center gap-1 rounded border border-white/[0.08] bg-[#222630] px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Reset
            </button>
            <button
              type="submit"
              className="rounded bg-[#60CDFF] px-3 py-1 text-[11px] font-semibold text-[#0B1117] hover:bg-[#7DD8FF]"
            >
              Save Thresholds
            </button>
          </div>
        </form>

        <div>
          <h2 className="text-xs font-semibold text-slate-300">
            Read-Only Demo Startup Impact Tracker
          </h2>
          <div className="mt-2 divide-y divide-white/[0.05]">
            {launchAtStartup && (
              <div className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-[#60CDFF]">WinPulse</p>
                  <p className="truncate font-mono text-[11px] text-slate-500">
                    {msixPackagedMode ? 'Simulated MSIX StartupTask' : 'Simulated HKCU preference'} · WinPulse.exe{' '}
                    {startMinimized ? '--minimized' : ''}
                  </p>
                </div>
                <span className="text-xs font-medium text-[#34D399] shrink-0">Low</span>
              </div>
            )}
            {startupEntries.map((entry) => (
              <div key={entry.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-slate-100">{entry.name}</p>
                  <p className="truncate font-mono text-[11px] text-slate-500">
                    {entry.hive} · {entry.command}
                  </p>
                </div>
                <span
                  className={`text-xs font-medium shrink-0 ${
                    entry.impact === 'High'
                      ? 'text-[#F87171]'
                      : entry.impact === 'Medium'
                        ? 'text-[#FBBF24]'
                        : 'text-[#34D399]'
                  }`}
                >
                  {entry.impact}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Rotating Audit Log Viewer */}
      <section className="rounded-lg border border-white/[0.08] bg-[#1A1D24] p-5 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#60CDFF]" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-white">Audit Log</h2>
              <p className="text-xs text-slate-400">
                Preview audit entries; the native app writes %APPDATA%\WinPulse\audit.log (5 MB rotating × 3 backups)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClearLogs}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#222630] px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
            Clear Preview Logs
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {(['ALL', 'CLEAN', 'APP_CLOSE', 'UAC', 'QUICK_ACTION', 'SAFEGUARD', 'STARTUP'] as const).map(
            (cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setLogFilter(cat)}
                className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  logFilter === cat
                    ? 'bg-[#60CDFF] text-[#0B1117]'
                    : 'bg-[#111318] text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat}
              </button>
            )
          )}
        </div>

        <div className="mt-3 max-h-[540px] divide-y divide-white/[0.05] overflow-y-auto rounded-md border border-white/[0.08] bg-[#111318] px-3">
          {filteredLogs.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              No audit entries match the current filter.
            </p>
          ) : (
            filteredLogs.map((log) => (
              <div key={log.id} className="flex items-start gap-3 py-2.5 text-xs">
                <span className="font-mono text-[11px] tabular-nums text-slate-500 shrink-0">
                  {log.timestamp}
                </span>
                <span
                  className={`font-mono text-[11px] font-semibold shrink-0 ${
                    log.level === 'WARN'
                      ? 'text-[#FBBF24]'
                      : log.level === 'ERROR'
                        ? 'text-[#F87171]'
                        : log.level === 'ACTION'
                          ? 'text-[#60CDFF]'
                          : 'text-[#34D399]'
                  }`}
                >
                  {log.category}
                </span>
                <span className="text-slate-200">{log.message}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
