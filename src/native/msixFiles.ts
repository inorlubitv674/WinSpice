import type { NativeFile } from './types';
import iconsPy from '../../native/assets/generate_icons.py?raw';
import appxManifest from '../../native/packaging/AppxManifest.xml?raw';
import buildMsix from '../../native/packaging/build_msix.ps1?raw';
import externalManifest from '../../native/packaging/external_location/AppxManifest.xml?raw';
import registerExternal from '../../native/packaging/register_external_location.ps1?raw';
import setupScript from '../../native/packaging/winpulse_setup.iss?raw';

export const MSIX_AND_INSTALLER_FILES: NativeFile[] = [
  {
    path: 'assets/generate_icons.py',
    category: 'MSIX & Installer',
    description: 'Zero-dependency icon and MSIX asset generator.',
    language: 'python',
    content: iconsPy,
  },
  {
    path: 'packaging/AppxManifest.xml',
    category: 'MSIX & Installer',
    description: 'Full MSIX package manifest with StartupTask registration.',
    language: 'xml',
    content: appxManifest,
  },
  {
    path: 'packaging/build_msix.ps1',
    category: 'MSIX & Installer',
    description: 'PowerShell MSIX build pipeline.',
    language: 'powershell',
    content: buildMsix,
  },
  {
    path: 'packaging/external_location/AppxManifest.xml',
    category: 'MSIX & Installer',
    description: 'Sparse MSIX identity manifest for External Location.',
    language: 'xml',
    content: externalManifest,
  },
  {
    path: 'packaging/register_external_location.ps1',
    category: 'MSIX & Installer',
    description: 'Registers sparse package identity against an existing installation.',
    language: 'powershell',
    content: registerExternal,
  },
  {
    path: 'packaging/winpulse_setup.iss',
    category: 'MSIX & Installer',
    description: 'Inno Setup installer definition for the Windows executable.',
    language: 'ini',
    content: setupScript,
  },
];
