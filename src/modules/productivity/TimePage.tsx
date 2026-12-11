import { useEffect, useMemo, useState } from 'react';
import { Pause, Play, Square, Timer, X } from 'lucide-react';
import { addDays, formatDate, isoDateInTz, startOfWeek, today } from '@/lib/dates';
import { useCollection, store } from '@/data/store';
import type { Project, Task, TimeEntry, WithId } from '@/data/types';
import { minutesBy } from '@/domain/work';
import { CollectionView, type Column } from '@/components/crud/CollectionView';
import { BarChart, BarList } from '@/components/charts';
import { Button, Kpi, PageHeader, Panel, Segmented } from '@/components/ui/primitives';
import { Field, Input, Select } from '@/components/ui/form';
import { toast } from '@/components/ui/overlay';
import { timeEntryFields } from '@/modules/schemas';

/** Running timer state lives in localStorage so a reload or app switch on iPhone doesn't lose it. */
export interface TimerState {
  mode: 'stopwatch' | 'pomodoro';
  kind: TimeEntry['kind'];
  projectId?: string;
  taskId?: string;
  note?: string;
  durationMin: number;
  /** Accumulated ms from previous running segments. */
  accumulated: number;
  /** Start of the current running segment, or null when paused. */
  runningSince: number | null;
  startedAt: number;
}

const KEY = 'zona.timer';
const KIND_LABEL: Record<TimeEntry['kind'], string> = { focus: 'Focus', work: 'Work', study: 'Study', meeting: 'Meeting' };

export function elapsedMs(t: TimerState, now = Date.now()) {
  return t.accumulated + (t.runningSince ? now - t.runningSince : 0);
}

function loadTimer(): TimerState | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as TimerState) : null;
  } catch {
    return null;
  }
}
function saveTimer(t: TimerState | null) {
  if (t) localStorage.setItem(KEY, JSON.stringify(t));
  else localStorage.removeItem(KEY);
}

