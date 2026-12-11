/**
 * Isolated demo dataset. Entirely fictional, deterministic (seeded PRNG) and generated
 * relative to today so charts always look current. Never persisted or synced.
 */
import type { RobloxGameStats, RobloxSeriesPoint } from '@shared/protocol';
import { type ISODate, addDays, addMonths, getOwnerTimeZone, startOfMonth, today, weekday } from '@/lib/dates';
import { computeNetWorth, snapshotFrom } from '@/domain/wealth';
import { DEFAULT_CATEGORIES } from '@/domain/finance';
import type { RecordStore } from './store';
import { DEFAULT_SETTINGS } from './settings';
import type * as T from './types';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEMO_GAMES = [
  { universeId: 9100000001, placeId: 9200000001, name: 'Skyline Tycoon', role: 'owned' as const, base: 1450, visits: 18_400_000, fav: 212_000, up: 48_200, down: 5_100, created: '2024-03-02' },
  { universeId: 9100000002, placeId: 9200000002, name: 'Neon Drift Racing', role: 'owned' as const, base: 310, visits: 2_950_000, fav: 41_800, up: 9_100, down: 1_450, created: '2025-06-18' },
  { universeId: 9100000003, placeId: 9200000003, name: 'Obby Rush (competitor)', role: 'competitor' as const, base: 5200, visits: 96_000_000, fav: 980_000, up: 210_000, down: 31_000, created: '2023-01-10' },
];

/** Concurrent players with a daily cycle (peaks ~19:00 local), weekend lift and gentle growth. */
let ownerFmt: Intl.DateTimeFormat | null = null;
/** Hour (fractional) and weekday in the owner's time zone, so demo curves match chart labels. */
function ownerClock(t: number): { hour: number; dow: number } {
  ownerFmt ??= new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: 'numeric', weekday: 'short', hourCycle: 'h23', timeZone: getOwnerTimeZone() });
  const parts = ownerFmt.formatToParts(t);
  const get = (k: string) => parts.find((p) => p.type === k)?.value ?? '0';
  return { hour: Number(get('hour')) + Number(get('minute')) / 60, dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday')) };
}

function ccu(base: number, t: number, seed: number): number {
  const r = rng(Math.floor(t / 300_000) + seed);
  const { hour, dow } = ownerClock(t);
  const daily = 0.55 + 0.45 * Math.cos(((hour - 19) / 24) * 2 * Math.PI);
  const weekend = dow === 0 || dow === 6 ? 1.22 : 1;
  const growth = 1 + ((t - Date.now()) / (180 * 86400_000)) * 0.35;
  return Math.max(0, Math.round(base * daily * weekend * Math.max(0.3, growth) * (0.93 + r() * 0.14)));
}

export function demoRobloxHistory(universeId: number, range: string): RobloxSeriesPoint[] {
  const g = DEMO_GAMES.find((x) => x.universeId === universeId);
  if (!g) return [];
  const now = Date.now();
  const seed = universeId % 1000;
  const spans: Record<string, [number, number]> = { '24h': [86400_000, 300_000], '3d': [3 * 86400_000, 900_000], '7d': [7 * 86400_000, 3600_000], '30d': [30 * 86400_000, 3600_000 * 4], '90d': [90 * 86400_000, 86400_000], '1y': [365 * 86400_000, 86400_000], all: [365 * 86400_000, 86400_000] };
  const [span, step] = spans[range] ?? spans['24h']!;
  const out: RobloxSeriesPoint[] = [];
  for (let t = now - span; t <= now; t += step) {
    if (step >= 86400_000) {
      let max = 0;
      let sum = 0;
      for (let h = 0; h < 24; h += 2) {
        const v = ccu(g.base, t + h * 3600_000, seed);
        max = Math.max(max, v);
        sum += v;
      }
      out.push({ t, playing: Math.round(sum / 12), max, visits: Math.round(g.visits - ((now - t) / 86400_000) * g.base * 9) });
    } else out.push({ t, playing: ccu(g.base, t, seed), visits: Math.round(g.visits - ((now - t) / 86400_000) * g.base * 9) });
  }
  return out;
}

export function demoRobloxSummary() {
  const now = Date.now();
  const games: RobloxGameStats[] = DEMO_GAMES.map((g) => {
    const seed = g.universeId % 1000;
    const day = demoRobloxHistory(g.universeId, '24h').map((p) => p.playing);
    const week = demoRobloxHistory(g.universeId, '7d').map((p) => p.playing);
    const playing = ccu(g.base, now, seed);
    const sinceMidnight = Math.max(1, Math.ceil((ownerClock(now).hour * 60) / 5));
    const peakToday = Math.max(...day.slice(-sinceMidnight), playing);
    return {
      universeId: g.universeId,
      placeId: g.placeId,
      name: g.name,
      creatorName: g.role === 'owned' ? 'ZonaDemoStudio' : 'Fictional Games Co',
      iconUrl: null,
      description: 'Fictional demo experience used to preview ZONA.',
      createdAt: `${g.created}T00:00:00Z`,
      updatedAt: new Date(now - 2 * 86400_000).toISOString(),
      maxPlayers: 24,
      playing,
      visits: g.visits,
      favorites: g.fav,
      upVotes: g.up,
      downVotes: g.down,
      lastPolledAt: now - 90_000,
      lastOkAt: now - 90_000,
      lastError: null,
      recordPeak: Math.round(g.base * 1.9),
      recordPeakAt: now - 9 * 86400_000,
      peakToday,
      peakWeek: Math.max(...week),
      peakMonth: Math.round(Math.max(...week) * 1.06),
      avgToday: day.reduce((a, b) => a + b, 0) / day.length,
      avgWeek: week.reduce((a, b) => a + b, 0) / week.length,
      visitsDelta24h: Math.round(g.base * 9.4),
    };
  });
  return { games, intervalMinutes: 5, effectiveIntervalMinutes: 5, serverTime: now, demo: true };
}

