import { describe, expect, it } from 'vitest';
import { evaluate, validateExpression, ExprError } from '@/domain/expr';
import { aggregate, entryNumbers, slugKey, targetProgress, trackerSeries, validateTracker } from '@/domain/trackers';
import { buildHandoff, fillTemplate, templateVariables } from '@/domain/handoff';
import { parseCsv, toCsv, normalizeDate } from '@/lib/csv';
import { parseIcs, toIcs } from '@/domain/ics';
import { decryptBackup, encryptBackup, isEncryptedBackup, makeBackup, planRestore, validateBackup } from '@/domain/backup';
import type { Tracker, TrackerEntry } from '@/data/types';

describe('restricted expression evaluator', () => {
  it('evaluates arithmetic with precedence and whitelisted functions', () => {
    expect(evaluate('1 + 2 * 3', {})).toBe(7);
    expect(evaluate('2 ^ 3 ^ 2', {})).toBe(512); // right-associative
    expect(evaluate('round(a / b * 100, 1)', { a: 1, b: 3 })).toBe(33.3);
    expect(evaluate('if(x, 10, 20)', { x: 0 })).toBe(20);
    expect(evaluate('-(-3)', {})).toBe(3);
  });
  it('rejects anything that is not math (no code execution)', () => {
    for (const bad of ['constructor', 'a.b', 'alert(1)', '"x"', 'x = 1', 'globalThis', '[1]', 'process.exit()', 'this']) {
      expect(() => evaluate(bad, { a: 1, b: 2, x: 1 })).toThrow(ExprError);
    }
  });
  it('rejects unknown variables and over-long input', () => {
    expect(validateExpression('a + missing', ['a'])).not.toBeNull();
    expect(validateExpression('1+'.repeat(400) + '1', [])).not.toBeNull();
  });
});

describe('custom tracking engine', () => {
  const t: Tracker = {
    name: 'Shop',
    workspace: 'Money',
    fields: [
      { key: 'revenue', label: 'Revenue', type: 'currency' },
      { key: 'hours', label: 'Hours', type: 'number' },
      { key: 'shipped', label: 'Shipped', type: 'boolean' },
      { key: 'note', label: 'Note', type: 'text' },
    ],
    derived: [
      { key: 'per_hour', label: 'Per hour', expr: 'revenue / hours' },
      { key: 'double', label: 'Double', expr: 'per_hour * 2' },
    ],
    target: { field: 'revenue', value: 100, period: 'week', agg: 'sum' },
  };
  const e = (date: string, values: Record<string, unknown>): TrackerEntry => ({ trackerId: 't', date, values });
  it('exposes currency in dollars, booleans as 1/0, and chains derived values', () => {
    const n = entryNumbers(t, e('2026-12-07', { revenue: 5000, hours: 2, shipped: true, note: 'x' }));
    expect(n.revenue).toBe(50);
    expect(n.shipped).toBe(1);
    expect(n.per_hour).toBe(25);
    expect(n.double).toBe(50);
    expect('note' in n).toBe(true);
    expect(n.note).toBeNull();
  });
  it('turns division by zero into an empty value instead of Infinity', () => {
    expect(entryNumbers(t, e('2026-12-07', { revenue: 5000, hours: 0 })).per_hour).toBeNull();
  });
  it('aggregates by period and tracks targets', () => {
    const entries = [e('2026-12-07', { revenue: 4000, hours: 1 }), e('2026-12-09', { revenue: 7000, hours: 1 }), e('2026-12-01', { revenue: 9900, hours: 1 })];
    expect(trackerSeries(t, entries, 'revenue', 'sum', 'week')).toEqual([
      { period: '2026-11-30', value: 99 },
      { period: '2026-12-07', value: 110 },
    ]);
    const tp = targetProgress(t, entries, '2026-12-11')!;
    expect(tp.current).toBe(110);
    expect(tp.ratio).toBeCloseTo(1.1);
    expect(aggregate([1, null, 3], 'avg')).toBe(2);
    expect(aggregate([null, null], 'count')).toBe(2);
  });
  it('validates definitions: keys, duplicates, formulas and categories', () => {
    expect(validateTracker(t)).toEqual({});
    const bad = validateTracker({ ...t, fields: [...t.fields, { key: 'revenue', label: 'Dup', type: 'number' }, { key: 'cat', label: 'Cat', type: 'category', options: [] }], derived: [{ key: 'z', label: 'Z', expr: 'nope * 2' }] });
    expect(Object.keys(bad).sort()).toEqual(['derived.0', 'field.4', 'field.5'].sort());
    expect(slugKey('Revenue ($)')).toBe('revenue');
    expect(slugKey('min')).toBe('min_value');
    expect(slugKey('Revenue', ['revenue'])).toBe('revenue_2');
  });
});

