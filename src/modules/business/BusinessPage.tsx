import { useMemo, useState } from 'react';
import { AlertTriangle, Briefcase, Calculator, DollarSign, FileText, Package, Pencil, Plus, Receipt, ShoppingBag, Target, TrendingUp, Users } from 'lucide-react';
import { RANGE_LABELS, type RangePreset, addDays, addMonths, comparisonRange, formatDate, formatMonthKey, monthKey, rangeFor, startOfMonth, today } from '@/lib/dates';
import { formatNumber, formatPercent, pctChange } from '@/lib/money';
import { useCollection } from '@/data/store';
import { useSettings } from '@/data/settings';
import type { BizExpense, Business, Customer, Invoice, Product, Sale, WithId } from '@/data/types';
import { PIPELINE_STAGES, STAGE_LABELS, breakEven, dailyRevenue, linearForecast, monthlyRevenue, outstandingInvoices, pipeline, profitAndLoss } from '@/domain/business';
import { AreaChart, BarChart } from '@/components/charts';
import { CollectionView, type Column } from '@/components/crud/CollectionView';
import { RecordDialog } from '@/components/crud/fields';
import { Badge, Button, EmptyState, IconButton, Kpi, Money, Notice, PageHeader, Panel, Progress, StatRow, Tabs } from '@/components/ui/primitives';
import { Field, MoneyInput, Select } from '@/components/ui/form';
import { openQuickAdd } from '@/app/QuickAdd';
import { setQuery, useLocation } from '@/app/router';
import { BIZ_EXPENSE_LABELS, bizExpenseFields, businessFields, customerFields, invoiceFields, productFields, saleFields } from '@/modules/schemas';
import { useFmt, useTab } from '@/modules/common';

const TABS = ['overview', 'sales', 'expenses', 'products', 'invoices', 'customers', 'tools'] as const;
const LABELS = { overview: 'Overview', sales: 'Sales', expenses: 'Expenses', products: 'Products & inventory', invoices: 'Invoices', customers: 'Customers', tools: 'Break-even & pricing' };
const RANGES: RangePreset[] = ['today', '7d', 'mtd', 'last_month', '30d', '90d', 'ytd', '12m', 'all'];

