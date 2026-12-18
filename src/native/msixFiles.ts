import type { NativeFile } from './types';

export const MSIX_AND_INSTALLER_FILES: NativeFile[] = [
  {
    path: 'assets/generate_icons.py',
    category: 'MSIX & Installer',
    description:
      'Zero-dependency PyQt6 icon builder generating multi-size WinPulse.ico (16–256px) and MSIX Store/Tile PNG assets.',
    language: 'python',
    content: `from __future__ import annotations

import struct
from pathlib import Path

from PyQt6.QtCore import QBuffer, QIODevice, QPointF, Qt
from PyQt6.QtGui import QColor, QImage, QPainter, QPainterPath, QPen


def render_winpulse_image(size: int) -> QImage:
    img = QImage(size, size, QImage.Format.Format_RGBA8888)
    img.fill(Qt.GlobalColor.transparent)

    painter = QPainter(img)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)

    pad = size * 0.08
    radius = size * 0.22
    painter.setBrush(QColor("#14171E"))
    painter.setPen(QPen(QColor("#60CDFF"), max(1.0, size * 0.045)))
    painter.drawRoundedRect(pad, pad, size - 2 * pad, size - 2 * pad, radius, radius)

    # Pulse waveform mark
    path = QPainterPath()
    y_mid = size * 0.54
    path.moveTo(size * 0.20, y_mid)
    path.lineTo(size * 0.34, y_mid)
    path.lineTo(size * 0.43, size * 0.30)
    path.lineTo(size * 0.55, size * 0.72)
    path.lineTo(size * 0.65, y_mid)
    path.lineTo(size * 0.80, y_mid)

    pulse_pen = QPen(QColor("#60CDFF"), max(1.5, size * 0.075))
    pulse_pen.setCapStyle(Qt.PenCapStyle.RoundCap)
    pulse_pen.setJoinStyle(Qt.PenJoinStyle.RoundJoin)
    painter.setPen(pulse_pen)
    painter.setBrush(Qt.BrushStyle.NoBrush)
    painter.drawPath(path)
    painter.end()
    return img


def _image_to_png_bytes(img: QImage) -> bytes:
    buf = QBuffer()
    buf.open(QIODevice.OpenModeFlag.WriteOnly)
    img.save(buf, "PNG")
    return bytes(buf.data())


def write_ico(target_path: Path, sizes: tuple[int, ...] = (16, 24, 32, 48, 64, 128, 256)) -> None:
    png_blobs = [_image_to_png_bytes(render_winpulse_image(s)) for s in sizes]
    header = struct.pack("<HHH", 0, 1, len(sizes))
    offset = 6 + 16 * len(sizes)
    directory = bytearray()
    for size, blob in zip(sizes, png_blobs):
        dim = 0 if size >= 256 else size
        directory.extend(struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(blob), offset))
        offset += len(blob)

    target_path.parent.mkdir(parents=True, exist_ok=True)
    target_path.write_bytes(header + bytes(directory) + b"".join(png_blobs))


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    write_ico(root / "assets" / "WinPulse.ico")

    msix_assets = root / "packaging" / "Assets"
    msix_assets.mkdir(parents=True, exist_ok=True)
    for filename, size in (
        ("Square44x44Logo.png", 44),
        ("Square150x150Logo.png", 150),
        ("StoreLogo.png", 50),
    ):
        render_winpulse_image(size).save(str(msix_assets / filename), "PNG")
    print("Generated WinPulse.ico and MSIX Assets PNGs.")


if __name__ == "__main__":
    main()
`,
  },
  {
    path: 'packaging/AppxManifest.xml',
    category: 'MSIX & Installer',
    description:
      'Full MSIX package manifest with runFullTrust capability, Windows 10 1903+ target, StartupTask registration, and Fluent icon assets.',
    language: 'xml',
    content: `<?xml version="1.0" encoding="utf-8"?>
<Package
  xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  xmlns:desktop="http://schemas.microsoft.com/appx/manifest/desktop/windows10"
  IgnorableNamespaces="uap rescap desktop">

  <Identity
    Name="WinPulse.Desktop"
    Publisher="CN=WinPulse"
    Version="1.1.0.0"
    ProcessorArchitecture="x64" />

  <Properties>
    <DisplayName>WinPulse</DisplayName>
    <PublisherDisplayName>WinPulse</PublisherDisplayName>
    <Logo>Assets\\StoreLogo.png</Logo>
  </Properties>

  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.18362.0" MaxVersionTested="10.0.26100.0" />
  </Dependencies>

  <Resources>
    <Resource Language="en-us" />
  </Resources>

  <Applications>
    <Application Id="WinPulse" Executable="WinPulse\\WinPulse.exe" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements
        DisplayName="WinPulse"
        Description="Unified Windows system monitor, active app manager, and safe PC cleaner."
        BackgroundColor="#111318"
        Square150x150Logo="Assets\\Square150x150Logo.png"
        Square44x44Logo="Assets\\Square44x44Logo.png">
      </uap:VisualElements>
      <Extensions>
        <desktop:Extension Category="windows.startupTask" Executable="WinPulse\\WinPulse.exe" EntryPoint="Windows.FullTrustApplication">
          <desktop:StartupTask TaskId="WinPulseStartupTask" Enabled="false" DisplayName="WinPulse System Monitor" />
        </desktop:Extension>
      </Extensions>
    </Application>
  </Applications>

  <Capabilities>
    <rescap:Capability Name="runFullTrust" />
  </Capabilities>
</Package>
`,
  },
  {
    path: 'packaging/build_msix.ps1',
    category: 'MSIX & Installer',
    description:
      'PowerShell build pipeline: generates WinPulse.ico & PNG assets, builds PyInstaller onedir, stages MSIX layout, runs MakeAppx.exe, and optionally signs.',
    language: 'powershell',
    content: `param(
  [string]$CertThumbprint = ""
)

$ErrorActionPreference = "Stop"

Write-Host "[1/4] Generating WinPulse.ico and MSIX Assets..."
python assets\\generate_icons.py

Write-Host "[2/4] Building PyInstaller onedir distribution..."
pyinstaller --clean --noconfirm winpulse.spec

Write-Host "[3/4] Staging MSIX package directory..."
$StageDir = "dist\\msix_stage"
if (Test-Path $StageDir) { Remove-Item -Recurse -Force $StageDir }
New-Item -ItemType Directory -Path "$StageDir\\WinPulse" | Out-Null
Copy-Item -Recurse -Force "dist\\WinPulse\\*" "$StageDir\\WinPulse\\"
Copy-Item -Recurse -Force "packaging\\Assets" "$StageDir\\Assets"
Copy-Item -Force "packaging\\AppxManifest.xml" "$StageDir\\AppxManifest.xml"

Write-Host "[4/4] Packing WinPulse.msix..."
MakeAppx.exe pack /d $StageDir /p "dist\\WinPulse_1.1.0_x64.msix" /o

if ($CertThumbprint -ne "") {
  Write-Host "Signing MSIX with certificate thumbprint $CertThumbprint..."
  signtool.exe sign /fd SHA256 /sha1 $CertThumbprint "dist\\WinPulse_1.1.0_x64.msix"
}

Write-Host "MSIX package ready: dist\\WinPulse_1.1.0_x64.msix"
`,
  },
  {
    path: 'packaging/external_location/AppxManifest.xml',
    category: 'MSIX & Installer',
    description:
      'Packaged with External Location sparse manifest granting modern Windows 11 package identity to an Inno Setup / EXE install.',
    language: 'xml',
    content: `<?xml version="1.0" encoding="utf-8"?>
<Package
  xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:uap10="http://schemas.microsoft.com/appx/manifest/uap/windows10/10"
  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  IgnorableNamespaces="uap uap10 rescap">

  <Identity
    Name="WinPulse.Desktop.External"
    Publisher="CN=WinPulse"
    Version="1.1.0.0"
    ProcessorArchitecture="x64" />

  <Properties>
    <DisplayName>WinPulse</DisplayName>
    <PublisherDisplayName>WinPulse</PublisherDisplayName>
    <Logo>Assets\\StoreLogo.png</Logo>
    <uap10:AllowExternalContent>true</uap10:AllowExternalContent>
  </Properties>

  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.26100.0" />
  </Dependencies>

  <Resources>
    <Resource Language="en-us" />
  </Resources>

  <Applications>
    <Application
      Id="WinPulse"
      Executable="WinPulse.exe"
      uap10:TrustLevel="mediumIL"
      uap10:RuntimeBehavior="win32App">
      <uap:VisualElements
        DisplayName="WinPulse"
        Description="WinPulse desktop utility with sparse package identity."
        BackgroundColor="#111318"
        Square150x150Logo="Assets\\Square150x150Logo.png"
        Square44x44Logo="Assets\\Square44x44Logo.png" />
    </Application>
  </Applications>

  <Capabilities>
    <rescap:Capability Name="runFullTrust" />
  </Capabilities>
</Package>
`,
  },
  {
    path: 'packaging/register_external_location.ps1',
    category: 'MSIX & Installer',
    description:
      'Builds sparse MSIX identity package and registers it alongside an existing unpacked WinPulse.exe install via -ExternalLocation.',
    language: 'powershell',
    content: `param(
  [string]$InstallDir = "$env:LOCALAPPDATA\\Programs\\WinPulse"
)

$ErrorActionPreference = "Stop"
$OutMsix = "dist\\WinPulse.ExternalIdentity.msix"

$SparseStage = "dist\\sparse_stage"
if (Test-Path $SparseStage) { Remove-Item -Recurse -Force $SparseStage }
New-Item -ItemType Directory -Path $SparseStage | Out-Null
Copy-Item -Recurse -Force "packaging\\Assets" "$SparseStage\\Assets"
Copy-Item -Force "packaging\\external_location\\AppxManifest.xml" "$SparseStage\\AppxManifest.xml"

MakeAppx.exe pack /d $SparseStage /p $OutMsix /nv /o
Add-AppxPackage -Path $OutMsix -ExternalLocation $InstallDir
Write-Host "Registered sparse package identity against $InstallDir"
`,
  },
  {
    path: 'packaging/winpulse_setup.iss',
    category: 'MSIX & Installer',
    description:
      'Inno Setup script packaging the onedir PyInstaller output with custom WinPulse.ico, Start Menu shortcut, and optional boot launch.',
    language: 'ini',
    content: `[Setup]
AppName=WinPulse
AppVersion=1.1.0
DefaultDirName={localappdata}\\Programs\\WinPulse
DefaultGroupName=WinPulse
UninstallDisplayIcon={app}\\WinPulse.exe
SetupIconFile=..\\assets\\WinPulse.ico
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
OutputDir=..\\dist
OutputBaseFilename=WinPulse_Setup_1.1.0

[Files]
Source: "..\\dist\\WinPulse\\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\\WinPulse"; Filename: "{app}\\WinPulse.exe"; IconFilename: "{app}\\WinPulse.exe"
Name: "{autodesktop}\\WinPulse"; Filename: "{app}\\WinPulse.exe"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional icons:"
Name: "startup"; Description: "Launch WinPulse minimized at Windows startup"; GroupDescription: "Startup:"

[Registry]
Root: HKCU; Subkey: "Software\\Microsoft\\Windows\\CurrentVersion\\Run"; ValueType: string; ValueName: "WinPulse"; ValueData: """{app}\\WinPulse.exe"" --minimized"; Flags: uninsdeletevalue; Tasks: startup

[Run]
Filename: "{app}\\WinPulse.exe"; Description: "Launch WinPulse"; Flags: nowait postinstall skipifsilent
`,
  },
];
