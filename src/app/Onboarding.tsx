import { useState } from 'react';
import { ArrowLeft, ArrowRight, Bell, Check, HardDrive, Palette, User } from 'lucide-react';
import { cn } from '@/lib/cn';
import { ALL_DEPARTMENTS, DEFAULT_SETTINGS, getPrefs, updateSettings } from '@/data/settings';
import type { DepartmentId, Settings } from '@/data/types';
import { Button, Notice, Segmented, Switch } from '@/components/ui/primitives';
import { Field, Input, Select } from '@/components/ui/form';
import { NAV } from './nav';
import { Logo } from './Brand';
import { applyOfflineCachePref } from './session';
import { createDashboard } from '@/modules/dashboard/presets';

const TIMEZONES = ['America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York', 'America/Anchorage', 'Pacific/Honolulu', 'Europe/London', 'Europe/Berlin', 'Asia/Tokyo', 'Australia/Sydney', 'UTC'];
const CURRENCIES = ['USD', 'CAD', 'EUR', 'GBP', 'AUD', 'JPY'];

export function Onboarding() {
  const [step, setStep] = useState(0);
  const [s, setS] = useState<Settings>({ ...DEFAULT_SETTINGS });
  const [offline, setOffline] = useState(getPrefs().offlineCache);
  const [preset, setPreset] = useState('personal');
  const [askNotif, setAskNotif] = useState(false);
  const steps = [
    { icon: User, title: 'About you' },
    { icon: Palette, title: 'Departments' },
    { icon: HardDrive, title: 'Privacy & storage' },
    { icon: Bell, title: 'Notifications' },
  ];

  const finish = async () => {
    updateSettings({ ...s, onboarded: true });
    if (offline !== getPrefs().offlineCache) await applyOfflineCachePref(offline);
    createDashboard(preset, true);
    if ('Notification' in window && Notification.permission === 'default' && askNotif) {
      try {
        await Notification.requestPermission();
      } catch {
        /* ignore */
      }
    }
  };
  const toggleDept = (d: DepartmentId) => setS({ ...s, enabledDepartments: s.enabledDepartments.includes(d) ? s.enabledDepartments.filter((x) => x !== d) : [...s.enabledDepartments, d] });

  return (
    <div className="app-glow flex min-h-dvh items-center justify-center px-4 py-8">
      <div className="w-full max-w-[560px] animate-rise">
        <div className="mb-6 flex items-center gap-3">
          <Logo size={34} />
          <div>
            <div className="text-[15px] font-semibold">Set up ZONA</div>
            <div className="text-xs text-faint">
              Step {step + 1} of {steps.length} · {steps[step]!.title}
            </div>
          </div>
          <div className="ml-auto flex gap-1.5">
            {steps.map((_, i) => (
              <span key={i} className={cn('h-1.5 rounded-full transition-all', i === step ? 'w-6 bg-accent' : i < step ? 'w-1.5 bg-accent/60' : 'w-1.5 bg-line-strong')} />
            ))}
          </div>
        </div>
        <div className="panel p-5 sm:p-6">
          {step === 0 ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Display name" className="sm:col-span-2">
                <Input value={s.displayName} onChange={(e) => setS({ ...s, displayName: e.target.value })} />
              </Field>
              <Field label="Currency">
                <Select value={s.currency} onChange={(e) => setS({ ...s, currency: e.target.value })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
              </Field>
              <Field label="Time zone">
                <Select value={s.timeZone} onChange={(e) => setS({ ...s, timeZone: e.target.value })} options={TIMEZONES.map((c) => ({ value: c, label: c.replace('_', ' ') }))} />
              </Field>
              <Field label="Appearance" className="sm:col-span-2">
                <Segmented
                  value={s.appearance}
                  onChange={(v) => setS({ ...s, appearance: v })}
                  options={[
                    { value: 'dark', label: 'Dark' },
                    { value: 'light', label: 'Light' },
                    { value: 'system', label: 'System' },
                  ]}
                />
              </Field>
              <Field label="Default dashboard" className="sm:col-span-2">
                <Select
                  value={preset}
                  onChange={(e) => setPreset(e.target.value)}
                  options={[
                    { value: 'personal', label: 'Personal overview' },
                    { value: 'financial', label: 'Financial overview' },
                    { value: 'wealth', label: 'Wealth management' },
                    { value: 'business', label: 'Business operations' },
                    { value: 'roblox', label: 'Roblox studio' },
                    { value: 'dev', label: 'Development operations' },
                    { value: 'productivity', label: 'Productivity' },
                  ]}
                />
              </Field>
            </div>
          ) : step === 1 ? (
            <div>
              <p className="mb-4 text-[13px] text-muted">Choose the departments you want in navigation. You can change this anytime in Settings.</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {ALL_DEPARTMENTS.map((d) => {
                  const n = NAV.find((x) => x.id === d)!;
                  const on = s.enabledDepartments.includes(d);
                  const Icon = n.icon;
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleDept(d)}
                      className={cn('flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-[12.5px] font-medium transition-colors', on ? 'border-accent/50 bg-accent-soft text-fg' : 'border-line text-muted hover:border-line-strong')}
                    >
                      <Icon size={15} className={on ? 'text-accent' : 'text-faint'} />
                      <span className="flex-1 truncate">{n.label}</span>
                      {on ? <Check size={13} className="text-accent" /> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : step === 2 ? (
            <div className="flex flex-col gap-5">
              <Switch
                checked={offline}
                onChange={setOffline}
                label="Keep an offline copy on this device"
                description="Stores your data in this browser's IndexedDB so ZONA opens instantly and works offline. The copy is protected by your device lock (Windows sign-in / iPhone passcode) but is not separately encrypted by ZONA. Turn this off on shared devices — ZONA will then load data from the server each time."
              />
              <Switch
                checked={s.sensitiveOnDashboard}
                onChange={(v) => setS({ ...s, sensitiveOnDashboard: v })}
                label="Show financial values on the dashboard"
                description="You can also hide all values anytime with privacy mode (the eye icon or the “.” key)."
              />
              <Notice tone="info">ZONA never asks for bank, Roblox or AI-account passwords. Integration keys are stored only as server-side secrets.</Notice>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <p className="text-[13px] text-muted">In-app notifications are always available. Choose what ZONA should alert you about:</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ['bills', 'Upcoming bills'],
                    ['renewals', 'Subscription renewals'],
                    ['deadlines', 'Project deadlines'],
                    ['events', 'Calendar events'],
                    ['budgets', 'Budget thresholds'],
                    ['milestones', 'Financial milestones'],
                    ['roblox', 'Roblox records & drops'],
                    ['business', 'Business changes'],
                    ['goals', 'Goal progress'],
                    ['integrations', 'Integration failures'],
                    ['backups', 'Backup reminders'],
                  ] as [keyof Settings['notifications'], string][]
                ).map(([k, label]) => (
                  <Switch key={k} checked={!!s.notifications[k]} onChange={(v) => setS({ ...s, notifications: { ...s.notifications, [k]: v } })} label={label} />
                ))}
              </div>
              {'Notification' in window ? (
                <Switch checked={askNotif} onChange={setAskNotif} label="Allow system notifications" description="ZONA will ask your browser for permission when you finish. System alerts only appear while ZONA is open; iPhone web apps cannot run in the background." />
              ) : null}
            </div>
          )}
        </div>
        <div className="mt-5 flex items-center justify-between">
          <Button variant="ghost" icon={ArrowLeft} disabled={step === 0} onClick={() => setStep(step - 1)}>
            Back
          </Button>
          {step < steps.length - 1 ? (
            <Button variant="primary" iconRight={ArrowRight} onClick={() => setStep(step + 1)}>
              Continue
            </Button>
          ) : (
            <Button variant="primary" icon={Check} onClick={() => void finish()}>
              Open ZONA
            </Button>
          )}
        </div>
        <p className="mt-4 text-center text-xs text-faint">Your command center starts empty — ZONA never invents your data.</p>
      </div>
    </div>
  );
}
