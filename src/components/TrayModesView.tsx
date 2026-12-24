import { AlertTriangle, Cpu, MemoryStick, Play, ShieldCheck, Sparkles } from 'lucide-react';
import type { ContextModeId, DesktopApp } from '../types/winpulse';

interface TrayModesViewProps {
  cpuPct: number;
  ramPct: number;
  ramAlertPct: number;
  ramAlertActive: boolean;
  simulateRamSpike: boolean;
  onToggleRamSpike: () => void;
  topHogApp: DesktopApp | null;
  onCloseTopHog: () => void;
  contextMode: ContextModeId;
  onApplyContextMode: (mode: ContextModeId) => void;
  launchAtStartup: boolean;
  onToggleStartup: () => void;
  onQuickScan: () => void;
  onOpenCockpit: () => void;
}

const MODE_CARDS: {
  id: ContextModeId;
  title: string;
  summary: string;
  detail: string;
}[] = [
  {
    id: 'focus',
    title: 'Focus / Gaming Mode',
    summary: 'Native app requests graceful close for browsers/chat; preview simulates only.',
    detail: 'Targets: chrome.exe, msedge.exe, Discord.exe, ms-teams.exe · system/whitelist shields retained',
  },
  {
    id: 'meeting',
    title: 'Meeting Mode',
    summary: 'Shields Teams, Chrome, and Edge without closing media or other apps.',
    detail: 'Protects: ms-teams.exe, chrome.exe, msedge.exe · no Spotify termination',
  },
  {
    id: 'dev',
    title: 'Developer Reset',
    summary: 'Queues User Temp and Developer Caches for a later native scan.',
    detail: 'Pre-selects: user_temp, dev_caches · no deletion in preview',
  },
];