describe('prompt templates and handoffs', () => {
  it('extracts and fills variables, leaving unknown ones visible', () => {
    expect(templateVariables('Hi {{name}}, about {{ topic }} and {{name}}')).toEqual(['name', 'topic']);
    expect(fillTemplate('Hi {{name}} {{other}}', { name: 'Z' })).toBe('Hi Z {{other}}');
  });
  it('builds a handoff only from recorded project data', () => {
    const md = buildHandoff({
      project: { id: 'p', name: 'Game', status: 'active', priority: 'high', kind: 'roblox' } as never,
      tasks: [{ id: 't', title: 'Fix bug', status: 'todo', priority: 'urgent', projectId: 'p' } as never, { id: 'u', title: 'Other project', status: 'todo', priority: 'low', projectId: 'q' } as never],
      milestones: [],
      releases: [],
      log: [{ id: 'l', projectId: 'p', date: '2026-12-01', kind: 'decision', title: 'Use Rojo', status: 'resolved' } as never],
      sessions: [],
      generatedOn: '2026-12-11',
    });
    expect(md).toContain('# Project handoff: Game');
    expect(md).toContain('Fix bug');
    expect(md).not.toContain('Other project');
    expect(md).toContain('Use Rojo');
  });
});

describe('CSV', () => {
  it('round-trips quotes, commas and newlines', () => {
    const csv = toCsv(['a', 'b'], [['x, y', 'he said "hi"\nok']]);
    expect(parseCsv(csv)).toEqual([['a', 'b'], ['x, y', 'he said "hi"\nok']]);
  });
  it('neutralizes spreadsheet formula injection but keeps negative numbers', () => {
    const csv = toCsv(['v'], [['=HYPERLINK("x")'], ['-12.5'], ['@cmd']]);
    const rows = parseCsv(csv).slice(1).map((r) => r[0]);
    expect(rows).toEqual(["'=HYPERLINK(\"x\")", '-12.5', "'@cmd"]);
  });
  it('normalizes common bank date formats', () => {
    expect(normalizeDate('12/05/2026')).toBe('2026-12-05');
    expect(normalizeDate('05/12/2026', 'dmy')).toBe('2026-12-05');
    expect(normalizeDate('2026-12-05')).toBe('2026-12-05');
    expect(normalizeDate('13/45/2026')).toBeNull();
  });
});

describe('iCalendar', () => {
  it('round-trips events with escaping and recurrence', () => {
    const ics = toIcs([{ id: 'e1', title: 'Standup; daily, quick', date: '2026-12-14', startTime: '09:30', endTime: '09:45', allDay: false, kind: 'work', recurrence: 'weekly', notes: 'Line 1\nLine 2' }]);
    const [ev] = parseIcs(ics);
    expect(ev!.title).toBe('Standup; daily, quick');
    expect(ev!.date).toBe('2026-12-14');
    expect(ev!.startTime).toBe('09:30');
    expect(ev!.recurrence).toBe('weekly');
    expect(ev!.notes).toBe('Line 1\nLine 2');
  });
});

describe('backups', () => {
  const backup = makeBackup({ tasks: [{ id: 'a', data: { title: 'One' } }, { id: 'b', data: { title: 'Two' } }] }, 1);
  it('validates structure and rejects bad ids or unknown collections', () => {
    expect(validateBackup(backup).ok).toBe(true);
    expect(validateBackup({ ...backup, collections: { tasks: [{ id: '../etc', data: {} }] } }).ok).toBe(false);
    expect(validateBackup({ ...backup, collections: { evil: [] } }).ok).toBe(false);
    expect(validateBackup({ format: 'other' }).ok).toBe(false);
  });
  it('plans merge vs replace', () => {
    const existing = new Map([['tasks', new Map([['a', { title: 'One' }], ['c', { title: 'Local only' }]])]]) as never;
    const merge = planRestore(backup, existing, 'merge');
    expect(merge.create.map((c) => c.record.id)).toEqual(['b']);
    expect(merge.unchanged).toBe(1);
    expect(merge.remove).toEqual([]);
    const replace = planRestore(backup, existing, 'replace');
    expect(replace.remove).toEqual([{ collection: 'tasks', id: 'c' }]);
  });
  it('encrypts with AES-GCM and fails closed on a wrong passphrase', async () => {
    const enc = await encryptBackup(backup, 'correct horse battery staple');
    expect(isEncryptedBackup(enc)).toBe(true);
    expect(JSON.stringify(enc)).not.toContain('One');
    expect(await decryptBackup(enc, 'correct horse battery staple')).toEqual(backup);
    await expect(decryptBackup(enc, 'wrong')).rejects.toThrow();
  });
});
