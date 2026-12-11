import { describe, expect, it } from 'vitest';
import { backoffMs, coinbaseSubscribe, formatPrice, krakenSubscribe, parseCoinbase, parseFinnhubQuote, parseKraken, parseWatchInput } from '@/domain/market';

describe('market data parsing', () => {
  it('parses Coinbase Advanced Trade ticker messages and ignores heartbeats', () => {
    const msg = {
      channel: 'ticker',
      timestamp: '2026-12-11T15:00:00.123Z',
      sequence_num: 4,
      events: [{ type: 'update', tickers: [{ type: 'ticker', product_id: 'BTC-USD', price: '97123.45', price_percent_chg_24_h: '-1.234' }] }],
    };
    expect(parseCoinbase(msg)).toEqual([{ symbol: 'BTC', price: 97123.45, changePct24h: -1.234, at: Date.parse('2026-12-11T15:00:00.123Z'), source: 'Coinbase' }]);
    expect(parseCoinbase({ channel: 'heartbeats', events: [{ current_time: 'x', heartbeat_counter: 1 }] })).toEqual([]);
    expect(parseCoinbase({ channel: 'ticker', events: [{ tickers: [{ product_id: 'BTC-USD', price: 'oops' }] }] })).toEqual([]);
  });

  it('parses Kraken v2 ticker snapshots and updates', () => {
    const msg = { channel: 'ticker', type: 'update', data: [{ symbol: 'BTC/USD', last: 97000.1, change_pct: 0.5, timestamp: '2026-12-11T15:00:01Z' }] };
    expect(parseKraken(msg)).toEqual([{ symbol: 'BTC', price: 97000.1, changePct24h: 0.5, at: Date.parse('2026-12-11T15:00:01Z'), source: 'Kraken' }]);
    expect(parseKraken({ channel: 'heartbeat' })).toEqual([]);
    expect(parseKraken({ method: 'subscribe', success: true })).toEqual([]);
  });

  it('builds subscribe messages in the documented shapes', () => {
    expect(JSON.parse(coinbaseSubscribe(['BTC', 'ETH'])[0]!)).toEqual({ type: 'subscribe', channel: 'ticker', product_ids: ['BTC-USD', 'ETH-USD'] });
    expect(JSON.parse(coinbaseSubscribe(['BTC'])[1]!)).toEqual({ type: 'subscribe', channel: 'heartbeats' });
    expect(JSON.parse(krakenSubscribe(['BTC']))).toEqual({ method: 'subscribe', params: { channel: 'ticker', symbol: ['BTC/USD'] } });
  });

  it('parses Finnhub quotes and treats zero answers as unknown symbols', () => {
    expect(parseFinnhubQuote('AAPL', { c: 231.5, d: 1.2, dp: 0.52, t: 1_800_000_000 })).toEqual({ symbol: 'AAPL', price: 231.5, changePct24h: 0.52, at: 1_800_000_000_000, source: 'Finnhub' });
    expect(parseFinnhubQuote('ZZZZ', { c: 0, d: null, dp: null, t: 0 })).toBeNull();
  });

  it('normalises watchlist input', () => {
    expect(parseWatchInput(' btc-usd ', 'crypto')).toEqual({ symbol: 'BTC', kind: 'crypto' });
    expect(parseWatchInput('eth/usdt', 'crypto')).toEqual({ symbol: 'ETH', kind: 'crypto' });
    expect(parseWatchInput('$aapl', 'stock')).toEqual({ symbol: 'AAPL', kind: 'stock' });
    expect(parseWatchInput('BRK.B', 'stock')).toEqual({ symbol: 'BRK.B', kind: 'stock' });
    expect(parseWatchInput('<script>', 'stock')).toBeNull();
    expect(parseWatchInput('', 'crypto')).toBeNull();
  });

  it('backs off exponentially with a cap', () => {
    expect(backoffMs(0, 0.5)).toBe(1000);
    expect(backoffMs(3, 0.5)).toBe(8000);
    expect(backoffMs(20, 0.5)).toBe(30000);
  });

  it('formats prices with sensible precision', () => {
    expect(formatPrice(97123.456)).toBe('$97,123.46');
    expect(formatPrice(0.1234)).toBe('$0.1234');
  });
});
