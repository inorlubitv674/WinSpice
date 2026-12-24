export interface NativeFile {
  path: string;
  category: 'Core Python' | 'UI & Tray' | 'Tests' | 'Packaging' | 'MSIX & Installer';
  description: string;
  language: 'python' | 'json' | 'xml' | 'batch' | 'markdown' | 'ini' | 'powershell' | 'c';
  content: string;
}
