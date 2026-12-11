import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { store } from '@/data/store';
import type { Tracker, TrackerAgg, TrackerField, TrackerFieldType } from '@/data/types';
import { NUMERIC_TYPES, TRACKER_TEMPLATES, entryNumbers, slugKey, validateTracker } from '@/domain/trackers';
import { Button, IconButton } from '@/components/ui/primitives';
import { Dialog, toast } from '@/components/ui/overlay';
import { Field, Input, Select } from '@/components/ui/form';
import { FieldInput } from '@/components/crud/fields';
import { cn } from '@/lib/cn';

export const FIELD_TYPE_LABELS: Record<TrackerFieldType, string> = {
  number: 'Number',
  currency: 'Currency',
  percent: 'Percent',
  duration: 'Duration (minutes)',
  rating: 'Rating (1–5)',
  boolean: 'Yes / no',
  text: 'Text',
  date: 'Date',
  category: 'Category',
  link: 'Link',
};
export const AGG_LABELS: Record<TrackerAgg, string> = { sum: 'Sum', avg: 'Average', count: 'Count of entries', max: 'Maximum', min: 'Minimum', last: 'Latest' };
const opts = (r: Record<string, string>) => Object.entries(r).map(([value, label]) => ({ value, label }));

type Draft = Tracker;

