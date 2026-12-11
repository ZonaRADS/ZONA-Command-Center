/**
 * Date helpers. Calendar dates are stored as ISO strings "YYYY-MM-DD" (no timezone),
 * timestamps as epoch milliseconds. "Today" is evaluated in the owner's configured timezone.
 */

export type ISODate = string;

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function dtf(key: string, make: () => Intl.DateTimeFormat) {
  let f = dtfCache.get(key);
  if (!f) {
    f = make();
    dtfCache.set(key, f);
  }
  return f;
}

let ownerTimeZone = 'America/Los_Angeles';
export function setOwnerTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    ownerTimeZone = tz;
  } catch {
    /* keep previous */
  }
}
export function getOwnerTimeZone() {
  return ownerTimeZone;
}

/** Calendar date of an instant in a timezone. */
export function isoDateInTz(ms: number, tz: string = ownerTimeZone): ISODate {
  const parts = dtf(`iso|${tz}`, () => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })).format(ms);
  return parts; // en-CA yields YYYY-MM-DD
}

export function today(tz: string = ownerTimeZone): ISODate {
  return isoDateInTz(Date.now(), tz);
}

export function parseISO(d: ISODate): { y: number; m: number; d: number } {
  const [y, m, day] = d.split('-').map(Number);
  return { y: y ?? 1970, m: m ?? 1, d: day ?? 1 };
}

/** UTC-midnight epoch for a calendar date — only for arithmetic, never for display in another tz. */
export function dateToUTC(d: ISODate): number {
  const p = parseISO(d);
  return Date.UTC(p.y, p.m - 1, p.d);
}

export function fromUTC(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(d: ISODate, n: number): ISODate {
  return fromUTC(dateToUTC(d) + n * 86400000);
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Adds months, clamping the day (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(d: ISODate, n: number, anchorDay?: number): ISODate {
  const p = parseISO(d);
  const total = p.y * 12 + (p.m - 1) + n;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  const day = Math.min(anchorDay ?? p.d, daysInMonth(y, m));
  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((dateToUTC(a) - dateToUTC(b)) / 86400000);
}

export function monthKey(d: ISODate): string {
  return d.slice(0, 7);
}

export function startOfMonth(d: ISODate): ISODate {
  return `${d.slice(0, 7)}-01`;
}

export function endOfMonth(d: ISODate): ISODate {
  const p = parseISO(d);
  return `${d.slice(0, 7)}-${String(daysInMonth(p.y, p.m)).padStart(2, '0')}`;
}

/** Monday-based start of week. */
export function startOfWeek(d: ISODate): ISODate {
  const dow = new Date(dateToUTC(d)).getUTCDay();
  return addDays(d, -((dow + 6) % 7));
}

export function weekday(d: ISODate): number {
  return new Date(dateToUTC(d)).getUTCDay();
}

export function monthsBetween(start: ISODate, end: ISODate): string[] {
  const out: string[] = [];
  let cur = startOfMonth(start);
  const last = monthKey(end);
  while (monthKey(cur) <= last && out.length < 600) {
    out.push(monthKey(cur));
    cur = addMonths(cur, 1, 1);
  }
  return out;
}

export interface DateRange {
  start: ISODate;
  end: ISODate;
}

export type RangePreset = 'today' | '7d' | '30d' | 'mtd' | 'last_month' | '90d' | 'qtd' | 'ytd' | '12m' | 'last_year' | 'all';

export const RANGE_LABELS: Record<RangePreset, string> = {
  today: 'Today',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  mtd: 'Month to date',
  last_month: 'Last month',
  '90d': 'Last 90 days',
  qtd: 'Quarter to date',
  ytd: 'Year to date',
  '12m': 'Last 12 months',
  last_year: 'Last year',
  all: 'All time',
};

export function rangeFor(preset: RangePreset, ref: ISODate = today()): DateRange {
  const p = parseISO(ref);
  switch (preset) {
    case 'today':
      return { start: ref, end: ref };
    case '7d':
      return { start: addDays(ref, -6), end: ref };
    case '30d':
      return { start: addDays(ref, -29), end: ref };
    case '90d':
      return { start: addDays(ref, -89), end: ref };
    case 'mtd':
      return { start: startOfMonth(ref), end: ref };
    case 'last_month': {
      const s = addMonths(startOfMonth(ref), -1, 1);
      return { start: s, end: endOfMonth(s) };
    }
    case 'qtd': {
      const qm = Math.floor((p.m - 1) / 3) * 3 + 1;
      return { start: `${p.y}-${String(qm).padStart(2, '0')}-01`, end: ref };
    }
    case 'ytd':
      return { start: `${p.y}-01-01`, end: ref };
    case '12m':
      return { start: addMonths(startOfMonth(ref), -11, 1), end: ref };
    case 'last_year':
      return { start: `${p.y - 1}-01-01`, end: `${p.y - 1}-12-31` };
    case 'all':
      return { start: '1970-01-01', end: ref };
  }
}

/** The same-length period immediately before a range (for comparisons). */
export function previousRange(r: DateRange): DateRange {
  const len = diffDays(r.end, r.start) + 1;
  return { start: addDays(r.start, -len), end: addDays(r.start, -1) };
}

/**
 * The period to compare a preset against. Month/quarter/year-to-date compare with the same
 * number of days at the start of the previous month/quarter/year (so a paycheck on the 1st
 * doesn't make "10 days vs previous 10 days" misleading). Other presets use previousRange.
 */
export function comparisonRange(preset: RangePreset, r: DateRange): DateRange {
  const len = diffDays(r.end, r.start);
  if (preset === 'mtd') {
    const start = addMonths(r.start, -1);
    return { start, end: minDate(addDays(start, len), addDays(r.start, -1)) };
  }
  if (preset === 'qtd') {
    const start = addMonths(r.start, -3);
    return { start, end: minDate(addDays(start, len), addDays(r.start, -1)) };
  }
  if (preset === 'ytd') {
    const start = addMonths(r.start, -12);
    return { start, end: addDays(start, len) };
  }
  if (preset === 'last_month') {
    const start = addMonths(r.start, -1);
    return { start, end: addDays(r.start, -1) };
  }
  if (preset === 'last_year') return { start: addMonths(r.start, -12), end: addDays(r.start, -1) };
  return previousRange(r);
}

function minDate(a: ISODate, b: ISODate): ISODate {
  return a < b ? a : b;
}

export function inRange(d: ISODate | undefined | null, r: DateRange): boolean {
  return !!d && d >= r.start && d <= r.end;
}

export function formatDate(d: ISODate | null | undefined, style: 'short' | 'medium' | 'long' | 'month' | 'weekday' = 'medium'): string {
  if (!d) return '—';
  const ms = dateToUTC(d);
  const opts: Intl.DateTimeFormatOptions =
    style === 'short'
      ? { month: 'short', day: 'numeric' }
      : style === 'long'
        ? { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }
        : style === 'month'
          ? { month: 'short', year: 'numeric' }
          : style === 'weekday'
            ? { weekday: 'short', month: 'short', day: 'numeric' }
            : { month: 'short', day: 'numeric', year: 'numeric' };
  return dtf(`fmt|${style}`, () => new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' })).format(ms);
}

export function formatMonthKey(key: string, long = false): string {
  return dtf(`mk|${long}`, () => new Intl.DateTimeFormat('en-US', { month: long ? 'long' : 'short', year: long ? 'numeric' : '2-digit', timeZone: 'UTC' })).format(
    dateToUTC(`${key}-01`),
  );
}

export function formatTime(ms: number, tz: string = ownerTimeZone): string {
  return dtf(`time|${tz}`, () => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz })).format(ms);
}

export function formatDateTime(ms: number | null | undefined, tz: string = ownerTimeZone): string {
  if (!ms) return '—';
  return dtf(`dt|${tz}`, () => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: tz })).format(ms);
}

