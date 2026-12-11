import { useSyncExternalStore } from 'react';
import { DEFAULT_DEVEX_18_PLUS_RATE, DEFAULT_DEVEX_RATE } from '@/domain/roblox';
import { setOwnerTimeZone } from '@/lib/dates';
import { store, useRecord } from './store';
import type { DepartmentId, Settings } from './types';

export const ALL_DEPARTMENTS: DepartmentId[] = [
  'finance',
  'wealth',
  'business',
  'roblox',
  'projects',
  'tasks',
  'calendar',
  'notes',
  'goals',
  'habits',
  'time',
  'investments',
  'career',
  'learning',
  'ai',
  'life',
  'trackers',
  'insights',
];

export const DEFAULT_SETTINGS: Settings = {
  displayName: 'Zona',
  currency: 'USD',
  timeZone: 'America/Los_Angeles',
  appearance: 'dark',
  enabledDepartments: ALL_DEPARTMENTS,
  sensitiveOnDashboard: true,
  onboarded: false,
  weekStartsMonday: true,
  devexRate: DEFAULT_DEVEX_RATE,
  devex18PlusRate: DEFAULT_DEVEX_18_PLUS_RATE,
  robuxValueRate: DEFAULT_DEVEX_RATE,
  emergencyFundMonths: 6,
  netWorthMilestones: [100000, 500000, 1000000, 2500000, 5000000, 10000000, 25000000, 50000000, 100000000].map((d) => d * 100),
  notifications: {
    bills: true,
    renewals: true,
    deadlines: true,
    events: true,
    budgets: true,
    milestones: true,
    roblox: true,
    business: true,
    goals: true,
    integrations: true,
    backups: true,
    leadDays: 3,
  },
  lastBackupAt: null,
};

export const SETTINGS_ID = 'settings';

export function useSettings(): Settings {
  const rec = useRecord<Settings>('settings', SETTINGS_ID);
  return mergeSettings(rec);
}

export function getSettings(): Settings {
  return mergeSettings(store.get<Settings>('settings', SETTINGS_ID));
}

function mergeSettings(rec: Partial<Settings> | undefined): Settings {
  const s = { ...DEFAULT_SETTINGS, ...(rec ?? {}), notifications: { ...DEFAULT_SETTINGS.notifications, ...(rec?.notifications ?? {}) } };
  setOwnerTimeZone(s.timeZone);
  return s;
}

export function updateSettings(patch: Partial<Settings>) {
  const cur = store.get<Settings>('settings', SETTINGS_ID);
  if (cur) {
    const { id: _id, _updatedAt, ...rest } = cur as Settings & { id: string; _updatedAt?: number };
    store.put('settings', SETTINGS_ID, { ...rest, ...patch });
  } else store.put('settings', SETTINGS_ID, { ...DEFAULT_SETTINGS, ...patch });
}

// ── Device-local preferences (not synced) ───────────────────────────────────
export interface DevicePrefs {
  mode: 'real' | 'demo' | null;
  privacy: boolean;
  density: 'comfortable' | 'compact';
  sidebarCollapsed: boolean;
  offlineCache: boolean;
  reducedMotion: 'system' | 'reduce';
  appearanceOverride: 'dark' | 'light' | 'system' | null;
  lastAuthenticated: boolean;
}

const PREFS_KEY = 'zona.prefs.v1';
const defaultPrefs: DevicePrefs = {
  mode: null,
  privacy: false,
  density: 'comfortable',
  sidebarCollapsed: false,
  offlineCache: true,
  reducedMotion: 'system',
  appearanceOverride: null,
  lastAuthenticated: false,
};

let prefs: DevicePrefs = loadPrefs();
const prefListeners = new Set<() => void>();

function loadPrefs(): DevicePrefs {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(PREFS_KEY) : null;
    return raw ? { ...defaultPrefs, ...(JSON.parse(raw) as Partial<DevicePrefs>) } : defaultPrefs;
  } catch {
    return defaultPrefs;
  }
}

export function getPrefs(): DevicePrefs {
  return prefs;
}

export function setPrefs(patch: Partial<DevicePrefs>) {
  prefs = { ...prefs, ...patch };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* storage unavailable (private mode) */
  }
  prefListeners.forEach((fn) => fn());
}

export function usePrefs(): DevicePrefs {
  return useSyncExternalStore(
    (fn) => {
      prefListeners.add(fn);
      return () => prefListeners.delete(fn);
    },
    () => prefs,
  );
}
