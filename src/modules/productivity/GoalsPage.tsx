import { useMemo, useState } from 'react';
import { CheckCircle2, Link2, Pencil, Plus, Target } from 'lucide-react';
import { diffDays, formatDate, today } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { store, useCollection } from '@/data/store';
import type { Goal, WithId } from '@/data/types';
import { goalStatus, type GoalStatus } from '@/domain/work';
import { RecordDialog } from '@/components/crud/fields';
import { Badge, Button, EmptyState, IconButton, PageHeader, Segmented, type Tone } from '@/components/ui/primitives';
import { Dialog, toast } from '@/components/ui/overlay';
import { Field, NumberInput } from '@/components/ui/form';
import { GOAL_AREAS, goalFields } from '@/modules/schemas';
import { useNetWorth } from '@/modules/wealth/WealthPage';
import { useSettings } from '@/data/settings';

const PACE: Record<GoalStatus['pace'], { label: string; tone: Tone }> = {
  done: { label: 'Achieved', tone: 'pos' },
  ahead: { label: 'Ahead of pace', tone: 'pos' },
  on_track: { label: 'On pace', tone: 'info' },
  behind: { label: 'Behind pace', tone: 'warn' },
  overdue: { label: 'Past target date', tone: 'neg' },
  no_deadline: { label: 'No deadline', tone: 'neutral' },
};

const daysLeftLabel = (n: number) => (n === 0 ? 'today' : n > 0 ? `${n} day${n === 1 ? '' : 's'} left` : `${-n} day${n === -1 ? '' : 's'} ago`);

export function formatGoalValue(v: number, unit: string, currency: string): string {
  if (unit === '$') return formatMoney(Math.round(v * 100), { currency, compact: Math.abs(v) >= 100000, noCents: Math.abs(v) >= 1000 });
  if (unit === '%') return `${Math.round(v * 10) / 10}%`;
  return `${v.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${unit}`;
}

/** Current value for a goal, reading linked data where configured. */
export function useGoalCurrent() {
  const nw = useNetWorth();
  return (g: Goal) => (g.linked === 'net_worth' ? nw.netWorth / 100 : g.currentValue);
}

