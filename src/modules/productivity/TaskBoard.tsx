import { useState } from 'react';
import { Bug, CalendarDays, Plus, Repeat, Sparkles, Wrench } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatDate, today } from '@/lib/dates';
import { store } from '@/data/store';
import type { Task, TaskStatus, WithId } from '@/data/types';
import { PRIORITY_RANK } from '@/domain/work';
import { RecordDialog } from '@/components/crud/fields';
import { Badge } from '@/components/ui/primitives';
import { TASK_STATUS, taskFields } from '@/modules/schemas';
import { completeTask } from './taskActions';

const COLUMNS: TaskStatus[] = ['backlog', 'todo', 'doing', 'review', 'done'];
const PRIORITY_TONE = { urgent: 'neg', high: 'warn', medium: 'info', low: 'neutral' } as const;
const KIND_ICON = { bug: Bug, feature: Sparkles, chore: Wrench, task: null } as const;

/** Kanban board. Drag cards between columns on desktop; on touch, open a card and change its status. */
export function TaskBoard({ tasks, projectId }: { tasks: WithId<Task>[]; projectId?: string }) {
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [defaults, setDefaults] = useState<Record<string, unknown>>({});
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const ref = today();

  const move = (id: string, status: TaskStatus) => {
    const t = tasks.find((x) => x.id === id);
    if (!t || t.status === status) return;
    if (status === 'done') completeTask(t);
    else store.update<Task>('tasks', id, { status, completedAt: undefined });
  };

  return (
    <>
      <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        {COLUMNS.map((col) => {
          const items = tasks
            .filter((t) => t.status === col)
            .sort((a, b) => (col === 'done' ? (b.completedAt ?? 0) - (a.completedAt ?? 0) : PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || (a.due ?? '9999').localeCompare(b.due ?? '9999')));
          return (
            <section
              key={col}
              aria-label={TASK_STATUS[col]}
              className={cn('flex w-[78vw] max-w-[300px] shrink-0 snap-start flex-col rounded-[14px] border border-line bg-panel/60 sm:w-[280px]', over === col && 'border-accent/60 bg-accent-soft')}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(col);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={() => {
                if (drag) move(drag, col);
                setDrag(null);
                setOver(null);
              }}
            >
              <header className="flex items-center justify-between px-3 pb-2 pt-3">
                <span className="text-[12.5px] font-semibold text-muted">
                  {TASK_STATUS[col]} <span className="num ml-1 text-faint">{items.length}</span>
                </span>
                <button
                  type="button"
                  aria-label={`Add task to ${TASK_STATUS[col]}`}
                  className="flex h-6 w-6 items-center justify-center rounded-md text-faint hover:bg-hover hover:text-fg"
                  onClick={() => {
                    setDefaults({ status: col, ...(projectId ? { projectId } : {}) });
                    setEditing(null);
                  }}
                >
                  <Plus size={14} />
                </button>
              </header>
              <div className="flex max-h-[62vh] min-h-[80px] flex-col gap-2 overflow-y-auto px-2 pb-2">
                {items.slice(0, col === 'done' ? 30 : 200).map((t) => {
                  const KindIcon = KIND_ICON[t.kind];
                  const overdue = t.status !== 'done' && t.due && t.due < ref;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      draggable
                      onDragStart={() => setDrag(t.id)}
                      onDragEnd={() => setDrag(null)}
                      onClick={() => setEditing(t.id)}
                      className={cn('rounded-lg border border-line bg-raised p-2.5 text-left shadow-sm transition-colors hover:border-line-strong', drag === t.id && 'opacity-40')}
                    >
                      <div className={cn('text-[13px] font-medium leading-snug', t.status === 'done' && 'text-muted line-through')}>{t.title}</div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <Badge tone={PRIORITY_TONE[t.priority]}>{t.priority}</Badge>
                        {KindIcon ? <KindIcon size={12} className="text-faint" aria-label={t.kind} /> : null}
                        {t.recurrence ? <Repeat size={12} className="text-faint" aria-label="Repeats" /> : null}
                        {t.due ? (
                          <span className={cn('inline-flex items-center gap-1 text-[11px]', overdue ? 'text-neg' : 'text-faint')}>
                            <CalendarDays size={11} /> {formatDate(t.due, 'short')}
                          </span>
                        ) : null}
                        {t.labels?.slice(0, 2).map((l) => (
                          <span key={l} className="text-[11px] text-faint">
                            #{l}
                          </span>
                        ))}
                      </div>
                    </button>
                  );
                })}
                {!items.length ? <div className="rounded-lg border border-dashed border-line px-3 py-6 text-center text-xs text-faint">Drop tasks here</div> : null}
              </div>
            </section>
          );
        })}
      </div>
      <RecordDialog
        open={editing !== undefined}
        onClose={() => setEditing(undefined)}
        collection="tasks"
        fields={taskFields}
        title="Task"
        recordId={editing}
        defaults={defaults}
        beforeSave={(d, existing) => (d.status === 'done' && existing?.status !== 'done' ? { ...d, completedAt: Date.now() } : d.status !== 'done' ? { ...d, completedAt: undefined } : d)}
      />
    </>
  );
}
