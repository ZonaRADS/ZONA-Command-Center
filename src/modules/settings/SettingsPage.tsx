import { useEffect, useMemo, useState } from 'react';
import { Bell, Cloud, Database, Info, KeyRound, LayoutGrid, Link2, LogOut, Palette, Plug, RefreshCw, ShieldCheck, SlidersHorizontal, Smartphone, Trash2 } from 'lucide-react';
import { startRegistration, type PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import { formatDateTime, relativeTime } from '@/lib/dates';
import { formatMoney, parseMoney } from '@/lib/money';
import { api, ApiError } from '@/data/api';
import { store } from '@/data/store';
import { sync, useSyncStatus } from '@/data/sync';
import { useIntegrations } from '@/data/remote';
import { ALL_DEPARTMENTS, setPrefs, updateSettings, usePrefs, useSettings } from '@/data/settings';
import type { DepartmentId, Settings } from '@/data/types';
import type { IntegrationStatus } from '@shared/protocol';
import { NAV } from '@/app/nav';
import { applyOfflineCachePref, signOut, useBoot } from '@/app/session';
import { Badge, Button, Notice, PageHeader, Panel, Segmented, Stat, Switch } from '@/components/ui/primitives';
import { confirm, toast } from '@/components/ui/overlay';
import { Field, Input, NumberInput, Select } from '@/components/ui/form';
import { useTab } from '@/modules/common';
import { DataSection } from './DataSection';

const SECTIONS = ['general', 'appearance', 'departments', 'notifications', 'security', 'sync', 'integrations', 'data', 'about'] as const;
type Section = (typeof SECTIONS)[number];
const META: Record<Section, { label: string; icon: typeof Info }> = {
  general: { label: 'General', icon: SlidersHorizontal },
  appearance: { label: 'Appearance', icon: Palette },
  departments: { label: 'Departments', icon: LayoutGrid },
  notifications: { label: 'Notifications', icon: Bell },
  security: { label: 'Security & devices', icon: ShieldCheck },
  sync: { label: 'Sync & storage', icon: Cloud },
  integrations: { label: 'Integrations', icon: Plug },
  data: { label: 'Data & backups', icon: Database },
  about: { label: 'About', icon: Info },
};

export default function SettingsPage() {
  const [section, setSection] = useTab(SECTIONS, 'general', 'section');
  return (
    <>
      <PageHeader eyebrow="System" title="Settings" />
      <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
        <nav className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:px-0" aria-label="Settings sections">
          {SECTIONS.map((s) => {
            const Icon = META[s].icon;
            return (
              <button
                key={s}
                type="button"
                onClick={() => setSection(s)}
                aria-current={section === s ? 'page' : undefined}
                className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${section === s ? 'bg-raised text-fg ring-1 ring-line' : 'text-muted hover:bg-hover hover:text-fg'}`}
              >
                <Icon size={15} aria-hidden />
                {META[s].label}
              </button>
            );
          })}
        </nav>
        <div key={section} className="min-w-0 animate-fade-in">
          {section === 'general' && <General />}
          {section === 'appearance' && <Appearance />}
          {section === 'departments' && <Departments />}
          {section === 'notifications' && <Notifications />}
          {section === 'security' && <Security />}
          {section === 'sync' && <SyncSection />}
          {section === 'integrations' && <Integrations />}
          {section === 'data' && <DataSection />}
          {section === 'about' && <About />}
        </div>
      </div>
    </>
  );
}

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'MXN', 'BRL', 'INR', 'PHP'];

function General() {
  const s = useSettings();
  const zones = useMemo(() => {
    try {
      return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [s.timeZone];
    } catch {
      return [s.timeZone];
    }
  }, [s.timeZone]);
  const [milestones, setMilestones] = useState(s.netWorthMilestones.map((m) => m / 100).join(', '));
  const saveMilestones = () => {
    const list = milestones
      .split(/[,\s]+/)
      .map((x) => parseMoney(x))
      .filter((x): x is number => x !== null && x > 0);
    updateSettings({ netWorthMilestones: [...new Set(list)].sort((a, b) => a - b) });
    toast('Milestones saved', { tone: 'success' });
  };
  return (
    <div className="flex flex-col gap-4">
      <Panel title="Profile & region">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Display name">
            <Input defaultValue={s.displayName} maxLength={40} onBlur={(e) => e.target.value.trim() && updateSettings({ displayName: e.target.value.trim() })} />
          </Field>
          <Field label="Currency" hint="Formatting only; amounts are not converted.">
            <Select value={s.currency} onChange={(e) => updateSettings({ currency: e.target.value })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
          </Field>
          <Field label="Time zone" hint="Used for “today”, daily peaks and reminders.">
            <Select value={s.timeZone} onChange={(e) => updateSettings({ timeZone: e.target.value })} options={zones.map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))} />
          </Field>
          <Field label="Week starts on">
            <Segmented value={s.weekStartsMonday ? 'mon' : 'sun'} onChange={(v) => updateSettings({ weekStartsMonday: v === 'mon' })} options={[{ value: 'mon', label: 'Monday' }, { value: 'sun', label: 'Sunday' }]} />
          </Field>
        </div>
      </Panel>
      <Panel title="Money">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Net worth milestones" hint="Comma-separated dollar amounts, e.g. 10000, 50000, 100000">
            <Input value={milestones} onChange={(e) => setMilestones(e.target.value)} onBlur={saveMilestones} />
          </Field>
          <Field label="Emergency fund target (months of spending)">
            <NumberInput value={s.emergencyFundMonths} onChange={(v) => v !== null && v >= 0 && v <= 36 && updateSettings({ emergencyFundMonths: v })} min={0} max={36} />
          </Field>
        </div>
      </Panel>
      <Panel title="Roblox DevEx rates" subtitle="USD per earned Robux — used for estimates only">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Standard rate">
            <NumberInput value={s.devexRate} step={0.0001} min={0} onChange={(v) => v !== null && v > 0 && v < 1 && updateSettings({ devexRate: v, robuxValueRate: v })} />
          </Field>
          <Field label="18+ experiences rate">
            <NumberInput value={s.devex18PlusRate} step={0.0001} min={0} onChange={(v) => v !== null && v > 0 && v < 1 && updateSettings({ devex18PlusRate: v })} />
          </Field>
        </div>
        <p className="mt-3 text-xs text-faint">Defaults reflect Roblox’s published rates as last checked (standard $0.0038, 18+ $0.0054). Example: 30,000 Robux × $0.0038 = {formatMoney(30000 * s.devexRate * 100)}.</p>
      </Panel>
    </div>
  );
}

function Appearance() {
  const s = useSettings();
  const p = usePrefs();
  return (
    <div className="flex flex-col gap-4">
      <Panel title="Theme">
        <div className="flex flex-col gap-4">
          <Field label="Theme (synced to all devices)">
            <Segmented value={s.appearance} onChange={(v) => updateSettings({ appearance: v })} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System' }]} />
          </Field>
          <Field label="This device only">
            <Segmented value={p.appearanceOverride ?? 'sync'} onChange={(v) => setPrefs({ appearanceOverride: v === 'sync' ? null : (v as 'dark' | 'light' | 'system') })} options={[{ value: 'sync', label: 'Use synced' }, { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System' }]} />
          </Field>
        </div>
      </Panel>
      <Panel title="Layout & motion (this device)">
        <div className="flex flex-col gap-4">
          <Field label="Density">
            <Segmented value={p.density} onChange={(v) => setPrefs({ density: v })} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} />
          </Field>
          <Switch checked={p.reducedMotion === 'reduce'} onChange={(v) => setPrefs({ reducedMotion: v ? 'reduce' : 'system' })} label="Reduce motion" description="Turns off animations even if your system setting allows them." />
          <Switch checked={p.privacy} onChange={(v) => setPrefs({ privacy: v })} label="Privacy mode" description="Blurs money values on screen. Shortcut: press “.” anywhere." />
          <Switch checked={s.sensitiveOnDashboard} onChange={(v) => updateSettings({ sensitiveOnDashboard: v })} label="Show financial widgets on the dashboard" description="Turn off to keep the dashboard free of balances and income." />
        </div>
      </Panel>
    </div>
  );
}

function Departments() {
  const s = useSettings();
  const toggle = (d: DepartmentId) => updateSettings({ enabledDepartments: s.enabledDepartments.includes(d) ? s.enabledDepartments.filter((x) => x !== d) : [...s.enabledDepartments, d] });
  return (
    <Panel title="Departments" subtitle="Hide areas you don’t use. Data is kept; hidden departments just leave the navigation.">
      <div className="grid gap-2 sm:grid-cols-2">
        {ALL_DEPARTMENTS.map((d) => {
          const nav = NAV.find((n) => n.id === d);
          if (!nav) return null;
          const Icon = nav.icon;
          const on = s.enabledDepartments.includes(d);
          return (
            <button key={d} type="button" onClick={() => toggle(d)} aria-pressed={on} className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${on ? 'border-accent/40 bg-accent-soft' : 'border-line bg-base hover:bg-hover'}`}>
              <Icon size={16} className={on ? 'text-accent' : 'text-faint'} />
              <span className="flex-1 text-[13px] font-medium">{nav.label}</span>
              <Badge tone={on ? 'accent' : 'neutral'}>{on ? 'Shown' : 'Hidden'}</Badge>
            </button>
          );
        })}
      </div>
    </Panel>
  );
}