export function TrackerBuilder({ open, onClose, trackerId, onSaved }: { open: boolean; onClose: () => void; trackerId?: string | null; onSaved?: (id: string) => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sample, setSample] = useState<Record<string, unknown>>({});

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setSample({});
    const existing = trackerId ? store.get<Tracker>('trackers', trackerId) : undefined;
    setDraft(existing ? structuredClone({ name: existing.name, workspace: existing.workspace, color: existing.color, fields: existing.fields, derived: existing.derived, target: existing.target, chartField: existing.chartField, chartAgg: existing.chartAgg }) : null);
  }, [open, trackerId]);

  const fromTemplate = (id: string) => {
    const t = TRACKER_TEMPLATES.find((x) => x.id === id)!;
    setDraft({ name: id === 'blank' ? '' : t.name, workspace: t.workspace, color: '#A78BFA', ...structuredClone(t.tracker) });
  };

  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setField = (i: number, patch: Partial<TrackerField>) => set({ fields: draft!.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const move = <T,>(arr: T[], i: number, dir: -1 | 1) => {
    const a = [...arr];
    const j = i + dir;
    if (j < 0 || j >= a.length) return a;
    [a[i], a[j]] = [a[j]!, a[i]!];
    return a;
  };

  const save = () => {
    if (!draft) return;
    const clean: Draft = {
      ...draft,
      name: draft.name.trim(),
      workspace: draft.workspace.trim() || 'General',
      fields: draft.fields.map((f) => ({ ...f, label: f.label.trim(), options: f.type === 'category' ? (f.options ?? []).map((o) => o.trim()).filter(Boolean) : undefined, unit: f.unit?.trim() || undefined })),
      derived: draft.derived.map((d) => ({ ...d, label: d.label.trim(), expr: d.expr.trim() })),
    };
    const errs = validateTracker(clean);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const data = JSON.parse(JSON.stringify(clean)) as Draft; // drop undefined
    let id = trackerId ?? '';
    if (trackerId) store.update<Tracker>('trackers', trackerId, data);
    else id = store.create<Tracker>('trackers', data);
    toast(trackerId ? 'Tracker updated' : 'Tracker created', { tone: 'success' });
    onSaved?.(id);
    onClose();
  };

  const numericKeys = draft ? [...draft.fields.filter((f) => NUMERIC_TYPES.includes(f.type)).map((f) => ({ key: f.key, label: f.label })), ...draft.derived.map((d) => ({ key: d.key, label: d.label }))] : [];
  const preview = draft ? entryNumbers(draft, { values: sample }) : {};

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      title={trackerId ? 'Edit tracker' : 'New tracker'}
      description={draft ? 'Define fields, formulas, a target and the default chart.' : 'Start from a template or a blank tracker.'}
      footer={
        draft ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={save}>
              {trackerId ? 'Save changes' : 'Create tracker'}
            </Button>
          </>
        ) : null
      }
    >
      {!draft ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {TRACKER_TEMPLATES.map((t) => (
            <button key={t.id} type="button" onClick={() => fromTemplate(t.id)} className="rounded-xl border border-line p-4 text-left transition-colors hover:border-accent hover:bg-hover">
              <div className="text-sm font-medium text-fg">{t.name}</div>
              <div className="mt-1 text-xs text-muted">{t.description}</div>
              <div className="mt-2 text-[11px] text-faint">{t.tracker.fields.map((f) => f.label).join(' · ')}</div>
            </button>
          ))}
        </div>
      ) : (
        <div className="grid gap-6">
          <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto]">
            <Field label="Name" required error={errors.name}>
              <Input value={draft.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} autoFocus />
            </Field>
            <Field label="Workspace" hint="Groups trackers on the list page.">
              <Input value={draft.workspace} onChange={(e) => set({ workspace: e.target.value })} maxLength={40} />
            </Field>
            <Field label="Color">
              <FieldInput def={{ key: 'color', label: 'Color', type: 'color' }} value={draft.color} onChange={(v) => set({ color: v as string })} />
            </Field>
          </div>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Fields</h3>
              <Button size="xs" variant="secondary" icon={Plus} onClick={() => set({ fields: [...draft.fields, { key: slugKey('Field', [...draft.fields.map((f) => f.key), ...draft.derived.map((d) => d.key)]), label: '', type: 'number' }] })}>
                Field
              </Button>
            </div>
            {errors.fields ? <p className="mb-2 text-xs text-neg">{errors.fields}</p> : null}
            <ul className="grid gap-2">
              {draft.fields.map((f, i) => (
                <li key={i} className={cn('grid gap-2 rounded-xl border p-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.8fr)_auto]', errors[`field.${i}`] ? 'border-neg/60' : 'border-line')}>
                  <div>
                    <Input
                      value={f.label}
                      placeholder="Label"
                      aria-label="Field label"
                      onChange={(e) => {
                        const label = e.target.value;
                        const isNew = !trackerId || !store.get<Tracker>('trackers', trackerId)?.fields.some((x) => x.key === f.key);
                        // Keys stay stable once saved so existing entries keep their values.
                        setField(i, isNew ? { label, key: slugKey(label || 'field', [...draft.fields.filter((_, j) => j !== i).map((x) => x.key), ...draft.derived.map((d) => d.key)]) } : { label });
                      }}
                    />
                    <div className="mt-1 font-mono text-[10.5px] text-faint">{f.key}</div>
                  </div>
                  <Select value={f.type} onChange={(e) => setField(i, { type: e.target.value as TrackerFieldType })} options={opts(FIELD_TYPE_LABELS)} aria-label="Field type" />
                  {f.type === 'category' ? (
                    <Input value={(f.options ?? []).join(', ')} onChange={(e) => setField(i, { options: e.target.value.split(',') })} placeholder="Option A, Option B" aria-label="Category options" />
                  ) : f.type === 'number' ? (
                    <Input value={f.unit ?? ''} onChange={(e) => setField(i, { unit: e.target.value })} placeholder="Unit (optional)" aria-label="Unit" maxLength={12} />
                  ) : (
                    <span />
                  )}
                  <div className="flex items-start gap-1">
                    <IconButton label="Move up" icon={ArrowUp} size="sm" onClick={() => set({ fields: move(draft.fields, i, -1) })} disabled={i === 0} />
                    <IconButton label="Move down" icon={ArrowDown} size="sm" onClick={() => set({ fields: move(draft.fields, i, 1) })} disabled={i === draft.fields.length - 1} />
                    <IconButton label="Remove field" icon={Trash2} size="sm" onClick={() => set({ fields: draft.fields.filter((_, j) => j !== i) })} />
                  </div>
                  {errors[`field.${i}`] ? <p className="text-xs text-neg sm:col-span-4">{errors[`field.${i}`]}</p> : null}
                </li>
              ))}
            </ul>
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">Formulas</h3>
                <p className="text-xs text-muted">
                  Use field keys with + − × ÷ ^ % and min, max, abs, round(x, digits), floor, ceil, sqrt, pct(a, b), if(cond, a, b). Currency fields are in dollars inside formulas.
                </p>
              </div>
              <Button size="xs" variant="secondary" icon={Plus} onClick={() => set({ derived: [...draft.derived, { key: slugKey('calc', [...draft.fields.map((f) => f.key), ...draft.derived.map((d) => d.key)]), label: '', expr: '' }] })}>
                Formula
              </Button>
            </div>
            <ul className="grid gap-2">
              {draft.derived.map((d, i) => (
                <li key={i} className={cn('grid gap-2 rounded-xl border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_auto_auto]', errors[`derived.${i}`] ? 'border-neg/60' : 'border-line')}>
                  <div>
                    <Input value={d.label} placeholder="Label" aria-label="Formula label" onChange={(e) => set({ derived: draft.derived.map((x, j) => (j === i ? { ...x, label: e.target.value, key: x.expr || trackerId ? x.key : slugKey(e.target.value || 'calc', [...draft.fields.map((f) => f.key), ...draft.derived.filter((_, k) => k !== i).map((y) => y.key)]) } : x)) })} />
                    <div className="mt-1 font-mono text-[10.5px] text-faint">{d.key}</div>
                  </div>
                  <Input value={d.expr} placeholder="e.g. revenue - costs" className="font-mono" aria-label="Formula" onChange={(e) => set({ derived: draft.derived.map((x, j) => (j === i ? { ...x, expr: e.target.value } : x)) })} />
                  <span className="num self-center text-xs text-muted" title="Result with the sample values below">= {preview[d.key] === null || preview[d.key] === undefined ? '—' : Math.round(preview[d.key]! * 100) / 100}</span>
                  <IconButton label="Remove formula" icon={Trash2} size="sm" onClick={() => set({ derived: draft.derived.filter((_, j) => j !== i) })} />
                  {errors[`derived.${i}`] ? <p className="text-xs text-neg sm:col-span-4">{errors[`derived.${i}`]}</p> : null}
                </li>
              ))}
            </ul>
            {draft.derived.length ? (
              <div className="mt-3 rounded-xl bg-raised/50 p-3">
                <p className="mb-2 text-xs text-muted">Sample values to test formulas (not saved):</p>
                <div className="flex flex-wrap gap-2">
                  {draft.fields
                    .filter((f) => NUMERIC_TYPES.includes(f.type) && f.type !== 'boolean')
                    .map((f) => (
                      <label key={f.key} className="flex items-center gap-1.5 text-xs">
                        <span className="text-faint">{f.key}</span>
                        <input type="number" className="field h-8 w-24 px-2 text-xs" value={typeof sample[f.key] === 'number' ? (f.type === 'currency' ? (sample[f.key] as number) / 100 : (sample[f.key] as number)) : ''} onChange={(e) => setSample({ ...sample, [f.key]: e.target.value === '' ? undefined : f.type === 'currency' ? Math.round(Number(e.target.value) * 100) : Number(e.target.value) })} />
                      </label>
                    ))}
                </div>
              </div>
            ) : null}
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-line p-3">
              <h3 className="mb-2 text-sm font-semibold">Target (optional)</h3>
              <div className="grid grid-cols-2 gap-2">
                <Select value={draft.target?.field ?? ''} onChange={(e) => set({ target: e.target.value ? { field: e.target.value, value: draft.target?.value ?? 1, period: draft.target?.period ?? 'week', agg: draft.target?.agg ?? 'sum' } : undefined })} options={numericKeys.map((k) => ({ value: k.key, label: k.label || k.key }))} placeholder="No target" aria-label="Target field" />
                {draft.target ? (
                  <>
                    <Input type="number" value={draft.target.value} onChange={(e) => set({ target: { ...draft.target!, value: Number(e.target.value) } })} aria-label="Target value" />
                    <Select value={draft.target.agg} onChange={(e) => set({ target: { ...draft.target!, agg: e.target.value as TrackerAgg } })} options={opts(AGG_LABELS)} aria-label="Target aggregation" />
                    <Select value={draft.target.period} onChange={(e) => set({ target: { ...draft.target!, period: e.target.value as 'day' | 'week' | 'month' } })} options={opts({ day: 'Per day', week: 'Per week', month: 'Per month' })} aria-label="Target period" />
                  </>
                ) : null}
              </div>
              {errors.target ? <p className="mt-1 text-xs text-neg">{errors.target}</p> : null}
            </div>
            <div className="rounded-xl border border-line p-3">
              <h3 className="mb-2 text-sm font-semibold">Default chart</h3>
              <div className="grid grid-cols-2 gap-2">
                <Select value={draft.chartField ?? ''} onChange={(e) => set({ chartField: e.target.value || undefined })} options={numericKeys.map((k) => ({ value: k.key, label: k.label || k.key }))} placeholder="First numeric field" aria-label="Chart field" />
                <Select value={draft.chartAgg ?? 'sum'} onChange={(e) => set({ chartAgg: e.target.value as TrackerAgg })} options={opts(AGG_LABELS)} aria-label="Chart aggregation" />
              </div>
            </div>
          </section>
        </div>
      )}
    </Dialog>
  );
}
