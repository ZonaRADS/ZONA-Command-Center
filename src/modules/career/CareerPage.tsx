import { useMemo } from 'react';
import { Briefcase, CalendarClock, ClipboardList, Wallet } from 'lucide-react';
import { addDays, diffDays, formatDate, startOfWeek, today } from '@/lib/dates';
import { useCollection } from '@/data/store';
import type { Application, Employer, Paycheck, Shift, WithId } from '@/data/types';
import { annualProjection, currentPayPeriod, estimatePaycheck, weeklyHours } from '@/domain/work';
import { CollectionView, type Column } from '@/components/crud/CollectionView';
import { BarChart } from '@/components/charts';
import { Badge, Button, EmptyState, Kpi, Money, PageHeader, Panel, Stat, Tabs, type Tone } from '@/components/ui/primitives';
import { applicationFields, employerFields, paycheckFields, shiftFields } from '@/modules/schemas';
import { useFmt, useTab } from '@/modules/common';

const TABS = ['overview', 'shifts', 'paychecks', 'employers', 'applications'] as const;
const APP_STATUS: Record<Application['status'], { label: string; tone: Tone }> = {
  wishlist: { label: 'Wishlist', tone: 'neutral' },
  applied: { label: 'Applied', tone: 'info' },
  interview: { label: 'Interviewing', tone: 'accent' },
  offer: { label: 'Offer', tone: 'pos' },
  accepted: { label: 'Accepted', tone: 'pos' },
  rejected: { label: 'Rejected', tone: 'neg' },
  withdrawn: { label: 'Withdrawn', tone: 'neutral' },
};

export default function CareerPage() {
  const [tab, setTab] = useTab(TABS, 'overview');
  return (
    <>
      <PageHeader eyebrow="Growth" title="Career" subtitle="Shifts, hours, pay estimates, paychecks and job applications.">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'overview', label: 'Overview' },
            { value: 'shifts', label: 'Shifts' },
            { value: 'paychecks', label: 'Paychecks' },
            { value: 'employers', label: 'Employers' },
            { value: 'applications', label: 'Applications' },
          ]}
        />
      </PageHeader>
      {tab === 'overview' ? <Overview onTab={setTab} /> : tab === 'shifts' ? <ShiftsTab /> : tab === 'paychecks' ? <PaychecksTab /> : tab === 'employers' ? <EmployersTab /> : <ApplicationsTab />}
    </>
  );
}

function useEmployerMap() {
  const employers = useCollection<Employer>('employers');
  return useMemo(() => new Map(employers.map((e) => [e.id, e])), [employers]);
}

