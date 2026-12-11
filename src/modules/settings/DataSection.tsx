import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Download, FileJson, Lock, RotateCcw, Trash2, Upload } from 'lucide-react';
import { COLLECTIONS, type CollectionName } from '@shared/protocol';
import { downloadText, toCsv } from '@/lib/csv';
import { formatDateTime, today } from '@/lib/dates';
import { store, useStoreTick } from '@/data/store';
import { api } from '@/data/api';
import { updateSettings, useSettings } from '@/data/settings';
import { useBoot, clearLocalData, enterReal, leaveDemo } from '@/app/session';
import { type BackupFile, type RestoreMode, type RestorePlan, decryptBackup, encryptBackup, isEncryptedBackup, makeBackup, planRestore, validateBackup } from '@/domain/backup';
import { Badge, Button, Notice, Panel, Segmented, Stat } from '@/components/ui/primitives';
import { Dialog, confirm, toast } from '@/components/ui/overlay';
import { Field, Input, Select } from '@/components/ui/form';

const SCHEMA = 1;
const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

function collectAll(): Partial<Record<CollectionName, { id: string; data: Record<string, unknown> }[]>> {
  const out: Partial<Record<CollectionName, { id: string; data: Record<string, unknown> }[]>> = {};
  for (const c of COLLECTIONS) {
    const rows = store.allRaw(c).filter((r) => !r.deleted && r.data);
    if (rows.length) out[c] = rows.map((r) => ({ id: r.id, data: r.data! }));
  }
  return out;
}

