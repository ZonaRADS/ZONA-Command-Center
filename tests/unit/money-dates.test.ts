import { describe, expect, it } from 'vitest';
import { allocate, formatMoney, parseMoney, pctChange, sumMinor, toMajor } from '@/lib/money';
import { addDays, addMonths, comparisonRange, diffDays, endOfMonth, isoDateInTz, nextOccurrence, occurrences, rangeFor, startOfWeek } from '@/lib/dates';

describe('money (integer minor units)', () => {
  it('parses user input without floating-point drift', () => {
    expect(parseMoney('19.99')).toBe(1999);
    expect(parseMoney('$1,234.56')).toBe(123456);
    expect(parseMoney('0.1')).toBe(10);
    expect(parseMoney('-42')).toBe(-4200);
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('')).toBeNull();
  });
  it('sums 0.1 + 0.2 exactly', () => {
    expect(sumMinor([parseMoney('0.1')!, parseMoney('0.2')!])).toBe(30);
    expect(toMajor(30)).toBe(0.3);
  });
  it('allocates remainders so parts always sum to the total', () => {
    const parts = allocate(1000, 3);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1);
  });
  it('never renders negative zero', () => {
    expect(formatMoney(-0)).toBe('$0.00');
    expect(formatMoney(0)).toBe('$0.00');
  });
  it('computes percent change and guards zero baselines', () => {
    expect(pctChange(150, 100)).toBeCloseTo(0.5);
    expect(pctChange(100, 0)).toBeNull();
  });
});

describe('dates (owner time zone, ISO day strings)', () => {
  it('adds days across month and DST boundaries', () => {
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(diffDays('2026-11-02', '2026-10-31')).toBe(2);
  });
  it('clamps month arithmetic to the last valid day and keeps the anchor', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-02-28', 1, 31)).toBe('2026-03-31');
    expect(endOfMonth('2028-02-10')).toBe('2028-02-29');
  });
  it('resolves the calendar day in the owner time zone, not UTC', () => {
    const ms = Date.UTC(2026, 11, 11, 6, 30); // 06:30 UTC = 22:30 previous day in Los Angeles
    expect(isoDateInTz(ms, 'America/Los_Angeles')).toBe('2026-12-10');
    expect(isoDateInTz(ms, 'UTC')).toBe('2026-12-11');
  });
  it('starts weeks on Monday', () => {
    expect(startOfWeek('2026-12-13')).toBe('2026-12-07'); // Sunday → Monday before
    expect(startOfWeek('2026-12-07')).toBe('2026-12-07');
  });
  it('generates recurring occurrences with month-end anchoring', () => {
    expect(nextOccurrence('2026-01-31', 'monthly', 31)).toBe('2026-02-28');
    expect(occurrences('2026-01-15', 'biweekly', '2026-02-01', '2026-02-28')).toEqual(['2026-02-12', '2026-02-26']);
  });
  it('compares month-to-date against the same days of the prior month', () => {
    const r = rangeFor('mtd', '2026-12-11');
    expect(r).toEqual({ start: '2026-12-01', end: '2026-12-11' });
    expect(comparisonRange('mtd', r)).toEqual({ start: '2026-11-01', end: '2026-11-11' });
  });
});
