import { useMemo, useState } from 'react';
import { Calculator, CreditCard, Flame, Rocket, ShoppingCart, TrendingUp } from 'lucide-react';
import { formatPercent } from '@/lib/money';
import { useCollection } from '@/data/store';
import type { Account, Transaction } from '@/data/types';
import { accountBalances, isLiability } from '@/domain/finance';
import { compoundGrowth, debtPayoff, financialIndependence, incomeChange, largePurchase } from '@/domain/calculators';
import { AreaChart } from '@/components/charts';
import { Money, Notice, Panel, Segmented, StatRow } from '@/components/ui/primitives';
import { Field, MoneyInput, NumberInput } from '@/components/ui/form';
import { useFmt } from '@/modules/common';
import { useNetWorth } from './WealthPage';

type Calc = 'growth' | 'debt' | 'fi' | 'purchase' | 'income' | 'projection';
const CALCS: { value: Calc; label: string; icon: typeof Calculator }[] = [
  { value: 'growth', label: 'Compound growth', icon: TrendingUp },
  { value: 'debt', label: 'Debt payoff', icon: CreditCard },
  { value: 'fi', label: 'Financial independence', icon: Flame },
  { value: 'purchase', label: 'Large purchase', icon: ShoppingCart },
  { value: 'income', label: 'Income change', icon: Calculator },
  { value: 'projection', label: 'Net worth projection', icon: Rocket },
];

