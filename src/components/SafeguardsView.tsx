import { useState } from 'react';
import { Lock, Plus, RotateCcw, Shield, Trash2 } from 'lucide-react';
import { DEFAULT_USER_WHITELIST, IMMUTABLE_SYSTEM_SHIELDS } from '../data/initialState';
import type { DesktopApp } from '../types/winpulse';

interface SafeguardsViewProps {
  whitelist: string[];
  apps: DesktopApp[];
  onAddWhitelist: (exe: string) => void;
  onRemoveWhitelist: (exe: string) => void;
  onResetWhitelist: () => void;
}

export function SafeguardsView({
  whitelist,
  apps,
  onAddWhitelist,
  onRemoveWhitelist,
  onResetWhitelist,
}: SafeguardsViewProps) {
  const [newExe, setNewExe] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newExe.trim();
    if (!cleaned) return;
    const normalized = cleaned.toLowerCase().endsWith('.exe') ? cleaned : `${cleaned}.exe`;
    onAddWhitelist(normalized);
    setNewExe('');
  };

  const whitelistSet = new Set(whitelist.map((w) => w.toLowerCase()));

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      {/* User Safeguard Whitelist */}
      <section className="rounded-lg border border-white/[0.08] bg-[#1A1D24] p-5 lg:col-span-6">
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.06] pb-4">
          <div>
            <h1 className="text-base font-semibold text-white">User Safeguard Whitelist</h1>
            <p className="mt-0.5 text-xs text-slate-400">
              Protected executables remain visible in Active Apps and are automatically skipped by
              Close All Apps.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetWhitelist}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#222630] px-2.5 py-1.5 text-xs text-slate-300 hover:text-white shrink-0"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Defaults
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 flex gap-2">
          <input
            type="text"
            value={newExe}
            onChange={(e) => setNewExe(e.target.value)}
            placeholder="Executable name (e.g. spotify.exe)"
            className="flex-1 rounded-md border border-white/[0.1] bg-[#111318] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#60CDFF] focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-md bg-[#60CDFF] px-3.5 py-2 text-xs font-semibold text-[#0B1117] hover:bg-[#7DD8FF] shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Shield
          </button>
        </form>

        <div className="mt-4 divide-y divide-white/[0.05]">
          {whitelist.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No custom applications protected. Add an executable or restore defaults.
            </p>
          ) : (
            whitelist.map((exe) => {
              const isDefault = DEFAULT_USER_WHITELIST.some(
                (d) => d.toLowerCase() === exe.toLowerCase()
              );
              return (
                <div key={exe} className="flex items-center justify-between py-2.5">
                  <div className="flex items-center gap-2.5">
                    <Shield className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
                    <span className="font-mono text-xs text-slate-100">{exe}</span>
                    {isDefault && (
                      <span className="text-[11px] text-slate-500">Default dev shield</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveWhitelist(exe)}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-400 hover:bg-white/[0.04] hover:text-[#FCA5A5]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="mt-5 border-t border-white/[0.06] pt-4">
          <h2 className="text-xs font-semibold text-slate-300">Quick-Toggle Running Apps</h2>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {apps.map((app) => {
              const active = whitelistSet.has(app.exeName.toLowerCase());
              return (
                <button
                  key={app.id}
                  type="button"
                  onClick={() =>
                    active ? onRemoveWhitelist(app.exeName) : onAddWhitelist(app.exeName)
                  }
                  className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                    active
                      ? 'border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]'
                      : 'border-white/[0.08] bg-[#222630] text-slate-300 hover:text-white'
                  }`}
                >
                  {active ? 'Protected: ' : '+ '}
                  {app.displayName}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Immutable System & UWP Host Shields */}
      <section className="rounded-lg border border-white/[0.08] bg-[#1A1D24] p-5 lg:col-span-6">
        <div className="border-b border-white/[0.06] pb-4">
          <h2 className="text-base font-semibold text-white">Immutable System & UWP Shields</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Hard-coded exclusions enforced in <code className="font-mono">safety_filter.py</code>{' '}
            so WinPulse cannot crash Windows or terminate itself.
          </p>
        </div>

        <div className="mt-3 divide-y divide-white/[0.05]">
          {IMMUTABLE_SYSTEM_SHIELDS.map((item) => (
            <div key={item.exeName} className="flex items-start justify-between gap-4 py-2.5">
              <div>
                <div className="flex items-center gap-2">
                  <Lock className="h-3.5 w-3.5 text-[#60CDFF]" aria-hidden="true" />
                  <span className="font-mono text-xs font-medium text-slate-100">
                    {item.exeName}
                  </span>
                </div>
                <p className="mt-0.5 pl-5.5 text-xs text-slate-400">{item.reason}</p>
              </div>
              <span className="text-[11px] font-medium text-slate-500 shrink-0">Locked</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