export default function BusinessPage() {
  const businesses = useCollection<Business>('businesses');
  const { query } = useLocation();
  const [tab, setTab] = useTab(TABS, 'overview');
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const active = businesses.filter((b) => b.status !== 'archived');
  const bizId = query.get('biz') && businesses.some((b) => b.id === query.get('biz')) ? query.get('biz')! : '';
  const biz = businesses.find((b) => b.id === bizId);

  if (!businesses.length) {
    return (
      <>
        <PageHeader eyebrow="Money" title="Business" />
        <EmptyState icon={Briefcase} title="Add your first business" body="Track sales, expenses, profit, pipeline, products, inventory and invoices for each business you run. All figures are manually entered unless stated otherwise." action={<Button variant="primary" icon={Plus} onClick={() => setEditing(null)}>Add business</Button>} />
        <RecordDialog open={editing !== undefined} onClose={() => setEditing(undefined)} collection="businesses" fields={businessFields} title="Business" recordId={editing} onSaved={(id) => setQuery({ biz: id })} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Money"
        title={biz ? biz.name : 'Business operations'}
        subtitle={biz ? biz.kind : `${active.length} active ${active.length === 1 ? 'business' : 'businesses'} · manually entered sales and expenses`}
        actions={
          <>
            <Select aria-label="Business" value={bizId} onChange={(e) => setQuery({ biz: e.target.value || null })} className="w-auto min-w-[170px]" placeholder="All businesses" options={businesses.map((b) => ({ value: b.id, label: b.name + (b.status === 'archived' ? ' (archived)' : '') }))} />
            {biz ? <IconButton icon={Pencil} label="Edit business" variant="secondary" onClick={() => setEditing(biz.id)} /> : null}
            <Button icon={Plus} onClick={() => setEditing(null)}>
              Business
            </Button>
            <Button variant="primary" icon={ShoppingBag} onClick={() => openQuickAdd('sale')}>
              Sale
            </Button>
          </>
        }
      >
        <Tabs value={tab} onChange={setTab} tabs={TABS.map((t) => ({ value: t, label: LABELS[t] }))} />
      </PageHeader>
      <div key={tab + bizId} className="animate-fade-in">
        {tab === 'overview' && <Overview biz={biz} />}
        {tab === 'sales' && <SalesTab bizId={bizId} />}
        {tab === 'expenses' && <ExpensesTab bizId={bizId} />}
        {tab === 'products' && <ProductsTab bizId={bizId} />}
        {tab === 'invoices' && <InvoicesTab bizId={bizId} />}
        {tab === 'customers' && <CustomersTab bizId={bizId} />}
        {tab === 'tools' && <Tools bizId={bizId} />}
      </div>
      <RecordDialog open={editing !== undefined} onClose={() => setEditing(undefined)} collection="businesses" fields={businessFields} title="Business" recordId={editing} onSaved={(id) => setQuery({ biz: id })} />
    </>
  );
}

function useScoped(bizId?: string) {
  const sales = useCollection<Sale>('sales');
  const expenses = useCollection<BizExpense>('bizExpenses');
  const invoices = useCollection<Invoice>('invoices');
  const products = useCollection<Product>('products');
  return useMemo(() => {
    const f = <T extends { businessId: string }>(xs: WithId<T>[]) => (bizId ? xs.filter((x) => x.businessId === bizId) : xs);
    return { sales: f(sales), expenses: f(expenses), invoices: f(invoices), products: f(products) };
  }, [sales, expenses, invoices, products, bizId]);
}

function Overview({ biz }: { biz?: WithId<Business> }) {
  const settings = useSettings();
  const businesses = useCollection<Business>('businesses');
  const { sales, expenses, invoices, products } = useScoped(biz?.id);
  const fmt = useFmt();
  const [preset, setPreset] = useState<RangePreset>('mtd');
  const ref = today(settings.timeZone);
  const range = rangeFor(preset, ref);
  const prev = comparisonRange(preset, range);
  const taxRate = biz ? biz.taxReserveRate : 0.25;
  const pl = useMemo(() => profitAndLoss(sales, expenses, range, taxRate), [sales, expenses, range.start, range.end, taxRate]); // eslint-disable-line react-hooks/exhaustive-deps
  const prevPl = useMemo(() => profitAndLoss(sales, expenses, prev, taxRate), [sales, expenses, prev.start, prev.end, taxRate]); // eslint-disable-line react-hooks/exhaustive-deps
  const todayPl = useMemo(() => profitAndLoss(sales, expenses, { start: ref, end: ref }), [sales, expenses, ref]);
  const daily = useMemo(() => dailyRevenue(sales, expenses, { start: addDays(ref, -29), end: ref }), [sales, expenses, ref]);
  const monthly = useMemo(() => monthlyRevenue(sales, expenses, startOfMonth(addMonths(ref, -11)), ref), [sales, expenses, ref]);
  const pipe = pipeline(sales);
  const inv = outstandingInvoices(invoices, ref);
  const lowStock = products.filter((p) => p.active && p.kind === 'product' && p.stock !== undefined && p.reorderLevel !== undefined && p.stock <= p.reorderLevel);
  const target = biz ? biz.monthlyRevenueTarget : businesses.reduce((s, b) => s + (b.status === 'active' ? (b.monthlyRevenueTarget ?? 0) : 0), 0) || undefined;
  const mtd = profitAndLoss(sales, expenses, rangeFor('mtd', ref));
  // Forecast from complete months only (exclude the current partial month).
  const complete = monthly.slice(0, -1);
  const forecast = linearForecast(complete.slice(-6).map((m) => m.revenue), 3);
  const chartData = [
    ...monthly.map((m) => ({ label: formatMonthKey(m.month), values: [m.revenue, m.profit] })),
    ...forecast.map((v, i) => ({ label: `${formatMonthKey(monthKey(addMonths(ref, i + 1)))}*`, values: [v, 0], tooltip: 'Linear estimate from the last 6 complete months' })),
  ];

  if (!sales.length && !expenses.length) {
    return <EmptyState icon={ShoppingBag} title="No sales or expenses yet" body="Record sales (with fees and cost of goods) and business expenses to see revenue, profit, margins and forecasts." action={<Button variant="primary" icon={Plus} onClick={() => openQuickAdd('sale')}>Record a sale</Button>} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] text-muted">
          {formatDate(range.start)} – {formatDate(range.end)}
        </p>
        <Select aria-label="Period" value={preset} onChange={(e) => setPreset(e.target.value as RangePreset)} className="w-auto min-w-[150px]" options={RANGES.map((r) => ({ value: r, label: RANGE_LABELS[r] }))} />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi icon={DollarSign} tone="accent" label="Revenue" value={<Money value={pl.netRevenue} noCents />} delta={pctChange(pl.netRevenue, prevPl.netRevenue)} hint={`Today ${fmt.money(todayPl.netRevenue)}`} />
        <Kpi icon={TrendingUp} tone={pl.netProfit >= 0 ? 'pos' : 'neg'} label="Net profit" value={<Money value={pl.netProfit} noCents colored />} delta={pctChange(pl.netProfit, prevPl.netProfit)} hint={pl.netMargin !== null ? `${formatPercent(pl.netMargin, 0)} margin` : undefined} />
        <Kpi icon={ShoppingBag} tone="info" label="Orders" value={formatNumber(pl.orders)} hint={pl.avgOrderValue !== null ? `Avg order ${fmt.money(pl.avgOrderValue)}` : undefined} />
        <Kpi icon={Receipt} tone="warn" label="Tax reserve (estimate)" value={<Money value={pl.taxReserve} noCents />} hint={`${formatPercent(taxRate, 0)} of profit · not tax advice`} />
      </div>
      {target ? (
        <Panel title="Monthly revenue target" icon={Target}>
          <div className="mb-2 flex justify-between text-[13px]">
            <span className="text-muted">
              <Money value={mtd.netRevenue} noCents /> of <Money value={target} noCents />
            </span>
            <span className="font-semibold">{formatPercent(mtd.netRevenue / target, 0)}</span>
          </div>
          <Progress value={mtd.netRevenue / target} tone="auto" height={8} />
        </Panel>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Revenue & profit" subtitle="12 months · * = estimate" className="xl:col-span-2">
          <BarChart
            sensitive
            data={chartData}
            series={[
              { key: 'rev', label: 'Revenue', color: 'var(--z-accent)' },
              { key: 'profit', label: 'Profit', color: 'var(--z-pos)' },
            ]}
            formatY={fmt.axis}
            height={260}
          />
        </Panel>
        <Panel title="Profit & loss" subtitle={RANGE_LABELS[preset]} padded={false}>
          <div className="divide-y divide-line text-[13px]">
            {[
              ['Gross revenue', pl.revenue],
              ['Refunds', -pl.refunds],
              ['Net revenue', pl.netRevenue, true],
              ['Cost of goods', -pl.cogs],
              ['Gross profit', pl.grossProfit, true],
              ['Fees', -pl.fees],
              ['Advertising', -pl.advertising],
              ['Other operating', -pl.operating],
              ['Net profit', pl.netProfit, true],
              ['Tax reserve', -pl.taxReserve],
              ['After reserve', pl.netAfterTax, true],
            ].map(([label, v, bold]) => (
              <div key={label as string} className={`flex justify-between px-4 py-2 sm:px-5 ${bold ? 'font-semibold' : 'text-muted'}`}>
                <span>{label as string}</span>
                <Money value={v as number} />
              </div>
            ))}
          </div>
        </Panel>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Daily revenue" subtitle="Last 30 days" className="xl:col-span-2">
          <AreaChart sensitive data={daily} x={(p) => p.date} series={[{ key: 'r', label: 'Revenue', value: (p) => p.revenue, color: 'var(--z-accent)', area: true }, { key: 'p', label: 'Profit', value: (p) => p.profit, color: 'var(--z-pos)' }]} formatY={fmt.axis} formatX={(l) => formatDate(l, 'short')} height={200} />
        </Panel>
        <div className="flex flex-col gap-4">
          <Panel title="Pipeline" subtitle="Open sales by stage">
            <div className="grid grid-cols-2 gap-3">
              {PIPELINE_STAGES.map((s) => (
                <StatRow key={s} label={`${STAGE_LABELS[s]} (${pipe[s].count})`} value={<Money value={pipe[s].value} noCents />} />
              ))}
            </div>
          </Panel>
          <Panel title="Invoices">
            <div className="grid grid-cols-2 gap-3">
              <StatRow label={`Outstanding (${inv.count})`} value={<Money value={inv.outstanding} noCents />} />
              <StatRow label="Overdue" value={<Money value={inv.overdue} noCents className={inv.overdue ? 'text-neg' : ''} />} />
            </div>
          </Panel>
          {lowStock.length ? (
            <Notice tone="warn" icon={AlertTriangle}>
              Low stock: {lowStock.map((p) => `${p.name} (${p.stock})`).join(', ')}
            </Notice>
          ) : null}
        </div>
      </div>
      {Object.keys(pl.expensesByCategory).length ? (
        <Panel title="Expenses by category" subtitle={RANGE_LABELS[preset]}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Object.entries(pl.expensesByCategory)
              .sort((a, b) => b[1] - a[1])
              .map(([k, v]) => (
                <StatRow key={k} label={BIZ_EXPENSE_LABELS[k as keyof typeof BIZ_EXPENSE_LABELS] ?? k} value={<Money value={v} noCents />} />
              ))}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

function useBizName() {
  const businesses = useCollection<Business>('businesses');
  return (id: string) => businesses.find((b) => b.id === id)?.name ?? '—';
}

function SalesTab({ bizId }: { bizId: string }) {
  const name = useBizName();
  const fields = useMemo(() => saleFields(bizId || undefined), [bizId]);
  const columns: Column<Sale>[] = [
    { key: 'date', label: 'Date', render: (s) => <span className="text-muted">{formatDate(s.date, 'short')}</span>, sortValue: (s) => s.date },
    { key: 'item', label: 'Item', render: (s) => <div className="min-w-0"><div className="truncate font-medium">{s.item}</div><div className="truncate text-xs text-faint">{[s.customer, s.channel, !bizId && name(s.businessId)].filter(Boolean).join(' · ')}</div></div> },
    { key: 'stage', label: 'Status', render: (s) => <Badge tone={s.stage === 'completed' ? 'pos' : s.stage === 'refunded' || s.stage === 'cancelled' ? 'neg' : 'info'}>{STAGE_LABELS[s.stage]}</Badge> },
    { key: 'fees', label: 'Fees + COGS', align: 'right', render: (s) => <Money value={s.fees + s.cogs} className="text-muted" />, sortValue: (s) => s.fees + s.cogs, hideOnMobile: true },
    { key: 'amount', label: 'Amount', align: 'right', render: (s) => <Money value={s.amount} /> },
  ];
  return (
    <CollectionView<Sale>
      collection="sales"
      title="Sale"
      plural="Sales"
      fields={fields}
      columns={columns}
      scope={bizId ? (s) => s.businessId === bizId : undefined}
      defaults={bizId ? { businessId: bizId } : undefined}
      defaultSort={{ key: 'date', dir: 'desc' }}
      search={(s) => `${s.item} ${s.customer ?? ''} ${s.channel ?? ''} ${s.notes ?? ''}`}
      filters={[{ key: 'stage', label: 'Statuses', options: Object.entries(STAGE_LABELS).map(([value, label]) => ({ value, label })), get: (s) => s.stage }]}
      mobileRow={(s) => ({ title: s.item, subtitle: `${formatDate(s.date, 'short')} · ${STAGE_LABELS[s.stage]}`, right: <Money value={s.amount} /> })}
      emptyIcon={ShoppingBag}
      emptyBody="Record each sale with fees and cost of goods so profit is accurate. Use lead/quoted/pending/active stages for your pipeline."
    />
  );
}

function ExpensesTab({ bizId }: { bizId: string }) {
  const name = useBizName();
  const fields = useMemo(() => bizExpenseFields(bizId || undefined), [bizId]);
  const columns: Column<BizExpense>[] = [
    { key: 'date', label: 'Date', render: (e) => <span className="text-muted">{formatDate(e.date, 'short')}</span>, sortValue: (e) => e.date },
    { key: 'vendor', label: 'Vendor', render: (e) => <div><div className="font-medium">{e.vendor || BIZ_EXPENSE_LABELS[e.category]}</div>{!bizId ? <div className="text-xs text-faint">{name(e.businessId)}</div> : null}</div> },
    { key: 'category', label: 'Category', render: (e) => <Badge>{BIZ_EXPENSE_LABELS[e.category]}</Badge>, hideOnMobile: true },
    { key: 'amount', label: 'Amount', align: 'right', render: (e) => <Money value={-e.amount} colored /> },
  ];
  return (
    <CollectionView<BizExpense>
      collection="bizExpenses"
      title="Expense"
      plural="Business expenses"
      fields={fields}
      columns={columns}
      scope={bizId ? (e) => e.businessId === bizId : undefined}
      defaults={bizId ? { businessId: bizId } : undefined}
      defaultSort={{ key: 'date', dir: 'desc' }}
      search={(e) => `${e.vendor ?? ''} ${e.notes ?? ''}`}
      filters={[{ key: 'cat', label: 'Categories', options: Object.entries(BIZ_EXPENSE_LABELS).map(([value, label]) => ({ value, label })), get: (e) => e.category }]}
      mobileRow={(e) => ({ title: e.vendor || BIZ_EXPENSE_LABELS[e.category], subtitle: `${formatDate(e.date, 'short')} · ${BIZ_EXPENSE_LABELS[e.category]}`, right: <Money value={-e.amount} colored /> })}
      emptyIcon={Receipt}
      emptyBody="Advertising, software, contractors, equipment and other costs. Keep business expenses here rather than in personal Finance to avoid double counting."
    />
  );
}

function ProductsTab({ bizId }: { bizId: string }) {
  const fields = useMemo(() => productFields(bizId || undefined), [bizId]);
  const columns: Column<Product>[] = [
    { key: 'name', label: 'Name', render: (p) => <div><div className="font-medium">{p.name}</div><div className="text-xs text-faint">{p.kind}{p.sku ? ` · ${p.sku}` : ''}{!p.active ? ' · inactive' : ''}</div></div> },
    { key: 'price', label: 'Price', align: 'right', render: (p) => <Money value={p.price} /> },
    { key: 'margin', label: 'Margin', align: 'right', render: (p) => (p.price > 0 ? formatPercent((p.price - p.cost) / p.price, 0) : '—'), sortValue: (p) => (p.price > 0 ? (p.price - p.cost) / p.price : 0), hideOnMobile: true },
    {
      key: 'stock',
      label: 'Stock',
      align: 'right',
      render: (p) => (p.kind !== 'product' || p.stock === undefined ? <span className="text-faint">—</span> : p.reorderLevel !== undefined && p.stock <= p.reorderLevel ? <Badge tone="warn">{p.stock} · reorder</Badge> : <span className="num">{p.stock}</span>),
      sortValue: (p) => p.stock ?? -1,
    },
  ];
  return (
    <CollectionView<Product>
      collection="products"
      title="Product"
      plural="Products"
      fields={fields}
      columns={columns}
      scope={bizId ? (p) => p.businessId === bizId : undefined}
      defaults={bizId ? { businessId: bizId } : undefined}
      search={(p) => `${p.name} ${p.sku ?? ''}`}
      mobileRow={(p) => ({ title: p.name, subtitle: p.kind + (p.stock !== undefined ? ` · ${p.stock} in stock` : ''), right: <Money value={p.price} /> })}
      emptyIcon={Package}
      emptyBody="Products, digital goods and services with price, unit cost, stock and reorder levels."
    />
  );
}

function InvoicesTab({ bizId }: { bizId: string }) {
  const fields = useMemo(() => invoiceFields(bizId || undefined), [bizId]);
  const ref = today();
  const columns: Column<Invoice>[] = [
    { key: 'number', label: 'Invoice', render: (i) => <div><div className="font-medium">#{i.number}</div><div className="text-xs text-faint">{i.customer}</div></div> },
    { key: 'dueDate', label: 'Due', render: (i) => <span className={i.status === 'sent' && i.dueDate < ref ? 'text-neg' : 'text-muted'}>{formatDate(i.dueDate, 'short')}</span>, sortValue: (i) => i.dueDate },
    { key: 'status', label: 'Status', render: (i) => <Badge tone={i.status === 'paid' ? 'pos' : i.status === 'sent' ? (i.dueDate < ref ? 'neg' : 'info') : 'neutral'}>{i.status === 'sent' && i.dueDate < ref ? 'Overdue' : i.status}</Badge> },
    { key: 'amount', label: 'Amount', align: 'right', render: (i) => <Money value={i.amount} /> },
  ];
  return (
    <CollectionView<Invoice>
      collection="invoices"
      title="Invoice"
      plural="Invoices"
      fields={fields}
      columns={columns}
      scope={bizId ? (i) => i.businessId === bizId : undefined}
      defaults={bizId ? { businessId: bizId } : undefined}
      defaultSort={{ key: 'dueDate', dir: 'desc' }}
      search={(i) => `${i.number} ${i.customer}`}
      filters={[{ key: 'status', label: 'Statuses', options: [{ value: 'draft', label: 'Draft' }, { value: 'sent', label: 'Sent' }, { value: 'paid', label: 'Paid' }, { value: 'void', label: 'Void' }], get: (i) => i.status }]}
      mobileRow={(i) => ({ title: `#${i.number} · ${i.customer}`, subtitle: `Due ${formatDate(i.dueDate, 'short')} · ${i.status}`, right: <Money value={i.amount} /> })}
      emptyIcon={FileText}
      emptyBody="Track invoices you’ve sent and when they’re paid. ZONA does not send invoices or collect payments."
    />
  );
}

function CustomersTab({ bizId }: { bizId: string }) {
  const sales = useCollection<Sale>('sales');
  const fields = useMemo(() => customerFields(bizId || undefined), [bizId]);
  const lifetime = (c: Customer) => sales.filter((s) => s.businessId === c.businessId && (s.customerId === (c as WithId<Customer>).id || s.customer === c.name) && s.stage === 'completed').reduce((t, s) => t + s.amount, 0);
  const columns: Column<Customer>[] = [
    { key: 'name', label: 'Name', render: (c) => <span className="font-medium">{c.name}</span> },
    { key: 'email', label: 'Email', render: (c) => <span className="text-muted">{c.email}</span>, hideOnMobile: true },
    { key: 'ltv', label: 'Completed sales', align: 'right', render: (c) => <Money value={lifetime(c)} />, sortValue: lifetime },
  ];
  return (
    <CollectionView<Customer>
      collection="customers"
      title="Customer"
      plural="Customers"
      fields={fields}
      columns={columns}
      scope={bizId ? (c) => c.businessId === bizId : undefined}
      defaults={bizId ? { businessId: bizId } : undefined}
      search={(c) => `${c.name} ${c.email ?? ''}`}
      mobileRow={(c) => ({ title: c.name, subtitle: c.email, right: <Money value={lifetime(c)} /> })}
      emptyIcon={Users}
      emptyBody="Customer names and notes. Sales with a matching customer name count toward their totals."
    />
  );
}

function Tools({ bizId }: { bizId: string }) {
  const { expenses } = useScoped(bizId || undefined);
  const ref = today();
  const last90 = expenses.filter((e) => e.date > addDays(ref, -90) && e.category !== 'cogs' && e.category !== 'tax').reduce((s, e) => s + e.amount, 0);
  const [fixed, setFixed] = useState<number | null>(null);
  const [price, setPrice] = useState<number | null>(2500);
  const [cost, setCost] = useState<number | null>(900);
  const fixedVal = fixed ?? Math.round(last90 / 3);
  const be = breakEven(fixedVal, price ?? 0, cost ?? 0);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Break-even" icon={Calculator} subtitle="Units per month needed to cover fixed costs">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Fixed costs / month" hint="Defaults to your 90-day average of non-COGS expenses"><MoneyInput value={fixedVal} onChange={setFixed} /></Field>
          <Field label="Price per unit"><MoneyInput value={price} onChange={setPrice} /></Field>
          <Field label="Variable cost per unit"><MoneyInput value={cost} onChange={setCost} /></Field>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <StatRow label="Break-even units" value={be.units === null ? 'Price must exceed cost' : formatNumber(be.units)} />
          <StatRow label="Break-even revenue" value={<Money value={be.revenue} noCents />} />
        </div>
      </Panel>
      <Panel title="Pricing & margin" icon={Target}>
        <div className="grid grid-cols-3 gap-3">
          <StatRow label="Contribution / unit" value={<Money value={(price ?? 0) - (cost ?? 0)} />} />
          <StatRow label="Gross margin" value={price ? formatPercent(((price ?? 0) - (cost ?? 0)) / price, 1) : '—'} />
          <StatRow label="Markup" value={cost ? formatPercent(((price ?? 0) - cost) / cost, 0) : '—'} />
        </div>
        <p className="mt-4 text-xs text-faint">Margin = (price − cost) ÷ price. Markup = (price − cost) ÷ cost. Uses the inputs on the left.</p>
      </Panel>
    </div>
  );
}
