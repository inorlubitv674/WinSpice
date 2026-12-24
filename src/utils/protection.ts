import { IMMUTABLE_SYSTEM_SHIELDS } from '../data/initialState';
import type { DesktopApp } from '../types/winpulse';

export type ProtectionTier = 'system' | 'whitelisted' | 'closable';

const SYSTEM_EXES = new Set(
  IMMUTABLE_SYSTEM_SHIELDS.map((shield) => shield.exeName.toLowerCase()),
);

export function normalizeExeName(value: string): string {
  return value.trim().replace(/^.*[\\/]/, '').toLowerCase();
}

export function protectionTierForApp(app: DesktopApp, whitelist: string[]): ProtectionTier {
  const exe = normalizeExeName(app.exeName);
  const path = app.exePath.replace(/\\/g, '/').toLowerCase();
  if (
    app.pid === 0 ||
    app.pid === 4 ||
    app.isElevated === true ||
    app.identityVerified === false ||
    SYSTEM_EXES.has(exe) ||
    path.includes('/windows/system32/') ||
    path.includes('/windows/syswow64/') ||
    path.includes('%windir%/system32/') ||
    path.includes('%windir%/syswow64/') ||
    path.includes('%systemroot%/system32/') ||
    path.includes('%systemroot%/syswow64/')
  ) {
    return 'system';
  }
  if (whitelist.some((entry) => normalizeExeName(entry) === exe)) {
    return 'whitelisted';
  }
  return 'closable';
}

export function isClosableApp(app: DesktopApp, whitelist: string[]): boolean {
  return protectionTierForApp(app, whitelist) === 'closable';
}
