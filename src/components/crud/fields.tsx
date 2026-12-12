/**
 * Schema-driven record forms. Departments describe their fields once; the same definition
 * powers create/edit dialogs, tables, CSV import/export and search.
 */
import { type ReactNode, useLayoutEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { CollectionName } from '@shared/protocol';
import { cn } from '@/lib/cn';
import { today } from '@/lib/dates';
import { store, useCollection } from '@/data/store';
import { Button, Switch } from '@/components/ui/primitives';
import { Dialog, confirm, toast } from '@/components/ui/overlay';
import { Field, Input, MoneyInput, NumberInput, Rating, Select, TagsInput, Textarea } from '@/components/ui/form';

export type FieldType = 'text' | 'textarea' | 'number' | 'money' | 'date' | 'time' | 'select' | 'tags' | 'boolean' | 'rating' | 'url' | 'percent' | 'color' | 'ref' | 'weekdays';

export interface Option {
  value: string;
  label: string;
}

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  options?: Option[];
  ref?: CollectionName;
  refLabel?: string;
  refFilter?: (r: Record<string, unknown>) => boolean;
  required?: boolean;
  placeholder?: string;
  hint?: string;
  span?: 1 | 2;
  min?: number;
  max?: number;
  step?: number;
  allowNegative?: boolean;
  default?: unknown | (() => unknown);
  showIf?: (draft: Record<string, unknown>) => boolean;
  numberType?: 'int' | 'float';
}

export const dateDefault = () => today();

export function defaultsFor(fields: FieldDef[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (f.default !== undefined) out[f.key] = typeof f.default === 'function' ? (f.default as () => unknown)() : f.default;
    else if (f.type === 'boolean') out[f.key] = false;
    else if (f.type === 'tags') out[f.key] = [];
    else if (f.type === 'select' && f.required && f.options?.[0]) out[f.key] = f.options[0].value;
  }
  return { ...out, ...extra };
}

export function validate(fields: FieldDef[], draft: Record<string, unknown>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of fields) {
    if (f.showIf && !f.showIf(draft)) continue;
    const v = draft[f.key];
    const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0 && f.required);
    if (f.required && empty) errors[f.key] = `${f.label} is required`;
    if ((f.type === 'number' || f.type === 'money' || f.type === 'percent') && typeof v === 'number') {
      if (f.min !== undefined && v < f.min) errors[f.key] = `Minimum ${f.min}`;
      if (f.max !== undefined && v > f.max) errors[f.key] = `Maximum ${f.max}`;
    }
    if (f.type === 'url' && typeof v === 'string' && v && !/^https?:\/\//i.test(v)) errors[f.key] = 'Use a full https:// link';
  }
  return errors;
}

/** Removes empty optional values so records stay compact. */
export function clean(draft: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(draft)) {
    if (k === 'id' || k === '_updatedAt') continue;
    if (v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v))) continue;
    out[k] = typeof v === 'string' ? v.slice(0, 20000) : v;
  }
  return out;
}