/** Planning calculators. Results are estimates from your inputs, not predictions or advice. */
export function Calculators() {
  const [calc, setCalc] = useState<Calc>('growth');
  return (
    <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
      <nav className="panel flex gap-1 overflow-x-auto p-1.5 lg:flex-col" aria-label="Calculators">
        {CALCS.map((c) => (
          <button
            key={c.value}
            type="button"
            onClick={() => setCalc(c.value)}
            aria-current={calc === c.value}
            className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors ${calc === c.value ? 'bg-raised text-fg ring-1 ring-line' : 'text-muted hover:bg-hover hover:text-fg'}`}
          >
            <c.icon size={15} aria-hidden />
            {c.label}
          </button>
        ))}
      </nav>
      <div className="min-w-0">
        {calc === 'growth' && <Growth />}
        {calc === 'debt' && <Debt />}
        {calc === 'fi' && <Fi />}
        {calc === 'purchase' && <Purchase />}
        {calc === 'income' && <Income />}
        {calc === 'projection' && <Projection />}
        <p className="mt-3 text-xs text-faint">Estimates based only on the numbers you enter. Real returns vary and can be negative. Not financial advice.</p>
      </div>
    </div>
  );
}

function GrowthChart({ data }: { data: { year: number; balance: number; contributed: number }[] }) {
  const fmt = useFmt();
  return (
    <AreaChart
      data={data}
      x={(p) => `Year ${p.year}`}
      series={[
        { key: 'bal', label: 'Balance', value: (p) => p.balance, color: 'var(--z-accent)', area: true },
        { key: 'c', label: 'Contributed', value: (p) => p.contributed, color: 'var(--z-info)', dashed: true },
      ]}
      formatY={fmt.axis}
      formatX={(l) => l.replace('Year ', 'Y')}
      height={240}
    />
  );
}

function Growth() {
  const [p, setP] = useState<number | null>(500000);
  const [m, setM] = useState<number | null>(50000);
  const [r, setR] = useState<number | null>(7);
  const [y, setY] = useState<number | null>(20);
  const data = useMemo(() => compoundGrowth(p ?? 0, m ?? 0, r ?? 0, Math.max(1, Math.min(60, y ?? 1))), [p, m, r, y]);
  const last = data.at(-1)!;
  return (
    <Panel title="Compound growth" icon={TrendingUp}>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Starting amount"><MoneyInput value={p} onChange={setP} /></Field>
        <Field label="Monthly contribution"><MoneyInput value={m} onChange={setM} /></Field>
        <Field label="Annual return %"><NumberInput value={r} onChange={setR} step={0.1} /></Field>
        <Field label="Years"><NumberInput value={y} onChange={setY} min={1} max={60} /></Field>
      </div>
      <div className="my-4 grid grid-cols-3 gap-3">
        <StatRow label="Final balance" value={<Money value={last.balance} noCents />} />
        <StatRow label="You contribute" value={<Money value={last.contributed} noCents />} />
        <StatRow label="Growth" value={<Money value={last.growth} noCents className="text-pos" />} />
      </div>
      <GrowthChart data={data} />
    </Panel>
  );
}

function Debt() {
  const accounts = useCollection<Account>('accounts');
  const txs = useCollection<Transaction>('transactions');
  const balances = useMemo(() => accountBalances(accounts, txs), [accounts, txs]);
  const debts = accounts
    .filter((a) => !a.archived && isLiability(a.kind) && (balances.get(a.id) ?? 0) > 0)
    .map((a) => {
      const bal = balances.get(a.id) ?? 0;
      return { name: a.name, balance: bal, aprPct: a.interestRate ?? 0, minPayment: Math.max(2500, Math.round(bal * 0.02)) };
    });
  const minTotal = debts.reduce((s, d) => s + d.minPayment, 0);
  const [budget, setBudget] = useState<number | null>(null);
  const [strategy, setStrategy] = useState<'avalanche' | 'snowball'>('avalanche');
  const b = budget ?? minTotal + 20000;
  const plan = useMemo(() => debtPayoff(debts, b, strategy), [debts, b, strategy]); // eslint-disable-line react-hooks/exhaustive-deps
  const other = useMemo(() => debtPayoff(debts, b, strategy === 'avalanche' ? 'snowball' : 'avalanche'), [debts, b, strategy]); // eslint-disable-line react-hooks/exhaustive-deps
  const fmt = useFmt();

  if (!debts.length) return <Panel title="Debt payoff" icon={CreditCard}><Notice tone="pos">No card or loan balances found in Finance. Add liability accounts to plan a payoff.</Notice></Panel>;
  return (
    <Panel title="Debt payoff" icon={CreditCard} subtitle={`${debts.length} debts from your Finance accounts`}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Monthly payment budget" hint={`Estimated minimums total ${fmt.money(minTotal)} (2% of balance, at least $25).`}>
          <MoneyInput value={b} onChange={setBudget} />
        </Field>
        <Field label="Strategy" hint="Avalanche: highest APR first. Snowball: smallest balance first.">
          <Segmented value={strategy} onChange={setStrategy} options={[{ value: 'avalanche', label: 'Avalanche' }, { value: 'snowball', label: 'Snowball' }]} />
        </Field>
      </div>
      {plan.months === null ? (
        <Notice tone="warn" className="mt-4">This budget doesn’t pay the debts down. Increase the monthly payment above {fmt.money(minTotal)} plus interest.</Notice>
      ) : (
        <>
          <div className="my-4 grid grid-cols-3 gap-3">
            <StatRow label="Debt-free in" value={`${Math.floor(plan.months / 12)}y ${plan.months % 12}m`} />
            <StatRow label="Total interest" value={<Money value={plan.totalInterest} noCents />} />
            <StatRow label={`vs ${strategy === 'avalanche' ? 'snowball' : 'avalanche'}`} value={other.months === null ? '—' : <Money value={other.totalInterest - plan.totalInterest} sign noCents />} hint="interest difference" />
          </div>
          <AreaChart data={plan.schedule} x={(p) => `Month ${p.month}`} series={[{ key: 'r', label: 'Remaining', value: (p) => p.remaining, color: 'var(--z-neg)', area: true }]} formatY={fmt.axis} formatX={(l) => l.replace('Month ', 'M')} height={200} />
          <ol className="mt-3 flex flex-col gap-1 text-[13px]">
            {plan.payoffOrder.map((o, i) => (
              <li key={o.name} className="flex justify-between">
                <span>{i + 1}. {o.name}</span>
                <span className="text-muted">month {o.month}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </Panel>
  );
}

function Fi() {
  const nw = useNetWorth();
  const [invested, setInvested] = useState<number | null>(null);
  const [expenses, setExpenses] = useState<number | null>(4000000);
  const [savings, setSavings] = useState<number | null>(100000);
  const [ret, setRet] = useState<number | null>(5);
  const [swr, setSwr] = useState<number | null>(4);
  const inv = invested ?? nw.investments;
  const res = financialIndependence(inv, expenses ?? 0, savings ?? 0, ret ?? 5, swr || 4);
  return (
    <Panel title="Financial independence" icon={Flame} subtitle="Rule-of-thumb based on a safe withdrawal rate">
      <div className="grid gap-3 sm:grid-cols-5">
        <Field label="Invested today" hint="Defaults to your investments"><MoneyInput value={inv} onChange={setInvested} /></Field>
        <Field label="Annual expenses"><MoneyInput value={expenses} onChange={setExpenses} /></Field>
        <Field label="Monthly savings"><MoneyInput value={savings} onChange={setSavings} /></Field>
        <Field label="Real return %"><NumberInput value={ret} onChange={setRet} step={0.1} /></Field>
        <Field label="Withdrawal rate %"><NumberInput value={swr} onChange={setSwr} step={0.1} /></Field>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3">
        <StatRow label="FI number" value={<Money value={res.fiNumber} noCents />} />
        <StatRow label="Progress" value={formatPercent(res.progress, 1)} />
        <StatRow label="Years to FI" value={res.years === null ? '50+' : res.years.toFixed(1)} />
      </div>
    </Panel>
  );
}

function Purchase() {
  const [price, setPrice] = useState<number | null>(300000);
  const [saved, setSaved] = useState<number | null>(100000);
  const [monthly, setMonthly] = useState<number | null>(40000);
  const [ret, setRet] = useState<number | null>(7);
  const res = largePurchase(price ?? 0, saved ?? 0, monthly ?? 0, ret ?? 0, 10);
  return (
    <Panel title="Large purchase" icon={ShoppingCart} subtitle="Time to save and the 10-year opportunity cost">
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Price"><MoneyInput value={price} onChange={setPrice} /></Field>
        <Field label="Already saved"><MoneyInput value={saved} onChange={setSaved} /></Field>
        <Field label="Monthly savings"><MoneyInput value={monthly} onChange={setMonthly} /></Field>
        <Field label="Return if invested %"><NumberInput value={ret} onChange={setRet} step={0.1} /></Field>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3">
        <StatRow label="Still needed" value={<Money value={res.gap} noCents />} />
        <StatRow label="Months to save" value={res.monthsToSave === null ? '—' : String(res.monthsToSave)} />
        <StatRow label="If invested for 10y" value={<Money value={res.futureValueIfInvested} noCents />} hint={<>Opportunity cost <Money value={res.opportunityCost} noCents /></>} />
      </div>
    </Panel>
  );
}

function Income() {
  const [cur, setCur] = useState<number | null>(5000000);
  const [next, setNext] = useState<number | null>(6000000);
  const [rate, setRate] = useState<number | null>(22);
  const res = incomeChange(cur ?? 0, next ?? 0, rate ?? 0);
  return (
    <Panel title="Income change" icon={Calculator} subtitle="Raise, new job, or fewer hours">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Current annual income"><MoneyInput value={cur} onChange={setCur} /></Field>
        <Field label="New annual income"><MoneyInput value={next} onChange={setNext} /></Field>
        <Field label="Effective tax rate %" hint="Your own estimate"><NumberInput value={rate} onChange={setRate} step={0.5} /></Field>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3">
        <StatRow label="Gross change" value={<Money value={res.deltaGross} sign noCents />} hint={res.pct !== null ? formatPercent(res.pct, 1, true) : undefined} />
        <StatRow label="Estimated net / year" value={<Money value={res.deltaNet} sign noCents />} />
        <StatRow label="Estimated net / month" value={<Money value={res.monthlyNet} sign noCents />} />
      </div>
    </Panel>
  );
}

function Projection() {
  const nw = useNetWorth();
  const [monthly, setMonthly] = useState<number | null>(100000);
  const [ret, setRet] = useState<number | null>(5);
  const [years, setYears] = useState<number | null>(10);
  const data = useMemo(() => compoundGrowth(nw.netWorth, monthly ?? 0, ret ?? 0, Math.max(1, Math.min(50, years ?? 1))), [nw.netWorth, monthly, ret, years]);
  return (
    <Panel title="Net worth projection" icon={Rocket} subtitle="Starting from your current net worth">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Monthly savings"><MoneyInput value={monthly} onChange={setMonthly} /></Field>
        <Field label="Annual return %"><NumberInput value={ret} onChange={setRet} step={0.1} /></Field>
        <Field label="Years"><NumberInput value={years} onChange={setYears} min={1} max={50} /></Field>
      </div>
      <div className="my-4 grid grid-cols-2 gap-3">
        <StatRow label="Today" value={<Money value={nw.netWorth} noCents />} />
        <StatRow label={`In ${years ?? 0} years (estimate)`} value={<Money value={data.at(-1)!.balance} noCents />} />
      </div>
      <GrowthChart data={data} />
    </Panel>
  );
}
