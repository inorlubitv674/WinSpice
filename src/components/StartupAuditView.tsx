import { useMemo, useState } from 'react';
import { FileText, Power, Trash2 } from 'lucide-react';
import type { AuditLogEntry, StartupEntry } from '../types/winpulse';

interface StartupAuditViewProps {
  launchAtStartup: boolean;
  startMinimized: boolean;
  onToggleStartup: () => void;
  onToggleStartMinimized: () => void;
  startupEntries: StartupEntry[];
  auditLogs: AuditLogEntry[];
  onClearLogs: () => void;
}

export function StartupAuditView({
  launchAtStartup,
  startMinimized,
  onToggleStartup,
  onToggleStartMinimized,
  startupEntries,
  auditLogs,
  onClearLogs,
}: StartupAuditViewProps) {
  const [logFilter, setLogFilter] = useState<'ALL' | AuditLogEntry['category']>('ALL');

  const filteredLogs = useMemo(() => {
    if (logFilter === 'ALL') return auditLogs;
    return auditLogs.filter((l) => l.category === logFilter);
  }, [auditLogs, logFilter]);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Startup Configuration & Impact Tracker */}
      <section className="rounded-lg border border-white/[0.08] bg-[#1A1D24] p-5 lg:col-span-5">
        <div className="border-b border-white/[0.06] pb-4">
          <h1 className="text-base font-semibold text-white">Startup &amp; Boot Impact</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Manages <code className="font-mono">HKCU\...\Run\WinPulse</code> without admin rights
            and inspects boot entries across <code className="font-mono">HKCU</code> &amp;{' '}
            <code className="font-mono">HKLM</code>.
          </p>
        </div>

        <div className="mt-4 space-y-3 rounded-md border border-white/[0.08] bg-[#13161C] p-3.5">
          <label className="flex cursor-pointer items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Power className="h-4 w-4 text-[#60CDFF]" aria-hidden="true" />
              <div>
                <p className="text-xs font-semibold text-white">Launch WinPulse at Windows Startup</p>
                <p className="text-[11px] text-slate-500">
                  HKCU\Software\Microsoft\Windows\CurrentVersion\Run
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={launchAtStartup}
              onChange={onToggleStartup}
              className="h-4 w-4 accent-[#60CDFF]"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
            <div>
              <p className="text-xs font-medium text-slate-200">Start Minimized to System Tray</p>
              <p className="text-[11px] text-slate-500">Appends --minimized flag on startup</p>
            </div>
            <input
              type="checkbox"
              checked={startMinimized}
              onChange={onToggleStartMinimized}
              className="h-4 w-4 accent-[#60CDFF]"
            />
          </label>
        </div>

        <div className="mt-5">
          <h2 className="text-xs font-semibold text-slate-300">
            Read-Only Startup Impact Tracker
          </h2>
          <div className="mt-2.5 divide-y divide-white/[0.05]">
            {launchAtStartup && (
              <div className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-[#60CDFF]">WinPulse</p>
                  <p className="truncate font-mono text-[11px] text-slate-500">
                    HKCU · WinPulse.exe {startMinimized ? '--minimized' : ''}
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
                Mirrors %APPDATA%\WinPulse\audit.log (5 MB rotating × 3 backups)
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

        <div className="mt-3 max-h-[420px] divide-y divide-white/[0.05] overflow-y-auto rounded-md border border-white/[0.08] bg-[#111318] px-3">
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
