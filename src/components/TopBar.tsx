import { Download } from 'lucide-react';
import type { NavTab } from '../types/winpulse';
import { APP_VERSION } from '../data/constants';

interface TopBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onDownloadBundle: () => void;
  downloading: boolean;
}

const NAV_ITEMS: { id: NavTab; label: string }[] = [
  { id: 'cockpit', label: 'Cockpit' },
  { id: 'safeguards', label: 'Safeguards' },
  { id: 'tray', label: 'Tray & Modes' },
  { id: 'startup', label: 'Startup & Audit' },
  { id: 'native', label: 'Native App' },
];

export function TopBar({ activeTab, onSelectTab, onDownloadBundle, downloading }: TopBarProps) {
  return (
    <header className="border-b border-white/[0.08] bg-[#14171E] px-6 py-3.5">
      <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => onSelectTab('cockpit')}
          className="font-[var(--font-display)] text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#60CDFF]"
        >
          WinPulse <span className="ml-1 text-[10px] font-normal text-slate-500">v{APP_VERSION}</span>
        </button>

        <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[#60CDFF] ${
                  active ? 'text-[#60CDFF]' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#60CDFF]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <a
            href="/WinPulse-Setup.exe"
            download
            className="inline-flex items-center gap-1.5 rounded-md border border-[#60CDFF]/30 px-3 py-2 text-xs font-semibold text-[#60CDFF] whitespace-nowrap hover:bg-[#60CDFF]/10"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Windows .exe
          </a>
          <button
            type="button"
            onClick={onDownloadBundle}
            disabled={downloading}
            className="inline-flex items-center gap-2 rounded-md bg-[#60CDFF] px-4 py-2 text-xs font-semibold text-[#0B1117] whitespace-nowrap shrink-0 transition-colors duration-150 hover:bg-[#7DD8FF] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-white"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {downloading ? 'Building ZIP...' : 'Download Native (.zip)'}
          </button>
        </div>
      </div>
    </header>
  );
}
