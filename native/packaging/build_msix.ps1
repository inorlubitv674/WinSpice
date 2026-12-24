param(
  [string]$CertThumbprint = ""
)

$ErrorActionPreference = "Stop"
$NativeRoot = Split-Path -Parent $PSScriptRoot
Push-Location $NativeRoot
try {
  $version = (python -c "from winpulse import __version__; print(__version__)").Trim()
  if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($version)) {
    throw "Could not read winpulse.__version__"
  }
  $packageVersion = "$version.0"

  Write-Host "[1/4] Generating WinPulse.ico and MSIX assets (version $packageVersion)..."
  python assets\generate_icons.py
  if ($LASTEXITCODE -ne 0) { throw "Icon generation failed" }

  Write-Host "[2/4] Building PyInstaller onedir distribution..."
  pyinstaller --clean --noconfirm winpulse.spec
  if ($LASTEXITCODE -ne 0) { throw "PyInstaller build failed" }

  Write-Host "[3/4] Staging MSIX package directory..."
  $StageDir = Join-Path $NativeRoot "dist\msix_stage"
  if (Test-Path $StageDir) { Remove-Item -Recurse -Force $StageDir }
  New-Item -ItemType Directory -Path "$StageDir\WinPulse" | Out-Null
  Copy-Item -Recurse -Force "dist\WinPulse\*" "$StageDir\WinPulse\"
  Copy-Item -Recurse -Force "packaging\Assets" $StageDir
  Copy-Item -Force "packaging\AppxManifest.xml" $StageDir

  Write-Host "[4/4] Packing WinPulse.msix..."
  if (-not (Get-Command MakeAppx.exe -ErrorAction SilentlyContinue)) {
    throw "MakeAppx.exe is required; install the Windows 10/11 SDK"
  }
  $packagePath = Join-Path $NativeRoot "dist\WinPulse_${version}_x64.msix"
  MakeAppx.exe pack /d $StageDir /p $packagePath /o
  if ($LASTEXITCODE -ne 0) { throw "MakeAppx packing failed" }

  if ($CertThumbprint -ne "") {
    signtool.exe sign /fd SHA256 /sha1 $CertThumbprint $packagePath
    if ($LASTEXITCODE -ne 0) { throw "MSIX signing failed" }
  } else {
    Write-Warning "The MSIX is unsigned. Sign it with a trusted certificate before installation."
  }
  Write-Host "MSIX package ready: $packagePath"
} finally {
  Pop-Location
}
