import { useMemo, useState } from 'react';
import { Check, Flame, Pencil, Plus, Repeat } from 'lucide-react';
import { addDays, formatDate, startOfWeek, today } from '@/lib/dates';
import { cn } from '@/lib/cn';
import { store, useCollection } from '@/data/store';
import type { Habit, HabitLog, WithId } from '@/data/types';
import { habitStats, isScheduled } from '@/domain/work';
import { RecordDialog } from '@/components/crud/fields';
import { Badge, Button, EmptyState, IconButton, PageHeader, Panel, Ring } from '@/components/ui/primitives';
import { habitFields } from '@/modules/schemas';

const WEEKS = 12;

/** Deterministic id so the same check on two devices merges instead of duplicating. */
export const habitLogId = (habitId: string, date: string) => `hl-${habitId}-${date}`;

export function toggleHabit(habitId: string, date: string, logs: WithId<HabitLog>[]) {
  const existing = logs.filter((l) => l.habitId === habitId && l.date === date);
  if (existing.length) existing.forEach((l) => store.remove('habitLogs', l.id));
  else store.put<HabitLog>('habitLogs', habitLogId(habitId, date), { habitId, date });
}

function scheduleLabel(h: Habit) {
  if (h.schedule === 'daily') return 'Every day';
  if (h.schedule === 'weekdays') return 'Weekdays';
  if (h.schedule === 'weekly') return `${h.timesPerWeek ?? 1}× per week`;
  return (h.days ?? []).map((d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ') || 'No days set';
}

export default function HabitsPage() {
  const habits = useCollection<Habit>('habits');
  const logs = useCollection<HabitLog>('habitLogs');
  const ref = today();
  const [edit, setEdit] = useState<string | null | undefined>(undefined);
  const active = habits.filter((h) => h.active).sort((a, b) => a.name.localeCompare(b.name));
  const inactive = habits.filter((h) => !h.active);
  const stats = useMemo(() => new Map(habits.map((h) => [h.id, habitStats(h, logs, ref)])), [habits, logs, ref]);
  const dueToday = active.filter((h) => isScheduled(h, ref));
  const doneToday = dueToday.filter((h) => stats.get(h.id)?.doneToday).length;

  if (!habits.length)
    return (
      <>
        <PageHeader eyebrow="Organize" title="Habits" />
        <EmptyState icon={Repeat} title="No habits yet" body="Track daily, weekday, specific-day or X-times-per-week habits. Streaks only count days a habit is scheduled." action={<Button icon={Plus} onClick={() => setEdit(null)}>Add a habit</Button>} />
        <RecordDialog open={edit !== undefined} onClose={() => setEdit(undefined)} collection="habits" fields={habitFields} title="New habit" recordId={edit} />
      </>
    );

  return (
    <>
      <PageHeader
        eyebrow="Organize"
        title="Habits"
        subtitle={`${doneToday} of ${dueToday.length} done today`}
        actions={
          <Button icon={Plus} onClick={() => setEdit(null)}>
            Habit
          </Button>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <Panel title="Today" subtitle={formatDate(ref, 'weekday')} padded={false}>
          <div className="flex items-center gap-4 border-b border-line px-5 py-4">
            <Ring value={dueToday.length ? doneToday / dueToday.length : 0} size={56} stroke={6}>
              <span className="num text-sm font-semibold">{dueToday.length ? Math.round((doneToday / dueToday.length) * 100) : 0}%</span>
            </Ring>
            <p className="text-sm text-muted">{dueToday.length === 0 ? 'Nothing scheduled today.' : doneToday === dueToday.length ? 'Everything done. Nice work.' : `${dueToday.length - doneToday} left for today.`}</p>
          </div>
          <ul>
            {active.map((h) => {
              const s = stats.get(h.id)!;
              const scheduled = isScheduled(h, ref);
              return (
                <li key={h.id} className="flex items-center gap-3 border-b border-line px-5 py-3 last:border-0">
                  <button
                    type="button"
                    aria-pressed={s.doneToday}
                    aria-label={`${s.doneToday ? 'Uncheck' : 'Check'} ${h.name} for today`}
                    onClick={() => toggleHabit(h.id, ref, logs)}
                    className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 transition-[border-color,transform,box-shadow] duration-200 ease-[var(--ease-spring)] active:scale-90', s.doneToday ? 'check-pop border-transparent text-[#0d0b16] shadow-[0_0_16px_-2px_var(--z-accent)]' : 'border-line-strong text-transparent hover:scale-105 hover:border-accent/60')}
                    style={s.doneToday ? { background: h.color ?? 'var(--z-accent)' } : undefined}
                  >
                    <Check size={16} strokeWidth={3} aria-hidden />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className={cn('truncate text-sm font-medium', !scheduled && 'text-muted')}>{h.name}</div>
                    <div className="text-[11.5px] text-faint">{scheduled ? scheduleLabel(h) : 'Not scheduled today'}</div>
                  </div>
                  {s.current > 0 ? (
                    <span className="flex items-center gap-1 text-xs font-medium text-warn">
                      <Flame size={13} aria-hidden />
                      <span className="num">{s.current}</span>
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Panel>

        <div className="grid gap-4">
          {active.map((h) => (
            <HabitCard key={h.id} habit={h} logs={logs} ref_={ref} onEdit={() => setEdit(h.id)} />
          ))}
          {inactive.length ? (
            <Panel title="Inactive habits" padded={false}>
              <ul>
                {inactive.map((h) => (
                  <li key={h.id} className="flex items-center justify-between border-b border-line px-5 py-2.5 text-sm last:border-0">
                    <span className="text-muted">{h.name}</span>
                    <Button size="xs" variant="ghost" onClick={() => setEdit(h.id)}>
                      Edit
                    </Button>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </div>
      </div>
      <RecordDialog open={edit !== undefined} onClose={() => setEdit(undefined)} collection="habits" fields={habitFields} title={edit ? 'Edit habit' : 'New habit'} recordId={edit} />
    </>
  );
}

function HabitCard({ habit: h, logs, ref_, onEdit }: { habit: WithId<Habit>; logs: WithId<HabitLog>[]; ref_: string; onEdit: () => void }) {
  const s = habitStats(h, logs, ref_);
  const done = new Set(logs.filter((l) => l.habitId === h.id).map((l) => l.date));
  const start = addDays(startOfWeek(ref_), -(WEEKS - 1) * 7);
  const color = h.color ?? 'var(--z-accent)';
  return (
    <Panel
      title={h.name}
      subtitle={scheduleLabel(h)}
      actions={<IconButton label={`Edit ${h.name}`} icon={Pencil} size="sm" onClick={onEdit} />}
    >
      <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
        <dl className="grid grid-cols-3 gap-6 text-xs">
          <div>
            <dt className="text-faint">Current</dt>
            <dd className="num mt-0.5 text-lg font-semibold text-fg">{s.current}</dd>
          </div>
          <div>
            <dt className="text-faint">Best</dt>
            <dd className="num mt-0.5 text-lg font-semibold text-fg">{s.best}</dd>
          </div>
          <div>
            <dt className="text-faint">30-day rate</dt>
            <dd className="num mt-0.5 text-lg font-semibold text-fg">{s.last30Rate === null ? '—' : `${Math.round(s.last30Rate * 100)}%`}</dd>
          </div>
        </dl>
        <div className="min-w-0 overflow-x-auto">
          <div className="grid grid-flow-col grid-rows-7 gap-1" role="group" aria-label={`${h.name}: last ${WEEKS} weeks`}>
            {[...Array(WEEKS * 7)].map((_, i) => {
              const d = addDays(start, i);
              const future = d > ref_;
              const isDone = done.has(d);
              const scheduled = isScheduled(h, d) && d >= h.createdDate;
              return (
                <button
                  key={d}
                  type="button"
                  disabled={future}
                  title={`${formatDate(d)}${isDone ? ' · done' : scheduled ? '' : ' · not scheduled'}`}
                  aria-label={`${formatDate(d)} ${isDone ? 'done' : 'not done'}`}
                  onClick={() => toggleHabit(h.id, d, logs)}
                  className={cn('h-5 w-5 rounded-[4px] transition-transform enabled:hover:scale-110', future ? 'opacity-0' : !isDone && (scheduled ? 'bg-raised' : 'bg-raised/40'))}
                  style={isDone ? { background: color } : undefined}
                />
              );
            })}
          </div>
        </div>
      </div>
      {s.doneToday ? null : isScheduled(h, ref_) ? <Badge className="mt-3" tone="warn">Due today</Badge> : null}
    </Panel>
  );
}
