/** Custom tracking engine: field typing, derived values, aggregation and targets. Pure and deterministic. */
import { type ISODate, startOfWeek } from '@/lib/dates';
import type { Tracker, TrackerAgg, TrackerEntry, TrackerField, TrackerFieldType } from '@/data/types';
import { evaluate, validateExpression } from '@/domain/expr';

export type Agg = TrackerAgg;
export const NUMERIC_TYPES: TrackerFieldType[] = ['number', 'currency', 'percent', 'boolean', 'duration', 'rating'];
const RESERVED = new Set(['min', 'max', 'abs', 'round', 'floor', 'ceil', 'sqrt', 'pct', 'if', 'date', 'trackerId']);
export const KEY_RE = /^[a-z_][a-z0-9_]{0,39}$/i;

export function slugKey(label: string, taken: string[] = []): string {
  let base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'field';
  if (/^\d/.test(base)) base = `f_${base}`;
  if (RESERVED.has(base)) base = `${base}_value`;
  let key = base;
  for (let i = 2; taken.includes(key); i++) key = `${base}_${i}`;
  return key;
}

/**
 * Numeric value of a field for formulas and charts. Currency is stored in minor units but exposed in
 * major units (dollars) so formulas read naturally; booleans become 1/0; non-numeric types are excluded.
 */
export function numericValue(f: TrackerField, raw: unknown): number | null {
  if (!NUMERIC_TYPES.includes(f.type)) return null;
  if (f.type === 'boolean') return raw === true ? 1 : raw === false ? 0 : null;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  return f.type === 'currency' ? raw / 100 : raw;
}

/** Field values plus derived values (derived may reference fields and earlier derived values). */
export function entryNumbers(t: Pick<Tracker, 'fields' | 'derived'>, e: Pick<TrackerEntry, 'values'>): Record<string, number | null> {
  const vars: Record<string, number | null> = {};
  for (const f of t.fields) vars[f.key] = numericValue(f, e.values[f.key]);
  for (const d of t.derived) {
    try {
      const v = evaluate(d.expr, vars);
      vars[d.key] = Number.isFinite(v) ? v : null;
    } catch {
      vars[d.key] = null;
    }
  }
  return vars;
}

export function aggregate(values: (number | null)[], agg: Agg): number | null {
  const v = values.filter((x): x is number => x !== null && Number.isFinite(x));
  if (agg === 'count') return values.length;
  if (!v.length) return null;
  switch (agg) {
    case 'sum':
      return v.reduce((a, b) => a + b, 0);
    case 'avg':
      return v.reduce((a, b) => a + b, 0) / v.length;
    case 'max':
      return Math.max(...v);
    case 'min':
      return Math.min(...v);
    case 'last':
      return v[v.length - 1]!;
  }
}

export function periodKey(d: ISODate, period: 'day' | 'week' | 'month' | 'year'): string {
  if (period === 'day') return d;
  if (period === 'week') return startOfWeek(d);
  if (period === 'month') return d.slice(0, 7);
  return d.slice(0, 4);
}

/** Aggregated series by period, oldest first. Entries must belong to the tracker. */
export function trackerSeries(t: Tracker, entries: TrackerEntry[], key: string, agg: Agg, period: 'day' | 'week' | 'month' | 'year'): { period: string; value: number | null }[] {
  const groups = new Map<string, (number | null)[]>();
  for (const e of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
    const k = periodKey(e.date, period);
    const list = groups.get(k) ?? [];
    list.push(entryNumbers(t, e)[key] ?? null);
    groups.set(k, list);
  }
  return [...groups].map(([p, vals]) => ({ period: p, value: aggregate(vals, agg) }));
}

export function targetProgress(t: Tracker, entries: TrackerEntry[], ref: ISODate): { current: number; target: number; ratio: number; periodLabel: string } | null {
  if (!t.target) return null;
  const k = periodKey(ref, t.target.period);
  const inPeriod = entries.filter((e) => periodKey(e.date, t.target!.period) === k);
  const current = aggregate(inPeriod.map((e) => entryNumbers(t, e)[t.target!.field] ?? null), t.target.agg) ?? 0;
  return { current, target: t.target.value, ratio: t.target.value ? current / t.target.value : 0, periodLabel: t.target.period === 'day' ? 'today' : `this ${t.target.period}` };
}

