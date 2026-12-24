import type { NativeFile } from './types';
import stylesPy from '../../native/winpulse/styles.py?raw';
import trayPy from '../../native/winpulse/ui_tray.py?raw';
import dashboardPy from '../../native/winpulse/ui_dashboard.py?raw';
import mainPy from '../../native/winpulse/main.py?raw';

export const UI_PYTHON_FILES: NativeFile[] = [
  {
    path: 'winpulse/styles.py',
    category: 'UI & Tray',
    description: 'Windows 11 Fluent Dark QSS theme tokens and typography styles.',
    language: 'python',
    content: stylesPy,
  },
  {
    path: 'winpulse/ui_tray.py',
    category: 'UI & Tray',
    description: 'System tray icon, flyout, and context-mode controls.',
    language: 'python',
    content: trayPy,
  },
  {
    path: 'winpulse/ui_dashboard.py',
    category: 'UI & Tray',
    description: 'Dashboard with background workers and non-blocking system actions.',
    language: 'python',
    content: dashboardPy,
  },
  {
    path: 'winpulse/main.py',
    category: 'UI & Tray',
    description: 'Application entry point and validated elevated-clean CLI.',
    language: 'python',
    content: mainPy,
  },
];
