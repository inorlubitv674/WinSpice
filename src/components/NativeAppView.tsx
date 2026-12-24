import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderCheck } from 'lucide-react';
import type { NativeFile } from '../native/types';
import { ALL_NATIVE_FILES } from '../native/zipExporter';
import { APP_VERSION } from '../data/constants';

interface NativeAppViewProps {
  onDownloadBundle: () => void;
  downloading: boolean;
}

type CategoryFilter = 'All' | NativeFile['category'];

export function NativeAppView({ onDownloadBundle, downloading }: NativeAppViewProps) {
  const [category, setCategory] = useState<CategoryFilter>('All');
  const [selectedPath, setSelectedPath] = useState(ALL_NATIVE_FILES[0].path);
  const [copied, setCopied] = useState(false);

  const visibleFiles = useMemo(() => {
    if (category === 'All') return ALL_NATIVE_FILES;
    return ALL_NATIVE_FILES.filter((f) => f.category === category);
  }, [category]);

  const selectedFile =
    visibleFiles.find((f) => f.path === selectedPath) ?? visibleFiles[0] ?? ALL_NATIVE_FILES[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  return (
    <div className="space-y-6">
      {/* Architecture & MSIX / Packaging Overview */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-white/[0.08] bg-[#1A1D24] p-5">
        <div>
          <h1 className="text-base font-semibold text-white">
            Native Windows Application (Python + PyQt6 + MSIX)
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Win 10 (1903+) &amp; Win 11 · v{APP_VERSION} · MSIX + Inno Setup + PyInstaller sources.
            The standalone launcher is a native monitor; the full PyQt6 suite needs the installed Python dependencies. Browser preview actions remain simulated.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href="/WinPulse.exe"
            download
            className="inline-flex items-center gap-2 rounded-md border border-white/[0.14] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.06]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Native Launcher (.exe)
          </a>
          <a
            href="/WinPulse-Setup.exe"
            download
            className="inline-flex items-center gap-2 rounded-md border border-[#60CDFF]/40 px-4 py-2 text-xs font-semibold text-[#60CDFF] hover:bg-[#60CDFF]/10"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download Windows Installer (.exe)
          </a>
          <button
            type="button"
            onClick={onDownloadBundle}
            disabled={downloading}
            className="inline-flex items-center gap-2 rounded-md bg-[#60CDFF] px-4 py-2 text-xs font-semibold text-[#0B1117] hover:bg-[#7DD8FF] disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {downloading ? 'Preparing ZIP...' : 'Download Native Source (.zip)'}
          </button>
        </div>
      </section>

      {/* Code Inspector */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <aside className="rounded-lg border border-white/[0.08] bg-[#1A1D24] p-4 lg:col-span-4">
          <div className="flex items-center gap-2 border-b border-white/[0.06] pb-3 text-xs font-semibold text-slate-200">
            <FolderCheck className="h-4 w-4 text-[#60CDFF]" aria-hidden="true" />
            <span>Package Modules ({visibleFiles.length} shown)</span>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {(
              ['All', 'UI & Tray', 'Core Python', 'MSIX & Installer', 'Tests', 'Packaging'] as CategoryFilter[]
            ).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                  category === cat
                    ? 'bg-[#60CDFF] text-[#0B1117]'
                    : 'bg-[#111318] text-slate-400 hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="mt-3 max-h-[480px] space-y-1 overflow-y-auto pr-1">
            {visibleFiles.map((file) => {
              const active = file.path === selectedFile.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`flex w-full items-start justify-between gap-2 rounded-md px-3 py-2 text-left transition-colors ${
                    active
                      ? 'bg-[#60CDFF]/12 text-[#60CDFF]'
                      : 'text-slate-300 hover:bg-white/[0.03] hover:text-white'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-medium">{file.path}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">{file.category}</p>
                  </div>
                  <FileCode2 className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </aside>

        <div className="flex flex-col rounded-lg border border-white/[0.08] bg-[#1A1D24] lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3.5">
            <div className="min-w-0">
              <p className="font-mono text-xs font-semibold text-white">{selectedFile.path}</p>
              <p className="mt-0.5 text-xs text-slate-400">{selectedFile.description}</p>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#222630] px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white shrink-0"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy File
                </>
              )}
            </button>
          </div>

          <pre className="max-h-[500px] overflow-auto bg-[#0E1015] p-4 font-mono text-xs leading-relaxed text-slate-200">
            <code>{selectedFile.content}</code>
          </pre>
        </div>
      </section>
    </div>
  );
}
