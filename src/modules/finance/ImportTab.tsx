import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  FileUp,
  History,
  Repeat,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { parseCsv } from "@/lib/csv";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { store, uid, useCollection } from "@/data/store";
import type { Account, Transaction, WithId } from "@/data/types";
import {
  LIQUID_KINDS,
  findTransferPairs,
  isLiability,
  normalizePayee,
  ruleCategory,
} from "@/domain/finance";
import { updateSettings, useSettings } from "@/data/settings";
import {
  type AmountSign,
  type ColumnMap,
  type ImportCol,
  type ImportRow,
  IMPORT_COL_LABEL,
  amountIsUnsigned,
  buildImportRows,
  detectFormat,
  flipDirection,
  importBatches,
  statementAdjustment,
  statementBalance,
} from "@/domain/importer";
import {
  Badge,
  Button,
  Money,
  Notice,
  Panel,
  Segmented,
  Switch,
} from "@/components/ui/primitives";
import { confirm, toast } from "@/components/ui/overlay";
import { Field, Select } from "@/components/ui/form";
import { setQuery } from "@/app/router";
import { useAccountMap, useCategoryMap } from "@/modules/common";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 10_000;
const COLS = Object.keys(IMPORT_COL_LABEL) as ImportCol[];

/**
 * Bank/credit-card statement CSV import with column mapping, direction rules (signed amount,
 * type column, or debit/credit columns), duplicate detection, card-payment handling and an
 * import history where a whole import can be flipped or undone.
 * Imported rows are ordinary manual records: there is no live bank connection.
 */
