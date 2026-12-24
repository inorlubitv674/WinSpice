@echo off
setlocal
pushd "%~dp0"
echo [1/5] Generating WinPulse.ico and MSIX PNG assets...
python assets\generate_icons.py
if errorlevel 1 goto :error

echo [2/5] Running WinPulse pytest safety suite...
python -m pytest -v tests
if errorlevel 1 goto :error

echo [3/5] Building WinPulse onedir executable (upx=False)...
pyinstaller --clean --noconfirm winpulse.spec
if errorlevel 1 goto :error

echo [4/5] Generating SHA-256 verification hash...
certutil -hashfile dist\WinPulse\WinPulse.exe SHA256
if errorlevel 1 goto :error

echo [5/5] Building Inno Setup installer when ISCC.exe is available...
where ISCC.exe >nul 2>nul
if not errorlevel 1 (
  ISCC.exe packaging\winpulse_setup.iss
  if errorlevel 1 goto :error
) else (
  echo ISCC.exe not found; skipped installer. Use build_windows_exe.py for the native setup executable.
)
echo Build complete: dist\WinPulse\WinPulse.exe
popd
endlocal
exit /b 0

:error
echo Build failed.
popd
endlocal
exit /b 1