export function DataSection() {
  const boot = useBoot();
  const settings = useSettings();
  useStoreTick();
  const counts = store.counts();
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const demo = boot.phase === 'ready' && boot.mode === 'demo';
  const cloud = boot.phase === 'ready' && boot.mode === 'real' && boot.backend === 'cloud';
  const [encrypt, setEncrypt] = useState(false);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [includeRoblox, setIncludeRoblox] = useState(true);
  const [busy, setBusy] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [csvCollection, setCsvCollection] = useState<CollectionName>('transactions');

  const exportBackup = async () => {
    if (encrypt && (pass.length < 10 || pass !== pass2)) return toast('Check the passphrase', { tone: 'error', body: 'Use at least 10 characters and type it twice.' });
    setBusy(true);
    try {
      const backup: BackupFile = makeBackup(collectAll(), SCHEMA);
      if (cloud && includeRoblox) {
        try {
          backup.server = { roblox: await api.get<{ daily: unknown[]; hourly: unknown[] }>('/api/roblox/export', 30000) };
        } catch {
          toast('Roblox history not included', { tone: 'warning', body: 'The backend export failed; the rest of the backup is complete.' });
        }
      }
      const stamp = today();
      if (encrypt) {
        const enc = await encryptBackup(backup, pass);
        downloadText(`zona-backup-${stamp}${demo ? '-DEMO' : ''}.encrypted.json`, JSON.stringify(enc), 'application/json');
      } else {
        downloadText(`zona-backup-${stamp}${demo ? '-DEMO' : ''}.json`, JSON.stringify(backup, null, 1), 'application/json');
      }
      if (!demo) updateSettings({ lastBackupAt: Date.now() });
      toast('Backup downloaded', { tone: 'success', body: `${total.toLocaleString()} records${encrypt ? ', encrypted with AES-256-GCM' : ''}. Store it somewhere safe — it contains your private data.` });
      setPass('');
      setPass2('');
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    const rows = store.list<Record<string, unknown>>(csvCollection);
    if (!rows.length) return toast('Nothing to export', { tone: 'info' });
    const keys = [...new Set(rows.flatMap((r) => Object.keys(r).filter((k) => !k.startsWith('_'))))];
    const data = rows.map((r) => keys.map((k) => (typeof r[k] === 'object' && r[k] !== null ? JSON.stringify(r[k]) : r[k])));
    downloadText(`zona-${csvCollection}-${today()}.csv`, toCsv(keys, data), 'text/csv');
  };

  return (
    <div className="flex flex-col gap-4">
      {demo ? <Notice tone="warn" icon={AlertTriangle}>You are in demo mode. Exports contain fictional demo data and restores only affect this temporary demo session.</Notice> : null}
      <Panel title="Backup" icon={FileJson} subtitle={settings.lastBackupAt ? `Last backup ${formatDateTime(settings.lastBackupAt)}` : 'No backup recorded yet'}>
        <div className="flex flex-col gap-4">
          <p className="text-[13px] text-muted">Downloads every record as a single JSON file you control. Backups are not stored in the code repository or uploaded anywhere by ZONA.</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Records" value={total.toLocaleString()} />
            <Stat label="Transactions" value={(counts.transactions ?? 0).toLocaleString()} />
            <Stat label="Tasks & notes" value={((counts.tasks ?? 0) + (counts.notes ?? 0)).toLocaleString()} />
            <Stat label="Collections used" value={Object.values(counts).filter(Boolean).length} />
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={encrypt} onChange={(e) => setEncrypt(e.target.checked)} className="h-4 w-4 accent-[var(--z-accent)]" />
            <Lock size={14} className="text-muted" /> Encrypt with a passphrase (AES-256-GCM, PBKDF2 310k iterations)
          </label>
          {encrypt ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Passphrase" hint="At least 10 characters. If you lose it, the backup cannot be opened.">
                <Input type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" />
              </Field>
              <Field label="Repeat passphrase">
                <Input type="password" value={pass2} onChange={(e) => setPass2(e.target.value)} autoComplete="new-password" />
              </Field>
            </div>
          ) : null}
          {cloud ? (
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={includeRoblox} onChange={(e) => setIncludeRoblox(e.target.checked)} className="h-4 w-4 accent-[var(--z-accent)]" />
              Include collected Roblox history (hourly + daily rollups)
            </label>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon={Download} loading={busy} onClick={exportBackup}>
              Download backup
            </Button>
            <Button icon={Upload} onClick={() => setRestoreOpen(true)}>
              Restore from backup…
            </Button>
          </div>
        </div>
      </Panel>

      <Panel title="CSV export" icon={Download} subtitle="One collection at a time, for spreadsheets">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Collection" className="min-w-[220px]">
            <Select value={csvCollection} onChange={(e) => setCsvCollection(e.target.value as CollectionName)} options={COLLECTIONS.map((c) => ({ value: c, label: `${c} (${counts[c] ?? 0})` }))} />
          </Field>
          <Button icon={Download} onClick={exportCsv}>
            Export CSV
          </Button>
        </div>
        <p className="mt-2 text-xs text-faint">Money values are in cents (integer minor units). Cells that could be interpreted as spreadsheet formulas are neutralized.</p>
      </Panel>

      <Panel title="This device" icon={Trash2}>
        <div className="flex flex-col gap-3">
          {demo ? (
            <div>
              <Button icon={RotateCcw} onClick={() => void leaveDemo()}>
                Exit demo mode
              </Button>
            </div>
          ) : (
            <>
              <p className="text-[13px] text-muted">Removes ZONA’s cached data and app-shell cache from this browser only. Data already synced to your backend is not affected and will download again after you sign in.</p>
              <div>
                <Button
                  variant="danger"
                  icon={Trash2}
                  onClick={async () => {
                    const pending = store.outbox.size;
                    if (
                      await confirm({
                        title: 'Clear data on this device?',
                        body: pending ? `${pending} change(s) have not synced yet and will be lost.` : boot.phase === 'ready' && boot.mode === 'real' && boot.backend === 'local' ? 'This device has no backend — this permanently deletes your local data. Download a backup first.' : 'Synced data stays on your backend.',
                        confirmLabel: 'Clear device data',
                        danger: true,
                        typeToConfirm: pending || (boot.phase === 'ready' && boot.mode === 'real' && boot.backend === 'local') ? 'DELETE' : undefined,
                      })
                    ) {
                      await clearLocalData();
                      toast('Device data cleared', { tone: 'success' });
                      void enterReal();
                    }
                  }}
                >
                  Clear data on this device
                </Button>
              </div>
            </>
          )}
        </div>
      </Panel>
      <RestoreDialog open={restoreOpen} onClose={() => setRestoreOpen(false)} />
    </div>
  );
}

function RestoreDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [raw, setRaw] = useState<unknown>(null);
  const [backup, setBackup] = useState<BackupFile | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [needsPass, setNeedsPass] = useState(false);
  const [pass, setPass] = useState('');
  const [mode, setMode] = useState<RestoreMode>('merge');
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setRaw(null);
    setBackup(null);
    setErrors([]);
    setNeedsPass(false);
    setPass('');
    setMode('merge');
  };
  const accept = (obj: unknown) => {
    const report = validateBackup(obj);
    if (!report.ok) {
      setErrors(report.errors.slice(0, 8));
      setBackup(null);
    } else {
      setErrors([]);
      setBackup(obj as BackupFile);
    }
  };
  const onFile = async (f: File) => {
    reset();
    if (f.size > MAX_BACKUP_BYTES) return setErrors(['File is larger than 50 MB']);
    let obj: unknown;
    try {
      obj = JSON.parse(await f.text());
    } catch {
      return setErrors(['File is not valid JSON']);
    }
    if (isEncryptedBackup(obj)) {
      setRaw(obj);
      setNeedsPass(true);
    } else accept(obj);
  };
  const decrypt = async () => {
    setBusy(true);
    try {
      accept(await decryptBackup(raw as never, pass));
      setNeedsPass(false);
    } catch {
      setErrors(['Wrong passphrase or the file is damaged']);
    }
    setBusy(false);
  };

  const plan: RestorePlan | null = useMemo(() => {
    if (!backup) return null;
    const existing = new Map(COLLECTIONS.map((c) => [c, new Map(store.allRaw(c).filter((r) => !r.deleted && r.data).map((r) => [r.id, r.data!]))] as const));
    return planRestore(backup, existing, mode);
  }, [backup, mode]);

  const apply = async () => {
    if (!plan) return;
    if (mode === 'replace' && plan.remove.length) {
      const ok = await confirm({ title: 'Replace all data?', body: `${plan.remove.length} record(s) that aren’t in the backup will be deleted everywhere after sync. This cannot be undone without another backup.`, confirmLabel: 'Replace', danger: true, typeToConfirm: 'REPLACE' });
      if (!ok) return;
    }
    store.batch(() => {
      for (const { collection, record } of [...plan.create, ...plan.update]) store.put(collection, record.id, record.data);
      for (const { collection, id } of plan.remove) store.remove(collection, id);
    });
    toast('Restore complete', { tone: 'success', body: `${plan.create.length} created, ${plan.update.length} updated, ${plan.remove.length} removed. Changes sync to your other devices.` });
    reset();
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Restore from backup"
      size="md"
      footer={
        plan ? (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant={mode === 'replace' ? 'danger' : 'primary'} onClick={apply} disabled={!plan.create.length && !plan.update.length && !plan.remove.length}>
              Restore
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4">
        <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
        <Button icon={Upload} onClick={() => fileRef.current?.click()}>
          Choose backup file…
        </Button>
        {needsPass ? (
          <div className="flex items-end gap-2">
            <Field label="Backup passphrase" className="flex-1">
              <Input type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="off" />
            </Field>
            <Button loading={busy} disabled={!pass} onClick={decrypt}>
              Decrypt
            </Button>
          </div>
        ) : null}
        {errors.length ? (
          <Notice tone="neg">
            <ul className="list-disc pl-4">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </Notice>
        ) : null}
        {backup && plan ? (
          <>
            <p className="text-[13px] text-muted">
              Backup from {formatDateTime(Date.parse(backup.exportedAt))} · format v{backup.version}
              {backup.server?.roblox ? ' · includes Roblox history (not restored to the backend)' : ''}
            </p>
            <Segmented value={mode} onChange={setMode} options={[{ value: 'merge', label: 'Merge (keep my other records)' }, { value: 'replace', label: 'Replace everything' }]} />
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="New" value={plan.create.length} />
              <Stat label="Updated" value={plan.update.length} />
              <Stat label="Unchanged" value={plan.unchanged} />
              <Stat label="Removed" value={<span className={plan.remove.length ? 'text-neg' : ''}>{plan.remove.length}</span>} />
            </div>
            {plan.update.length ? <Badge tone="warn">Updated records are overwritten with the backup’s version</Badge> : null}
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
