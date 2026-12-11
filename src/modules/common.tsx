import { useCallback, useMemo } from 'react';
import { setQuery, useLocation } from '@/app/router';
import { useSettings } from '@/data/settings';
import { formatAxisMoney, formatMoney } from '@/lib/money';
import { useCategories } from '@/data/hooks';
import { useCollection } from '@/data/store';
import type { Account } from '@/data/types';

/** Tab state stored in the URL (?tab=) so tabs are linkable and survive reloads. */
export function useTab<T extends string>(tabs: readonly T[], fallback: T, key = 'tab'): [T, (t: T) => void] {
  const { query } = useLocation();
  const raw = query.get(key) as T | null;
  const tab = raw && tabs.includes(raw) ? raw : fallback;
  const set = useCallback((t: T) => setQuery({ [key]: t === fallback ? null : t }), [fallback, key]);
  return [tab, set];
}

/** Money formatter bound to the owner's currency. */
export function useFmt() {
  const { currency } = useSettings();
  return useMemo(
    () => ({
      money: (v: number | null | undefined, compact = false) => formatMoney(v, { currency, compact }),
      axis: (v: number) => formatAxisMoney(v, currency),
      currency,
    }),
    [currency],
  );
}

export function useCategoryMap() {
  const cats = useCategories(true);
  return useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats]);
}

export function useAccountMap() {
  const accounts = useCollection<Account>('accounts');
  return useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
}
