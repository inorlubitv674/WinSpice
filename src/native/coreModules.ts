import type { NativeFile } from './types';
import initPy from '../../native/winpulse/__init__.py?raw';
import safetyFilterPy from '../../native/winpulse/safety_filter.py?raw';
import settingsStorePy from '../../native/winpulse/settings_store.py?raw';
import osHooksPy from '../../native/winpulse/os_hooks.py?raw';
import cleanerWorkerPy from '../../native/winpulse/cleaner_worker.py?raw';

// Native sources are real files so they can be edited, tested, and reviewed
// without maintaining a second copy inside TypeScript template literals.
export const CORE_PYTHON_FILES: NativeFile[] = [
  {
    path: 'winpulse/__init__.py',
    category: 'Core Python',
    description: 'Package metadata and minimum Windows version constants.',
    language: 'python',
    content: initPy,
  },
  {
    path: 'winpulse/safety_filter.py',
    category: 'Core Python',
    description: 'Process identity, protection policy, safe path discovery, and scan models.',
    language: 'python',
    content: safetyFilterPy,
  },
  {
    path: 'winpulse/settings_store.py',
    category: 'Core Python',
    description: 'Validated settings persistence and rotating audit logging.',
    language: 'python',
    content: settingsStorePy,
  },
  {
    path: 'winpulse/os_hooks.py',
    category: 'Core Python',
    description: 'Windows process, window, startup, elevation, and quick-action adapters.',
    language: 'python',
    content: osHooksPy,
  },
  {
    path: 'winpulse/cleaner_worker.py',
    category: 'Core Python',
    description: 'Fail-closed scanning and deletion with structured outcomes.',
    language: 'python',
    content: cleanerWorkerPy,
  },
];