function Overview({ onTab }: { onTab: (t: (typeof TABS)[number]) => void }) {
  const employers = useCollection<Employer>('employers');
  const shifts = useCollection<Shift>('shifts');
  const paychecks = useCollection<Paycheck>('paychecks');
  const apps = useCollection<Application>('applications');
  const { money } = useFmt();
  const ref = today();
  const year = ref.slice(0, 4);
  const ytd = paychecks.filter((p) => p.date.startsWith(year));
  const ytdGross = ytd.reduce((s, p) => s + p.gross, 0);
  const ytdNet = ytd.reduce((s, p) => s + p.net, 0);
  const active = employers.filter((e) => e.active);
  const openApps = apps.filter((a) => ['applied', 'interview', 'offer'].includes(a.status));

  if (!employers.length && !apps.length)
    return <EmptyState icon={Briefcase} title="Nothing here yet" body="Add an employer to track shifts and estimate paychecks, or log job applications to follow your pipeline." action={<Button onClick={() => onTab('employers')}>Add employer</Button>} />;

  const weeks = [...Array(8)].map((_, i) => {
    const ws = addDays(startOfWeek(ref), -(7 - i) * 7);
    const h = weeklyHours(shifts, ws);
    return { label: formatDate(ws, 'short'), values: [h.regular, h.overtime], tooltip: `Week of ${formatDate(ws)} · ${h.total}h` };
  });

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={`Gross pay ${year}`} value={money(ytdGross)} hint={`${ytd.length} recorded paycheck${ytd.length === 1 ? '' : 's'}`} />
        <Kpi label={`Take-home ${year}`} value={money(ytdNet)} hint={ytdGross ? `${Math.round((1 - ytdNet / ytdGross) * 100)}% withheld` : undefined} />
        <Kpi label="Hours this week" value={`${weeklyHours(shifts, startOfWeek(ref)).total}h`} />
        <Kpi label="Open applications" value={String(openApps.length)} hint={`${apps.filter((a) => a.status === 'interview').length} interviewing`} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {active.map((e) => (
          <EmployerCard key={e.id} employer={e} shifts={shifts.filter((s) => s.employerId === e.id)} paychecks={paychecks.filter((p) => p.employerId === e.id)} ref_={ref} />
        ))}
      </div>
      {shifts.length ? (
        <Panel title="Hours per week" subtitle="Regular and overtime, last 8 weeks">
          <BarChart data={weeks} series={[{ key: 'r', label: 'Regular' }, { key: 'o', label: 'Overtime', color: 'var(--z-warn)' }]} stacked height={200} formatY={(v) => `${v}h`} />
        </Panel>
      ) : null}
      {openApps.length ? (
        <Panel title="Application pipeline" padded={false}>
          <ul>
            {openApps
              .sort((a, b) => (a.nextDate ?? '9999').localeCompare(b.nextDate ?? '9999'))
              .map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 border-b border-line px-5 py-3 last:border-0">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{a.role} · {a.company}</div>
                    <div className="text-xs text-faint">{a.nextStep ? `${a.nextStep}${a.nextDate ? ` · ${formatDate(a.nextDate, 'short')}` : ''}` : a.appliedDate ? `Applied ${formatDate(a.appliedDate, 'short')}` : ''}</div>
                  </div>
                  <Badge tone={APP_STATUS[a.status].tone}>{APP_STATUS[a.status].label}</Badge>
                </li>
              ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}

function EmployerCard({ employer: e, shifts, paychecks, ref_ }: { employer: WithId<Employer>; shifts: WithId<Shift>[]; paychecks: WithId<Paycheck>[]; ref_: string }) {
  const { money } = useFmt();
  const period = currentPayPeriod(e, ref_);
  const est = estimatePaycheck(e, shifts, period.start, period.end);
  // Average over the weeks that actually have history (up to 8), so a new job isn't diluted by empty weeks.
  const recent = shifts.filter((s) => s.date > addDays(ref_, -56) && s.date <= ref_);
  const firstShift = recent.reduce<string | null>((m, s) => (m === null || s.date < m ? s.date : m), null);
  const weeksOfData = firstShift ? Math.min(8, Math.max(1, Math.ceil((diffDays(ref_, firstShift) + 1) / 7))) : 8;
  const eightWeeks = recent.reduce((s, x) => s + x.hours, 0) / weeksOfData;
  const annual = annualProjection(e, eightWeeks);
  const last = [...paychecks].sort((a, b) => b.date.localeCompare(a.date))[0];
  // Compare the estimate formula with the last real paycheck when its period is known.
  const check = last?.periodStart && last.periodEnd && e.payType === 'hourly' ? estimatePaycheck(e, shifts, last.periodStart, last.periodEnd) : null;
  const week = weeklyHours(shifts, startOfWeek(ref_), e.overtimeThresholdWeekly || 40);
  return (
    <Panel title={e.name} subtitle={`${e.position} · ${e.payType === 'hourly' ? `${money(e.rate)}/hr` : `${money(e.rate)}/yr`}`} icon={Briefcase}>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Stat label="Current period" value={`${formatDate(period.start, 'short')} – ${formatDate(period.end, 'short')}`} hint={e.nextPayDate ? `Next payday ${formatDate(e.nextPayDate, 'short')}` : 'Set a payday for exact periods'} />
        <Stat label="Est. gross so far" value={<Money value={est.gross} />} hint={e.payType === 'hourly' ? `${est.regularHours}h reg · ${est.overtimeHours}h OT` : 'Salary per period'} />
        <Stat label="Est. take-home" value={<Money value={est.estNet} />} hint={`${Math.round(e.estDeductionRate * 100)}% deduction estimate`} />
        <Stat label="This week" value={`${week.total}h`} hint={week.overtime ? `${week.overtime}h overtime` : `${Math.max(0, (e.overtimeThresholdWeekly || 40) - week.total)}h until overtime`} />
        <Stat label="Annual projection" value={<Money value={annual} />} hint={e.payType === 'hourly' ? `${eightWeeks.toFixed(1)} h/week avg, ${weeksOfData} wk${weeksOfData === 1 ? '' : 's'}` : 'Salary'} />
        <Stat label="Last paycheck" value={last ? <Money value={last.net} /> : '—'} hint={last ? `${formatDate(last.date, 'short')} · gross ${money(last.gross)}` : 'None recorded'} />
      </div>
      {check && last ? (
        <p className="mt-4 text-xs text-muted">
          Estimate check: for the last recorded period the formula gives {money(check.gross)} gross vs {money(last.gross)} actual ({last.gross ? `${check.gross >= last.gross ? '+' : ''}${(((check.gross - last.gross) / last.gross) * 100).toFixed(1)}%` : '—'}).
        </p>
      ) : null}
      <p className="mt-2 text-[11px] text-faint">Estimates use your shifts and deduction rate. They are not tax calculations.</p>
    </Panel>
  );
}

function ShiftsTab() {
  const emp = useEmployerMap();
  const columns: Column<Shift>[] = [
    { key: 'date', label: 'Date', render: (s) => formatDate(s.date, 'short'), sortValue: (s) => s.date },
    { key: 'employerId', label: 'Employer', render: (s) => emp.get(s.employerId)?.name ?? '—' },
    { key: 'hours', label: 'Hours', align: 'right', render: (s) => <span className="num">{s.hours}</span>, sortValue: (s) => s.hours },
    { key: 'time', label: 'Time', render: (s) => (s.startTime ? `${s.startTime}–${s.endTime ?? ''}` : '—'), hideOnMobile: true },
    { key: 'pay', label: 'Est. gross', align: 'right', render: (s) => { const e = emp.get(s.employerId); return e?.payType === 'hourly' ? <Money value={Math.round(e.rate * s.hours)} /> : '—'; }, hideOnMobile: true },
  ];
  return (
    <CollectionView<Shift>
      collection="shifts"
      title="Shift"
      plural="Shifts"
      fields={shiftFields}
      columns={columns}
      defaultSort={{ key: 'date', dir: 'desc' }}
      emptyIcon={CalendarClock}
      emptyBody="Log shifts to estimate paychecks and track overtime. Shifts also appear on your calendar."
      filters={[{ key: 'emp', label: 'Employer', options: [...emp.values()].map((e) => ({ value: e.id, label: e.name })), get: (s) => s.employerId }]}
      dialog={{ beforeSave: shiftHoursFromTimes }}
      mobileRow={(s) => ({ title: emp.get(s.employerId)?.name ?? 'Shift', subtitle: `${formatDate(s.date, 'short')}${s.startTime ? ` · ${s.startTime}–${s.endTime ?? ''}` : ''}`, right: `${s.hours}h` })}
    />
  );
}

/** If both times are set and hours is empty or zero, compute hours (handles overnight shifts). */
export function shiftHoursFromTimes(d: Record<string, unknown>): Record<string, unknown> {
  const st = d.startTime as string | undefined;
  const et = d.endTime as string | undefined;
  if (st && et && !d.hours) {
    const [sh, sm] = st.split(':').map(Number);
    const [eh, em] = et.split(':').map(Number);
    let mins = eh! * 60 + em! - (sh! * 60 + sm!);
    if (mins <= 0) mins += 24 * 60;
    return { ...d, hours: Math.round((mins / 60) * 100) / 100 };
  }
  return d;
}

function PaychecksTab() {
  const emp = useEmployerMap();
  const columns: Column<Paycheck>[] = [
    { key: 'date', label: 'Pay date', render: (p) => formatDate(p.date, 'short'), sortValue: (p) => p.date },
    { key: 'employerId', label: 'Employer', render: (p) => emp.get(p.employerId)?.name ?? '—' },
    { key: 'gross', label: 'Gross', align: 'right', render: (p) => <Money value={p.gross} />, sortValue: (p) => p.gross },
    { key: 'net', label: 'Take-home', align: 'right', render: (p) => <Money value={p.net} />, sortValue: (p) => p.net },
    { key: 'withheld', label: 'Withheld', align: 'right', render: (p) => (p.gross ? `${Math.round((1 - p.net / p.gross) * 100)}%` : '—'), hideOnMobile: true },
    { key: 'hours', label: 'Hours', align: 'right', render: (p) => p.hours ?? '—', hideOnMobile: true },
  ];
  return (
    <CollectionView<Paycheck>
      collection="paychecks"
      title="Paycheck"
      plural="Paychecks"
      fields={paycheckFields}
      columns={columns}
      defaultSort={{ key: 'date', dir: 'desc' }}
      emptyIcon={Wallet}
      emptyBody="Record actual paychecks from your paystubs. ZONA compares them with its estimates. Deposits still belong in Finance as income transactions."
      dialog={{ extraValidate: (d): Record<string, string> => (typeof d.net === 'number' && typeof d.gross === 'number' && d.net > d.gross ? { net: 'Take-home cannot exceed gross' } : {}) }}
      mobileRow={(p) => ({ title: emp.get(p.employerId)?.name ?? 'Paycheck', subtitle: formatDate(p.date, 'short'), right: <Money value={p.net} /> })}
    />
  );
}

function EmployersTab() {
  const columns: Column<Employer>[] = [
    { key: 'name', label: 'Employer', render: (e) => <div><div className="font-medium">{e.name}</div><div className="text-xs text-faint">{e.position}</div></div>, sortValue: (e) => e.name },
    { key: 'rate', label: 'Pay', align: 'right', render: (e) => <span className="num"><Money value={e.rate} /> <span className="text-faint">/{e.payType === 'hourly' ? 'hr' : 'yr'}</span></span>, sortValue: (e) => e.rate },
    { key: 'payFrequency', label: 'Frequency', render: (e) => e.payFrequency, hideOnMobile: true },
    { key: 'active', label: 'Status', render: (e) => <Badge tone={e.active ? 'pos' : 'neutral'}>{e.active ? 'Current' : 'Past'}</Badge> },
  ];
  return <CollectionView<Employer> collection="employers" title="Employer" plural="Employers" fields={employerFields} columns={columns} emptyIcon={Briefcase} emptyBody="Add your job with its pay rate, overtime rules and pay frequency." mobileRow={(e) => ({ title: e.name, subtitle: e.position, right: <Money value={e.rate} /> })} />;
}

function ApplicationsTab() {
  const apps = useCollection<Application>('applications');
  const counts = Object.keys(APP_STATUS).map((k) => [k, apps.filter((a) => a.status === k).length] as const);
  const columns: Column<Application>[] = [
    { key: 'role', label: 'Role', render: (a) => <div><div className="font-medium">{a.role}</div><div className="text-xs text-faint">{a.company}</div></div>, sortValue: (a) => a.company },
    { key: 'status', label: 'Status', render: (a) => <Badge tone={APP_STATUS[a.status].tone}>{APP_STATUS[a.status].label}</Badge>, sortValue: (a) => a.status },
    { key: 'appliedDate', label: 'Applied', render: (a) => (a.appliedDate ? formatDate(a.appliedDate, 'short') : '—'), sortValue: (a) => a.appliedDate ?? '', hideOnMobile: true },
    { key: 'next', label: 'Next step', render: (a) => (a.nextStep ? `${a.nextStep}${a.nextDate ? ` · ${formatDate(a.nextDate, 'short')}` : ''}` : '—'), sortValue: (a) => a.nextDate ?? '9999', hideOnMobile: true },
  ];
  return (
    <div className="grid gap-4">
      {apps.length ? (
        <div className="flex flex-wrap gap-2">
          {counts.filter(([, n]) => n).map(([k, n]) => (
            <Badge key={k} tone={APP_STATUS[k as Application['status']].tone}>
              {APP_STATUS[k as Application['status']].label} · {n}
            </Badge>
          ))}
        </div>
      ) : null}
      <CollectionView<Application>
        collection="applications"
        title="Application"
        plural="Applications"
        fields={applicationFields}
        columns={columns}
        defaultSort={{ key: 'next', dir: 'asc' }}
        search={(a) => `${a.company} ${a.role} ${a.notes ?? ''}`}
        filters={[{ key: 'status', label: 'Status', options: Object.entries(APP_STATUS).map(([value, v]) => ({ value, label: v.label })), get: (a) => a.status }]}
        emptyIcon={ClipboardList}
        emptyBody="Track applications, interviews and offers with next steps and dates."
        mobileRow={(a) => ({ title: `${a.role} · ${a.company}`, subtitle: a.nextStep ?? APP_STATUS[a.status].label, right: <Badge tone={APP_STATUS[a.status].tone}>{APP_STATUS[a.status].label}</Badge> })}
      />
    </div>
  );
}