export default function GoalsPage() {
  const goals = useCollection<Goal>('goals');
  const settings = useSettings();
  const currentOf = useGoalCurrent();
  const ref = today();
  const [filter, setFilter] = useState<'active' | 'completed' | 'all'>('active');
  const [edit, setEdit] = useState<string | null | undefined>(undefined);
  const [update, setUpdate] = useState<WithId<Goal> | null>(null);

  const rows = useMemo(
    () =>
      goals
        .filter((g) => (filter === 'all' ? true : filter === 'active' ? g.status === 'active' || g.status === 'paused' : g.status === 'completed'))
        .map((g) => ({ g, cur: currentOf(g), st: goalStatus(g, ref, currentOf(g)) }))
        .sort((a, b) => (a.g.targetDate ?? '9999').localeCompare(b.g.targetDate ?? '9999')),
    [goals, filter, currentOf, ref],
  );
  const active = goals.filter((g) => g.status === 'active');
  const behind = active.filter((g) => goalStatus(g, ref, currentOf(g)).pace === 'behind').length;

  return (
    <>
      <PageHeader
        eyebrow="Organize"
        title="Goals"
        subtitle={active.length ? `${active.length} active · ${behind} behind pace` : 'Measurable targets with deadlines and pace tracking.'}
        actions={
          <Button icon={Plus} onClick={() => setEdit(null)}>
            Goal
          </Button>
        }
      >
        <div className="flex">
          <Segmented value={filter} onChange={setFilter} options={[{ value: 'active', label: 'Active' }, { value: 'completed', label: 'Completed' }, { value: 'all', label: 'All' }]} />
        </div>
      </PageHeader>

      {rows.length === 0 ? (
        <EmptyState icon={Target} title={filter === 'completed' ? 'No completed goals yet' : 'No goals yet'} body="Set a target value and a date. ZONA compares your progress with the pace needed to finish on time." action={<Button icon={Plus} onClick={() => setEdit(null)}>Create a goal</Button>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {rows.map(({ g, cur, st }) => {
            const fmt = (v: number) => formatGoalValue(v, g.unit, settings.currency);
            const pace = PACE[st.pace];
            return (
              <article key={g.id} className="panel flex flex-col gap-4 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="eyebrow mb-1">{GOAL_AREAS[g.area] ?? g.area}</div>
                    <h3 className="text-[15px] font-semibold leading-snug text-fg">{g.title}</h3>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {g.status === 'paused' ? <Badge>Paused</Badge> : <Badge tone={pace.tone}>{pace.label}</Badge>}
                    <IconButton label="Edit goal" icon={Pencil} size="sm" variant="ghost" onClick={() => setEdit(g.id)} />
                  </div>
                </div>
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="num text-2xl font-semibold tracking-tight text-fg">{fmt(cur)}</span>
                    <span className="text-xs text-muted">of {fmt(g.targetValue)}</span>
                  </div>
                  <div className="relative mt-2 h-2 rounded-full bg-raised">
                    <div className="absolute inset-y-0 left-0 rounded-full bg-accent transition-[width]" style={{ width: `${st.progress * 100}%` }} />
                    {st.expected !== null && st.pace !== 'done' ? (
                      <div className="absolute -top-1 h-4 w-0.5 rounded bg-fg/70" style={{ left: `calc(${st.expected * 100}% - 1px)` }} title={`Expected today: ${Math.round(st.expected * 100)}%`} />
                    ) : null}
                  </div>
                  <div className="mt-1.5 flex justify-between text-[11.5px] text-faint">
                    <span>{Math.round(st.progress * 100)}% done</span>
                    {st.expected !== null && st.pace !== 'done' ? <span>Pace marker: {Math.round(st.expected * 100)}%</span> : null}
                  </div>
                </div>
                <dl className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <dt className="text-faint">Target date</dt>
                    <dd className="mt-0.5 text-fg">{g.targetDate ? `${formatDate(g.targetDate)} · ${daysLeftLabel(diffDays(g.targetDate, ref))}` : '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-faint">{st.neededPer30 !== null ? 'Needed per 30 days' : 'Remaining'}</dt>
                    <dd className="num mt-0.5 text-fg">{st.neededPer30 !== null ? fmt(st.neededPer30) : st.pace === 'done' ? '—' : fmt(st.remaining)}</dd>
                  </div>
                </dl>
                {g.milestones?.length ? (
                  <ul className="flex flex-wrap gap-1.5">
                    {g.milestones.map((m) => (
                      <li key={m.title}>
                        <Badge tone={m.done || (st.progress > 0 && cur >= m.value) ? 'pos' : 'neutral'}>{m.title}</Badge>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-3">
                  {g.linked === 'net_worth' ? (
                    <span className="flex items-center gap-1.5 text-xs text-muted">
                      <Link2 size={13} aria-hidden /> Updates from net worth
                    </span>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => setUpdate(g)}>
                      Update progress
                    </Button>
                  )}
                  {g.status === 'active' && st.progress >= 1 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={CheckCircle2}
                      onClick={() => {
                        store.update<Goal>('goals', g.id, { status: 'completed', completedAt: ref });
                        toast('Goal completed', { tone: 'success' });
                      }}
                    >
                      Mark complete
                    </Button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <RecordDialog open={edit !== undefined} onClose={() => setEdit(undefined)} collection="goals" fields={goalFields} title={edit ? 'Edit goal' : 'New goal'} recordId={edit} />
      <UpdateDialog goal={update} onClose={() => setUpdate(null)} />
    </>
  );
}

function UpdateDialog({ goal, onClose }: { goal: WithId<Goal> | null; onClose: () => void }) {
  const [value, setValue] = useState<number | null>(null);
  const open = !!goal;
  const v = value ?? goal?.currentValue ?? 0;
  return (
    <Dialog
      open={open}
      onClose={() => {
        setValue(null);
        onClose();
      }}
      title="Update progress"
      description={goal?.title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (!goal) return;
              const patch: Partial<Goal> = { currentValue: v };
              if (goal.milestones) patch.milestones = goal.milestones.map((m) => ({ ...m, done: m.done || ((goal.startValue ?? 0) <= goal.targetValue ? v >= m.value : v <= m.value) }));
              store.update<Goal>('goals', goal.id, patch);
              setValue(null);
              onClose();
              toast('Progress saved', { tone: 'success' });
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <Field label={`Current value${goal?.unit ? ` (${goal.unit})` : ''}`}>
        <NumberInput value={v} onChange={(n) => setValue(n ?? 0)} step="any" autoFocus />
      </Field>
    </Dialog>
  );
}
