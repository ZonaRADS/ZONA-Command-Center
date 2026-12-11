/**
 * Money is always stored as an integer number of minor units (cents for USD).
 * Floating point is only used for display formatting and percentages.
 */

export type Minor = number;

/** Parses user input like "1,234.56", "$12", "-4.5", "(3.20)" into minor units. Returns null when invalid. */
export function parseMoney(input: string | number | null | undefined, fractionDigits = 2): Minor | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return Math.round(input * 10 ** fractionDigits);
  }
  let s = input.trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[\s$€£¥,]/g, '').replace(/^USD|USD$/i, '');
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) s = s.slice(1);
  if (!/^\d*(\.\d*)?$/.test(s) || s === '' || s === '.') return null;
  const [whole = '0', frac = ''] = s.split('.');
  const fracPadded = (frac + '0'.repeat(fractionDigits)).slice(0, fractionDigits);
  // Round half-up on the next digit.
  const roundDigit = Number(frac[fractionDigits] ?? '0');
  let value = Number(whole || '0') * 10 ** fractionDigits + Number(fracPadded || '0');
  if (roundDigit >= 5) value += 1;
  if (!Number.isSafeInteger(value)) return null;
  return negative ? -value : value;
}

export function toMajor(minor: Minor, fractionDigits = 2): number {
  return minor / 10 ** fractionDigits;
}

const formatters = new Map<string, Intl.NumberFormat>();
function nf(key: string, make: () => Intl.NumberFormat): Intl.NumberFormat {
  let f = formatters.get(key);
  if (!f) {
    f = make();
    formatters.set(key, f);
  }
  return f;
}

export interface MoneyFormatOptions {
  currency?: string;
  compact?: boolean;
  sign?: boolean;
  noCents?: boolean;
}

export function formatMoney(minor: Minor | null | undefined, opts: MoneyFormatOptions = {}): string {
  if (minor === null || minor === undefined || !Number.isFinite(minor)) return '—';
  const currency = opts.currency ?? 'USD';
  const major = toMajor(minor) || 0; // normalizes -0 so zero never renders as "-$0.00"
  const abs = Math.abs(major);
  const useCompact = opts.compact && abs >= 10_000;
  const key = `${currency}|${useCompact}|${opts.noCents}|${opts.sign}`;
  const f = nf(key, () =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      notation: useCompact ? 'compact' : 'standard',
      maximumFractionDigits: useCompact ? 1 : opts.noCents ? 0 : 2,
      minimumFractionDigits: useCompact ? 0 : opts.noCents ? 0 : 2,
      signDisplay: opts.sign ? 'exceptZero' : 'auto',
    }),
  );
  return f.format(major);
}

export function formatNumber(n: number | null | undefined, opts: { compact?: boolean; digits?: number; sign?: boolean } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const useCompact = opts.compact && Math.abs(n) >= 10_000;
  const key = `num|${useCompact}|${opts.digits}|${opts.sign}`;
  return nf(key, () =>
    new Intl.NumberFormat('en-US', {
      notation: useCompact ? 'compact' : 'standard',
      maximumFractionDigits: opts.digits ?? (useCompact ? 1 : 0),
      signDisplay: opts.sign ? 'exceptZero' : 'auto',
    }),
  ).format(n);
}

export function formatPercent(ratio: number | null | undefined, digits = 1, sign = false): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return '—';
  return nf(`pct|${digits}|${sign}`, () =>
    new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: digits, minimumFractionDigits: 0, signDisplay: sign ? 'exceptZero' : 'auto' }),
  ).format(ratio);
}

/** Safe percentage change; null when the base is zero (undefined growth) or values are missing. */
export function pctChange(current: number | null | undefined, previous: number | null | undefined): number | null {
  if (current === null || current === undefined || previous === null || previous === undefined) return null;
  if (previous === 0) return null;
  return (current - previous) / Math.abs(previous);
}

export function sumMinor(values: Iterable<Minor>): Minor {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

/** Splits an amount into n parts that sum exactly to the original (no lost cents). */
export function allocate(minor: Minor, parts: number): Minor[] {
  if (parts <= 0) return [];
  const base = Math.trunc(minor / parts);
  const remainder = minor - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i < Math.abs(remainder) ? Math.sign(remainder) : 0));
}

/** Short currency label for chart axes: $950, $4.2K, $1.3M. */
export function formatAxisMoney(minor: Minor, currency = 'USD'): string {
  const major = toMajor(minor);
  const abs = Math.abs(major);
  const f = nf(`axis|${currency}|${abs >= 1000}`, () =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency, notation: abs >= 1000 ? 'compact' : 'standard', maximumFractionDigits: abs >= 1000 ? 1 : 0, minimumFractionDigits: 0 }),
  );
  return f.format(major);
}
