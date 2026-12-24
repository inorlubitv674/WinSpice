[Setup]
AppName=WinPulse
AppVersion=1.2.0
DefaultDirName={localappdata}\Programs\WinPulse
DefaultGroupName=WinPulse
UninstallDisplayIcon={app}\WinPulse.exe
SetupIconFile=..\assets\WinPulse.ico
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=WinPulse_Setup_1.2.0

[Files]
Source: "..\dist\WinPulse\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\WinPulse"; Filename: "{app}\WinPulse.exe"; IconFilename: "{app}\WinPulse.exe"
Name: "{autodesktop}\WinPulse"; Filename: "{app}\WinPulse.exe"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional icons:"
Name: "startup"; Description: "Launch WinPulse minimized at Windows startup"; GroupDescription: "Startup:"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "WinPulse"; ValueData: """{app}\WinPulse.exe"" --minimized"; Flags: uninsdeletevalue; Tasks: startup

[Run]
Filename: "{app}\WinPulse.exe"; Description: "Launch WinPulse"; Flags: nowait postinstall skipifsilent