export function relativeTime(ms: number | null | undefined, now = Date.now()): string {
  if (!ms) return 'never';
  const diff = ms - now;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (abs < 45_000) return 'just now';
  if (abs < 3600_000) return rtf.format(Math.round(diff / 60_000), 'minute');
  if (abs < 86400_000) return rtf.format(Math.round(diff / 3600_000), 'hour');
  if (abs < 30 * 86400_000) return rtf.format(Math.round(diff / 86400_000), 'day');
  return rtf.format(Math.round(diff / (30 * 86400_000)), 'month');
}

export function relativeDays(d: ISODate, ref: ISODate = today()): string {
  const n = diffDays(d, ref);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (n > 0 && n < 7) return `In ${n} days`;
  if (n < 0 && n > -7) return `${-n} days ago`;
  return formatDate(d, 'short');
}

export type Cadence = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';

export const CADENCE_LABELS: Record<Cadence, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

export function nextOccurrence(d: ISODate, cadence: Cadence, anchorDay?: number): ISODate {
  switch (cadence) {
    case 'daily':
      return addDays(d, 1);
    case 'weekly':
      return addDays(d, 7);
    case 'biweekly':
      return addDays(d, 14);
    case 'monthly':
      return addMonths(d, 1, anchorDay);
    case 'quarterly':
      return addMonths(d, 3, anchorDay);
    case 'yearly':
      return addMonths(d, 12, anchorDay);
  }
}

/** All occurrences of a schedule within [from, to], starting at `start`. Bounded to 1000 iterations. */
export function occurrences(start: ISODate, cadence: Cadence, from: ISODate, to: ISODate, end?: ISODate | null): ISODate[] {
  const out: ISODate[] = [];
  const anchor = parseISO(start).d;
  let cur = start;
  let guard = 0;
  while (cur <= to && guard++ < 1000) {
    if (end && cur > end) break;
    if (cur >= from) out.push(cur);
    cur = nextOccurrence(cur, cadence, anchor);
  }
  return out;
}

/** Monthly-equivalent multiplier for a cadence (for "recurring monthly obligations"). */
export function monthlyFactor(cadence: Cadence): number {
  switch (cadence) {
    case 'daily':
      return 365 / 12;
    case 'weekly':
      return 52 / 12;
    case 'biweekly':
      return 26 / 12;
    case 'monthly':
      return 1;
    case 'quarterly':
      return 1 / 3;
    case 'yearly':
      return 1 / 12;
  }
}

/** Time-of-day greeting in the owner's time zone (not the device's). */
export function greetingFor(tz: string, now: Date = new Date()): string {
  const h = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz }).format(now));
  if (h < 5) return 'Working late';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}
