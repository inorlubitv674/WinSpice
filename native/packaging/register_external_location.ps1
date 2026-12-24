param(
  [string]$InstallDir = "$env:LOCALAPPDATA\Programs\WinPulse"
)

$ErrorActionPreference = "Stop"
$OutMsix = "dist\WinPulse.ExternalIdentity.msix"

$SparseStage = "dist\sparse_stage"
if (Test-Path $SparseStage) { Remove-Item -Recurse -Force $SparseStage }
New-Item -ItemType Directory -Path $SparseStage | Out-Null
Copy-Item -Recurse -Force "packaging\Assets" "$SparseStage\Assets"
Copy-Item -Force "packaging\external_location\AppxManifest.xml" "$SparseStage\AppxManifest.xml"

MakeAppx.exe pack /d $SparseStage /p $OutMsix /nv /o
Add-AppxPackage -Path $OutMsix -ExternalLocation $InstallDir
Write-Host "Registered sparse package identity against $InstallDir"