function RefSelect({ def, value, onChange }: { def: FieldDef; value: unknown; onChange: (v: unknown) => void }) {
  const rows = useCollection<Record<string, unknown>>(def.ref!);
  const options = useMemo(
    () =>
      rows
        .filter((r) => (def.refFilter ? def.refFilter(r) : true))
        .map((r) => ({ value: r.id, label: String(r[def.refLabel ?? 'name'] ?? r.title ?? r.id) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [rows, def],
  );
  return <Select value={String(value ?? '')} onChange={(e) => onChange(e.target.value || undefined)} options={options} placeholder={def.required ? 'Select…' : 'None'} />;
}

export function FieldInput({ def, value, onChange }: { def: FieldDef; value: unknown; onChange: (v: unknown) => void }) {
  switch (def.type) {
    case 'text':
      return <Input value={String(value ?? '')} placeholder={def.placeholder} onChange={(e) => onChange(e.target.value)} maxLength={300} />;
    case 'url':
      return <Input type="url" inputMode="url" value={String(value ?? '')} placeholder={def.placeholder ?? 'https://'} onChange={(e) => onChange(e.target.value.trim())} />;
    case 'textarea':
      return <Textarea value={String(value ?? '')} placeholder={def.placeholder} onChange={(e) => onChange(e.target.value)} rows={4} />;
    case 'number':
      return (
        <NumberInput
          value={typeof value === 'number' ? value : null}
          onChange={(v) => onChange(v === null ? undefined : def.numberType === 'int' ? Math.round(v) : v)}
          min={def.min}
          max={def.max}
          step={def.step ?? 'any'}
          placeholder={def.placeholder}
        />
      );
    case 'percent':
      return (
        <div className="relative">
          <NumberInput
            value={typeof value === 'number' ? Math.round(value * 10000) / 100 : null}
            onChange={(v) => onChange(v === null ? undefined : v / 100)}
            step="any"
            className="pr-8"
            placeholder={def.placeholder}
          />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-faint">%</span>
        </div>
      );
    case 'money':
      return <MoneyInput value={typeof value === 'number' ? value : null} onChange={(v) => onChange(v ?? undefined)} allowNegative={def.allowNegative} placeholder={def.placeholder ?? '0.00'} />;
    case 'date':
      return <Input type="date" value={String(value ?? '')} onChange={(e) => onChange(e.target.value || undefined)} />;
    case 'time':
      return <Input type="time" value={String(value ?? '')} onChange={(e) => onChange(e.target.value || undefined)} />;
    case 'select':
      return <Select value={String(value ?? '')} onChange={(e) => onChange(e.target.value || undefined)} options={def.options ?? []} placeholder={def.required ? undefined : (def.placeholder ?? 'None')} />;
    case 'ref':
      return <RefSelect def={def} value={value} onChange={onChange} />;
    case 'tags':
      return <TagsInput value={Array.isArray(value) ? (value as string[]) : []} onChange={onChange} placeholder={def.placeholder} />;
    case 'boolean':
      return <Switch checked={!!value} onChange={onChange} />;
    case 'rating':
      return <Rating value={typeof value === 'number' ? value : 0} onChange={onChange} max={def.max ?? 5} />;
    case 'weekdays': {
      const sel = Array.isArray(value) ? (value as number[]) : [];
      return (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={def.label}>
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => (
            <button
              key={d}
              type="button"
              aria-pressed={sel.includes(i)}
              onClick={() => onChange(sel.includes(i) ? sel.filter((x) => x !== i) : [...sel, i].sort())}
              className={cn('h-8 min-w-11 rounded-lg border px-2 text-xs font-medium transition-colors', sel.includes(i) ? 'border-transparent bg-accent-soft text-accent' : 'border-line text-muted hover:text-fg')}
            >
              {d}
            </button>
          ))}
        </div>
      );
    }
    case 'color':
      return (
        <div className="flex flex-wrap gap-2">
          {['#FF9FD2', '#C3ADFF', '#60A5FA', '#34D399', '#FBBF24', '#F87171', '#F472B6', '#22D3EE', '#FB923C', '#94A3B8'].map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Color ${c}`}
              onClick={() => onChange(c)}
              className={cn('h-7 w-7 rounded-full ring-offset-2 ring-offset-[var(--z-overlay)] transition-transform hover:scale-110', value === c && 'ring-2 ring-fg')}
              style={{ background: c }}
            />
          ))}
        </div>
      );
  }
}

export function RecordForm({ fields, draft, setDraft, errors }: { fields: FieldDef[]; draft: Record<string, unknown>; setDraft: (d: Record<string, unknown>) => void; errors: Record<string, string> }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fields
        .filter((f) => !f.showIf || f.showIf(draft))
        .map((f) => (
          <Field key={f.key} label={f.type === 'boolean' ? undefined : f.label} hint={f.hint} error={errors[f.key]} required={f.required} className={cn((f.span === 2 || f.type === 'textarea' || f.type === 'tags') && 'sm:col-span-2')}>
            {f.type === 'boolean' ? (
              <Switch checked={!!draft[f.key]} onChange={(v) => setDraft({ ...draft, [f.key]: v })} label={f.label} description={f.hint} />
            ) : (
              <FieldInput def={f} value={draft[f.key]} onChange={(v) => setDraft({ ...draft, [f.key]: v })} />
            )}
          </Field>
        ))}
    </div>
  );
}

export interface RecordDialogProps {
  open: boolean;
  onClose: () => void;
  collection: CollectionName;
  fields: FieldDef[];
  title: string;
  recordId?: string | null;
  defaults?: Record<string, unknown>;
  onSaved?: (id: string, data: Record<string, unknown>) => void;
  /** Transform before saving (e.g. derived fields). */
  beforeSave?: (data: Record<string, unknown>, existing?: Record<string, unknown>) => Record<string, unknown>;
  extraValidate?: (data: Record<string, unknown>) => Record<string, string>;
  children?: (draft: Record<string, unknown>, setDraft: (d: Record<string, unknown>) => void) => ReactNode;
  size?: 'sm' | 'md' | 'lg';
  deletable?: boolean;
}

export function RecordDialog({ open, onClose, collection, fields, title, recordId, defaults, onSaved, beforeSave, extraValidate, children, size = 'md', deletable = true }: RecordDialogProps) {
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const existing = recordId ? store.get<Record<string, unknown>>(collection, recordId) : undefined;

  // Layout effect: the draft must be filled before the browser can deliver any input to the newly
  // opened form, otherwise a very fast first keystroke can race the initialisation and drop fields.
  useLayoutEffect(() => {
    if (!open) return;
    setErrors({});
    setDraft(existing ? { ...existing } : defaultsFor(fields, defaults));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, recordId]);

  const save = () => {
    const errs = { ...validate(fields, draft), ...(extraValidate?.(draft) ?? {}) };
    setErrors(errs);
    if (Object.keys(errs).length) return;
    let data = clean(draft);
    if (beforeSave) data = beforeSave(data, existing);
    let id = recordId ?? '';
    if (recordId) store.put(collection, recordId, data);
    else id = store.create(collection, data);
    onSaved?.(id, data);
    toast(recordId ? `${title} updated` : `${title} added`);
    onClose();
  };

  const remove = async () => {
    if (!recordId) return;
    const ok = await confirm({ title: `Delete this ${title.toLowerCase()}?`, body: 'This removes it from every device once synced.', confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    const snapshot = store.get<Record<string, unknown>>(collection, recordId);
    store.remove(collection, recordId);
    onClose();
    toast(`${title} deleted`, {
      tone: 'info',
      action: snapshot
        ? {
            label: 'Undo',
            run: () => {
              const { id: _i, _updatedAt, ...rest } = snapshot;
              store.put(collection, recordId, rest);
            },
          }
        : undefined,
    });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size={size}
      title={recordId ? `Edit ${title.toLowerCase()}` : `New ${title.toLowerCase()}`}
      footer={
        <>
          {recordId && deletable ? (
            <Button variant="ghost" icon={Trash2} onClick={remove} className="mr-auto text-neg hover:text-neg">
              Delete
            </Button>
          ) : null}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save}>
            {recordId ? 'Save changes' : `Add ${title.toLowerCase()}`}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        className="flex flex-col gap-5"
      >
        <RecordForm fields={fields} draft={draft} setDraft={setDraft} errors={errors} />
        {children?.(draft, setDraft)}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
