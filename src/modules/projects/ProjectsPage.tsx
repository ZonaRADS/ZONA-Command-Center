import { useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, Clock, GitBranch, Layers, Plus } from 'lucide-react';
import { diffDays, formatDate, isoDateInTz, relativeDays, today } from '@/lib/dates';
import { formatPercent } from '@/lib/money';
import { useCollection } from '@/data/store';
import type { DevLogEntry, Milestone, Project, Task, TimeEntry, WithId } from '@/data/types';
import { RecordDialog } from '@/components/crud/fields';
import { Badge, Button, EmptyState, PageHeader, Progress, Segmented } from '@/components/ui/primitives';
import { navigate } from '@/app/router';
import { PROJECT_STATUS, projectFields } from '@/modules/schemas';

export interface ProjectHealth {
  total: number;
  done: number;
  progress: number;
  overdue: number;
  blockers: number;
  nextMilestone?: WithId<Milestone>;
  lastActivity: string | null;
  idleDays: number | null;
  minutes30: number;
  state: 'on_track' | 'at_risk' | 'off_track' | 'idle' | 'n/a';
}

export function projectHealth(p: WithId<Project>, tasks: WithId<Task>[], milestones: WithId<Milestone>[], log: WithId<DevLogEntry>[], time: WithId<TimeEntry>[], ref: string): ProjectHealth {
  const ts = tasks.filter((t) => t.projectId === p.id);
  const done = ts.filter((t) => t.status === 'done').length;
  const overdue = ts.filter((t) => t.status !== 'done' && t.due && t.due < ref).length;
  const blockers = log.filter((l) => l.projectId === p.id && l.kind === 'blocker' && l.status === 'open').length;
  const ms = milestones.filter((m) => m.projectId === p.id && !m.done).sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
  const dates = [
    ...ts.map((t) => (t.completedAt ? isoDateInTz(t.completedAt) : null)),
    ...ts.map((t) => (t._updatedAt ? isoDateInTz(t._updatedAt) : null)),
    ...log.filter((l) => l.projectId === p.id).map((l) => l.date),
    ...time.filter((e) => e.projectId === p.id).map((e) => e.date),
  ].filter((d): d is string => !!d && d <= ref);
  const lastActivity = dates.sort().at(-1) ?? null;
  const idleDays = lastActivity ? diffDays(ref, lastActivity) : null;
  const minutes30 = time.filter((e) => e.projectId === p.id && diffDays(ref, e.date) <= 30).reduce((s, e) => s + e.minutes, 0);
  const late = !!p.dueDate && p.dueDate < ref && p.status !== 'shipped';
  let state: ProjectHealth['state'] = 'on_track';
  if (p.status !== 'active') state = 'n/a';
  else if (late || blockers > 0 || overdue >= 3) state = 'off_track';
  else if (overdue > 0 || (ms[0]?.dueDate && ms[0].dueDate < ref)) state = 'at_risk';
  else if (idleDays !== null && idleDays > 14) state = 'idle';
  return { total: ts.length, done, progress: ts.length ? done / ts.length : 0, overdue, blockers, nextMilestone: ms[0], lastActivity, idleDays, minutes30, state };
}

export const HEALTH_BADGE: Record<ProjectHealth['state'], { label: string; tone: 'pos' | 'warn' | 'neg' | 'neutral' }> = {
  on_track: { label: 'On track', tone: 'pos' },
  at_risk: { label: 'At risk', tone: 'warn' },
  off_track: { label: 'Off track', tone: 'neg' },
  idle: { label: 'Idle', tone: 'warn' },
  'n/a': { label: '', tone: 'neutral' },
};