const NOTIF_LABELS: Record<Exclude<keyof Settings['notifications'], 'leadDays'>, string> = {
  bills: 'Upcoming bills',
  renewals: 'Subscription & AI tool renewals',
  deadlines: 'Project, task and milestone deadlines',
  events: 'Calendar events',
  budgets: 'Budget warnings',
  milestones: 'Net worth & goal milestones',
  roblox: 'Roblox records and unusual drops',
  business: 'Business targets and overdue invoices',
  goals: 'Goals falling behind',
  integrations: 'Integration failures & stale data',
  backups: 'Backup reminders',
};

function Notifications() {
  const s = useSettings();
  const [perm, setPerm] = useState<string>(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
  const standalone = typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
  return (
    <div className="flex flex-col gap-4">
      <Panel title="In-app notification center" subtitle="Generated on your devices from your own data">
        <div className="flex flex-col gap-3">
          {(Object.keys(NOTIF_LABELS) as (keyof typeof NOTIF_LABELS)[]).map((k) => (
            <Switch key={k} checked={s.notifications[k]} onChange={(v) => updateSettings({ notifications: { ...s.notifications, [k]: v } })} label={NOTIF_LABELS[k]} />
          ))}
          <Field label="Remind me this many days ahead" className="max-w-[240px]">
            <NumberInput value={s.notifications.leadDays} min={0} max={30} onChange={(v) => v !== null && v >= 0 && v <= 30 && updateSettings({ notifications: { ...s.notifications, leadDays: v } })} />
          </Field>
        </div>
      </Panel>
      <Panel title="System notifications">
        <div className="flex flex-col gap-3 text-[13px] text-muted">
          <p>
            Browser permission: <Badge tone={perm === 'granted' ? 'pos' : perm === 'denied' ? 'neg' : 'neutral'}>{perm}</Badge>
          </p>
          <p>ZONA shows alerts in its notification center while the app is open. Background push notifications (when the app is closed) are not implemented in this version, so nothing is sent to your lock screen.</p>
          <p>On iPhone, web notifications only work for apps added to the Home Screen{standalone ? ' (you are using the installed app)' : ''}, and require iOS 16.4 or later.</p>
          {perm === 'default' ? (
            <div>
              <Button icon={Bell} onClick={async () => setPerm(await Notification.requestPermission())}>
                Allow notifications
              </Button>
            </div>
          ) : null}
        </div>
      </Panel>
    </div>
  );
}

interface Passkey {
  id: string;
  device_name: string | null;
  created_at: number;
  last_used_at: number | null;
}

function Security() {
  const boot = useBoot();
  const cloud = boot.phase === 'ready' && boot.mode === 'real' && boot.backend === 'cloud';
  const [keys, setKeys] = useState<Passkey[] | null>(null);
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null);
  const [busy, setBusy] = useState('');
  const load = () => api.get<{ passkeys: Passkey[] }>('/api/auth/passkeys').then((r) => setKeys(r.passkeys)).catch(() => setKeys([]));
  useEffect(() => {
    if (cloud) void load();
  }, [cloud]);

  if (!cloud) {
    return (
      <Notice tone="info" icon={ShieldCheck}>
        {boot.phase === 'ready' && boot.mode === 'demo'
          ? 'Demo mode has no account. Security settings apply to your real command center once the backend is deployed.'
          : 'This device is not connected to your ZONA backend, so passkeys and sessions can’t be managed here. Deploy the backend (see INSTALLATION.md) to enable sign-in, sync and device management.'}
      </Notice>
    );
  }

  const addPasskey = async () => {
    setBusy('add');
    try {
      const { challengeId, options } = await api.post<{ challengeId: string; options: PublicKeyCredentialCreationOptionsJSON }>('/api/auth/register/options', {});
      const response = await startRegistration({ optionsJSON: options });
      await api.post('/api/auth/register/verify', { challengeId, response, deviceName: navigator.platform || 'This device' });
      toast('Passkey added', { tone: 'success' });
      void load();
    } catch (e) {
      toast('Passkey not added', { tone: 'error', body: e instanceof ApiError ? e.message || e.code : e instanceof Error ? e.message : undefined });
    }
    setBusy('');
  };
  const linkCode = async () => {
    setBusy('link');
    try {
      setCode(await api.post<{ code: string; expiresAt: number }>('/api/auth/link-code'));
    } catch {
      toast('Could not create a code', { tone: 'error' });
    }
    setBusy('');
  };

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Passkeys" icon={KeyRound} subtitle="Only devices with a registered passkey can sign in. There are no passwords.">
        <ul className="divide-y divide-line">
          {(keys ?? []).map((k) => (
            <li key={k.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="truncate text-[13.5px] font-medium">{k.device_name || 'Passkey'}</div>
                <div className="text-xs text-faint">
                  Added {formatDateTime(k.created_at)} · last used {k.last_used_at ? relativeTime(k.last_used_at) : 'never'}
                </div>
              </div>
              <Button
                size="sm"
                variant="ghost"
                icon={Trash2}
                disabled={(keys?.length ?? 0) <= 1}
                onClick={async () => {
                  if (await confirm({ title: 'Remove this passkey?', body: 'That device will no longer be able to sign in.', confirmLabel: 'Remove', danger: true })) {
                    try {
                      await api.post('/api/auth/passkeys/delete', { id: k.id });
                      void load();
                    } catch (e) {
                      toast('Could not remove', { tone: 'error', body: e instanceof ApiError ? e.message : undefined });
                    }
                  }
                }}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button icon={KeyRound} loading={busy === 'add'} onClick={addPasskey}>
            Add a passkey on this device
          </Button>
        </div>
      </Panel>
      <Panel title="Link another device" icon={Smartphone}>
        <p className="text-[13px] text-muted">Generate a one-time code (valid 10 minutes). On the new device, open ZONA, choose “Add this device”, enter the code, and create a passkey there.</p>
        {code ? (
          <div className="mt-3 rounded-lg border border-accent/40 bg-accent-soft p-4 text-center">
            <div className="num text-[28px] font-semibold tracking-[0.15em] text-fg">{code.code}</div>
            <div className="mt-1 text-xs text-muted">Expires {formatDateTime(code.expiresAt)} · single use</div>
          </div>
        ) : null}
        <div className="mt-3">
          <Button icon={Link2} loading={busy === 'link'} onClick={linkCode}>
            {code ? 'Generate a new code' : 'Generate link code'}
          </Button>
        </div>
      </Panel>
      <Panel title="Sessions" icon={LogOut}>
        <div className="flex flex-wrap gap-2">
          <Button
            icon={LogOut}
            onClick={async () => {
              const wipe = await confirm({ title: 'Sign out', body: 'Also remove the cached copy of your data from this device? Recommended on shared devices. Unsynced changes would be lost.', confirmLabel: 'Sign out and clear device', danger: true });
              await signOut(wipe);
            }}
          >
            Sign out…
          </Button>
          <Button
            variant="danger"
            onClick={async () => {
              if (await confirm({ title: 'Sign out everywhere?', body: 'Every device, including this one, must sign in again with its passkey.', confirmLabel: 'Sign out all devices', danger: true })) {
                await api.post('/api/auth/sessions/revoke-all').catch(() => {});
                await signOut(false);
              }
            }}
          >
            Sign out all devices
          </Button>
        </div>
      </Panel>
    </div>
  );
}

function SyncSection() {
  const boot = useBoot();
  const st = useSyncStatus();
  const prefs = usePrefs();
  const [est, setEst] = useState<{ usage?: number; quota?: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    void navigator.storage?.estimate?.().then(setEst);
    void navigator.storage?.persisted?.().then(setPersisted);
  }, []);
  const mb = (b?: number) => (b === undefined ? '—' : `${(b / 1024 / 1024).toFixed(1)} MB`);
  const backend = boot.phase === 'ready' ? (boot.mode === 'demo' ? 'Demo (no sync)' : boot.backend === 'cloud' ? 'Cloud backend' : boot.backend === 'offline' ? 'Offline (cached)' : 'This device only') : '—';
  return (
    <div className="flex flex-col gap-4">
      <Panel title="Sync" icon={RefreshCw}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Mode" value={backend} />
          <Stat label="Status" value={st.state.replace('_', ' ')} />
          <Stat label="Last sync" value={st.lastSyncAt ? relativeTime(st.lastSyncAt) : 'Never'} />
          <Stat label="Pending changes" value={st.pending} hint={st.conflicts ? `${st.conflicts} conflicts` : undefined} />
        </div>
        {st.lastError ? <Notice tone="warn" className="mt-3">{st.lastError}</Notice> : null}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button icon={RefreshCw} disabled={!(boot.phase === 'ready' && boot.mode === 'real' && boot.backend !== 'local')} onClick={() => void sync.syncNow()}>
            Sync now
          </Button>
        </div>
        <p className="mt-3 text-xs text-faint">Changes save on this device first, then sync. If the same record changes on two devices before syncing, ZONA asks you which version to keep — nothing is silently overwritten.</p>
      </Panel>
      <Panel title="Offline cache (this device)" icon={Database}>
        <div className="flex flex-col gap-3">
          <Switch
            checked={prefs.offlineCache}
            disabled={boot.phase === 'ready' && boot.mode === 'demo'}
            onChange={async (v) => {
              if (!v && store.outbox.size && !(await confirm({ title: 'Turn off offline cache?', body: `${store.outbox.size} change(s) haven’t synced yet. They stay in memory until you close the app.`, confirmLabel: 'Turn off' }))) return;
              await applyOfflineCachePref(v);
              toast(v ? 'Offline cache on' : 'Offline cache off — local copy deleted', { tone: 'success' });
            }}
            label="Keep a local copy for offline use"
            description="Stored in this browser’s IndexedDB. ZONA does not add its own encryption to this cache; it relies on your device’s disk encryption and lock screen. Turn off on shared devices."
          />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Stat label="Storage used (origin)" value={mb(est?.usage)} />
            <Stat label="Quota" value={mb(est?.quota)} />
            <Stat label="Persistent storage" value={persisted === null ? '—' : persisted ? 'Granted' : 'Not granted'} />
          </div>
          {persisted === false ? (
            <div>
              <Button size="sm" onClick={async () => setPersisted((await navigator.storage?.persist?.()) ?? false)}>
                Request persistent storage
              </Button>
            </div>
          ) : null}
        </div>
      </Panel>
    </div>
  );
}

function Integrations() {
  const boot = useBoot();
  const { data, error, reload } = useIntegrations();
  const cloud = boot.phase === 'ready' && boot.mode === 'real' && boot.backend === 'cloud';
  const LABEL: Record<string, string> = { roblox_public: 'Roblox public stats', roblox_open_cloud: 'Roblox Open Cloud analytics', github: 'GitHub (read-only)', coingecko: 'CoinGecko crypto prices', finnhub: 'Finnhub stock quotes' };
  const TONE: Record<string, 'pos' | 'warn' | 'neg' | 'neutral' | 'info'> = { working: 'pos', connected: 'info', not_configured: 'neutral', stale: 'warn', rate_limited: 'warn', auth_failed: 'neg', unavailable: 'neg', disabled: 'neutral' };
  return (
    <div className="flex flex-col gap-4">
      {!cloud ? <Notice tone="info">Integrations run on your backend and need it to be deployed and signed in.</Notice> : null}
      {error ? <Notice tone="warn">{error}</Notice> : null}
      <Panel title="Status" icon={Plug} actions={cloud ? <Button size="sm" icon={RefreshCw} onClick={reload}>Refresh</Button> : undefined} padded={false}>
        <ul className="divide-y divide-line">
          {(data?.integrations ?? Object.keys(LABEL).map((id): IntegrationStatus => ({ id, name: LABEL[id]!, state: 'not_configured', lastOkAt: null, lastError: null }))).map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <div className="text-[13.5px] font-medium">{i.name || LABEL[i.id] || i.id}</div>
                <div className="truncate text-xs text-faint">
                  {i.lastOkAt ? `Last success ${relativeTime(i.lastOkAt)}` : 'No successful run yet'}
                  {i.lastError ? ` · ${i.lastError}` : ''}
                  {i.detail ? ` · ${i.detail}` : ''}
                </div>
              </div>
              <Badge tone={TONE[i.state] ?? 'neutral'}>{i.state.replace('_', ' ')}</Badge>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Configuring integrations">
        <ul className="flex list-disc flex-col gap-2 pl-4 text-[13px] text-muted">
          <li>Secrets are set on the backend with <code className="kbd">npx wrangler secret put NAME</code> and are never sent to the browser.</li>
          <li><b>ROBLOX_OPEN_CLOUD_KEY</b> — optional; scope universe.analytics:read on your experiences.</li>
          <li><b>GITHUB_TOKEN</b> + <b>GITHUB_REPOS</b> — optional fine-grained, read-only token for project activity.</li>
          <li><b>COINGECKO_DEMO_KEY</b> — optional; public prices work without it at lower rate limits.</li>
          <li><b>FINNHUB_API_KEY</b> — optional; a free key from finnhub.io enables stock quotes in the Live prices widget.</li>
          <li>Banks, brokerages, Roblox Robux balances and AI provider billing have no free, safe API here — enter or import those manually.</li>
        </ul>
      </Panel>
    </div>
  );
}

function About() {
  return (
    <Panel title="About ZONA">
      <div className="flex flex-col gap-2 text-[13px] text-muted">
        <p>ZONA Personal Command Center · version {import.meta.env.VITE_APP_VERSION ?? '0.1.0'}</p>
        <p>Private, owner-only, local-first PWA. Your data lives on your devices and your own Cloudflare account. No ads, no analytics trackers, no third-party scripts.</p>
        <p>Keyboard: Ctrl/⌘ K command palette · N quick add · / search · . privacy mode.</p>
        <p>Documentation ships with the source: README, INSTALLATION, SECURITY, INTEGRATIONS, DATA-MODEL.</p>
      </div>
    </Panel>
  );
}
