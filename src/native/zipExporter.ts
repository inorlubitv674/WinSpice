import JSZip from 'jszip';
import { CORE_PYTHON_FILES } from './coreModules';
import { MSIX_AND_INSTALLER_FILES } from './msixFiles';
import { PACKAGING_AND_TEST_FILES } from './packagingFiles';
import { UI_PYTHON_FILES } from './uiModules';
import type { NativeFile } from './types';

export const ALL_NATIVE_FILES: NativeFile[] = [
  ...UI_PYTHON_FILES,
  ...CORE_PYTHON_FILES,
  ...MSIX_AND_INSTALLER_FILES,
  ...PACKAGING_AND_TEST_FILES,
];

export async function downloadNativeBundleZip(): Promise<void> {
  const zip = new JSZip();
  const root = zip.folder('WinPulse-Windows-PyQt6');
  if (!root) {
    throw new Error('Failed to initialize ZIP archive');
  }

  for (const file of ALL_NATIVE_FILES) {
    root.file(file.path, file.content);
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'WinPulse-Windows-PyQt6.zip';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
