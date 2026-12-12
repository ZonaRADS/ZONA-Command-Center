import { useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, Circle, CircleDot, ListTodo, Plus, Repeat } from 'lucide-react';
import { cn } from '@/lib/cn';
import { addDays, formatDate, relativeDays, today } from '@/lib/dates';
import { store, useCollection } from '@/data/store';
import type { Project, Task, WithId } from '@/data/types';
import { sortTasks } from '@/domain/work';
import { CollectionView, type Column } from '@/components/crud/CollectionView';
import { RecordDialog } from '@/components/crud/fields';
import { Badge, EmptyState, PageHeader, Panel, Tabs } from '@/components/ui/primitives';
import { Input } from '@/components/ui/form';
import { TASK_PRIORITY, TASK_STATUS, taskFields } from '@/modules/schemas';
import { useTab } from '@/modules/common';
import { TaskBoard } from './TaskBoard';
import { completeTask, reopenTask } from './taskActions';

const TABS = ['today', 'upcoming', 'board', 'all'] as const;
const LABELS = { today: 'Today', upcoming: 'Upcoming', board: 'Board', all: 'All tasks' };
const PRIORITY_TONE = { urgent: 'neg', high: 'warn', medium: 'info', low: 'neutral' } as const;

export default function TasksPage() {
  const tasks = useCollection<Task>('tasks');
  const [tab, setTab] = useTab(TABS, 'today');
  const [title, setTitle] = useState('');
  const ref = today();
  const open = tasks.filter((t) => t.status !== 'done');

  const quickAdd = () => {
    const t = title.trim();
    if (!t) return;
    store.create<Task>('tasks', { title: t.slice(0, 200), status: 'todo', priority: 'medium', kind: 'task', due: tab === 'today' ? ref : undefined });
    setTitle('');
  };

  return (
    <>
      <PageHeader eyebrow="Organize" title="Tasks" subtitle={`${open.length} open · ${open.filter((t) => t.due && t.due < ref).length} overdue`}>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            quickAdd();
          }}
        >
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tab === 'today' ? 'Add a task for today… (Enter)' : 'Add a task… (Enter)'} aria-label="New task title" maxLength={200} />
        </form>
        <Tabs value={tab} onChange={setTab} tabs={TABS.map((t) => ({ value: t, label: LABELS[t] }))} />
      </PageHeader>
      <div key={tab} className="animate-fade-in">
        {tab === 'today' && <TodayView tasks={tasks} />}
        {tab === 'upcoming' && <UpcomingView tasks={tasks} />}
        {tab === 'board' && <TaskBoard tasks={tasks} />}
        {tab === 'all' && <AllView />}
      </div>
    </>
  );
}

export function TaskRow({ t, onOpen, projectName }: { t: WithId<Task>; onOpen: () => void; projectName?: string }) {
  const ref = today();
  const done = t.status === 'done';
  const overdue = !done && t.due && t.due < ref;
  return (
    <li className="group flex items-start gap-3 px-4 py-2.5 transition-[background,box-shadow] duration-200 hover:bg-hover hover:shadow-[inset_2px_0_0_var(--z-accent)] sm:px-5">
      <button type="button" aria-label={done ? `Reopen ${t.title}` : `Complete ${t.title}`} className="mt-0.5 shrink-0 text-faint transition-[color,transform] duration-200 ease-[var(--ease-spring)] hover:scale-110 hover:text-pos active:scale-90" onClick={() => (done ? reopenTask(t) : completeTask(t))}>
        {done ? <CheckCircle2 size={18} className="check-pop text-pos drop-shadow-[0_0_6px_var(--z-pos)]" /> : t.status === 'doing' ? <CircleDot size={18} className="text-info" /> : <Circle size={18} />}
      </button>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <div className={cn('text-[13.5px] font-medium', done && 'text-muted line-through')}>{t.title}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-faint">
          {t.due ? (
            <span className={cn('inline-flex items-center gap-1', overdue && 'text-neg')}>
              <CalendarDays size={11} /> {relativeDays(t.due, ref)}
            </span>
          ) : null}
          {projectName ? <span>{projectName}</span> : null}
          {t.recurrence ? (
            <span className="inline-flex items-center gap-1">
              <Repeat size={11} /> {t.recurrence}
            </span>
          ) : null}
          {t.labels?.map((l) => <span key={l}>#{l}</span>)}
        </div>
      </button>
      {t.priority !== 'medium' && t.priority !== 'low' ? <Badge tone={PRIORITY_TONE[t.priority]}>{TASK_PRIORITY[t.priority]}</Badge> : null}
    </li>
  );
}

function useProjectNames() {
  const projects = useCollection<Project>('projects');
  return useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);
}

function TodayView({ tasks }: { tasks: WithId<Task>[] }) {
  const ref = today();
  const names = useProjectNames();
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const overdue = sortTasks(tasks.filter((t) => t.status !== 'done' && t.due && t.due < ref));
  const due = sortTasks(tasks.filter((t) => t.status !== 'done' && t.due === ref));
  const doing = sortTasks(tasks.filter((t) => t.status === 'doing' && (!t.due || t.due > ref)));
  const doneToday = tasks.filter((t) => t.status === 'done' && t.completedAt && t.completedAt > Date.now() - 18 * 3600_000);
  const groups = [
    { title: 'Overdue', items: overdue, tone: 'text-neg' },
    { title: 'Due today', items: due, tone: '' },
    { title: 'In progress', items: doing, tone: '' },
    { title: 'Completed recently', items: doneToday, tone: 'text-pos' },
  ].filter((g) => g.items.length);
  return (
    <>
      {!groups.length ? (
        <EmptyState icon={ListTodo} title="Nothing due today" body="Add a task above, or plan ahead in Upcoming. Tasks with a due date of today and anything overdue appear here." />
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map((g) => (
            <Panel key={g.title} title={<span className={g.tone}>{g.title} <span className="ml-1 text-xs font-normal text-faint">{g.items.length}</span></span>} padded={false}>
              <ul className="divide-y divide-line">
                {g.items.map((t) => (
                  <TaskRow key={t.id} t={t} onOpen={() => setEditing(t.id)} projectName={t.projectId ? names.get(t.projectId) : undefined} />
                ))}
              </ul>
            </Panel>
          ))}
        </div>
      )}
      <RecordDialog open={editing !== undefined} onClose={() => setEditing(undefined)} collection="tasks" fields={taskFields} title="Task" recordId={editing} />
    </>
  );
}

