import type { NativeFile } from './types';
import safetyTests from '../../native/tests/test_safety_filter.py?raw';
import cleanerTests from '../../native/tests/test_cleaner_worker.py?raw';
import requirements from '../../native/requirements.txt?raw';
import appManifest from '../../native/winpulse.manifest?raw';
import pyinstallerSpec from '../../native/winpulse.spec?raw';
import buildBat from '../../native/build.bat?raw';
import buildWindowsExe from '../../native/build_windows_exe.py?raw';
import nativeC from '../../native/win32/winpulse_native.c?raw';
import nativeLauncher from '../../native/win32/launch.py?raw';
import nativeReadme from '../../native/win32/README.md?raw';
import readme from '../../native/README.md?raw';

export const PACKAGING_AND_TEST_FILES: NativeFile[] = [
  {
    path: 'tests/test_safety_filter.py',
    category: 'Tests',
    description: 'Safety, discovery, settings, process-protection, and scan-model tests.',
    language: 'python',
    content: safetyTests,
  },
  {
    path: 'tests/test_cleaner_worker.py',
    category: 'Tests',
    description: 'Fail-closed path, deletion, permission, and elevated-target tests.',
    language: 'python',
    content: cleanerTests,
  },
  {
    path: 'requirements.txt',
    category: 'Packaging',
    description: 'Pinned runtime and test dependencies.',
    language: 'ini',
    content: requirements,
  },
  {
    path: 'winpulse.manifest',
    category: 'Packaging',
    description: 'Standard-user UAC and Per-Monitor V2 manifest.',
    language: 'xml',
    content: appManifest,
  },
  {
    path: 'winpulse.spec',
    category: 'Packaging',
    description: 'PyInstaller onedir build specification with optional font assets.',
    language: 'python',
    content: pyinstallerSpec,
  },
  {
    path: 'build.bat',
    category: 'Packaging',
    description: 'Windows test, executable, hash, and optional Inno Setup build script.',
    language: 'batch',
    content: buildBat,
  },
  {
    path: 'build_windows_exe.py',
    category: 'Packaging',
    description: 'Reproducible Zig cross-build for genuine x64 GUI PE launcher and setup files.',
    language: 'python',
    content: buildWindowsExe,
  },
  {
    path: 'win32/winpulse_native.c',
    category: 'Packaging',
    description: 'Native Win32 monitor/launcher and current-user setup implementation.',
    language: 'c',
    content: nativeC,
  },
  {
    path: 'win32/launch.py',
    category: 'Packaging',
    description: 'Installed Python entry point with a stable package search path.',
    language: 'python',
    content: nativeLauncher,
  },
  {
    path: 'win32/README.md',
    category: 'Packaging',
    description: 'Windows PE build, dependency, and verification notes.',
    language: 'markdown',
    content: nativeReadme,
  },
  {
    path: 'README.md',
    category: 'Packaging',
    description: 'Setup, installer, MSIX, and verification guide.',
    language: 'markdown',
    content: readme,
  },
];
