import { useMemo, useState } from 'react';
import { Pencil, Plus, Tags, Wand2, X } from 'lucide-react';
import { store, useCollection } from '@/data/store';
import type { Category, Transaction } from '@/data/types';
import { DEFAULT_CATEGORIES, ruleMatches } from '@/domain/finance';
import { updateSettings, useSettings } from '@/data/settings';
import { confirm, toast } from '@/components/ui/overlay';
import { Field, Input, Select } from '@/components/ui/form';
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
      <RulesPanel />
      <p className="text-xs text-faint">Archive a category to hide it from pickers while keeping its history. Deleting a custom category keeps its transactions; they show as “Unknown category” until recategorized. Deleting an edited built-in category restores the default.</p>
      <RecordDialog open={editing !== undefined} onClose={() => setEditing(undefined)} collection="categories" fields={categoryFields} title="Category" recordId={editing} />
    </div>
  );
}

/** "Payee contains … → category" rules. Used by CSV import and applied on demand to uncategorized rows. */
function RulesPanel() {
  const settings = useSettings();
  const rules = useMemo(() => settings.categoryRules ?? [], [settings.categoryRules]);
  const cats = useCategories(false);
  const txs = useCollection<Transaction>('transactions');
  const [match, setMatch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const kindOf = (id: string) => cats.find((c) => c.id === id)?.kind;
  const pending = useMemo(() => ruleMatches(txs, rules, (id) => cats.find((c) => c.id === id)?.kind), [txs, rules, cats]);

  const add = () => {
    const m = match.trim();
    if (m.length < 2) return setError('Enter at least 2 characters of the payee text.');
    if (!categoryId) return setError('Choose a category.');
    if (rules.some((r) => r.match.toLowerCase() === m.toLowerCase())) return setError('A rule for that text already exists.');
    updateSettings({ categoryRules: [...rules, { match: m.slice(0, 60), categoryId }] });
    setMatch('');
    setError(null);
  };
  const apply = async () => {
    const ok = await confirm({ title: `Categorize ${pending.length} transactions?`, body: 'Only uncategorized transactions are changed. Transactions you already categorized keep their category.', confirmLabel: 'Categorize' });
    if (!ok) return;
    store.batch(() => {
      for (const p of pending) store.update<Transaction>('transactions', p.id, { categoryId: p.categoryId });
    });
    toast(`Categorized ${pending.length} transactions`, { tone: 'success' });
  };

  return (
    <Panel
      title="Auto-categorize rules"
      subtitle="When a payee contains the text, use the category. Applied to new imports."
      icon={Wand2}
      actions={
        pending.length ? (
          <Button size="sm" onClick={() => void apply()}>
            Apply to {pending.length} uncategorized
          </Button>
        ) : null
      }
    >
      <div className="flex flex-col gap-3">
        {rules.length ? (
          <ul className="flex flex-col gap-1.5">
            {rules.map((r, i) => {
              const c = cats.find((x) => x.id === r.categoryId);
              return (
                <li key={r.match} className="flex items-center gap-2 rounded-md bg-raised px-3 py-2 text-[13px] ring-1 ring-line">
                  <span className="min-w-0 flex-1 truncate">
                    Payee contains <b className="font-mono text-[12.5px]">{r.match}</b> → <Dot color={c?.color} className="mx-1 align-middle" />
                    {c?.name ?? 'Unknown category'}
                  </span>
                  <IconButton size="xs" icon={X} label={`Remove rule ${r.match}`} onClick={() => updateSettings({ categoryRules: rules.filter((_, j) => j !== i) })} />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-[13px] text-muted">No rules yet. Example: payee contains “STARBUCKS” → Dining.</p>
        )}
        <div className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <Field label="Payee contains" error={error}>
            <Input value={match} onChange={(e) => setMatch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="STARBUCKS" maxLength={60} />
          </Field>
          <Field label="Category">
            <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} placeholder="Choose…" options={cats.filter((c) => !c.archived).map((c) => ({ value: c.id, label: `${c.name} (${kindOf(c.id) === 'income' ? 'income' : 'spending'})` }))} />
          </Field>
          <Button icon={Plus} onClick={add}>
            Add rule
          </Button>
        </div>
      </div>
    </Panel>
  );
}
