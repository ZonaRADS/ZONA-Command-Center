import { useSyncExternalStore } from 'react';
import { CalendarPlus, CheckSquare, NotebookPen, Receipt, ShoppingBag, Timer, Wallet } from 'lucide-react';
import { useCollection } from '@/data/store';
import type { Business } from '@/data/types';
import type { CollectionName } from '@shared/protocol';
import type { FieldDef } from '@/components/crud/fields';
import { RecordDialog } from '@/components/crud/fields';
import { Dialog } from '@/components/ui/overlay';
import type { IconType } from '@/components/ui/primitives';
import { eventFields, noteFields, saleFields, taskFields, timeEntryFields, transactionFields, bizExpenseFields } from '@/modules/schemas';
import { normalizeTxDraft } from '@/modules/finance/txUtils';

export type QuickAddId = 'transaction' | 'task' | 'note' | 'event' | 'sale' | 'bizExpense' | 'time';

export const QUICK_ADD_ITEMS: { id: QuickAddId; label: string; icon: IconType; hint?: string; collection: CollectionName; fields: () => FieldDef[] }[] = [
  { id: 'transaction', label: 'Transaction', icon: Wallet, collection: 'transactions', fields: transactionFields },
  { id: 'task', label: 'Task', icon: CheckSquare, collection: 'tasks', fields: () => taskFields },
  { id: 'note', label: 'Note', icon: NotebookPen, collection: 'notes', fields: () => noteFields },
  { id: 'event', label: 'Event', icon: CalendarPlus, collection: 'events', fields: () => eventFields },
  { id: 'sale', label: 'Sale', icon: ShoppingBag, collection: 'sales', fields: () => saleFields() },
  { id: 'bizExpense', label: 'Business expense', icon: Receipt, collection: 'bizExpenses', fields: () => bizExpenseFields() },
  { id: 'time', label: 'Time entry', icon: Timer, collection: 'timeEntries', fields: () => timeEntryFields },
];

let current: QuickAddId | 'menu' | null = null;
const listeners = new Set<() => void>();
export function openQuickAdd(id?: QuickAddId) {
  current = id ?? 'menu';
  listeners.forEach((f) => f());
}
function close() {
  current = null;
  listeners.forEach((f) => f());
}

export function QuickAddHost() {
  const which = useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => current,
  );
  const businesses = useCollection<Business>('businesses');
  const item = QUICK_ADD_ITEMS.find((q) => q.id === which);
  const defaultBiz = businesses.find((b) => b.status === 'active')?.id;
  return (
    <>
      <Dialog open={which === 'menu'} onClose={close} title="Quick add" size="sm">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {QUICK_ADD_ITEMS.map((q) => {
            const Icon = q.icon;
            return (
              <button key={q.id} type="button" onClick={() => openQuickAdd(q.id)} className="group flex flex-col items-center gap-2 rounded-xl border border-line bg-[linear-gradient(170deg,rgb(var(--z-glow-rgb)/0.08),var(--z-raised)_60%)] px-2 py-4 text-[12.5px] font-medium text-fg transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-[rgb(var(--z-glow-rgb)/0.4)] hover:shadow-[0_10px_30px_-12px_rgb(var(--z-glow-rgb)/0.7)] active:scale-[0.97] active:bg-press">
                <Icon size={20} className="text-accent transition-transform duration-300 ease-[var(--ease-spring)] group-hover:scale-125 group-hover:drop-shadow-[0_0_6px_rgb(var(--z-glow-rgb)/0.8)]" />
                {q.label}
              </button>
            );
          })}
        </div>
      </Dialog>
      {item ? (
        <RecordDialog
          open
          onClose={close}
          collection={item.collection}
          fields={item.fields()}
          title={item.label}
          defaults={item.id === 'sale' || item.id === 'bizExpense' ? { businessId: defaultBiz } : undefined}
          beforeSave={item.id === 'transaction' ? normalizeTxDraft : undefined}
        />
      ) : null}
    </>
  );
}
