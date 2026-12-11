/**
 * Live crypto prices over public exchange WebSockets (Coinbase, falling back to Kraken),
 * plus polled stock quotes from the owner's Worker. Everything here is market data, not
 * personal data: nothing is persisted or synced except the watchlist itself (in settings).
 *
 * Battery and quota: sockets close while the app is hidden and reopen when it becomes visible.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { COINBASE_WS, KRAKEN_WS, type Tick, backoffMs, coinbaseSubscribe, krakenSubscribe, parseCoinbase, parseKraken } from '@/domain/market';
import { api } from './api';

export type FeedState = 'connecting' | 'live' | 'reconnecting' | 'offline' | 'idle';
export interface PriceSnapshot {
  ticks: Map<string, Tick>;
  /** Recent prices per symbol for the sparkline (this session only). */
  history: Map<string, number[]>;
  crypto: { state: FeedState; source: string | null; lastMessageAt: number | null };
  stocks: { state: 'idle' | 'ok' | 'not_configured' | 'unavailable' | 'rate_limited'; at: number | null };
}

const HISTORY_POINTS = 120;
const STOCK_POLL_MS = 20_000;
const STALE_MS = 15_000;

class LivePrices {
  private snap: PriceSnapshot = { ticks: new Map(), history: new Map(), crypto: { state: 'idle', source: null, lastMessageAt: null }, stocks: { state: 'idle', at: null } };
  private listeners = new Set<() => void>();
  private ws: WebSocket | null = null;
  private provider = 0; // 0 Coinbase, 1 Kraken
  private attempt = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private poll: ReturnType<typeof setTimeout> | null = null;
  private crypto: string[] = [];
  private stocks: string[] = [];
  private users = 0;
  private frame = 0;
  private stocksEnabled = false;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  get = () => this.snap;

  /** Called by each mounted widget; the feed runs while at least one is mounted and the page is visible. */
  use(crypto: string[], stocks: string[], stocksEnabled: boolean): () => void {
    this.users++;
    this.configure(crypto, stocks, stocksEnabled);
    if (this.users === 1) document.addEventListener('visibilitychange', this.onVisibility);
    return () => {
      this.users--;
      if (this.users === 0) {
        document.removeEventListener('visibilitychange', this.onVisibility);
        this.stop();
      }
    };
  }

  configure(crypto: string[], stocks: string[], stocksEnabled: boolean) {
    const sameCrypto = crypto.join() === this.crypto.join();
    const sameStocks = stocks.join() === this.stocks.join() && stocksEnabled === this.stocksEnabled;
    this.crypto = crypto;
    this.stocks = stocks;
    this.stocksEnabled = stocksEnabled;
    if (document.visibilityState !== 'visible') return;
    if (!sameCrypto || !this.ws) this.connect();
    if (!sameStocks || !this.poll) this.pollStocks(0);
  }

  private onVisibility = () => {
    if (document.visibilityState === 'visible') {
      this.attempt = 0;
      this.connect();
      this.pollStocks(0);
    } else this.stop();
  };

  private stop() {
    this.closeSocket();
    if (this.retry) clearTimeout(this.retry);
    if (this.poll) clearTimeout(this.poll);
    this.retry = this.poll = null;
    this.setCrypto({ state: 'idle' });
  }

