import type { ISODate } from '@/lib/dates';
import type { Minor } from '@/lib/money';
import type { Account, Asset, Holding, InvestmentTx, NetWorthSnapshot, WithId } from '@/data/types';
import { ACCOUNT_KIND_LABELS, LIQUID_KINDS, accountBalances, isLiability } from './finance';
import { holdingValue, positions } from './investments';
import type { Transaction } from '@/data/types';

export interface NetWorthBreakdown {
  assets: Minor;
  liabilities: Minor;
  netWorth: Minor;
  liquid: Minor; // liquid assets minus credit-card debt
  liquidAssets: Minor;
  investments: Minor;
  debtToAsset: number | null;
  byGroup: Record<string, Minor>; // positive for assets, positive for liabilities (separate keys)
  liabilityByGroup: Record<string, Minor>;
}

export const ASSET_GROUPS: Record<string, string> = {
  cash: 'Cash & bank',
  investments: 'Investments',
  retirement: 'Retirement',
  vehicle: 'Vehicles',
  electronics: 'Electronics',
  computer: 'Electronics',
  property: 'Property',
  business: 'Business ownership',
  collectible: 'Possessions',
  jewelry: 'Possessions',
  other: 'Other assets',
};

/**
 * Net worth without double counting:
 *  - Bank/cash/loan/credit accounts count via their transaction-derived balances.
 *  - Investment & retirement accounts count as (cash balance from transactions) + (market value of holdings linked to that account).
 *  - Holdings not linked to any account count once under "Investments".
 *  - Physical assets come from the assets collection (only `owned` + includeInNetWorth).
 */
export function computeNetWorth(input: {
  accounts: WithId<Account>[];
  transactions: Transaction[];
  assets: WithId<Asset>[];
  holdings: WithId<Holding>[];
  investmentTx: InvestmentTx[];
  asOf?: ISODate;
}): NetWorthBreakdown {
  const balances = accountBalances(input.accounts, input.transactions, input.asOf);
  // Historical net worth only counts investment activity up to the as-of date (valued at today's price).
  const invTx = input.asOf ? input.investmentTx.filter((t) => t.date <= input.asOf!) : input.investmentTx;
  const pos = positions(input.holdings, invTx);
  const holdingByAccount = new Map<string, Minor>();
  let unlinkedHoldings = 0;
  for (const h of input.holdings) {
    const value = holdingValue(h, pos.get(h.id)?.quantity ?? 0);
    const account = h.accountId ? input.accounts.find((a) => a.id === h.accountId) : undefined;
    if (account) holdingByAccount.set(account.id, (holdingByAccount.get(account.id) ?? 0) + value);
    else unlinkedHoldings += value;
  }

  const byGroup: Record<string, Minor> = {};
  const liabilityByGroup: Record<string, Minor> = {};
  let assets = 0;
  let liabilities = 0;
  let liquidAssets = 0;
  let creditCardDebt = 0;
  let investments = unlinkedHoldings;

  const add = (group: string, v: Minor) => {
    byGroup[group] = (byGroup[group] ?? 0) + v;
    assets += v;
  };

  for (const a of input.accounts) {
    if (!a.includeInNetWorth || a.archived) continue;
    const bal = balances.get(a.id) ?? 0;
    if (isLiability(a.kind)) {
      liabilities += bal;
      const label = ACCOUNT_KIND_LABELS[a.kind];
      liabilityByGroup[label] = (liabilityByGroup[label] ?? 0) + bal;
      if (a.kind === 'credit_card') creditCardDebt += bal;
      continue;
    }
    if (a.kind === 'investment') {
      const v = bal + (holdingByAccount.get(a.id) ?? 0);
      investments += v;
      add(ASSET_GROUPS.investments!, v);
    } else if (a.kind === 'retirement') {
      add(ASSET_GROUPS.retirement!, bal + (holdingByAccount.get(a.id) ?? 0));
    } else if (LIQUID_KINDS.has(a.kind)) {
      liquidAssets += bal;
      add(ASSET_GROUPS.cash!, bal);
    } else add(ASSET_GROUPS.other!, bal);
  }
  if (unlinkedHoldings) add(ASSET_GROUPS.investments!, unlinkedHoldings);

  for (const asset of input.assets) {
    if (!asset.includeInNetWorth || asset.status !== 'owned') continue;
    if (input.asOf && asset.purchaseDate && asset.purchaseDate > input.asOf) continue;
    add(ASSET_GROUPS[asset.assetClass] ?? ASSET_GROUPS.other!, valueAsOf(asset, input.asOf));
  }

  return {
    assets,
    liabilities,
    netWorth: assets - liabilities,
    liquidAssets,
    liquid: liquidAssets - creditCardDebt,
    investments,
    debtToAsset: assets > 0 ? liabilities / assets : null,
    byGroup,
    liabilityByGroup,
  };
}

/** Uses the valuation history when computing historical net worth. */
export function valueAsOf(asset: Asset, asOf?: ISODate): Minor {
  if (!asOf || !asset.valuationHistory?.length) return asset.value;
  const sorted = [...asset.valuationHistory].sort((a, b) => a.date.localeCompare(b.date));
  let v: Minor | null = null;
  for (const h of sorted) if (h.date <= asOf) v = h.value;
  return v ?? asset.purchasePrice ?? asset.value;
}

export function snapshotFrom(b: NetWorthBreakdown, date: ISODate, source: NetWorthSnapshot['source']): NetWorthSnapshot {
  return { date, assets: b.assets, liabilities: b.liabilities, netWorth: b.netWorth, liquid: b.liquid, breakdown: b.byGroup, source };
}

export interface MilestoneProgress {
  target: Minor;
  reached: boolean;
  progress: number;
}

export function milestoneProgress(netWorth: Minor, milestones: Minor[]): { next: MilestoneProgress | null; reached: Minor[] } {
  const sorted = [...milestones].sort((a, b) => a - b);
  const reached = sorted.filter((m) => netWorth >= m);
  const nextTarget = sorted.find((m) => netWorth < m);
  if (nextTarget === undefined) return { next: null, reached };
  const prev = reached[reached.length - 1] ?? 0;
  return { next: { target: nextTarget, reached: false, progress: Math.max(0, (netWorth - prev) / (nextTarget - prev)) }, reached };
}
