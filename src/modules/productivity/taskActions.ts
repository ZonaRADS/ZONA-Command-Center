import { nextOccurrence, parseISO, today } from '@/lib/dates';
import { store } from '@/data/store';
import type { Task, WithId } from '@/data/types';
import { toast } from '@/components/ui/overlay';

/**
 * Completes a task. Recurring tasks spawn their next occurrence (due date advanced by the
 * cadence) so history is kept and the series continues.
 */
export function completeTask(t: WithId<Task>) {
  store.batch(() => {
    store.update<Task>('tasks', t.id, { status: 'done', completedAt: Date.now() });
    if (t.recurrence) {
      const base = t.due ?? today();
      const due = nextOccurrence(base, t.recurrence, parseISO(base).d);
      const { id: _id, _updatedAt: _u, completedAt: _c, ...rest } = t;
      void _id;
      void _u;
      void _c;
      store.create<Task>('tasks', { ...rest, status: 'todo', due });
    }
  });
  toast(t.recurrence ? 'Done — next one scheduled' : 'Task completed', {
    tone: 'success',
    action: { label: 'Undo', run: () => store.update<Task>('tasks', t.id, { status: 'todo', completedAt: undefined }) },
  });
}

export function reopenTask(t: WithId<Task>) {
  store.update<Task>('tasks', t.id, { status: 'todo', completedAt: undefined });
}