  private closeSocket() {
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    }
  }

  private connect() {
    this.closeSocket();
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    if (!this.crypto.length) return this.setCrypto({ state: 'idle', source: null });
    if (typeof WebSocket === 'undefined' || !navigator.onLine) return this.scheduleReconnect('offline');
    const kraken = this.provider === 1;
    this.setCrypto({ state: this.attempt ? 'reconnecting' : 'connecting', source: kraken ? 'Kraken' : 'Coinbase' });
    let ws: WebSocket;
    try {
      ws = new WebSocket(kraken ? KRAKEN_WS : COINBASE_WS);
    } catch {
      return this.fail();
    }
    this.ws = ws;
    const symbols = [...this.crypto];
    ws.onopen = () => {
      if (kraken) ws.send(krakenSubscribe(symbols));
      else for (const m of coinbaseSubscribe(symbols)) ws.send(m);
    };
    ws.onmessage = (e) => {
      let msg: unknown;
      try {
        msg = JSON.parse(typeof e.data === 'string' ? e.data : '');
      } catch {
        return;
      }
      this.snap.crypto.lastMessageAt = Date.now();
      const ticks = kraken ? parseKraken(msg) : parseCoinbase(msg);
      if (ticks.length) {
        this.attempt = 0;
        if (this.snap.crypto.state !== 'live') this.setCrypto({ state: 'live' });
        this.apply(ticks);
      }
    };
    ws.onerror = () => this.fail();
    ws.onclose = () => this.fail();
    // Heartbeats arrive every second on Coinbase; silence means a dead connection.
    this.watchdog = setInterval(() => {
      const last = this.snap.crypto.lastMessageAt;
      if (this.snap.crypto.state === 'live' && last && Date.now() - last > STALE_MS) this.fail();
    }, 5000);
  }

  private fail() {
    this.closeSocket();
    this.attempt++;
    // After two failed tries on one exchange, try the other.
    if (this.attempt % 2 === 0) this.provider = 1 - this.provider;
    this.scheduleReconnect(navigator.onLine ? 'reconnecting' : 'offline');
  }

  private scheduleReconnect(state: FeedState) {
    this.setCrypto({ state });
    if (this.retry || document.visibilityState !== 'visible' || this.users === 0) return;
    this.retry = setTimeout(() => {
      this.retry = null;
      this.connect();
    }, backoffMs(this.attempt));
  }

  private pollStocks(delay: number) {
    if (this.poll) clearTimeout(this.poll);
    this.poll = null;
    if (!this.stocks.length || !this.stocksEnabled) {
      this.snap = { ...this.snap, stocks: { state: 'idle', at: null } };
      return this.emit();
    }
    this.poll = setTimeout(async () => {
      try {
        const res = await api.get<{ quotes: Record<string, Tick | null>; at: number }>(`/api/prices/stocks?symbols=${encodeURIComponent(this.stocks.join(','))}`, 10_000);
        this.apply(Object.values(res.quotes).filter((t): t is Tick => !!t));
        this.snap = { ...this.snap, stocks: { state: 'ok', at: res.at } };
      } catch (e) {
        const status = (e as { status?: number }).status;
        const code = (e as { code?: string }).code;
        this.snap = { ...this.snap, stocks: { state: status === 412 || code === 'not_configured' ? 'not_configured' : status === 429 ? 'rate_limited' : 'unavailable', at: this.snap.stocks.at } };
      }
      this.emit();
      if (this.snap.stocks.state !== 'not_configured' && document.visibilityState === 'visible' && this.users > 0) this.pollStocks(STOCK_POLL_MS);
    }, delay);
  }

  private apply(ticks: Tick[]) {
    const nextTicks = new Map(this.snap.ticks);
    const nextHist = new Map(this.snap.history);
    for (const t of ticks) {
      nextTicks.set(t.symbol, t);
      const h = nextHist.get(t.symbol) ?? [];
      nextHist.set(t.symbol, [...h.slice(-(HISTORY_POINTS - 1)), t.price]);
    }
    this.snap = { ...this.snap, ticks: nextTicks, history: nextHist };
    this.emit();
  }

  private setCrypto(patch: Partial<PriceSnapshot['crypto']>) {
    this.snap = { ...this.snap, crypto: { ...this.snap.crypto, ...patch } };
    this.emit();
  }

  /** Coalesces bursts of ticks into at most one render per animation frame. */
  private emit() {
    if (this.frame) return;
    const run = () => {
      this.frame = 0;
      this.listeners.forEach((f) => f());
    };
    this.frame = typeof requestAnimationFrame === 'function' && document.visibilityState === 'visible' ? requestAnimationFrame(run) : (setTimeout(run, 0) as unknown as number);
  }
}

export const livePrices = new LivePrices();

export function useLivePrices(crypto: string[], stocks: string[], stocksEnabled: boolean): PriceSnapshot {
  const key = `${crypto.join()}|${stocks.join()}|${stocksEnabled}`;
  useEffect(() => livePrices.use(crypto, stocks, stocksEnabled), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => livePrices.configure(crypto, stocks, stocksEnabled), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return useSyncExternalStore(livePrices.subscribe, livePrices.get, livePrices.get);
}
