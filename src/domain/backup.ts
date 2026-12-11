/**
 * Versioned, portable backup format + optional passphrase encryption (AES-256-GCM, PBKDF2-SHA-256).
 * The format is plain JSON so data can always be migrated away from ZONA.
 */
import { COLLECTIONS, type CollectionName, ID_PATTERN, isCollection } from '@shared/protocol';

export const BACKUP_FORMAT = 'zona-backup';
export const BACKUP_VERSION = 1;
const PBKDF2_ITERATIONS = 310_000;

export interface BackupRecord {
  id: string;
  data: Record<string, unknown>;
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  app: { name: 'ZONA'; schema: number };
  collections: Partial<Record<CollectionName, BackupRecord[]>>;
  server?: { roblox?: { daily: unknown[]; hourly: unknown[] } };
}

export interface EncryptedBackup {
  format: 'zona-backup-encrypted';
  version: 1;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
  ciphertext: string;
}

export function makeBackup(collections: Partial<Record<CollectionName, BackupRecord[]>>, schema: number): BackupFile {
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), app: { name: 'ZONA', schema }, collections };
}

export interface ValidationReport {
  ok: boolean;
  errors: string[];
  counts: Partial<Record<CollectionName, number>>;
  total: number;
}

/** Validates an untrusted backup object before anything is restored. */
export function validateBackup(input: unknown): ValidationReport {
  const errors: string[] = [];
  const counts: Partial<Record<CollectionName, number>> = {};
  let total = 0;
  if (!input || typeof input !== 'object') return { ok: false, errors: ['Not a JSON object'], counts, total };
  const b = input as Partial<BackupFile>;
  if (b.format !== BACKUP_FORMAT) errors.push('Not a ZONA backup file');
  if (typeof b.version !== 'number' || b.version > BACKUP_VERSION) errors.push(`Unsupported backup version ${String(b.version)}`);
  if (!b.collections || typeof b.collections !== 'object') errors.push('Missing collections');
  else {
    for (const [name, records] of Object.entries(b.collections)) {
      if (!isCollection(name)) {
        errors.push(`Unknown collection "${name.slice(0, 40)}"`);
        continue;
      }
      if (!Array.isArray(records)) {
        errors.push(`Collection ${name} is not a list`);
        continue;
      }
      let n = 0;
      for (const r of records as unknown[]) {
        const rec = r as Partial<BackupRecord>;
        if (!rec || typeof rec.id !== 'string' || !ID_PATTERN.test(rec.id) || !rec.data || typeof rec.data !== 'object' || Array.isArray(rec.data)) {
          errors.push(`Invalid record in ${name}`);
          break;
        }
        if (JSON.stringify(rec.data).length > 64 * 1024) {
          errors.push(`Record ${rec.id} in ${name} is too large`);
          break;
        }
        n++;
      }
      counts[name] = n;
      total += n;
    }
  }
  return { ok: errors.length === 0, errors, counts, total };
}

export type RestoreMode = 'merge' | 'replace';

export interface RestorePlan {
  create: { collection: CollectionName; record: BackupRecord }[];
  update: { collection: CollectionName; record: BackupRecord }[];
  unchanged: number;
  remove: { collection: CollectionName; id: string }[];
}

/** Computes a restore preview. "merge" keeps local records not in the backup; "replace" removes them. */
export function planRestore(
  backup: BackupFile,
  existing: Map<CollectionName, Map<string, Record<string, unknown>>>,
  mode: RestoreMode,
): RestorePlan {
  const plan: RestorePlan = { create: [], update: [], unchanged: 0, remove: [] };
  for (const name of COLLECTIONS) {
    const records = backup.collections[name] ?? [];
    const local = existing.get(name) ?? new Map();
    const ids = new Set<string>();
    for (const record of records) {
      ids.add(record.id);
      const cur = local.get(record.id);
      if (!cur) plan.create.push({ collection: name, record });
      else if (stableStringify(cur) !== stableStringify(record.data)) plan.update.push({ collection: name, record });
      else plan.unchanged++;
    }
    if (mode === 'replace') for (const id of local.keys()) if (!ids.has(id)) plan.remove.push({ collection: name, id });
  }
  return plan;
}

export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(',')}}`;
}

// ── Encryption ──────────────────────────────────────────────────────────────

function b64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function unb64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptBackup(backup: BackupFile, passphrase: string): Promise<EncryptedBackup> {
  if (passphrase.length < 10) throw new Error('Use a passphrase of at least 10 characters');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, PBKDF2_ITERATIONS);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(backup)));
  return {
    format: 'zona-backup-encrypted',
    version: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: PBKDF2_ITERATIONS, salt: b64(salt) },
    cipher: { name: 'AES-GCM', iv: b64(iv) },
    ciphertext: b64(new Uint8Array(ct)),
  };
}

export function isEncryptedBackup(v: unknown): v is EncryptedBackup {
  return !!v && typeof v === 'object' && (v as { format?: unknown }).format === 'zona-backup-encrypted';
}

export async function decryptBackup(enc: EncryptedBackup, passphrase: string): Promise<unknown> {
  const iterations = Math.min(Math.max(enc.kdf.iterations, 100_000), 5_000_000);
  const key = await deriveKey(passphrase, unb64(enc.kdf.salt), iterations);
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(enc.cipher.iv) }, key, unb64(enc.ciphertext));
    return JSON.parse(new TextDecoder().decode(pt));
  } catch {
    throw new Error('Wrong passphrase or corrupted file');
  }
}