function UpcomingView({ tasks }: { tasks: WithId<Task>[] }) {
  const ref = today();
  const names = useProjectNames();
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [defaults, setDefaults] = useState<Record<string, unknown>>({});
  const days = Array.from({ length: 14 }, (_, i) => addDays(ref, i + 1));
  const later = sortTasks(tasks.filter((t) => t.status !== 'done' && t.due && t.due > days[days.length - 1]!));
  const someday = sortTasks(tasks.filter((t) => t.status !== 'done' && !t.due));
  return (
    <div className="flex flex-col gap-4">
      {days.map((d) => {
        const items = sortTasks(tasks.filter((t) => t.status !== 'done' && t.due === d));
        return (
          <Panel
            key={d}
            title={formatDate(d, 'weekday')}
            subtitle={relativeDays(d, ref)}
            padded={false}
            actions={
              <button
                type="button"
                aria-label={`Add task on ${formatDate(d)}`}
                className="flex h-7 w-7 items-center justify-center rounded-md text-faint hover:bg-hover hover:text-fg"
                onClick={() => {
                  setDefaults({ due: d });
                  setEditing(null);
                }}
              >
                <Plus size={15} />
              </button>
            }
          >
            {items.length ? (
              <ul className="divide-y divide-line">
                {items.map((t) => (
                  <TaskRow key={t.id} t={t} onOpen={() => setEditing(t.id)} projectName={t.projectId ? names.get(t.projectId) : undefined} />
                ))}
              </ul>
            ) : (
              <p className="px-5 pb-3 text-xs text-faint">Nothing scheduled</p>
            )}
          </Panel>
        );
      })}
      {[
        ['Later', later],
        ['No due date', someday],
      ].map(([title, items]) =>
        (items as WithId<Task>[]).length ? (
          <Panel key={title as string} title={<>{title as string} <span className="ml-1 text-xs font-normal text-faint">{(items as WithId<Task>[]).length}</span></>} padded={false}>
            <ul className="divide-y divide-line">
              {(items as WithId<Task>[]).slice(0, 100).map((t) => (
                <TaskRow key={t.id} t={t} onOpen={() => setEditing(t.id)} projectName={t.projectId ? names.get(t.projectId) : undefined} />
              ))}
            </ul>
          </Panel>
        ) : null,
      )}
      <RecordDialog open={editing !== undefined} onClose={() => setEditing(undefined)} collection="tasks" fields={taskFields} title="Task" recordId={editing} defaults={defaults} />
    </div>
  );
}

function AllView() {
  const names = useProjectNames();
  const projects = useCollection<Project>('projects');
  const ref = today();
  const columns: Column<Task>[] = [
    { key: 'title', label: 'Task', render: (t) => <span className={t.status === 'done' ? 'text-muted line-through' : 'font-medium'}>{t.title}</span>, sortValue: (t) => t.title.toLowerCase() },
    { key: 'status', label: 'Status', render: (t) => <Badge tone={t.status === 'done' ? 'pos' : t.status === 'doing' ? 'info' : 'neutral'}>{TASK_STATUS[t.status]}</Badge> },
    { key: 'priority', label: 'Priority', render: (t) => <Badge tone={PRIORITY_TONE[t.priority]}>{TASK_PRIORITY[t.priority]}</Badge>, sortValue: (t) => ['urgent', 'high', 'medium', 'low'].indexOf(t.priority), hideOnMobile: true },
    { key: 'project', label: 'Project', render: (t) => <span className="text-muted">{t.projectId ? names.get(t.projectId) : '—'}</span>, sortValue: (t) => (t.projectId ? names.get(t.projectId) : ''), csv: (t) => (t.projectId ? names.get(t.projectId) : ''), hideOnMobile: true },
    { key: 'due', label: 'Due', render: (t) => (t.due ? <span className={t.status !== 'done' && t.due < ref ? 'text-neg' : 'text-muted'}>{formatDate(t.due, 'short')}</span> : '—'), sortValue: (t) => t.due ?? '9999' },
  ];
  return (
    <CollectionView<Task>
      collection="tasks"
      title="Task"
      plural="Tasks"
      fields={taskFields}
      columns={columns}
      defaultSort={{ key: 'due', dir: 'asc' }}
      search={(t) => `${t.title} ${t.notes ?? ''} ${(t.labels ?? []).join(' ')}`}
      filters={[
        { key: 'status', label: 'Statuses', options: Object.entries(TASK_STATUS).map(([value, label]) => ({ value, label })), get: (t) => t.status },
        { key: 'project', label: 'Projects', options: projects.map((p) => ({ value: p.id, label: p.name })), get: (t) => t.projectId },
      ]}
      mobileRow={(t) => ({ title: t.title, subtitle: `${TASK_STATUS[t.status]}${t.due ? ` · ${formatDate(t.due, 'short')}` : ''}`, right: <Badge tone={PRIORITY_TONE[t.priority]}>{t.priority}</Badge> })}
      emptyIcon={ListTodo}
    />
  );
}
