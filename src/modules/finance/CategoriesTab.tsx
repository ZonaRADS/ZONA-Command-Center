import { useState } from 'react';
import { Pencil, Plus, Tags } from 'lucide-react';
import { store, useCollection } from '@/data/store';
import type { Category, Transaction } from '@/data/types';
import { DEFAULT_CATEGORIES } from '@/domain/finance';
import { RecordDialog } from '@/components/crud/fields';
import { Badge, Button, Dot, IconButton, Panel } from '@/components/ui/primitives';
import { categoryFields } from '@/modules/schemas';
import { useCategories } from '@/data/hooks';

/** Built-in categories are virtual until edited; editing one stores an override with the same id. */
export function CategoriesTab() {
  const cats = useCategories(true);
  const txs = useCollection<Transaction>('transactions');
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const usage = new Map<string, number>();
  for (const t of txs) if (t.categoryId) usage.set(t.categoryId, (usage.get(t.categoryId) ?? 0) + 1);

  const ensureStored = (id: string) => {
    if (!store.get('categories', id)) {
      const def = DEFAULT_CATEGORIES.find((c) => c.id === id);
      if (def) {
        const { id: _omit, ...data } = def;
        void _omit;
        store.put<Category>('categories', id, data);
      }
    }
    setEditing(id);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button variant="primary" icon={Plus} onClick={() => setEditing(null)}>
          Add category
        </Button>
      </div>
      {(['expense', 'income'] as const).map((kind) => (
        <Panel key={kind} title={kind === 'expense' ? 'Spending categories' : 'Income categories'} icon={Tags} padded={false}>
          <ul className="divide-y divide-line">
            {cats
              .filter((c) => c.kind === kind)
              .map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                  <Dot color={c.color} className="h-2.5 w-2.5" />
                  <span className="flex-1 truncate text-[13.5px]">{c.name}</span>
                  {c.archived ? <Badge>Archived</Badge> : null}
                  {c.group ? <Badge>{c.group}</Badge> : null}
                  <span className="num w-20 text-right text-xs text-faint">{usage.get(c.id) ?? 0} uses</span>
                  <IconButton size="xs" icon={Pencil} label={`Edit ${c.name}`} onClick={() => ensureStored(c.id)} />
                </li>
              ))}
          </ul>
        </Panel>
      ))}
      <p className="text-xs text-faint">Archive a category to hide it from pickers while keeping its history. Deleting a custom category keeps its transactions; they show as “Unknown category” until recategorized. Deleting an edited built-in category restores the default.</p>
      <RecordDialog open={editing !== undefined} onClose={() => setEditing(undefined)} collection="categories" fields={categoryFields} title="Category" recordId={editing} />
    </div>
  );
}
