import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, Upload } from 'lucide-react';
import { parseCsv, normalizeDate } from '@/lib/csv';
import { formatDate } from '@/lib/dates';
import { parseMoney } from '@/lib/money';
import { store, useCollection } from '@/data/store';
import type { Account, Transaction } from '@/data/types';
import { findDuplicate, normalizePayee } from '@/domain/finance';
import { Badge, Button, Money, Notice, Panel, Segmented } from '@/components/ui/primitives';
import { toast } from '@/components/ui/overlay';
import { Field, Select } from '@/components/ui/form';
import { setQuery } from '@/app/router';
import { useCategoryMap } from '@/modules/common';
import { normalizeTxDraft } from './txUtils';

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 10_000;

type Col = 'date' | 'description' | 'amount' | 'debit' | 'credit' | 'category';
const COL_LABEL: Record<Col, string> = { date: 'Date', description: 'Description / payee', amount: 'Amount (signed)', debit: 'Debit / withdrawal', credit: 'Credit / deposit', category: 'Category (optional)' };
const GUESS: Record<Col, RegExp> = {
  date: /^(transaction |posted |post |posting )?date$|^date/i,
  description: /description|payee|merchant|memo|name|details/i,
  amount: /^amount$|^amount \(|^transaction amount/i,
  debit: /debit|withdrawal|money out|paid out/i,
  credit: /credit|deposit|money in|paid in/i,
  category: /^category$/i,
};

interface Row {
  idx: number;
  tx: Transaction | null;
  error?: string;
  duplicate: boolean;
  include: boolean;
}

/**
 * Bank/credit-card statement CSV import with column mapping, sign convention,
 * duplicate detection against existing transactions, and payee-based categorization.
 * Imported rows are ordinary manual records: there is no live bank connection.
 */
export function ImportTab() {
  const accounts = useCollection<Account>('accounts').filter((a) => !a.archived);
  const existing = useCollection<Transaction>('transactions');
  const cats = useCategoryMap();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [table, setTable] = useState<string[][]>([]);
  const [map, setMap] = useState<Partial<Record<Col, number>>>({});
  const [accountId, setAccountId] = useState('');
  const [sign, setSign] = useState<'neg_spend' | 'pos_spend'>('neg_spend');
  const [datePref, setDatePref] = useState<'mdy' | 'dmy'>('mdy');
  const [overrides, setOverrides] = useState<Record<number, boolean>>({});

  const headers = table[0] ?? [];
  const body = table.slice(1).filter((r) => r.some((c) => c.trim()));

  const onFile = async (file: File) => {
    if (file.size > MAX_BYTES) return toast('File too large (max 5 MB)', { tone: 'error' });
    const parsed = parseCsv(await file.text());
    if (parsed.length < 2) return toast('No rows found in that file', { tone: 'error' });
    if (parsed.length - 1 > MAX_ROWS) toast(`Only the first ${MAX_ROWS.toLocaleString()} rows will be read`, { tone: 'warning' });
    const t = parsed.slice(0, MAX_ROWS + 1);
    setTable(t);
    setFileName(file.name);
    setOverrides({});
    const guess: Partial<Record<Col, number>> = {};
    (Object.keys(GUESS) as Col[]).forEach((c) => {
      const i = (t[0] ?? []).findIndex((h, hi) => GUESS[c].test(h.trim()) && !Object.values(guess).includes(hi));
      if (i >= 0) guess[c] = i;
    });
    if (guess.amount !== undefined) {
      delete guess.debit;
      delete guess.credit;
    }
    setMap(guess);
    if (accounts.length === 1) setAccountId(accounts[0]!.id);
  };

  // Payee → most recently used category, learned from existing transactions.
  const payeeCats = useMemo(() => {
    const m = new Map<string, string>();
    [...existing].sort((a, b) => a.date.localeCompare(b.date)).forEach((t) => {
      const k = normalizePayee(t.payee);
      if (k && t.categoryId) m.set(k, t.categoryId);
    });
    return m;
  }, [existing]);
  const catByName = useMemo(() => new Map([...cats.values()].map((c) => [c.name.toLowerCase(), c.id])), [cats]);

  const rows: Row[] = useMemo(() => {
    if (!accountId || map.date === undefined || (map.amount === undefined && map.debit === undefined && map.credit === undefined)) return [];
    const seen: Transaction[] = [];
    return body.map((r, idx) => {
      const date = normalizeDate(r[map.date!] ?? '', datePref);
      let signed: number | null = null;
      if (map.amount !== undefined) {
        const v = parseMoney((r[map.amount] ?? '').replace(/[()]/g, (m) => (m === '(' ? '-' : '')));
        if (v !== null) signed = sign === 'neg_spend' ? v : -v;
      } else {
        const debit = map.debit !== undefined ? parseMoney(r[map.debit] ?? '') : null;
        const credit = map.credit !== undefined ? parseMoney(r[map.credit] ?? '') : null;
        if (debit || credit) signed = (credit ? Math.abs(credit) : 0) - (debit ? Math.abs(debit) : 0);
      }
      const payee = (map.description !== undefined ? r[map.description] ?? '' : '').trim().slice(0, 140);
      if (!date) return { idx, tx: null, error: 'Unreadable date', duplicate: false, include: false };
      if (signed === null || signed === 0) return { idx, tx: null, error: 'Missing amount', duplicate: false, include: false };
      const kind: Transaction['kind'] = signed > 0 ? 'income' : 'expense';
      const csvCat = map.category !== undefined ? catByName.get((r[map.category] ?? '').trim().toLowerCase()) : undefined;
      const categoryId = csvCat ?? payeeCats.get(normalizePayee(payee));
      const tx = normalizeTxDraft({ date, kind, amount: Math.abs(signed), accountId, payee, categoryId, cleared: true }) as unknown as Transaction;
      const duplicate = !!findDuplicate(tx, existing) || !!findDuplicate(tx, seen);
      seen.push(tx);
      return { idx, tx, duplicate, include: overrides[idx] ?? !duplicate };
    });
  }, [body, map, accountId, sign, datePref, existing, payeeCats, catByName, overrides]); // eslint-disable-line react-hooks/exhaustive-deps

  const selected = rows.filter((r) => r.tx && r.include);
  const dupes = rows.filter((r) => r.duplicate).length;
  const errors = rows.filter((r) => r.error).length;

  const commit = () => {
    store.batch(() => {
      for (const r of selected) store.create('transactions', r.tx!);
    });
    toast(`Imported ${selected.length} transactions`, { tone: 'success', body: dupes ? `${dupes} likely duplicates were skipped unless you included them.` : undefined });
    setTable([]);
    setFileName('');
    setQuery({ tab: 'transactions' });
  };

  if (accounts.length === 0) {
    return <Notice tone="warn" icon={AlertTriangle}>Add the account this statement belongs to first (Accounts tab), then import its CSV.</Notice>;
  }

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Import a bank or card statement (CSV)" icon={FileUp}>
        <div className="flex flex-col gap-4">
          <p className="text-[13px] text-muted">Download a CSV from your bank’s website and import it here. The file is read on this device only. Likely duplicates of transactions you already have are detected and skipped by default.</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Account">
              <Select value={accountId} onChange={(e) => setAccountId(e.target.value)} placeholder="Choose account…" options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
            </Field>
            <Field label="File">
              <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
              <Button icon={Upload} onClick={() => fileRef.current?.click()} className="w-full justify-start">
                <span className="truncate">{fileName || 'Choose CSV…'}</span>
              </Button>
            </Field>
            <Field label="Amount sign" hint="Card statements often list purchases as positive.">
              <Segmented value={sign} onChange={setSign} options={[{ value: 'neg_spend', label: '− is spending' }, { value: 'pos_spend', label: '+ is spending' }]} />
            </Field>
            <Field label="Date format">
              <Segmented value={datePref} onChange={setDatePref} options={[{ value: 'mdy', label: 'MM/DD' }, { value: 'dmy', label: 'DD/MM' }]} />
            </Field>
          </div>
          {headers.length ? (
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {(Object.keys(COL_LABEL) as Col[]).map((c) => (
                <Field key={c} label={COL_LABEL[c]}>
                  <Select
                    value={map[c] === undefined ? '' : String(map[c])}
                    onChange={(e) => setMap({ ...map, [c]: e.target.value === '' ? undefined : Number(e.target.value) })}
                    placeholder="—"
                    options={headers.map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}` }))}
                  />
                </Field>
              ))}
            </div>
          ) : null}
        </div>
      </Panel>

      {rows.length ? (
        <Panel
          title="Preview"
          subtitle={`${rows.length} rows · ${selected.length} selected · ${dupes} likely duplicates · ${errors} unreadable`}
          padded={false}
          actions={
            <Button variant="primary" icon={CheckCircle2} disabled={!selected.length} onClick={commit}>
              Import {selected.length}
            </Button>
          }
        >
          <div className="max-h-[520px] overflow-auto">
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-panel text-left text-xs text-faint">
                <tr>
                  <th className="w-10 px-4 py-2" />
                  <th className="px-2 py-2">Date</th>
                  <th className="px-2 py-2">Description</th>
                  <th className="hidden px-2 py-2 sm:table-cell">Category</th>
                  <th className="px-4 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.slice(0, 500).map((r) => (
                  <tr key={r.idx} className={r.include ? '' : 'opacity-50'}>
                    <td className="px-4 py-2">
                      <input type="checkbox" aria-label={`Include row ${r.idx + 1}`} disabled={!r.tx} checked={r.include} onChange={(e) => setOverrides({ ...overrides, [r.idx]: e.target.checked })} className="h-4 w-4 accent-[var(--z-accent)]" />
                    </td>
                    <td className="num whitespace-nowrap px-2 py-2 text-muted">{r.tx ? formatDate(r.tx.date, 'short') : '—'}</td>
                    <td className="max-w-[260px] px-2 py-2">
                      <div className="truncate">{r.tx?.payee || body[r.idx]?.join(' · ')}</div>
                      {r.error ? <Badge tone="neg">{r.error}</Badge> : r.duplicate ? <Badge tone="warn">Likely duplicate</Badge> : null}
                    </td>
                    <td className="hidden px-2 py-2 text-muted sm:table-cell">{r.tx?.categoryId ? cats.get(r.tx.categoryId)?.name : <span className="text-faint">Uncategorized</span>}</td>
                    <td className="px-4 py-2 text-right">{r.tx ? <Money value={r.tx.kind === 'income' ? r.tx.amount : -r.tx.amount} sign colored /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 500 ? <p className="px-4 py-3 text-xs text-faint">Showing the first 500 rows. All {selected.length} selected rows will be imported.</p> : null}
          </div>
          <p className="border-t border-line px-4 py-3 text-xs text-faint sm:px-5">
            Rows are imported as income or expenses. Payments between your own accounts (for example a card payment from checking) should be changed to a <b>Transfer</b> after import so they aren’t counted twice.
          </p>
        </Panel>
      ) : table.length ? (
        <Notice tone="info">Choose the account and map at least the Date and Amount (or Debit/Credit) columns to see a preview.</Notice>
      ) : null}
    </div>
  );
}
