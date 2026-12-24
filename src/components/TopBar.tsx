import { Activity, Download, FileCode2 } from 'lucide-react';
import type { NavTab } from '../types/winpulse';
import { APP_VERSION } from '../data/constants';

interface TopBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onDownloadBundle: () => void;
  downloading: boolean;
}

export function TopBar({ activeTab, onSelectTab, onDownloadBundle, downloading }: TopBarProps) {
  return (
    <header className="app-topbar" data-active-tab={activeTab}>
      <div className="topbar-inner">
        <button
          type="button"
          onClick={() => onSelectTab('cockpit')}
          className="brand-button"
          aria-label="WinPulse home"
        >
          <span className="brand-mark"><Activity size={20} strokeWidth={2} aria-hidden="true" /></span>
          <span className="brand-copy">
            <span className="brand-name">WinPulse <span className="brand-version">v{APP_VERSION}</span></span>
            <span className="brand-subtitle">System monitor</span>
          </span>
        </button>

        <div className="topbar-actions">
          <span className="topbar-preview"><span className="status-dot" aria-hidden="true" /> Simulation</span>
          <a
            href="/WinPulse-Setup.exe"
            download
            aria-label="Download Windows installer"
            className="topbar-button topbar-button-secondary"
          >
            <Download size={15} aria-hidden="true" />
            <span className="topbar-button-label">Installer</span>
          </a>
          <button
            type="button"
            onClick={onDownloadBundle}
            disabled={downloading}
            aria-label={downloading ? 'Building native source ZIP' : 'Download native source ZIP'}
            className="topbar-button topbar-button-primary"
          >
            <FileCode2 size={15} aria-hidden="true" />
            <span className="topbar-button-label">{downloading ? 'Building ZIP…' : 'Source ZIP'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