export function seedDemo(store: RecordStore) {
  const r = rng(20261211);
  const pick = <V>(arr: V[]) => arr[Math.floor(r() * arr.length)]!;
  const between = (lo: number, hi: number) => Math.round(lo + r() * (hi - lo));
  const ref = today();
  const start = addMonths(startOfMonth(ref), -13, 1);
  let n = 0;
  const id = (p: string) => `demo-${p}-${(++n).toString(36)}`;

  store.batch(() => {
    const put = <V extends object>(c: Parameters<RecordStore['put']>[0], rid: string, data: V) => store.put(c, rid, data);

    put('settings', 'settings', { ...DEFAULT_SETTINGS, displayName: 'Zona', onboarded: true, lastBackupAt: Date.now() - 6 * 86400_000 } satisfies T.Settings);

    // ── Accounts ──
    const acc = {
      checking: 'demo-acc-checking',
      savings: 'demo-acc-savings',
      card: 'demo-acc-card',
      brokerage: 'demo-acc-brokerage',
      roth: 'demo-acc-roth',
      car: 'demo-acc-carloan',
      cash: 'demo-acc-cash',
    };
    const accounts: [string, T.Account][] = [
      [acc.checking, { name: 'Everyday Checking', kind: 'checking', institution: 'Harbor Bank (fictional)', openingBalance: 284000, openingDate: start, includeInNetWorth: true, color: '#60A5FA' }],
      [acc.savings, { name: 'High-Yield Savings', kind: 'savings', institution: 'Harbor Bank (fictional)', openingBalance: 920000, openingDate: start, includeInNetWorth: true, color: '#34D399', interestRate: 4.1 }],
      [acc.card, { name: 'Rewards Card', kind: 'credit_card', institution: 'Atlas Card (fictional)', openingBalance: 61000, openingDate: start, includeInNetWorth: true, creditLimit: 1500000, interestRate: 24.9, color: '#F87171' }],
      [acc.brokerage, { name: 'Brokerage', kind: 'investment', institution: 'Summit Invest (fictional)', openingBalance: 15000, openingDate: start, includeInNetWorth: true, color: '#A78BFA' }],
      [acc.roth, { name: 'Roth IRA', kind: 'retirement', institution: 'Summit Invest (fictional)', openingBalance: 640000, openingDate: start, includeInNetWorth: true, color: '#818CF8' }],
      [acc.car, { name: 'Auto Loan', kind: 'vehicle_loan', institution: 'Metro Credit Union (fictional)', openingBalance: 1450000, openingDate: start, includeInNetWorth: true, interestRate: 6.4, color: '#FBBF24' }],
      [acc.cash, { name: 'Wallet Cash', kind: 'cash', openingBalance: 12000, openingDate: start, includeInNetWorth: true }],
    ];
    for (const [k, v] of accounts) put('accounts', k, v);
    for (const c of DEFAULT_CATEGORIES) {
      const { id: cid, ...rest } = c;
      put('categories', cid, rest);
    }

    // ── Transactions (14 months) ──
    const tx = (t: T.Transaction) => put('transactions', id('tx'), t);
    const payees: Record<string, string[]> = {
      'cat-groceries': ['Fresh Market', 'Green Grocer', 'Corner Foods'],
      'cat-dining': ['Noodle House', 'Taco Stand', 'Brew Café', 'Pizza Loft'],
      'cat-transport': ['Fuel Stop', 'City Transit', 'Parking Garage'],
      'cat-shopping': ['Tech Outlet', 'Online Market', 'Outfitters'],
      'cat-entertainment': ['Cinema 8', 'Game Store', 'Concert Hall'],
      'cat-tech': ['Cloud Tools', 'Dev Assets Store', 'Hardware Shop'],
      'cat-health': ['Pharmacy', 'Gym Day Pass'],
    };
    for (let d = start; d <= ref; d = addDays(d, 1)) {
      const day = Number(d.slice(8, 10));
      const dow = weekday(d);
      if (dow === 5 && Math.floor((Date.parse(d) - Date.parse(start)) / 86400000 / 7) % 2 === 0)
        tx({ date: d, kind: 'income', amount: 231500 + between(-4000, 4000), accountId: acc.checking, categoryId: 'cat-salary', payee: 'Northwind Logistics (fictional) payroll' });
      if (day === 1) tx({ date: d, kind: 'expense', amount: 145000, accountId: acc.checking, categoryId: 'cat-housing', payee: 'Maple Court Apartments' });
      if (day === 3) tx({ date: d, kind: 'expense', amount: 38900, accountId: acc.checking, categoryId: 'cat-transport', payee: 'Metro Credit Union auto payment' });
      if (day === 3) tx({ date: d, kind: 'transfer', amount: 38900 - 7700, accountId: acc.checking, toAccountId: acc.car, payee: 'Auto loan principal' });
      if (day === 5) tx({ date: d, kind: 'transfer', amount: 60000, accountId: acc.checking, toAccountId: acc.savings, payee: 'Monthly savings' });
      if (day === 6) tx({ date: d, kind: 'transfer', amount: 50000, accountId: acc.checking, toAccountId: acc.roth, payee: 'Roth contribution' });
      if (day === 8) tx({ date: d, kind: 'expense', amount: between(9000, 14500), accountId: acc.checking, categoryId: 'cat-utilities', payee: 'City Power & Water' });
      if (day === 12) tx({ date: d, kind: 'expense', amount: 2000, accountId: acc.card, categoryId: 'cat-subscriptions', payee: 'AI Assistant Plus' });
      if (day === 14) tx({ date: d, kind: 'expense', amount: 1599, accountId: acc.card, categoryId: 'cat-subscriptions', payee: 'StreamFlix' });
      if (day === 18) tx({ date: d, kind: 'expense', amount: 12900, accountId: acc.card, categoryId: 'cat-insurance', payee: 'Shield Auto Insurance' });
      if (day === 20) tx({ date: d, kind: 'transfer', amount: between(55000, 90000), accountId: acc.checking, toAccountId: acc.card, payee: 'Card payment' });
      if (day === 25 && r() > 0.3) tx({ date: d, kind: 'income', amount: between(18000, 64000), accountId: acc.checking, categoryId: 'cat-business-income', payee: 'Owner draw — Pixel Forge (fictional)' });
      if (r() < 0.36) tx({ date: d, kind: 'expense', amount: between(2400, 11800), accountId: pick([acc.card, acc.checking]), categoryId: 'cat-groceries', payee: pick(payees['cat-groceries']!) });
      if (r() < 0.3) tx({ date: d, kind: 'expense', amount: between(900, 4800), accountId: acc.card, categoryId: 'cat-dining', payee: pick(payees['cat-dining']!) });
      if (r() < 0.14) tx({ date: d, kind: 'expense', amount: between(2500, 6200), accountId: acc.card, categoryId: 'cat-transport', payee: pick(payees['cat-transport']!) });
      if (r() < 0.06) tx({ date: d, kind: 'expense', amount: between(1800, 21000), accountId: acc.card, categoryId: 'cat-shopping', payee: pick(payees['cat-shopping']!), tags: r() > 0.5 ? ['online'] : undefined });
      if (r() < 0.05) tx({ date: d, kind: 'expense', amount: between(1200, 7500), accountId: acc.card, categoryId: 'cat-entertainment', payee: pick(payees['cat-entertainment']!) });
      if (r() < 0.04) tx({ date: d, kind: 'expense', amount: between(1500, 18900), accountId: acc.card, categoryId: 'cat-tech', payee: pick(payees['cat-tech']!), tags: ['dev'] });
      if (r() < 0.02) tx({ date: d, kind: 'refund', amount: between(1500, 6000), accountId: acc.card, categoryId: 'cat-shopping', payee: 'Online Market refund' });
      if (day === 28 && r() > 0.5) tx({ date: d, kind: 'income', amount: between(900, 1600), accountId: acc.savings, categoryId: 'cat-other-income', payee: 'Interest' });
    }

    // ── Budgets & recurring ──
    const budgets: [string, number][] = [
      ['cat-groceries', 70000],
      ['cat-dining', 32000],
      ['cat-transport', 58000],
      ['cat-shopping', 25000],
      ['cat-entertainment', 12000],
      ['cat-tech', 15000],
      ['cat-subscriptions', 6000],
    ];
    for (const [c, l] of budgets) put('budgets', id('budget'), { categoryId: c, limit: l, rollover: c === 'cat-tech', startMonth: start.slice(0, 7) } satisfies T.Budget);
    const lastPosted = (dayOfMonth: number) => {
      const thisMonth = `${ref.slice(0, 7)}-${String(dayOfMonth).padStart(2, '0')}`;
      return thisMonth <= ref ? thisMonth : addMonths(thisMonth, -1, dayOfMonth);
    };
    const rec: [string, T.Recurring][] = [
      ['Rent', { name: 'Rent', kind: 'expense', amount: 145000, cadence: 'monthly', startDate: `${start.slice(0, 7)}-01`, accountId: acc.checking, categoryId: 'cat-housing', isBill: true, active: true, lastPostedDate: lastPosted(1) }],
      ['Auto loan', { name: 'Auto loan payment', kind: 'expense', amount: 38900, cadence: 'monthly', startDate: `${start.slice(0, 7)}-03`, accountId: acc.checking, categoryId: 'cat-transport', isBill: true, active: true, lastPostedDate: lastPosted(3) }],
      ['Utilities', { name: 'City Power & Water', kind: 'expense', amount: 12000, cadence: 'monthly', startDate: `${start.slice(0, 7)}-08`, accountId: acc.checking, categoryId: 'cat-utilities', isBill: true, active: true, lastPostedDate: lastPosted(8) }],
      ['AI', { name: 'AI Assistant Plus', kind: 'expense', amount: 2000, cadence: 'monthly', startDate: `${start.slice(0, 7)}-12`, accountId: acc.card, categoryId: 'cat-subscriptions', isSubscription: true, active: true, lastPostedDate: lastPosted(12) }],
      ['Stream', { name: 'StreamFlix', kind: 'expense', amount: 1599, cadence: 'monthly', startDate: `${start.slice(0, 7)}-14`, accountId: acc.card, categoryId: 'cat-subscriptions', isSubscription: true, active: true, lastPostedDate: lastPosted(14), cancelBy: addDays(ref, 5) }],
      ['Insurance', { name: 'Shield Auto Insurance', kind: 'expense', amount: 12900, cadence: 'monthly', startDate: `${start.slice(0, 7)}-18`, accountId: acc.card, categoryId: 'cat-insurance', isBill: true, active: true, lastPostedDate: lastPosted(18) }],
      ['Domain', { name: 'Domain & hosting bundle', kind: 'expense', amount: 4800, cadence: 'yearly', startDate: addDays(ref, 9), accountId: acc.card, categoryId: 'cat-tech', isSubscription: true, active: true }],
      ['Salary', { name: 'Northwind payroll', kind: 'income', amount: 231500, cadence: 'biweekly', startDate: start, accountId: acc.checking, categoryId: 'cat-salary', active: true, lastPostedDate: addDays(ref, -((weekday(ref) + 2) % 7)) }],
    ];
    for (const [, v] of rec) put('recurring', id('rec'), v);

    // ── Assets & investments ──
    const assets: T.Asset[] = [
      { name: '2021 Hatchback', assetClass: 'vehicle', value: 1680000, valuationDate: addDays(ref, -20), valuationMethod: 'estimated', purchasePrice: 2350000, purchaseDate: '2023-04-14', includeInNetWorth: true, status: 'owned', notes: 'Estimate from a used-car pricing guide (fictional).' },
      { name: 'Custom Dev PC (RTX build)', assetClass: 'computer', value: 165000, valuationDate: addDays(ref, -40), valuationMethod: 'estimated', purchasePrice: 248000, purchaseDate: '2024-11-02', includeInNetWorth: true, status: 'owned', warrantyUntil: addDays(ref, 120) },
      { name: 'iPhone', assetClass: 'electronics', value: 62000, valuationDate: addDays(ref, -40), valuationMethod: 'estimated', purchasePrice: 109900, purchaseDate: '2025-09-20', includeInNetWorth: true, status: 'owned', warrantyUntil: addDays(ref, 25) },
      { name: 'Pixel Forge Studio (100%)', assetClass: 'business', value: 900000, valuationDate: addDays(ref, -60), valuationMethod: 'estimated', includeInNetWorth: true, status: 'owned', notes: 'Conservative 1× annual profit estimate.' },
      { name: 'Ultrawide monitor', assetClass: 'electronics', value: 0, valuationDate: ref, valuationMethod: 'manual', purchasePrice: 54900, includeInNetWorth: false, status: 'planned' },
    ];
    for (const a of assets) put('assets', id('asset'), a);
    const holdings: [string, T.Holding, [number, number, number][]][] = [
      ['demo-h-vti', { symbol: 'VTI', name: 'Total Market ETF', assetType: 'etf', accountId: acc.roth, priceSource: 'manual', manualPrice: 31240, priceDate: addDays(ref, -1) }, [[-400, 24.5, 22100], [-300, 10, 23900], [-180, 8, 26800], [-60, 6, 29900]]],
      ['demo-h-aapl', { symbol: 'AAPL', name: 'Apple Inc.', assetType: 'stock', accountId: acc.brokerage, priceSource: 'manual', manualPrice: 23410, priceDate: addDays(ref, -1) }, [[-350, 12, 18900], [-120, 5, 21400]]],
      ['demo-h-msft', { symbol: 'MSFT', name: 'Microsoft', assetType: 'stock', accountId: acc.brokerage, priceSource: 'manual', manualPrice: 47120, priceDate: addDays(ref, -1) }, [[-260, 4, 41200]]],
      ['demo-h-btc', { symbol: 'BTC', name: 'Bitcoin', assetType: 'crypto', priceSource: 'manual', coingeckoId: 'bitcoin', manualPrice: 9420000, priceDate: addDays(ref, -1) }, [[-420, 0.035, 5210000], [-200, 0.02, 6890000]]],
      ['demo-h-eth', { symbol: 'ETH', name: 'Ethereum', assetType: 'crypto', priceSource: 'manual', coingeckoId: 'ethereum', manualPrice: 341000, priceDate: addDays(ref, -1) }, [[-300, 0.6, 248000]]],
    ];
    for (const [hid, h, buys] of holdings) {
      put('holdings', hid, h);
      for (const [offset, q, p] of buys) put('investmentTx', id('itx'), { holdingId: hid, date: addDays(ref, offset), kind: 'buy', quantity: q, price: p, fees: 0 } satisfies T.InvestmentTx);
    }
    put('investmentTx', id('itx'), { holdingId: 'demo-h-aapl', date: addDays(ref, -40), kind: 'sell', quantity: 3, price: 22800, fees: 0 } satisfies T.InvestmentTx);
    put('investmentTx', id('itx'), { holdingId: 'demo-h-vti', date: addDays(ref, -75), kind: 'dividend', quantity: 0, price: 8420, fees: 0 } satisfies T.InvestmentTx);
    for (const w of [
      { symbol: 'NVDA', assetType: 'stock', targetPrice: 15000, notes: 'Wait for pullback' },
      { symbol: 'SOL', assetType: 'crypto', notes: 'Research staking' },
    ] as T.WatchItem[])
      put('watchlist', id('watch'), w);

    // ── Businesses ──
    const biz1 = 'demo-biz-pixel';
    const biz2 = 'demo-biz-lumen';
    put('businesses', biz1, { name: 'Pixel Forge Studio', kind: 'Digital assets & Roblox commissions', status: 'active', startDate: '2024-02-01', taxReserveRate: 0.25, monthlyRevenueTarget: 350000, color: '#A78BFA' } satisfies T.Business);
    put('businesses', biz2, { name: 'Lumen Prints', kind: 'Print-on-demand storefront', status: 'active', startDate: '2025-05-10', taxReserveRate: 0.22, monthlyRevenueTarget: 120000, color: '#60A5FA' } satisfies T.Business);
    const products: [string, T.Product][] = [
      ['demo-p-ui', { businessId: biz1, name: 'UI Kit for Roblox', kind: 'digital', price: 2900, cost: 0, active: true, sku: 'PF-UI' }],
      ['demo-p-map', { businessId: biz1, name: 'Custom map commission', kind: 'service', price: 45000, cost: 6000, active: true, sku: 'PF-MAP' }],
      ['demo-p-scr', { businessId: biz1, name: 'Script pack', kind: 'digital', price: 1900, cost: 0, active: true, sku: 'PF-SCR' }],
      ['demo-p-poster', { businessId: biz2, name: 'Neon city poster', kind: 'product', price: 2400, cost: 900, stock: 38, reorderLevel: 15, active: true, sku: 'LP-NEON' }],
      ['demo-p-tee', { businessId: biz2, name: 'Pixel tee', kind: 'product', price: 2800, cost: 1150, stock: 9, reorderLevel: 12, active: true, sku: 'LP-TEE' }],
    ];
    for (const [pid, p] of products) put('products', pid, p);
    const customers = ['Brightside Games', 'Kestrel Studio', 'Nova Labs', 'Orbit Interactive', 'Juniper Co'];
    for (const c of customers) put('customers', id('cust'), { businessId: biz1, name: `${c} (fictional)` } satisfies T.Customer);
    for (let d = addMonths(ref, -8); d <= ref; d = addDays(d, 1)) {
      const growth = 1 + (Date.parse(d) - Date.parse(ref)) / (400 * 86400000);
      const sale = (b: string, pid: string, qty: number, stage: T.SaleStage = 'completed', customer?: string) => {
        const p = products.find(([k]) => k === pid)![1];
        const amount = p.price * qty;
        put('sales', id('sale'), { businessId: b, date: d, item: p.name, productId: pid, quantity: qty, amount, fees: Math.round(amount * (b === biz2 ? 0.08 : 0.04)) + 30, cogs: p.cost * qty, stage, channel: b === biz2 ? pick(['Etsy-style shop', 'Own site']) : pick(['Creator marketplace', 'Direct']), customer } satisfies T.Sale);
      };
      if (r() < 0.55 * growth) sale(biz1, 'demo-p-ui', between(1, 3));
      if (r() < 0.35 * growth) sale(biz1, 'demo-p-scr', between(1, 2));
      if (r() < 0.05 * growth) sale(biz1, 'demo-p-map', 1, 'completed', `${pick(customers)} (fictional)`);
      if (r() < 0.5 * growth) sale(biz2, pick(['demo-p-poster', 'demo-p-tee']), between(1, 2));
      if (r() < 0.012) sale(biz2, 'demo-p-tee', 1, 'refunded');
      if (Number(d.slice(8)) === 2) {
        put('bizExpenses', id('bx'), { businessId: biz1, date: d, category: 'software', amount: 5400, vendor: 'Design suite' } satisfies T.BizExpense);
        put('bizExpenses', id('bx'), { businessId: biz2, date: d, category: 'software', amount: 3900, vendor: 'Storefront plan' } satisfies T.BizExpense);
      }
      if (Number(d.slice(8)) === 15) {
        put('bizExpenses', id('bx'), { businessId: biz1, date: d, category: 'advertising', amount: between(4000, 12000), vendor: 'Sponsored listings' } satisfies T.BizExpense);
        put('bizExpenses', id('bx'), { businessId: biz2, date: d, category: 'advertising', amount: between(6000, 15000), vendor: 'Social ads' } satisfies T.BizExpense);
      }
      if (Number(d.slice(8)) === 22 && r() > 0.4) put('bizExpenses', id('bx'), { businessId: biz1, date: d, category: 'contractors', amount: between(15000, 40000), vendor: 'Freelance modeler' } satisfies T.BizExpense);
    }
    for (const [stage, item, amt] of [
      ['lead', 'Lobby redesign — Nova Labs', 120000],
      ['quoted', 'Racing map — Orbit Interactive', 85000],
      ['pending', 'UI overhaul — Kestrel Studio', 60000],
      ['active', 'Tycoon systems — Brightside', 150000],
    ] as [T.SaleStage, string, number][])
      put('sales', id('sale'), { businessId: biz1, date: addDays(ref, -between(1, 20)), item, quantity: 1, amount: amt, fees: 0, cogs: 0, stage, customer: item.split('— ')[1] } satisfies T.Sale);
    put('invoices', id('inv'), { businessId: biz1, number: 'PF-1042', customer: 'Kestrel Studio (fictional)', issueDate: addDays(ref, -35), dueDate: addDays(ref, -5), amount: 60000, status: 'sent' } satisfies T.Invoice);
    put('invoices', id('inv'), { businessId: biz1, number: 'PF-1043', customer: 'Brightside Games (fictional)', issueDate: addDays(ref, -10), dueDate: addDays(ref, 20), amount: 75000, status: 'sent' } satisfies T.Invoice);
    put('invoices', id('inv'), { businessId: biz1, number: 'PF-1039', customer: 'Nova Labs (fictional)', issueDate: addDays(ref, -60), dueDate: addDays(ref, -30), amount: 45000, status: 'paid', paidDate: addDays(ref, -28) } satisfies T.Invoice);

    // ── Roblox ──
    for (const g of DEMO_GAMES) put('robloxGames', `demo-rbx-${g.universeId}`, { universeId: g.universeId, placeId: g.placeId, name: g.name, role: g.role, tracking: true, iconUrl: null } satisfies T.RobloxGame);
    for (let m = 6; m >= 0; m--) {
      const date = addMonths(startOfMonth(ref), -m, 1);
      put('robloxFinance', id('rf'), { date, kind: 'earned', universeId: 9100000001, robux: between(52000, 88000) + (6 - m) * 6000 } satisfies T.RobloxFinance);
      put('robloxFinance', id('rf'), { date, kind: 'earned', universeId: 9100000002, robux: between(9000, 21000) } satisfies T.RobloxFinance);
      put('robloxFinance', id('rf'), { date: addDays(date, 9), kind: 'ad_spend', universeId: 9100000002, robux: between(4000, 9000) } satisfies T.RobloxFinance);
      if (m % 2 === 0) put('robloxFinance', id('rf'), { date: addDays(date, 14), kind: 'dev_payment', universeId: 9100000001, robux: between(8000, 15000), notes: 'Builder commission' } satisfies T.RobloxFinance);
    }
    put('robloxFinance', id('rf'), { date: addMonths(ref, -3), kind: 'devex_cashout', robux: 120000, usd: 45600, notes: 'DevEx payout' } satisfies T.RobloxFinance);
    put('robloxFinance', id('rf'), { date: addDays(ref, -2), kind: 'pending', robux: 14200 } satisfies T.RobloxFinance);
    for (let i = 29; i >= 0; i--) {
      const date = addDays(ref, -i);
      put('robloxMetrics', id('rm'), { universeId: 9100000001, date, dau: between(21000, 27000) + (29 - i) * 80, revenueRobux: between(1800, 3200), d1Retention: 0.24 + r() * 0.04, d7Retention: 0.085 + r() * 0.02, avgSessionMin: 17 + r() * 5, payerConversion: 0.018 + r() * 0.006, newUsers: between(9000, 14000), source: 'manual' } satisfies T.RobloxMetric);
    }
    put('campaigns', id('camp'), { universeId: 9100000002, name: 'Season 2 sponsored push', channel: 'Sponsored experiences', startDate: addDays(ref, -12), endDate: addDays(ref, 2), budgetRobux: 25000, status: 'running' } satisfies T.Campaign);
    put('campaigns', id('camp'), { universeId: 9100000001, name: 'Winter update teaser', channel: 'Social', startDate: addDays(ref, 6), status: 'planned' } satisfies T.Campaign);

    // ── Projects ──
    const pZona = 'demo-proj-zona';
    const pSky = 'demo-proj-skyline';
    const pNeon = 'demo-proj-neon';
    const pSite = 'demo-proj-site';
    const projects: [string, T.Project][] = [
      [pZona, { name: 'ZONA Command Center', description: 'Personal operating system PWA.', kind: 'software', status: 'active', priority: 'high', repo: 'https://github.com/example/zona', stack: ['React', 'TypeScript', 'Cloudflare'], startDate: addDays(ref, -30), dueDate: addDays(ref, 21), color: '#A78BFA' }],
      [pSky, { name: 'Skyline Tycoon — Winter Update', description: 'Seasonal content + rebirth system.', kind: 'roblox', status: 'active', priority: 'critical', stack: ['Luau', 'Rojo'], startDate: addDays(ref, -45), dueDate: addDays(ref, 9), color: '#60A5FA', universeId: 9100000001 }],
      [pNeon, { name: 'Neon Drift — Season 2', description: 'New tracks, ranked mode.', kind: 'roblox', status: 'active', priority: 'medium', stack: ['Luau'], startDate: addDays(ref, -20), dueDate: addDays(ref, 40), color: '#34D399', universeId: 9100000002 }],
      [pSite, { name: 'Portfolio website', description: 'Personal site + case studies.', kind: 'software', status: 'paused', priority: 'low', stack: ['Astro'], color: '#FBBF24' }],
    ];
    for (const [pid, p] of projects) put('projects', pid, p);
    const ms: [string, string, number, boolean][] = [
      [pSky, 'Rebirth system complete', -6, true],
      [pSky, 'Winter map art pass', 3, false],
      [pSky, 'Release to production', 9, false],
      [pZona, 'Sync engine', -3, true],
      [pZona, 'Mobile polish', 10, false],
      [pNeon, 'Ranked matchmaking', 18, false],
    ];
    for (const [pid, title, off, done] of ms) put('milestones', id('ms'), { projectId: pid, title, dueDate: addDays(ref, off), done, doneDate: done ? addDays(ref, off) : undefined } satisfies T.Milestone);
    const tasks: [string, Partial<T.Task>][] = [
      ['Fix rebirth multiplier rounding bug', { projectId: pSky, kind: 'bug', status: 'doing', priority: 'urgent', due: ref }],
      ['Snow particle optimization', { projectId: pSky, kind: 'task', status: 'todo', priority: 'high', due: addDays(ref, 2) }],
      ['Winter shop UI', { projectId: pSky, kind: 'feature', status: 'review', priority: 'high', due: addDays(ref, 4) }],
      ['Write update log + thumbnails', { projectId: pSky, kind: 'task', status: 'todo', priority: 'medium', due: addDays(ref, 8) }],
      ['Data store migration test', { projectId: pSky, kind: 'chore', status: 'backlog', priority: 'medium' }],
      ['Ranked queue prototype', { projectId: pNeon, kind: 'feature', status: 'doing', priority: 'medium', due: addDays(ref, 12) }],
      ['Track 7 blockout', { projectId: pNeon, kind: 'task', status: 'todo', priority: 'medium' }],
      ['Conflict resolution UI', { projectId: pZona, kind: 'feature', status: 'done', priority: 'high', completedAt: Date.now() - 2 * 86400_000 }],
      ['Lighthouse audit', { projectId: pZona, kind: 'task', status: 'todo', priority: 'medium', due: addDays(ref, 3) }],
      ['Pay invoice reminder to Kestrel', { kind: 'task', status: 'todo', priority: 'high', due: addDays(ref, -1) }],
      ['Book dentist appointment', { kind: 'task', status: 'todo', priority: 'low', due: addDays(ref, 6) }],
      ['Weekly review', { kind: 'task', status: 'todo', priority: 'medium', due: ref, recurrence: 'weekly' }],
      ['Renew car registration', { kind: 'task', status: 'todo', priority: 'medium', due: addDays(ref, 14) }],
    ];
    tasks.forEach(([title, t], i) => put('tasks', id('task'), { title, status: 'todo', priority: 'medium', kind: 'task', order: i, ...t } as T.Task));
    put('releases', id('rel'), { projectId: pSky, version: 'v2.4', date: addDays(ref, -28), notes: 'Pets + trading.' } satisfies T.Release);
    put('releases', id('rel'), { projectId: pSky, version: 'v2.5', date: addDays(ref, -8), notes: 'Rebirth system.' } satisfies T.Release);
    put('releases', id('rel'), { projectId: pZona, version: 'v0.1', date: addDays(ref, -2), notes: 'First usable build.' } satisfies T.Release);
    put('devLog', id('log'), { projectId: pZona, date: addDays(ref, -25), kind: 'decision', title: 'Use Cloudflare Workers + D1', body: 'Free tier covers single-owner usage; no server to keep running.', status: 'resolved' } satisfies T.DevLogEntry);
    put('devLog', id('log'), { projectId: pSky, date: addDays(ref, -4), kind: 'risk', title: 'Data store schema change', body: 'Migration must handle old saves.', status: 'open' } satisfies T.DevLogEntry);
    put('devLog', id('log'), { projectId: pSky, date: addDays(ref, -1), kind: 'blocker', title: 'Waiting on builder for winter map', status: 'open' } satisfies T.DevLogEntry);

    // ── Calendar, notes, goals, habits, time ──
    const events: T.CalendarEvent[] = [
      { title: 'Team sync — Pixel Forge', date: ref, startTime: '10:00', endTime: '10:30', allDay: false, kind: 'work' },
      { title: 'Gym', date: ref, startTime: '18:00', endTime: '19:00', allDay: false, kind: 'personal', recurrence: 'weekly' },
      { title: 'Skyline Winter Update launch', date: addDays(ref, 9), allDay: true, kind: 'deadline' },
      { title: 'Dinner with family', date: addDays(ref, 2), startTime: '19:00', allDay: false, kind: 'personal' },
      { title: 'Python study block', date: addDays(ref, 1), startTime: '20:00', endTime: '21:30', allDay: false, kind: 'personal' },
      { title: 'Warehouse shift', date: addDays(ref, 1), startTime: '07:00', endTime: '15:30', allDay: false, kind: 'shift' },
      { title: 'Quarterly tax estimate', date: addDays(ref, 16), allDay: true, kind: 'deadline' },
    ];
    for (const e of events) put('events', id('evt'), e);
    const notes: T.Note[] = [
      { title: 'Skyline Winter Update — design notes', folder: 'Roblox', tags: ['skyline', 'design'], favorite: true, projectId: pSky, body: '# Winter update\n\n- Snow biome with **2× income** zones\n- Rebirth gives +15% permanent multiplier\n- Limited-time pets\n\n## Monetization\n- Winter pass (399 R$)\n- Snow globe gacha — check drop rates are disclosed' },
      { title: 'Weekly review template', folder: 'Templates', tags: ['review'], body: '## Wins\n\n## Misses\n\n## Numbers\n- Net worth:\n- Business profit:\n- CCU peak:\n\n## Next week focus' },
      { title: 'Ideas backlog', folder: 'Ideas', tags: ['ideas'], body: '- Roblox analytics Discord bot\n- Asset marketplace for UI kits\n- Learn Rust for game servers' },
    ];
    for (const nt of notes) put('notes', id('note'), nt);
    const goals: T.Goal[] = [
      { title: 'Emergency fund: 6 months', area: 'financial', targetValue: 15000, currentValue: 12100, startValue: 6000, unit: '$', startDate: addDays(ref, -200), targetDate: addDays(ref, 120), status: 'active', milestones: [{ title: '3 months', value: 7500, done: true }, { title: '6 months', value: 15000, done: false }] },
      { title: 'Skyline Tycoon 3,000 CCU', area: 'roblox', targetValue: 3000, currentValue: 2755, startValue: 900, unit: 'players', startDate: addDays(ref, -120), targetDate: addDays(ref, 60), status: 'active' },
      { title: 'Pixel Forge $50k revenue this year', area: 'business', targetValue: 50000, currentValue: 21400, startValue: 0, unit: '$', startDate: `${ref.slice(0, 4)}-01-01`, targetDate: `${ref.slice(0, 4)}-12-31`, status: 'active' },
      { title: 'Finish Python fundamentals', area: 'education', targetValue: 100, currentValue: 64, startValue: 0, unit: '%', startDate: addDays(ref, -60), targetDate: addDays(ref, 30), status: 'active' },
      { title: 'Ship ZONA v1', area: 'development', targetValue: 100, currentValue: 70, startValue: 0, unit: '%', startDate: addDays(ref, -30), targetDate: addDays(ref, 21), status: 'active' },
    ];
    for (const g of goals) put('goals', id('goal'), g);
    const habits: [string, T.Habit][] = [
      ['demo-hab-code', { name: 'Code 1 hour', schedule: 'daily', color: '#A78BFA', active: true, createdDate: addDays(ref, -90) }],
      ['demo-hab-gym', { name: 'Workout', schedule: 'custom', days: [1, 3, 5], color: '#34D399', active: true, createdDate: addDays(ref, -90) }],
      ['demo-hab-read', { name: 'Read 20 pages', schedule: 'daily', color: '#60A5FA', active: true, createdDate: addDays(ref, -90) }],
      ['demo-hab-study', { name: 'Study Python', schedule: 'weekdays', color: '#FBBF24', active: true, createdDate: addDays(ref, -90) }],
    ];
    for (const [hid, h] of habits) put('habits', hid, h);
    for (let i = 89; i >= 0; i--) {
      const d = addDays(ref, -i);
      const dow = weekday(d);
      if (r() < (i < 12 ? 0.98 : 0.8)) put('habitLogs', id('hl'), { habitId: 'demo-hab-code', date: d } satisfies T.HabitLog);
      if ([1, 3, 5].includes(dow) && r() < 0.85) put('habitLogs', id('hl'), { habitId: 'demo-hab-gym', date: d } satisfies T.HabitLog);
      if (r() < 0.62) put('habitLogs', id('hl'), { habitId: 'demo-hab-read', date: d } satisfies T.HabitLog);
      if (dow >= 1 && dow <= 5 && r() < 0.75) put('habitLogs', id('hl'), { habitId: 'demo-hab-study', date: d } satisfies T.HabitLog);
      if (i < 28) {
        if (r() < 0.8) put('timeEntries', id('te'), { projectId: pick([pSky, pSky, pZona, pNeon]), date: d, minutes: between(45, 210), kind: 'focus' } satisfies T.TimeEntry);
        if (r() < 0.5) put('studySessions', id('ss'), { date: d, minutes: between(25, 90), subject: pick(['Python', 'Python', 'Linux', 'AI']), kind: pick(['study', 'practice', 'project']) } satisfies T.StudySession);
        if (r() < 0.7) put('wellness', id('well'), { date: d, sleepHours: 6 + Math.round(r() * 25) / 10, exerciseMin: r() < 0.5 ? between(20, 70) : 0, mood: between(3, 5) } satisfies T.Wellness);
      }
    }

    // ── AI operations ──
    for (const t of [
      { name: 'ChatGPT Plus', vendor: 'OpenAI', plan: 'Plus', cost: 2000, cadence: 'monthly', renewalDate: addDays(ref, 2), responsibilities: 'Research, brainstorming, code review second opinion', status: 'active' },
      { name: 'Claude Pro', vendor: 'Anthropic', plan: 'Pro', cost: 2000, cadence: 'monthly', renewalDate: addDays(ref, 17), responsibilities: 'Architecture, long-form implementation, documentation', status: 'active' },
    ] as T.AiTool[])
      put('aiTools', id('ai'), t);
    for (const p of [
      { title: 'Project handoff context', category: 'Handoff', tags: ['context', 'handoff'], favorite: true, isTemplate: true, body: 'You are continuing work on {{project}}.\n\nCurrent state:\n{{state}}\n\nConstraints:\n- $0 budget\n- Keep it maintainable\n\nNext task: {{task}}' },
      { title: 'Luau code review', category: 'Roblox', tags: ['luau', 'review'], favorite: true, body: 'Review this Luau module for performance, memory leaks, and exploit risks (server authority). Explain each issue and propose a fix.' },
      { title: 'Explain like a senior engineer', category: 'Learning', tags: ['learning'], body: 'Explain {{topic}}: what it is, why it exists, how it works internally, when to use it, and common mistakes. Then give me 3 exercises.' },
    ] as T.Prompt[])
      put('prompts', id('prompt'), p);
    for (const s of [
      { date: addDays(ref, -1), tool: 'Claude Pro', projectId: pZona, minutes: 120, summary: 'Designed sync conflict model', deliverable: 'sync.ts + tests', quality: 5 },
      { date: addDays(ref, -3), tool: 'ChatGPT Plus', projectId: pSky, minutes: 45, summary: 'Rebirth formula balancing', deliverable: 'Spreadsheet of curves', quality: 4 },
    ] as T.AiSession[])
      put('aiSessions', id('aisess'), s);

    // ── Employment & learning ──
    const emp = 'demo-emp-northwind';
    put('employers', emp, { name: 'Northwind Logistics (fictional)', position: 'Operations Associate', payType: 'hourly', rate: 2650, overtimeMultiplier: 1.5, overtimeThresholdWeekly: 40, payFrequency: 'biweekly', nextPayDate: addDays(ref, (5 - weekday(ref) + 7) % 7 || 7), estDeductionRate: 0.19, active: true, startDate: '2024-06-03' } satisfies T.Employer);
    for (let i = 27; i >= 0; i--) {
      const d = addDays(ref, -i);
      const dow = weekday(d);
      if (dow >= 1 && dow <= 5) put('shifts', id('shift'), { employerId: emp, date: d, hours: dow === 5 && r() > 0.5 ? 10 : 8 } satisfies T.Shift);
    }
    for (let k = 1; k <= 6; k++) put('paychecks', id('pay'), { employerId: emp, date: addDays(ref, -14 * k + 2), gross: 212000 + between(-6000, 9000), net: 172500 + between(-5000, 7000), hours: 80 } satisfies T.Paycheck);
    put('applications', id('app'), { company: 'Brightline Games (fictional)', role: 'Junior Gameplay Programmer', status: 'interview', appliedDate: addDays(ref, -18), nextStep: 'Technical interview', nextDate: addDays(ref, 4) } satisfies T.Application);
    put('applications', id('app'), { company: 'Cobalt Cloud (fictional)', role: 'Support Engineer', status: 'applied', appliedDate: addDays(ref, -6) } satisfies T.Application);
    for (const c of [
      { title: 'Python Fundamentals', provider: 'Open course (fictional)', subject: 'Python', status: 'active', progress: 64 },
      { title: 'Linux Command Line', provider: 'Open course (fictional)', subject: 'Linux', status: 'active', progress: 30 },
      { title: 'Intro to Machine Learning', provider: 'Open course (fictional)', subject: 'AI', status: 'planned', progress: 0 },
    ] as T.Course[])
      put('courses', id('course'), c);
    for (const s of [
      { name: 'Python syntax & data structures', subject: 'Python', level: 3, target: 4, mastered: false, evidence: 'Completed 40 exercises', gaps: 'Generators, decorators' },
      { name: 'Luau / Roblox scripting', subject: 'Game development', level: 4, target: 5, mastered: false, evidence: 'Shipped Skyline Tycoon systems' },
      { name: 'Git & GitHub', subject: 'Software engineering', level: 3, target: 4, mastered: false },
      { name: 'Linux shell', subject: 'Linux', level: 2, target: 4, mastered: false, gaps: 'Permissions, systemd' },
    ] as T.Skill[])
      put('skills', id('skill'), s);
    put('certifications', id('cert'), { name: 'Cloud Fundamentals (fictional)', issuer: 'Example Academy', date: addDays(ref, -300), expires: addDays(ref, 30) } satisfies T.Certification);

    // ── Life ──
    for (const doc of [
      { title: 'Car insurance policy', category: 'Insurance', tags: ['car'], expires: addDays(ref, 48), link: 'https://example.com/policy' },
      { title: 'Lease agreement', category: 'Housing', importantDate: addDays(ref, 140) },
      { title: 'Passport', category: 'Identity', expires: addDays(ref, 900), notes: 'Store the physical document safely. Do not upload scans here.' },
    ] as T.DocumentRef[])
      put('documents', id('doc'), doc);
    put('contacts', id('contact'), { name: 'Alex (fictional)', relation: 'Builder / collaborator', email: 'alex@example.com' } satisfies T.Contact);
    put('lists', id('list'), { name: 'Desk upgrade', kind: 'purchase', items: [{ id: 'a', text: 'Ultrawide monitor', done: false, price: 54900 }, { id: 'b', text: 'Mechanical keyboard', done: true, price: 12900 }, { id: 'c', text: 'Monitor arm', done: false, price: 8900 }] } satisfies T.ListDoc);
    put('lists', id('list'), { name: 'Groceries', kind: 'shopping', items: [{ id: 'a', text: 'Oats', done: false }, { id: 'b', text: 'Eggs', done: false }, { id: 'c', text: 'Coffee', done: true }] } satisfies T.ListDoc);
    put('maintenance', id('maint'), { title: 'Oil change', date: addDays(ref, -70), cost: 6900, mileage: 41200, nextDue: addDays(ref, 20) } satisfies T.Maintenance);

    // ── Custom tracker ──
    const tr = 'demo-tracker-content';
    put('trackers', tr, {
      name: 'YouTube channel',
      workspace: 'Content',
      color: '#F87171',
      fields: [
        { key: 'subs', label: 'Subscribers', type: 'number' },
        { key: 'views', label: 'Views', type: 'number' },
        { key: 'revenue', label: 'Revenue', type: 'currency' },
        { key: 'videos', label: 'Videos published', type: 'number' },
      ],
      derived: [{ key: 'rpm', label: 'RPM ($ per 1k views)', expr: 'round(revenue / 100 / views * 1000, 2)' }],
      target: { field: 'videos', value: 4, period: 'month', agg: 'sum' },
      chartField: 'subs',
      chartAgg: 'max',
    } satisfies T.Tracker);
    let subs = 1840;
    for (let i = 60; i >= 0; i -= 3) {
      subs += between(5, 40);
      put('trackerEntries', id('te'), { trackerId: tr, date: addDays(ref, -i), values: { subs, views: between(600, 2400), revenue: between(150, 900), videos: r() > 0.7 ? 1 : 0 } } satisfies T.TrackerEntry);
    }

    // ── Net worth snapshots (computed from the demo ledger at each month end) ──
    const listOf = <V>(c: Parameters<RecordStore['list']>[0]) => store.allRaw(c).filter((x) => x.data).map((x) => ({ ...(x.data as V), id: x.id }));
    for (let m = 12; m >= 1; m--) {
      const date = addDays(addMonths(startOfMonth(ref), -m + 1, 1), -1);
      const b = computeNetWorth({ accounts: listOf<T.Account>('accounts'), transactions: listOf<T.Transaction>('transactions'), assets: listOf<T.Asset>('assets'), holdings: listOf<T.Holding>('holdings'), investmentTx: listOf<T.InvestmentTx>('investmentTx'), asOf: date as ISODate });
      put('netWorthSnapshots', id('nws'), snapshotFrom(b, date, 'auto'));
    }
  });
}