export default function ProjectsPage() {
  const projects = useCollection<Project>('projects');
  const tasks = useCollection<Task>('tasks');
  const milestones = useCollection<Milestone>('milestones');
  const log = useCollection<DevLogEntry>('devLog');
  const time = useCollection<TimeEntry>('timeEntries');
  const [filter, setFilter] = useState<'active' | 'all' | 'done'>('active');
  const [adding, setAdding] = useState(false);
  const ref = today();
  const list = useMemo(
    () =>
      projects
        .filter((p) => (filter === 'all' ? true : filter === 'active' ? ['idea', 'planning', 'active', 'paused'].includes(p.status) : ['shipped', 'archived'].includes(p.status)))
        .map((p) => ({ p, h: projectHealth(p, tasks, milestones, log, time, ref) }))
        .sort((a, b) => ['critical', 'high', 'medium', 'low'].indexOf(a.p.priority) - ['critical', 'high', 'medium', 'low'].indexOf(b.p.priority) || a.p.name.localeCompare(b.p.name)),
    [projects, tasks, milestones, log, time, filter, ref],
  );

  return (
    <>
      <PageHeader
        eyebrow="Build"
        title="Projects"
        subtitle="Software, games and business projects with tasks, milestones, releases and a decision log."
        actions={
          <>
            <Segmented value={filter} onChange={setFilter} options={[{ value: 'active', label: 'Active' }, { value: 'done', label: 'Shipped' }, { value: 'all', label: 'All' }]} />
            <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>
              Project
            </Button>
          </>
        }
      />
      {!projects.length ? (
        <EmptyState icon={Layers} title="No projects yet" body="Create a project to manage its tasks on a board, plan milestones and releases, log decisions and risks, and track time." action={<Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>New project</Button>} />
      ) : !list.length ? (
        <EmptyState compact title="No projects match this filter" />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {list.map(({ p, h }) => (
            <button key={p.id} type="button" onClick={() => navigate(`/projects/${p.id}`)} className="panel group flex flex-col gap-3 p-4 text-left transition-colors hover:border-line-strong">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="h-8 w-1.5 shrink-0 rounded-full" style={{ background: p.color || 'var(--z-accent)' }} />
                  <div className="min-w-0">
                    <div className="truncate text-[14.5px] font-semibold">{p.name}</div>
                    <div className="truncate text-xs text-faint">{p.description || p.kind}</div>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <Badge tone={p.status === 'active' ? 'accent' : p.status === 'shipped' ? 'pos' : 'neutral'}>{PROJECT_STATUS[p.status]}</Badge>
                  {HEALTH_BADGE[h.state].label ? <Badge tone={HEALTH_BADGE[h.state].tone} dot>{HEALTH_BADGE[h.state].label}</Badge> : null}
                </div>
              </div>
              <div>
                <div className="mb-1 flex justify-between text-xs text-faint">
                  <span>{h.done}/{h.total} tasks</span>
                  <span>{formatPercent(h.progress, 0)}</span>
                </div>
                <Progress value={h.progress} tone="accent" />
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted">
                {h.nextMilestone ? (
                  <span className="inline-flex items-center gap-1">
                    <CalendarClock size={12} /> {h.nextMilestone.title}
                    {h.nextMilestone.dueDate ? ` · ${relativeDays(h.nextMilestone.dueDate, ref)}` : ''}
                  </span>
                ) : null}
                {h.overdue ? (
                  <span className="inline-flex items-center gap-1 text-neg">
                    <AlertTriangle size={12} /> {h.overdue} overdue
                  </span>
                ) : null}
                {h.blockers ? <span className="text-neg">{h.blockers} blocker{h.blockers > 1 ? 's' : ''}</span> : null}
                {h.minutes30 ? (
                  <span className="inline-flex items-center gap-1">
                    <Clock size={12} /> {Math.round(h.minutes30 / 60)}h / 30d
                  </span>
                ) : null}
                {p.repo ? (
                  <span className="inline-flex items-center gap-1">
                    <GitBranch size={12} /> repo
                  </span>
                ) : null}
              </div>
              <div className="mt-auto flex justify-between text-[11.5px] text-faint">
                <span>{p.dueDate ? `Target ${formatDate(p.dueDate, 'short')}` : 'No target date'}</span>
                <span>{h.lastActivity ? `Active ${relativeDays(h.lastActivity, ref)}` : 'No activity yet'}</span>
              </div>
            </button>
          ))}
        </div>
      )}
      <RecordDialog open={adding} onClose={() => setAdding(false)} collection="projects" fields={projectFields} title="Project" onSaved={(id) => navigate(`/projects/${id}`)} />
    </>
  );
}
