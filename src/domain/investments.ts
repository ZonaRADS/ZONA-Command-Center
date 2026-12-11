import type { Minor } from '@/lib/money';
import type { Holding, InvestmentTx, WithId } from '@/data/types';

export interface Position {
  holdingId: string;
  quantity: number;
  costBasis: Minor; // remaining cost basis (average-cost method)
  realized: Minor; // realized gain/loss from sales
  dividends: Minor;
  invested: Minor; // total bought (incl. fees)
}

const QTY_EPSILON = 1e-9;

/**
 * Average-cost position accounting. Sales realize (proceeds - fees - avgCost * qty).
 * Transactions are processed chronologically; overselling is clamped and flagged by quantity < 0 never occurring.
 */
export function positions(holdings: WithId<Holding>[], txs: InvestmentTx[]): Map<string, Position> {
  const out = new Map<string, Position>();
  for (const h of holdings) out.set(h.id, { holdingId: h.id, quantity: 0, costBasis: 0, realized: 0, dividends: 0, invested: 0 });
  const sorted = [...txs].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'buy' ? -1 : 1));
  for (const tx of sorted) {
    const p = out.get(tx.holdingId);
    if (!p) continue;
    if (tx.kind === 'buy') {
      const cost = Math.round(tx.quantity * tx.price) + tx.fees;
      p.quantity += tx.quantity;
      p.costBasis += cost;
      p.invested += cost;
    } else if (tx.kind === 'sell') {
      const qty = Math.min(tx.quantity, p.quantity);
      if (qty <= QTY_EPSILON) continue;
      const avg = p.quantity > 0 ? p.costBasis / p.quantity : 0;
      const removedBasis = Math.round(avg * qty);
      const proceeds = Math.round(qty * tx.price) - tx.fees;
      p.realized += proceeds - removedBasis;
      p.costBasis -= removedBasis;
      p.quantity -= qty;
      if (p.quantity < QTY_EPSILON) {
        p.quantity = 0;
        p.costBasis = 0;
      }
    } else if (tx.kind === 'dividend') {
      p.dividends += tx.price - tx.fees;
    }
  }
  return out;
}

export function currentPrice(h: Holding): { price: Minor | null; source: string; at: number | string | null; delayed: boolean } {
  if (h.priceSource === 'coingecko' && h.lastPrice !== undefined) {
    return { price: h.lastPrice, source: h.lastPriceSource ?? 'CoinGecko', at: h.lastPriceAt ?? null, delayed: true };
  }
  if (h.manualPrice !== undefined) return { price: h.manualPrice, source: 'Manual', at: h.priceDate ?? null, delayed: true };
  return { price: null, source: 'No price', at: null, delayed: true };
}

export function holdingValue(h: Holding, quantity: number): Minor {
  const { price } = currentPrice(h);
  return price === null ? 0 : Math.round(price * quantity);
}

export interface PortfolioSummary {
  value: Minor;
  costBasis: Minor;
  unrealized: Minor;
  unrealizedPct: number | null;
  realized: Minor;
  dividends: Minor;
  byType: Record<string, Minor>;
}

export function portfolioSummary(holdings: WithId<Holding>[], txs: InvestmentTx[]): PortfolioSummary {
  const pos = positions(holdings, txs);
  let value = 0;
  let costBasis = 0;
  let realized = 0;
  let dividends = 0;
  const byType: Record<string, Minor> = {};
  for (const h of holdings) {
    const p = pos.get(h.id)!;
    const v = holdingValue(h, p.quantity);
    value += v;
    costBasis += p.costBasis;
    realized += p.realized;
    dividends += p.dividends;
    byType[h.assetType] = (byType[h.assetType] ?? 0) + v;
  }
  const unrealized = value - costBasis;
  return { value, costBasis, unrealized, unrealizedPct: costBasis > 0 ? unrealized / costBasis : null, realized, dividends, byType };
}