/** Validates a tracker definition; returns error messages keyed by location. */
export function validateTracker(t: Pick<Tracker, 'name' | 'fields' | 'derived' | 'target'>): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!t.name.trim()) errors.name = 'Name is required';
  if (!t.fields.length) errors.fields = 'Add at least one field';
  const keys: string[] = [];
  t.fields.forEach((f, i) => {
    if (!f.label.trim()) errors[`field.${i}`] = 'Label is required';
    else if (!KEY_RE.test(f.key) || RESERVED.has(f.key)) errors[`field.${i}`] = `Invalid key "${f.key}"`;
    else if (keys.includes(f.key)) errors[`field.${i}`] = `Duplicate key "${f.key}"`;
    if (f.type === 'category' && !(f.options ?? []).filter(Boolean).length) errors[`field.${i}`] = 'Category fields need options';
    keys.push(f.key);
  });
  const numeric = t.fields.filter((f) => NUMERIC_TYPES.includes(f.type)).map((f) => f.key);
  t.derived.forEach((d, i) => {
    if (!d.label.trim()) errors[`derived.${i}`] = 'Label is required';
    else if (!KEY_RE.test(d.key) || RESERVED.has(d.key) || keys.includes(d.key)) errors[`derived.${i}`] = `Invalid or duplicate key "${d.key}"`;
    else {
      const err = validateExpression(d.expr, numeric);
      if (err) errors[`derived.${i}`] = err;
    }
    keys.push(d.key);
    numeric.push(d.key);
  });
  if (t.target && !numeric.includes(t.target.field) && t.target.agg !== 'count') errors.target = 'Target must use a numeric field';
  return errors;
}

export interface TrackerTemplate {
  id: string;
  name: string;
  workspace: string;
  description: string;
  tracker: Omit<Tracker, 'name' | 'workspace'>;
}

export const TRACKER_TEMPLATES: TrackerTemplate[] = [
  { id: 'blank', name: 'Blank tracker', workspace: 'General', description: 'Start from scratch.', tracker: { fields: [{ key: 'value', label: 'Value', type: 'number' }], derived: [] } },
  {
    id: 'side-income',
    name: 'Side income',
    workspace: 'Money',
    description: 'Revenue, costs and hours with profit per hour.',
    tracker: {
      fields: [
        { key: 'revenue', label: 'Revenue', type: 'currency' },
        { key: 'costs', label: 'Costs', type: 'currency' },
        { key: 'hours', label: 'Hours', type: 'number' },
        { key: 'source', label: 'Source', type: 'category', options: ['Freelance', 'Sales', 'Other'] },
      ],
      derived: [
        { key: 'profit', label: 'Profit ($)', expr: 'revenue - costs' },
        { key: 'per_hour', label: 'Profit per hour ($)', expr: 'round(if(hours, profit / hours, 0), 2)' },
      ],
      chartField: 'profit',
      chartAgg: 'sum',
    },
  },
  {
    id: 'reading',
    name: 'Reading log',
    workspace: 'Personal',
    description: 'Pages and minutes read with a weekly target.',
    tracker: {
      fields: [
        { key: 'pages', label: 'Pages', type: 'number' },
        { key: 'minutes', label: 'Minutes', type: 'duration', unit: 'min' },
        { key: 'book', label: 'Book', type: 'text' },
      ],
      derived: [{ key: 'pages_per_hour', label: 'Pages per hour', expr: 'round(if(minutes, pages / minutes * 60, 0), 1)' }],
      target: { field: 'pages', value: 150, period: 'week', agg: 'sum' },
      chartField: 'pages',
      chartAgg: 'sum',
    },
  },
  {
    id: 'body',
    name: 'Body measurements',
    workspace: 'Health',
    description: 'Weight and body measurements over time.',
    tracker: {
      fields: [
        { key: 'weight', label: 'Weight', type: 'number', unit: 'lb' },
        { key: 'waist', label: 'Waist', type: 'number', unit: 'in' },
      ],
      derived: [],
      chartField: 'weight',
      chartAgg: 'last',
    },
  },
];
