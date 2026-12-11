/**
 * Market data parsing for the live price widget. Pure functions, unit-tested.
 *
 * Crypto: public exchange WebSocket tickers (no keys), straight from the browser.
 *   - Coinbase Advanced Trade: wss://advanced-trade-ws.coinbase.com, channel "ticker" (+ "heartbeats").
 *   - Kraken Spot v2 (fallback): wss://ws.kraken.com/v2, channel "ticker".
 * Stocks: quotes through the owner's Worker (/api/prices/stocks), which holds the optional
 *   FINNHUB_API_KEY secret. Free-tier quotes are polled, not streamed.
 */

export type WatchKind = 'crypto' | 'stock';
export interface WatchItem {
  symbol: string; // BTC, ETH, AAPL …
  kind: WatchKind;
}

export interface Tick {
  symbol: string; // normalised: BTC, AAPL
  price: number;
  changePct24h: number | null;
  /** Exchange/quote timestamp, ms. */
  at: number;
  source: string;
}

export const DEFAULT_WATCHLIST: WatchItem[] = [{ symbol: 'BTC', kind: 'crypto' }];
export const MAX_WATCH = 8;
export const COINBASE_WS = 'wss://advanced-trade-ws.coinbase.com';
export const KRAKEN_WS = 'wss://ws.kraken.com/v2';

const CRYPTO_RE = /^[A-Z0-9]{2,10}$/;
const STOCK_RE = /^[A-Z][A-Z0-9.-]{0,9}$/;

/** Cleans user input ("btc-usd", "$aapl") into a watch item, or null when it can't be a symbol. */
export function parseWatchInput(raw: string, kind: WatchKind): WatchItem | null {
  let s = raw.trim().toUpperCase().replace(/^\$/, '');
  if (kind === 'crypto') s = s.replace(/[-/]?(USD|USDT|USDC)$/, '') || s;
  const ok = kind === 'crypto' ? CRYPTO_RE.test(s) : STOCK_RE.test(s);
  return ok ? { symbol: s, kind } : null;
}

export const coinbaseProduct = (symbol: string) => `${symbol}-USD`;
export const krakenPair = (symbol: string) => `${symbol}/USD`;

export function coinbaseSubscribe(symbols: string[]): string[] {
  const product_ids = symbols.map(coinbaseProduct);
  return [JSON.stringify({ type: 'subscribe', channel: 'ticker', product_ids }), JSON.stringify({ type: 'subscribe', channel: 'heartbeats' })];
}

export function krakenSubscribe(symbols: string[]): string {
  return JSON.stringify({ method: 'subscribe', params: { channel: 'ticker', symbol: symbols.map(krakenPair) } });
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** Coinbase Advanced Trade ticker message → ticks. Anything else (heartbeats, acks) → []. */
export function parseCoinbase(msg: unknown): Tick[] {
  const m = msg as { channel?: string; timestamp?: string; events?: { tickers?: { product_id?: string; price?: string; price_percent_chg_24_h?: string }[] }[] };
  if (!m || m.channel !== 'ticker' || !Array.isArray(m.events)) return [];
  const at = Date.parse(m.timestamp ?? '') || Date.now();
  const out: Tick[] = [];
  for (const e of m.events) {
    for (const t of e.tickers ?? []) {
      const price = num(t.price);
      if (!t.product_id || price === null || price <= 0) continue;
      out.push({ symbol: t.product_id.replace(/-USD$/, ''), price, changePct24h: num(t.price_percent_chg_24_h), at, source: 'Coinbase' });
    }
  }
  return out;
}

/** Kraken v2 ticker snapshot/update → ticks. */
export function parseKraken(msg: unknown): Tick[] {
  const m = msg as { channel?: string; type?: string; data?: { symbol?: string; last?: number; change_pct?: number; timestamp?: string }[] };
  if (!m || m.channel !== 'ticker' || (m.type !== 'snapshot' && m.type !== 'update') || !Array.isArray(m.data)) return [];
  const out: Tick[] = [];
  for (const d of m.data) {
    const price = num(d.last);
    if (!d.symbol || price === null || price <= 0) continue;
    const base = d.symbol.split('/')[0]!;
    out.push({ symbol: base === 'XBT' ? 'BTC' : base, price, changePct24h: num(d.change_pct), at: Date.parse(d.timestamp ?? '') || Date.now(), source: 'Kraken' });
  }
  return out;
}

/** Finnhub /quote body ({ c, dp, t, … }) → tick, or null for unknown symbols (Finnhub answers zeros). */
export function parseFinnhubQuote(symbol: string, q: unknown): Tick | null {
  const b = q as { c?: number; dp?: number | null; t?: number };
  const price = num(b?.c);
  if (price === null || price <= 0 || !b?.t) return null;
  return { symbol, price, changePct24h: num(b.dp), at: b.t * 1000, source: 'Finnhub' };
}

/** Exponential backoff with jitter for reconnects: 1 s, 2 s, 4 s … capped at 30 s. */
export function backoffMs(attempt: number, rand = Math.random()): number {
  const base = Math.min(30_000, 1000 * 2 ** Math.max(0, attempt));
  return Math.round(base * (0.75 + rand * 0.5));
}

/** Formats a price with sensible precision (BTC 97,123.45; small coins more decimals). */
export function formatPrice(p: number): string {
  const digits = p >= 1000 ? 2 : p >= 1 ? 2 : p >= 0.01 ? 4 : 6;
  return p.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits });
}
