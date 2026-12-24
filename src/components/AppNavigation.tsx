import { Activity, FileCode2, Power, ShieldCheck, Sparkles } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { NavTab } from '../types/winpulse';

interface AppNavigationProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
}

interface NavigationItem {
  id: NavTab;
  label: string;
  description: string;
  icon: LucideIcon;
}

const NAV_GROUPS: { label: string; items: NavigationItem[] }[] = [
  {
    label: 'Monitor',
    items: [
      { id: 'cockpit', label: 'Processes', description: 'Performance and active apps', icon: Activity },
      { id: 'safeguards', label: 'Process guards', description: 'Protection and whitelist', icon: ShieldCheck },
      { id: 'tray', label: 'Quick modes', description: 'Tray and context profiles', icon: Sparkles },
    ],
  },
  {
    label: 'Manage',
    items: [
      { id: 'startup', label: 'Startup & logs', description: 'Preferences and audit trail', icon: Power },
      { id: 'native', label: 'Native files', description: 'Windows source and packaging', icon: FileCode2 },
    ],
  },
];

export function AppNavigation({ activeTab, onSelectTab }: AppNavigationProps) {
  return (
    <aside className="app-sidebar" aria-label="WinPulse navigation">
      <div className="sidebar-caption">Workspace</div>
      <nav className="sidebar-nav">
        {NAV_GROUPS.map((group) => (
          <div className="sidebar-group" key={group.label}>
            <p className="sidebar-group-label">{group.label}</p>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.description}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onSelectTab(item.id)}
                  className={`sidebar-nav-item ${active ? 'is-active' : ''}`}
                >
                  <span className="sidebar-nav-icon"><Icon size={17} strokeWidth={1.8} aria-hidden="true" /></span>
                  <span className="sidebar-nav-copy">
                    <span className="sidebar-nav-label">{item.label}</span>
                    <span className="sidebar-nav-description">{item.description}</span>
                  </span>
                  {active && <span className="sidebar-active-indicator" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="sidebar-footer">
        <div className="sidebar-environment">
          <span className="status-dot" aria-hidden="true" />
          <span>Preview environment</span>
        </div>
        <p>Simulated telemetry and actions. No Windows state is changed.</p>
      </div>
    </aside>
  );
}