export function ImportTab() {
  const accounts = useCollection<Account>("accounts").filter(
    (a) => !a.archived,
  );
  const existing = useCollection<Transaction>("transactions");
  const cats = useCategoryMap();
  const rules = useSettings().categoryRules;
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [table, setTable] = useState<string[][]>([]);
  const [format, setFormat] = useState<string | null>(null);
  const [map, setMap] = useState<ColumnMap>({});
  const [accountId, setAccountId] = useState("");
  const [sign, setSign] = useState<AmountSign>("neg_spend");
  const [reverse, setReverse] = useState(false);
  const [datePref, setDatePref] = useState<"mdy" | "dmy">("mdy");
  const [paymentFromId, setPaymentFromId] = useState("");
  const [overrides, setOverrides] = useState<Record<number, boolean>>({});
  const [batchId, setBatchId] = useState(() => uid("imp"));
  const [useStatementBalance, setUseStatementBalance] = useState(true);

  const account = accounts.find((a) => a.id === accountId);
  const liability = account ? isLiability(account.kind) : false;
  const headers = table[0] ?? [];
  const body = useMemo(
    () => table.slice(1).filter((r) => r.some((c) => c.trim())),
    [table],
  );
  const unsigned = amountIsUnsigned(body, map);
  const stmt = useMemo(
    () => statementBalance(body, map, datePref),
    [body, map, datePref],
  );

  const onFile = async (file: File) => {
    if (file.size > MAX_BYTES)
      return toast("File too large (max 5 MB)", { tone: "error" });
    const parsed = parseCsv(await file.text());
    if (parsed.length < 2)
      return toast("No rows found in that file", { tone: "error" });
    if (parsed.length - 1 > MAX_ROWS)
      toast(`Only the first ${MAX_ROWS.toLocaleString()} rows will be read`, {
        tone: "warning",
      });
    const t = parsed.slice(0, MAX_ROWS + 1);
    const detected = detectFormat(t[0] ?? []);
    setTable(t);
    setFileName(file.name);
    setOverrides({});
    setReverse(false);
    setFormat(detected.name);
    setMap(detected.map);
    setBatchId(uid("imp"));
    if (accounts.length === 1) setAccountId(accounts[0]!.id);
  };

  // A card statement whose single amount column is always positive lists charges as positive.
  const effectiveSign: AmountSign = unsigned && liability ? "pos_spend" : sign;

  // Payee → most recently used category, learned from existing transactions.
  const payeeCats = useMemo(() => {
    const m = new Map<string, string>();
    [...existing]
      .sort((a, b) => a.date.localeCompare(b.date))
      .forEach((t) => {
        const k = normalizePayee(t.payee);
        if (k && t.categoryId) m.set(k, t.categoryId);
      });
    return m;
  }, [existing]);
  const catByName = useMemo(
    () => new Map([...cats.values()].map((c) => [c.name.toLowerCase(), c.id])),
    [cats],
  );

  const rows: ImportRow[] = useMemo(() => {
    if (!account) return [];
    return buildImportRows(
      body,
      {
        map,
        accountId: account.id,
        accountKind: account.kind,
        sign: effectiveSign,
        reverse,
        datePref,
        paymentFromId: paymentFromId || undefined,
      },
      {
        existing,
        batchId,
        categoryFor: (payee, csvCat, kind) => {
          const want = kind === "income" ? "income" : "expense";
          const fits = (id: string | undefined) =>
            id && cats.get(id)?.kind === want ? id : undefined;
          return (
            fits(ruleCategory(payee, rules)) ??
            fits(csvCat ? catByName.get(csvCat.toLowerCase()) : undefined) ??
            fits(payeeCats.get(normalizePayee(payee)))
          );
        },
      },
    );
  }, [
    body,
    map,
    account,
    effectiveSign,
    reverse,
    datePref,
    paymentFromId,
    existing,
    batchId,
    payeeCats,
    catByName,
    rules,
    cats,
  ]);

  const included = (r: ImportRow) =>
    !!r.tx && !r.unassignedPayment && (overrides[r.idx] ?? !r.duplicate);
  const selected = rows.filter(included);
  const dupes = rows.filter((r) => r.duplicate).length;
  const errors = rows.filter((r) => r.error).length;
  const unassigned = rows.filter((r) => r.unassignedPayment).length;
  const totals = selected.reduce(
    (s, r) => {
      const t = r.tx!;
      if (t.kind === "income" || t.kind === "refund") {
        s.inAmt += t.amount;
        s.inN++;
      } else if (t.kind === "expense") {
        s.outAmt += t.amount;
        s.outN++;
      } else s.transfers++;
      return s;
    },
    { inAmt: 0, inN: 0, outAmt: 0, outN: 0, transfers: 0 },
  );
  const beforeOpening = account
    ? selected.filter((r) => r.tx!.date < account.openingDate).length
    : 0;
  const allOneWay =
    selected.length >= 5 &&
    (totals.inN === 0 || totals.outN === 0) &&
    totals.transfers === 0;

  const commit = () => {
    store.batch(() => {
      for (const r of selected) {
        if (r.convertId) store.put("transactions", r.convertId, r.tx!);
        else store.create("transactions", r.tx!);
      }
    });
    let adjusted: Transaction | null = null;
    if (stmt && useStatementBalance && account && !liability) {
      adjusted = statementAdjustment(
        account,
        store.list<Transaction>("transactions"),
        stmt,
      );
      if (adjusted)
        store.create("transactions", { ...adjusted, importBatch: batchId });
      store.update<Account>("accounts", account.id, {
        reconciledBalance: stmt.balance,
        reconciledAt: stmt.date,
      });
    }
    const converted = selected.filter((r) => r.convertId).length;
    toast(
      `Imported ${selected.length} transaction${selected.length === 1 ? "" : "s"}`,
      {
        tone: "success",
        body:
          [
            dupes
              ? `${dupes} likely duplicates were skipped unless you included them.`
              : "",
            converted
              ? `${converted} matching payments were turned into transfers.`
              : "",
            stmt && useStatementBalance && !liability
              ? `Balance set to the statement’s ${formatMoney(stmt.balance)} on ${formatDate(stmt.date, "short")}${adjusted ? " with a visible adjustment" : ""}.`
              : "",
          ]
            .filter(Boolean)
            .join(" ") || undefined,
      },
    );
    setTable([]);
    setFileName("");
    setFormat(null);
    setQuery({ tab: "transactions" });
  };

  if (accounts.length === 0) {
    return (
      <Notice tone="warn" icon={AlertTriangle}>
        Add the account this statement belongs to first (Accounts tab), then
        import its CSV.
      </Notice>
    );
  }

  const directionFromType = map.amount !== undefined && map.type !== undefined;
  const directionFromColumns =
    map.amount === undefined &&
    (map.debit !== undefined || map.credit !== undefined);
  const payFrom = accounts.filter(
    (a) => a.id !== accountId && LIQUID_KINDS.has(a.kind),
  );

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Import a bank or card statement (CSV)" icon={FileUp}>
        <div className="flex flex-col gap-4">
          <p className="text-[13px] text-muted">
            Download a CSV from your bank’s website and import it here. The file
            is read on this device only. Likely duplicates of transactions you
            already have are detected and skipped by default.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Account">
              <Select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                placeholder="Choose account…"
                options={accounts.map((a) => ({ value: a.id, label: a.name }))}
              />
            </Field>
            <Field label="File">
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                aria-label="CSV file"
                onChange={(e) =>
                  e.target.files?.[0] && void onFile(e.target.files[0])
                }
              />
              <Button
                icon={Upload}
                onClick={() => fileRef.current?.click()}
                className="w-full justify-start"
              >
                <span className="truncate">{fileName || "Choose CSV…"}</span>
              </Button>
            </Field>
            <Field label="Date format">
              <Segmented
                value={datePref}
                onChange={setDatePref}
                options={[
                  { value: "mdy", label: "MM/DD" },
                  { value: "dmy", label: "DD/MM" },
                ]}
              />
            </Field>
            {liability ? (
              <Field
                label="Card payments come from"
                hint="Payments become transfers, not income."
              >
                <Select
                  value={paymentFromId}
                  onChange={(e) => setPaymentFromId(e.target.value)}
                  placeholder="Skip payments"
                  options={payFrom.map((a) => ({ value: a.id, label: a.name }))}
                />
              </Field>
            ) : null}
          </div>

          {headers.length ? (
            <>
              {format ? (
                <div className="flex items-center gap-2 text-[13px]">
                  <Badge tone="info">Detected: {format}</Badge>
                  <span className="text-muted">
                    Columns were mapped automatically. Check the preview totals
                    before importing.
                  </span>
                </div>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7">
                {COLS.map((c) => (
                  <Field key={c} label={IMPORT_COL_LABEL[c]}>
                    <Select
                      value={map[c] === undefined ? "" : String(map[c])}
                      onChange={(e) =>
                        setMap({
                          ...map,
                          [c]:
                            e.target.value === ""
                              ? undefined
                              : Number(e.target.value),
                        })
                      }
                      placeholder="—"
                      options={headers.map((h, i) => ({
                        value: String(i),
                        label: h || `Column ${i + 1}`,
                      }))}
                    />
                  </Field>
                ))}
              </div>
              <div className="flex flex-col gap-3 rounded-lg border border-line p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-[13px]">
                  <div className="font-medium">Money in or out</div>
                  <div className="text-muted">
                    {directionFromType
                      ? "Taken from the Debit/Credit type column (Debit = money out, Credit = money in)."
                      : directionFromColumns
                        ? "Taken from the separate Debit (money out) and Credit (money in) columns."
                        : unsigned && liability
                          ? "Every amount is positive, so charges are treated as spending on this card."
                          : "Taken from the sign of the amount."}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {map.amount !== undefined &&
                  !directionFromType &&
                  !(unsigned && liability) ? (
                    <Segmented
                      value={sign}
                      onChange={setSign}
                      label="Amount sign"
                      options={[
                        { value: "neg_spend", label: "− is spending" },
                        { value: "pos_spend", label: "+ is spending" },
                      ]}
                    />
                  ) : null}
                  <Switch
                    checked={reverse}
                    onChange={setReverse}
                    label="Reverse all"
                  />
                </div>
              </div>
              {unsigned && !liability ? (
                <Notice tone="warn" icon={AlertTriangle}>
                  Every amount in this file is positive, so the sign can’t tell
                  spending from income. Map the column that says Debit or Credit
                  to <b>Debit/Credit type</b>, or choose “+ is spending” if the
                  file only contains spending.
                </Notice>
              ) : null}
            </>
          ) : null}
        </div>
      </Panel>

      {rows.length ? (
        <Panel
          title="Preview"
          subtitle={`${rows.length} rows · ${selected.length} selected · ${dupes} likely duplicates · ${errors} unreadable${unassigned ? ` · ${unassigned} card payments skipped` : ""}`}
          padded={false}
          actions={
            <Button
              variant="primary"
              icon={CheckCircle2}
              disabled={!selected.length}
              onClick={commit}
            >
              Import {selected.length}
            </Button>
          }
        >
          <div className="grid grid-cols-2 gap-px border-b border-line bg-line sm:grid-cols-3">
            <div className="bg-surface px-4 py-3 sm:px-5">
              <div className="text-xs text-faint">Money in ({totals.inN})</div>
              <Money
                value={totals.inAmt}
                className="text-[15px] font-semibold text-pos"
              />
            </div>
            <div className="bg-surface px-4 py-3 sm:px-5">
              <div className="text-xs text-faint">
                Money out ({totals.outN})
              </div>
              <Money
                value={-totals.outAmt}
                sign
                className="text-[15px] font-semibold"
              />
            </div>
            <div className="col-span-2 bg-surface px-4 py-3 sm:col-span-1 sm:px-5">
              <div className="text-xs text-faint">Transfers</div>
              <div className="num text-[15px] font-semibold">
                {totals.transfers}
              </div>
            </div>
          </div>
          {stmt && !liability ? (
            <div className="border-b border-line px-4 py-3 sm:px-5">
              <Switch
                checked={useStatementBalance}
                onChange={setUseStatementBalance}
                label={`Set ${account?.name ?? "the account"}’s balance to the statement’s ${formatMoney(stmt.balance)} (${formatDate(stmt.date, "short")})`}
                description="Uses the newest row of the Balance column. Any difference is recorded as a visible adjustment, not as income or spending."
              />
            </div>
          ) : null}
          {beforeOpening && !(stmt && useStatementBalance && !liability) ? (
            <div className="border-b border-line p-3 sm:px-5">
              <Notice tone="info">
                {beforeOpening} {beforeOpening === 1 ? "row is" : "rows are"}{" "}
                dated before this account’s opening balance date (
                {formatDate(account!.openingDate, "short")}). They count in your
                income and spending history but don’t change the balance,
                because the opening balance already includes them.
              </Notice>
            </div>
          ) : null}
          {allOneWay ? (
            <div className="border-b border-line p-3 sm:px-5">
              <Notice tone="warn" icon={AlertTriangle}>
                Every selected row is{" "}
                {totals.outN === 0 ? "money in" : "money out"}. Statements
                usually have both. If that looks wrong, check the column mapping
                or turn on <b>Reverse all</b>.
              </Notice>
            </div>
          ) : null}
          <div
            className="max-h-[520px] overflow-auto"
            tabIndex={0}
            role="region"
            aria-label="Import preview"
          >
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-surface text-left text-xs text-faint">
                <tr>
                  <th className="w-10 px-4 py-2">
                    <span className="sr-only">Include</span>
                  </th>
                  <th className="px-2 py-2">Date</th>
                  <th className="px-2 py-2">Description</th>
                  <th className="hidden px-2 py-2 sm:table-cell">Category</th>
                  <th className="px-4 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.slice(0, 500).map((r) => {
                  const on = included(r);
                  return (
                    <tr key={r.idx} className={on ? "" : "opacity-50"}>
                      <td className="px-4 py-2">
                        <input
                          type="checkbox"
                          aria-label={`Include row ${r.idx + 1}`}
                          disabled={!r.tx || r.unassignedPayment}
                          checked={on}
                          onChange={(e) =>
                            setOverrides({
                              ...overrides,
                              [r.idx]: e.target.checked,
                            })
                          }
                          className="h-4 w-4 accent-[var(--z-accent)]"
                        />
                      </td>
                      <td className="num whitespace-nowrap px-2 py-2 text-muted">
                        {r.tx ? formatDate(r.tx.date, "short") : "—"}
                      </td>
                      <td className="max-w-[260px] px-2 py-2">
                        <div className="truncate">
                          {r.tx?.payee || body[r.idx]?.join(" · ")}
                        </div>
                        {r.error ? (
                          <Badge tone="neg">{r.error}</Badge>
                        ) : r.unassignedPayment ? (
                          <Badge tone="warn">
                            Card payment: choose where payments come from
                          </Badge>
                        ) : r.convertId ? (
                          <Badge tone="info">
                            Turns the matching expense into a transfer
                          </Badge>
                        ) : r.duplicate ? (
                          <Badge tone="warn">Likely duplicate</Badge>
                        ) : null}
                      </td>
                      <td className="hidden px-2 py-2 text-muted sm:table-cell">
                        {r.tx?.kind === "transfer" ? (
                          <span className="inline-flex items-center gap-1">
                            <ArrowLeftRight size={12} aria-hidden /> Transfer
                          </span>
                        ) : r.tx?.categoryId ? (
                          cats.get(r.tx.categoryId)?.name
                        ) : (
                          <span className="text-faint">Uncategorized</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-right">
                        {r.tx ? (
                          r.tx.kind === "transfer" ? (
                            <Money value={r.tx.amount} className="text-muted" />
                          ) : (
                            <Money
                              value={
                                r.tx.kind === "expense"
                                  ? -r.tx.amount
                                  : r.tx.amount
                              }
                              sign
                              colored
                            />
                          )
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {rows.length > 500 ? (
              <p className="px-4 py-3 text-xs text-faint">
                Showing the first 500 rows. All {selected.length} selected rows
                will be imported.
              </p>
            ) : null}
          </div>
          <p className="border-t border-line px-4 py-3 text-xs text-faint sm:px-5">
            Money in becomes income (or a refund on a card). Moves between your
            own accounts, such as savings transfers, can be changed to a{" "}
            <b>Transfer</b> after import so they aren’t counted as income or
            spending.
          </p>
        </Panel>
      ) : table.length ? (
        <Notice tone="info">
          Choose the account and map at least the Date and Amount (or
          Debit/Credit) columns to see a preview.
        </Notice>
      ) : null}

      <TransferSuggestions transactions={existing} />
      <ImportHistory transactions={existing} />
    </div>
  );
}

/** Past imports, newest first, with whole-import fixes. */
function ImportHistory({
  transactions,
}: {
  transactions: WithId<Transaction>[];
}) {
  const accounts = useAccountMap();
  const cats = useCategoryMap();
  const batches = useMemo(
    () => importBatches(transactions).slice(0, 12),
    [transactions],
  );
  if (!batches.length) return null;

  const flip = async (b: (typeof batches)[number]) => {
    const acc = accounts.get(b.accountId);
    const ok = await confirm({
      title: "Swap money in and money out?",
      body: `All ${b.txIds.length} transactions from this import will switch direction: ${b.incomeCount} money-in rows become spending and ${b.expenseCount} spending rows become money in. Transfers are not changed. You can run this again to switch back.`,
      confirmLabel: "Swap",
    });
    if (!ok) return;
    store.batch(() => {
      for (const id of b.txIds) {
        const t = store.get<Transaction>("transactions", id);
        if (!t) continue;
        const {
          id: _id,
          _updatedAt,
          ...data
        } = t as WithId<Transaction> & { _updatedAt?: number };
        void _id;
        void _updatedAt;
        store.put("transactions", id, {
          ...flipDirection(
            data,
            acc?.kind ?? "checking",
            (cid) => cats.get(cid)?.kind,
          ),
          importBatch: data.importBatch ?? b.id,
        });
      }
    });
    toast("Import corrected", {
      tone: "success",
      body: `${b.txIds.length} transactions switched direction.`,
    });
  };

  const undo = async (b: (typeof batches)[number]) => {
    const ok = await confirm({
      title: "Undo this import?",
      body: `This deletes the ${b.txIds.length} transactions from this import on every device after sync. Transactions you entered yourself are not touched. This cannot be undone without a backup.`,
      confirmLabel: "Delete import",
      danger: true,
      typeToConfirm: b.txIds.length > 20 ? "DELETE" : undefined,
    });
    if (!ok) return;
    store.batch(() => {
      for (const id of b.txIds) store.remove("transactions", id);
    });
    toast("Import removed", {
      tone: "success",
      body: `${b.txIds.length} transactions deleted.`,
    });
  };

  return (
    <Panel
      title="Recent imports"
      icon={History}
      subtitle="Fix or undo a whole import at once"
      padded={false}
    >
      <ul className="divide-y divide-line">
        {batches.map((b) => (
          <li
            key={b.id}
            className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
          >
            <div className="min-w-0 text-[13px]">
              <div className="font-medium">
                {accounts.get(b.accountId)?.name ?? "Account"} ·{" "}
                {b.txIds.length} transactions
              </div>
              <div className="text-muted">
                {formatDate(b.first, "short")} – {formatDate(b.last, "short")} ·
                imported {formatDateTime(b.at)}
                {b.legacy ? " · grouped by import time" : ""}
              </div>
              <div className="mt-0.5 text-xs">
                <span className="text-pos">
                  {b.incomeCount} in <Money value={b.income} />
                </span>
                <span className="text-faint"> · </span>
                <span>
                  {b.expenseCount} out <Money value={b.expenses} />
                </span>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button
                size="sm"
                icon={ArrowLeftRight}
                onClick={() => void flip(b)}
              >
                Swap in/out
              </Button>
              <Button
                size="sm"
                variant="danger"
                icon={Undo2}
                onClick={() => void undo(b)}
              >
                Undo import
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/**
 * Money that left one of the owner's accounts and arrived in another (same amount, within 3 days)
 * is probably a transfer. Counting it as spending plus income inflates both, so offer a one-click fix.
 */
function TransferSuggestions({
  transactions,
}: {
  transactions: WithId<Transaction>[];
}) {
  const accounts = useAccountMap();
  const settings = useSettings();
  const dismissed = useMemo(
    () => new Set(settings.notTransferPairs ?? []),
    [settings.notTransferPairs],
  );
  const pairs = useMemo(
    () =>
      findTransferPairs(transactions)
        .filter((p) => !dismissed.has(`${p.outId}:${p.inId}`))
        .reverse()
        .slice(0, 8),
    [transactions, dismissed],
  );
  if (!pairs.length) return null;
  const byId = new Map(transactions.map((t) => [t.id, t]));

  const makeTransfer = async (p: (typeof pairs)[number]) => {
    const out = byId.get(p.outId);
    if (!out) return;
    const ok = await confirm({
      title: "Combine into one transfer?",
      body: `The ${formatMoney(p.amount)} going out of ${accounts.get(p.fromAccountId)?.name ?? "one account"} and coming into ${accounts.get(p.toAccountId)?.name ?? "another"} becomes a single transfer. It stops counting as spending and income. Both account balances stay the same.`,
      confirmLabel: "Make transfer",
    });
    if (!ok) return;
    const {
      id: _id,
      _updatedAt,
      categoryId: _cat,
      ...data
    } = out as WithId<Transaction> & { _updatedAt?: number };
    void _id;
    void _updatedAt;
    void _cat;
    store.batch(() => {
      store.put<Transaction>("transactions", p.outId, {
        ...data,
        kind: "transfer",
        toAccountId: p.toAccountId,
      });
      store.remove("transactions", p.inId);
    });
    toast("Transfer recorded", { tone: "success" });
  };

  const dismiss = (p: (typeof pairs)[number]) =>
    updateSettings({
      notTransferPairs: [
        ...(settings.notTransferPairs ?? []),
        `${p.outId}:${p.inId}`,
      ].slice(-500),
    });

  return (
    <Panel
      title="Possible transfers between your accounts"
      icon={Repeat}
      subtitle="Same amount out of one account and into another within 3 days"
      padded={false}
    >
      <ul className="divide-y divide-line">
        {pairs.map((p) => (
          <li
            key={`${p.outId}:${p.inId}`}
            className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
          >
            <div className="min-w-0 text-[13px]">
              <div className="font-medium">
                <Money value={p.amount} /> ·{" "}
                {accounts.get(p.fromAccountId)?.name ?? "Account"} →{" "}
                {accounts.get(p.toAccountId)?.name ?? "Account"}
              </div>
              <div className="truncate text-muted">
                {formatDate(p.date, "short")} ·{" "}
                {byId.get(p.outId)?.payee ?? "No payee"} /{" "}
                {byId.get(p.inId)?.payee ?? "No payee"}
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button
                size="sm"
                icon={Repeat}
                onClick={() => void makeTransfer(p)}
              >
                Make transfer
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={X}
                onClick={() => dismiss(p)}
              >
                Not a transfer
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