export function TrayModesView({
  cpuPct,
  ramPct,
  ramAlertPct,
  ramAlertActive,
  simulateRamSpike,
  onToggleRamSpike,
  topHogApp,
  onCloseTopHog,
  contextMode,
  onApplyContextMode,
  launchAtStartup,
  onToggleStartup,
  onQuickScan,
  onOpenCockpit,
}: TrayModesViewProps) {
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      {/* Left: Context-Aware Mode Profiles */}
      <section className="rounded-lg border border-white/[0.08] bg-[#1A1D24] p-5 lg:col-span-6">
        <div className="border-b border-white/[0.06] pb-4">
          <h1 className="text-base font-semibold text-white">Context-Aware Modes</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            One-click operational profiles accessible from the dashboard or system tray flyout.
          </p>
        </div>

        <div className="mt-4 space-y-3">
          {MODE_CARDS.map((card) => {
            const active = contextMode === card.id;
            return (
              <div
                key={card.id}
                className={`rounded-md border p-4 transition-colors ${
                  active
                    ? 'border-[#60CDFF]/50 bg-[#60CDFF]/[0.07]'
                    : 'border-white/[0.08] bg-[#13161C]'
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-sm font-semibold text-white">{card.title}</h2>
                    <p className="mt-1 text-xs text-slate-300">{card.summary}</p>
                    <p className="mt-1.5 font-mono text-[11px] text-slate-500">{card.detail}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onApplyContextMode(card.id)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-[#60CDFF] text-[#0B1117]'
                        : 'border border-white/[0.1] bg-[#222630] text-slate-200 hover:text-white'
                    }`}
                  >
                    <Play className="h-3 w-3" aria-hidden="true" />
                    {active ? 'Active' : 'Activate'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-5 rounded-md border border-white/[0.08] bg-[#13161C] p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-xs font-semibold text-white">Smart RAM Hog Alert Threshold</h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Tray icon accent shifts to amber (#FBBF24) when RAM stays above {ramAlertPct}% for
                30s.
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleRamSpike}
              className={`rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                simulateRamSpike
                  ? 'border-[#FBBF24]/50 bg-[#FBBF24]/15 text-[#FBBF24]'
                  : 'border-white/[0.1] bg-[#222630] text-slate-200 hover:text-white'
              }`}
            >
              {simulateRamSpike ? 'Clear RAM Spike' : `Trigger >${ramAlertPct}% Alert`}
            </button>
          </div>
        </div>
      </section>

      {/* Right: Interactive Windows 11 Taskbar & Tray Flyout Preview */}
      <section className="flex flex-col justify-between rounded-lg border border-white/[0.08] bg-[#1A1D24] p-5 lg:col-span-6">
        <div>
          <h2 className="text-base font-semibold text-white">
            Minimalist System Tray Utility Preview
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Interactive preview of <code className="font-mono">QSystemTrayIcon</code> &amp;{' '}
            <code className="font-mono">TrayFlyoutWidget</code> on Windows 11.
          </p>
        </div>

        {/* Simulated Windows 11 Desktop Corner + Flyout */}
        <div className="mt-4 flex flex-col items-end justify-end rounded-lg border border-white/[0.08] bg-[#0B0D11] pt-8">
          {/* Flyout Card */}
          <div className="mr-4 mb-3 w-full max-w-[330px] rounded-lg border border-white/[0.12] bg-[#1C1F27] p-4">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
              <div className="flex items-center gap-2">
                <span
                  className={`inline-block h-2.5 w-2.5 rounded-sm ${
                    ramAlertActive ? 'bg-[#FBBF24]' : 'bg-[#60CDFF]'
                  }`}
                />
                <span className="text-sm font-semibold text-white">WinPulse Tray</span>
              </div>
              <span className="text-[11px] text-slate-400">
                {ramAlertActive ? 'RAM Warning' : 'Nominal'}
              </span>
            </div>

            <div className="mt-3 space-y-2.5">
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 text-slate-300">
                    <Cpu className="h-3.5 w-3.5 text-[#60CDFF]" aria-hidden="true" />
                    CPU Load
                  </span>
                  <span className="font-mono tabular-nums text-white">{cpuPct.toFixed(0)}%</span>
                </div>
                <div className="mt-1 h-1.5 w-full rounded-full bg-[#111318]">
                  <div
                    className="h-full rounded-full bg-[#60CDFF]"
                    style={{ width: `${Math.min(100, cpuPct)}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 text-slate-300">
                    <MemoryStick
                      className={`h-3.5 w-3.5 ${
                        ramAlertActive ? 'text-[#FBBF24]' : 'text-[#60CDFF]'
                      }`}
                      aria-hidden="true"
                    />
                    Memory
                  </span>
                  <span
                    className={`font-mono tabular-nums ${
                      ramAlertActive ? 'text-[#FBBF24]' : 'text-white'
                    }`}
                  >
                    {ramPct.toFixed(0)}%
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full rounded-full bg-[#111318]">
                  <div
                    className={`h-full rounded-full ${
                      ramAlertActive ? 'bg-[#FBBF24]' : 'bg-[#60CDFF]'
                    }`}
                    style={{ width: `${Math.min(100, ramPct)}%` }}
                  />
                </div>
              </div>
            </div>

            {ramAlertActive && topHogApp && (
              <div className="mt-3 rounded border border-[#FBBF24]/40 bg-[#FBBF24]/10 p-2.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-[#FBBF24]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>RAM above {ramAlertPct}%</span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#FDE68A]">
                  Top hog: {topHogApp.displayName} ({topHogApp.ramMb.toFixed(0)} MB)
                </p>
                <button
                  type="button"
                  onClick={onCloseTopHog}
                  className="mt-2 w-full rounded bg-[#FBBF24] px-2.5 py-1.5 text-[11px] font-semibold text-[#111318] hover:bg-[#FCD34D]"
                >
                  Simulate Close Top Hog ({topHogApp.displayName})
                </button>
              </div>
            )}

            <div className="mt-3 grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'focus', label: 'Focus' },
                  { id: 'meeting', label: 'Meeting' },
                  { id: 'dev', label: 'Dev' },
                ] as { id: ContextModeId; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onApplyContextMode(m.id)}
                  className={`rounded border px-2 py-1 text-[11px] font-medium ${
                    contextMode === m.id
                      ? 'border-[#60CDFF]/50 bg-[#60CDFF]/15 text-[#60CDFF]'
                      : 'border-white/[0.08] bg-[#222630] text-slate-300 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <label className="mt-3 flex cursor-pointer items-center justify-between border-t border-white/[0.06] pt-2.5 text-xs text-slate-300">
              <span>Preview startup preference (not applied)</span>
              <input
                type="checkbox"
                checked={launchAtStartup}
                onChange={onToggleStartup}
                className="h-3.5 w-3.5 accent-[#60CDFF]"
              />
            </label>

            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={onQuickScan}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-[#60CDFF] px-3 py-1.5 text-xs font-semibold text-[#0B1117] hover:bg-[#7DD8FF]"
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Scan Now
              </button>
              <button
                type="button"
                onClick={onOpenCockpit}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-white/[0.1] bg-[#222630] px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white"
              >
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                Cockpit
              </button>
            </div>
          </div>

          {/* Simulated Windows 11 Taskbar */}
          <div className="flex w-full items-center justify-between border-t border-white/[0.08] bg-[#161920] px-4 py-2 text-[11px] text-slate-400">
            <span>Windows 11 Taskbar Simulation</span>
            <div className="flex items-center gap-3">
              <span
                className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-medium ${
                  ramAlertActive
                    ? 'border-[#FBBF24]/50 bg-[#FBBF24]/15 text-[#FBBF24]'
                    : 'border-[#60CDFF]/40 bg-[#60CDFF]/10 text-[#60CDFF]'
                }`}
              >
                Tray: WinPulse
              </span>
              <span className="font-mono tabular-nums text-slate-300">20:00</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