const pad2 = (n: number) => String(n).padStart(2, '0');
export function formatClock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${pad2(Math.floor((s % 3600) / 60))}:${pad2(s % 60)}`;
}
export const fmtHours = (min: number) => (min >= 60 ? `${(min / 60).toFixed(1)}h` : `${min}m`);

export default function TimePage() {
  const entries = useCollection<TimeEntry>('timeEntries');
  const projects = useCollection<Project>('projects');
  const ref = today();
  const weekStart = startOfWeek(ref);
  const projectName = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);

  const todayMin = entries.filter((e) => e.date === ref).reduce((s, e) => s + e.minutes, 0);
  const weekMin = entries.filter((e) => e.date >= weekStart && e.date <= ref).reduce((s, e) => s + e.minutes, 0);
  const last30 = entries.filter((e) => e.date > addDays(ref, -30) && e.date <= ref);
  const days30 = new Set(last30.map((e) => e.date)).size;
  const avg = days30 ? Math.round(last30.reduce((s, e) => s + e.minutes, 0) / days30) : 0;

  const week = [...Array(7)].map((_, i) => {
    const d = addDays(weekStart, i);
    const m = entries.filter((e) => e.date === d).reduce((s, e) => s + e.minutes, 0);
    return { label: formatDate(d, 'weekday').slice(0, 3), values: [m / 60], tooltip: `${formatDate(d)} · ${fmtHours(m)}` };
  });
  const byProject = [...minutesBy(last30, (e) => (e.projectId ? (projectName.get(e.projectId) ?? 'Deleted project') : 'No project'))].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const byKind = [...minutesBy(last30, (e) => KIND_LABEL[e.kind])].sort((a, b) => b[1] - a[1]);

  const columns: Column<TimeEntry>[] = [
    { key: 'date', label: 'Date', render: (e) => formatDate(e.date, 'short'), sortValue: (e) => `${e.date}${e.startedAt ?? ''}` },
    { key: 'minutes', label: 'Duration', render: (e) => <span className="num">{fmtHours(e.minutes)}</span>, sortValue: (e) => e.minutes, align: 'right' },
    { key: 'kind', label: 'Type', render: (e) => KIND_LABEL[e.kind] },
    { key: 'projectId', label: 'Project', render: (e) => (e.projectId ? (projectName.get(e.projectId) ?? '—') : '—'), hideOnMobile: true },
    { key: 'note', label: 'Note', render: (e) => <span className="text-muted">{e.note ?? ''}</span>, hideOnMobile: true },
  ];

  return (
    <>
      <PageHeader eyebrow="Organize" title="Time & Focus" subtitle="A focus timer that survives reloads, plus manual time logs linked to projects." />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <FocusTimer projects={projects} />
        <div className="grid content-start gap-4">
          <div className="grid grid-cols-3 gap-3">
            <Kpi label="Today" value={fmtHours(todayMin)} />
            <Kpi label="This week" value={fmtHours(weekMin)} />
            <Kpi label="Daily average" value={fmtHours(avg)} hint="Active days, last 30" />
          </div>
          <Panel title="This week" subtitle="Hours per day">
            <BarChart data={week} series={[{ key: 'h', label: 'Hours' }]} height={180} formatY={(v) => `${Math.round(v * 10) / 10}h`} />
          </Panel>
          <div className="grid gap-4 md:grid-cols-2">
            <Panel title="By project" subtitle="Last 30 days">
              {byProject.length ? <BarList items={byProject.map(([label, value]) => ({ label, value }))} format={fmtHours} /> : <p className="text-sm text-faint">No time logged yet.</p>}
            </Panel>
            <Panel title="By type" subtitle="Last 30 days">
              {byKind.length ? <BarList items={byKind.map(([label, value]) => ({ label, value }))} format={fmtHours} /> : <p className="text-sm text-faint">No time logged yet.</p>}
            </Panel>
          </div>
        </div>
      </div>
      <div className="mt-6">
        <CollectionView<TimeEntry>
          collection="timeEntries"
          title="Time entry"
          plural="Time entries"
          fields={timeEntryFields}
          columns={columns}
          defaultSort={{ key: 'date', dir: 'desc' }}
          emptyIcon={Timer}
          emptyBody="Start the focus timer or log time manually."
          search={(e) => `${e.note ?? ''} ${e.projectId ? (projectName.get(e.projectId) ?? '') : ''}`}
          filters={[{ key: 'kind', label: 'Type', options: Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label })), get: (e) => e.kind }]}
          mobileRow={(e) => ({ title: e.note || (e.projectId ? projectName.get(e.projectId) : KIND_LABEL[e.kind]) || KIND_LABEL[e.kind], subtitle: `${formatDate(e.date, 'short')} · ${KIND_LABEL[e.kind]}`, right: fmtHours(e.minutes) })}
        />
      </div>
    </>
  );
}

function FocusTimer({ projects }: { projects: WithId<Project>[] }) {
  const tasks = useCollection<Task>('tasks');
  const [timer, setTimerState] = useState<TimerState | null>(loadTimer);
  const [draft, setDraft] = useState<Pick<TimerState, 'mode' | 'kind' | 'projectId' | 'taskId' | 'note' | 'durationMin'>>({ mode: 'pomodoro', kind: 'focus', durationMin: 25 });
  const [now, setNow] = useState(Date.now());
  const setTimer = (t: TimerState | null) => {
    saveTimer(t);
    setTimerState(t);
  };

  useEffect(() => {
    if (!timer?.runningSince) return;
    const iv = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(iv);
  }, [timer?.runningSince]);

  // Keep other tabs in sync.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => e.key === KEY && setTimerState(loadTimer());
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const el = timer ? elapsedMs(timer, now) : 0;
  const target = timer?.mode === 'pomodoro' ? timer.durationMin * 60000 : null;
  const finished = target !== null && el >= target;

  useEffect(() => {
    if (finished) document.title = 'Session complete — ZONA';
    else if (timer?.runningSince) document.title = `${formatClock(target ? target - el : el)} — ZONA`;
    return () => {
      document.title = 'ZONA';
    };
  }, [finished, timer?.runningSince, el, target]);

  const stop = (save: boolean) => {
    if (!timer) return;
    const ms = target ? Math.min(el, target) : el;
    const minutes = Math.round(ms / 60000);
    if (save) {
      if (minutes < 1) toast('Less than a minute — not saved', { tone: 'warning' });
      else {
        store.create<TimeEntry>('timeEntries', { date: isoDateInTz(timer.startedAt), minutes, kind: timer.kind, projectId: timer.projectId, taskId: timer.taskId, note: timer.note, startedAt: timer.startedAt });
        toast(`Logged ${fmtHours(minutes)}`, { tone: 'success' });
      }
    }
    setTimer(null);
  };

  const ring = target ? Math.min(1, el / target) : (el % 3600000) / 3600000;
  const R = 92;
  const C = 2 * Math.PI * R;
  const openTasks = tasks.filter((t) => t.status !== 'done' && (!draft.projectId || t.projectId === draft.projectId));
  const activeProject = projects.filter((p) => p.status !== 'archived');

  return (
    <Panel title="Focus timer" subtitle={timer ? (timer.runningSince ? 'Running' : 'Paused') : 'Ready'}>
      <div className="flex flex-col items-center gap-5">
        <div className="relative h-[220px] w-[220px]">
          <svg viewBox="0 0 220 220" className="h-full w-full -rotate-90" aria-hidden>
            <circle cx="110" cy="110" r={R} fill="none" stroke="var(--z-raised)" strokeWidth="10" />
            <circle cx="110" cy="110" r={R} fill="none" stroke={finished ? 'var(--z-pos)' : 'var(--z-accent)'} strokeWidth="10" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - ring)} className="transition-[stroke-dashoffset] duration-500" />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="num text-[40px] font-semibold tracking-tight text-fg" role="timer" aria-live="off">
              {timer ? formatClock(target ? Math.max(0, target - el) : el) : draft.mode === 'pomodoro' ? formatClock(draft.durationMin * 60000) : '00:00'}
            </span>
            <span className="text-xs text-muted">{finished ? 'Session complete' : timer ? (target ? 'remaining' : 'elapsed') : draft.mode === 'pomodoro' ? 'Pomodoro' : 'Stopwatch'}</span>
          </div>
        </div>

        {timer ? (
          <>
            <div className="text-center text-sm text-muted">
              {KIND_LABEL[timer.kind]}
              {timer.projectId ? ` · ${projects.find((p) => p.id === timer.projectId)?.name ?? ''}` : ''}
              {timer.note ? ` · ${timer.note}` : ''}
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {!finished ? (
                timer.runningSince ? (
                  <Button icon={Pause} variant="secondary" onClick={() => setTimer({ ...timer, accumulated: elapsedMs(timer), runningSince: null })}>
                    Pause
                  </Button>
                ) : (
                  <Button icon={Play} variant="secondary" onClick={() => setTimer({ ...timer, runningSince: Date.now() })}>
                    Resume
                  </Button>
                )
              ) : null}
              <Button icon={Square} variant="primary" onClick={() => stop(true)}>
                Stop & save
              </Button>
              <Button icon={X} variant="ghost" onClick={() => stop(false)}>
                Discard
              </Button>
            </div>
          </>
        ) : (
          <div className="grid w-full gap-3">
            <Segmented value={draft.mode} onChange={(mode) => setDraft({ ...draft, mode })} options={[{ value: 'pomodoro', label: 'Pomodoro' }, { value: 'stopwatch', label: 'Stopwatch' }]} className="w-full" />
            {draft.mode === 'pomodoro' ? (
              <Segmented value={String(draft.durationMin)} onChange={(v) => setDraft({ ...draft, durationMin: Number(v) })} options={['15', '25', '45', '60', '90'].map((v) => ({ value: v, label: `${v}m` }))} className="w-full" />
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Type">
                <Select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as TimeEntry['kind'] })} options={Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))} />
              </Field>
              <Field label="Project">
                <Select value={draft.projectId ?? ''} onChange={(e) => setDraft({ ...draft, projectId: e.target.value || undefined, taskId: undefined })} options={activeProject.map((p) => ({ value: p.id, label: p.name }))} placeholder="None" />
              </Field>
            </div>
            {openTasks.length ? (
              <Field label="Task (optional)">
                <Select value={draft.taskId ?? ''} onChange={(e) => setDraft({ ...draft, taskId: e.target.value || undefined })} options={openTasks.slice(0, 100).map((t) => ({ value: t.id, label: t.title }))} placeholder="None" />
              </Field>
            ) : null}
            <Field label="What are you working on?">
              <Input value={draft.note ?? ''} onChange={(e) => setDraft({ ...draft, note: e.target.value || undefined })} maxLength={200} placeholder="Optional note" />
            </Field>
            <Button icon={Play} variant="primary" size="lg" className="w-full" onClick={() => setTimer({ ...draft, accumulated: 0, runningSince: Date.now(), startedAt: Date.now() })}>
              Start
            </Button>
          </div>
        )}
      </div>
    </Panel>
  );
}
