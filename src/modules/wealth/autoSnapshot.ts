import { useEffect } from 'react';
import { monthKey, today } from '@/lib/dates';
import { store } from '@/data/store';
import { useSyncStatus } from '@/data/sync';
import { useBoot } from '@/app/session';
import type { Account, Asset, Holding, InvestmentTx, NetWorthSnapshot, Transaction } from '@/data/types';
import { computeNetWorth, snapshotFrom } from '@/domain/wealth';

/** Deterministic id so every device updates the same record for a month. */
export const autoSnapshotId = (month: string) => `nw-auto-${month}`;

/**
 * Keeps one automatic net worth snapshot per month, refreshed at most once per day while the
 * month is in progress. Runs only in real mode, only after sync has settled (so two devices
 * don't race), and only once the owner has entered some financial data.
 */
export function useAutoSnapshot() {
  const boot = useBoot();
  const sync = useSyncStatus();
  const ready = boot.phase === 'ready' && boot.mode === 'real' && (boot.backend !== 'cloud' || (sync.state === 'idle' && sync.lastSyncAt !== null));
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => {
      const accounts = store.list<Account>('accounts');
      const assets = store.list<Asset>('assets');
      const holdings = store.list<Holding>('holdings');
      if (!accounts.length && !assets.length && !holdings.length) return;
      const date = today();
      const id = autoSnapshotId(monthKey(date));
      const existing = store.get<NetWorthSnapshot>('netWorthSnapshots', id);
      if (existing?.date === date) return;
      const nw = computeNetWorth({ accounts, transactions: store.list<Transaction>('transactions'), assets, holdings, investmentTx: store.list<InvestmentTx>('investmentTx') });
      store.put('netWorthSnapshots', id, snapshotFrom(nw, date, 'auto'));
    }, 4000);
    return () => clearTimeout(timer);
  }, [ready]);
}
