import {
  ID_PATTERN,
  SYNC_LIMITS,
  isCollection,
  type CollectionName,
  type PullResponse,
  type PushOp,
  type PushRequest,
  type PushResponse,
  type PushResult,
  type SyncRecord,
} from '../shared/protocol';
import { type Env, HttpError, json, readJson } from './http';

interface RecordRow {
  id: string;
  collection: string;
  data: string | null;
  version: number;
  updated_at: number;
  deleted: number;
  seq: number;
}

export function rowToRecord(row: RecordRow): SyncRecord {
  return {
    id: row.id,
    collection: row.collection as CollectionName,
    data: row.data ? (JSON.parse(row.data) as Record<string, unknown>) : null,
    version: row.version,
    updatedAt: row.updated_at,
    deleted: row.deleted === 1,
    seq: row.seq,
  };
}

/** Validates an op's shape. Returns a rejection reason or null when valid. */
export function validateOp(op: unknown): string | null {
  if (!op || typeof op !== 'object') return 'invalid_op';
  const o = op as Partial<PushOp>;
  if (typeof o.opId !== 'string' || !ID_PATTERN.test(o.opId)) return 'invalid_op_id';
  if (typeof o.id !== 'string' || !ID_PATTERN.test(o.id)) return 'invalid_id';
  if (!isCollection(o.collection)) return 'invalid_collection';
  if (typeof o.baseVersion !== 'number' || !Number.isInteger(o.baseVersion) || o.baseVersion < 0) return 'invalid_base_version';
  if (o.data !== null) {
    if (typeof o.data !== 'object' || Array.isArray(o.data)) return 'invalid_data';
    if (JSON.stringify(o.data).length > SYNC_LIMITS.maxRecordBytes) return 'record_too_large';
  }
  return null;
}

const UPSERT_SQL = `
INSERT INTO records (id, collection, data, version, updated_at, deleted, seq, device_id)
VALUES (?1, ?2, ?3, 1, ?4, ?5, (SELECT COALESCE(MAX(seq), 0) + 1 FROM records), ?6)
ON CONFLICT(id) DO UPDATE SET
  data = excluded.data,
  version = records.version + 1,
  updated_at = excluded.updated_at,
  deleted = excluded.deleted,
  seq = excluded.seq,
  device_id = excluded.device_id
WHERE records.version = ?7 AND records.collection = excluded.collection
RETURNING version, seq, updated_at`;

/**
 * Applies a batch of client operations with optimistic concurrency control.
 * A write is accepted only when the client's baseVersion matches the stored version,
 * so concurrent edits from two devices are surfaced as conflicts, never silently overwritten.
 */
export async function applyOps(env: Env, deviceId: string, ops: PushOp[]): Promise<PushResult[]> {
  const results = new Map<string, PushResult>();
  const valid: PushOp[] = [];
  for (const op of ops) {
    const reason = validateOp(op);
    if (reason) {
      const o = op as Partial<PushOp>;
      results.set(String(o.opId), { opId: String(o.opId), id: String(o.id), status: 'rejected', reason });
    } else valid.push(op);
  }

  // Idempotency: return stored results for ops we've already processed.
  if (valid.length > 0) {
    const placeholders = valid.map((_, i) => `?${i + 1}`).join(',');
    const prior = await env.DB.prepare(`SELECT op_id, result FROM op_log WHERE op_id IN (${placeholders})`)
      .bind(...valid.map((o) => o.opId))
      .all<{ op_id: string; result: string }>();
    for (const row of prior.results) results.set(row.op_id, JSON.parse(row.result) as PushResult);
  }
  const pending = valid.filter((o) => !results.has(o.opId));
  // Reject duplicate record ids within a single batch (client should coalesce).
  const seen = new Set<string>();
  const unique: PushOp[] = [];
  for (const op of pending) {
    if (seen.has(op.id)) results.set(op.opId, { opId: op.opId, id: op.id, status: 'rejected', reason: 'duplicate_in_batch' });
    else {
      seen.add(op.id);
      unique.push(op);
    }
  }

  if (unique.length > 0) {
    const now = Date.now();
    const stmts = unique.map((op) =>
      env.DB.prepare(UPSERT_SQL).bind(
        op.id,
        op.collection,
        op.data === null ? null : JSON.stringify(op.data),
        now,
        op.data === null ? 1 : 0,
        deviceId.slice(0, 64),
        op.baseVersion,
      ),
    );
    const out = await env.DB.batch<{ version: number; seq: number; updated_at: number }>(stmts);
    const conflicted: PushOp[] = [];
    unique.forEach((op, i) => {
      const row = out[i]?.results[0];
      if (row) {
        results.set(op.opId, { opId: op.opId, id: op.id, status: 'ok', version: row.version, seq: row.seq, updatedAt: row.updated_at });
      } else conflicted.push(op);
    });

    if (conflicted.length > 0) {
      const placeholders = conflicted.map((_, i) => `?${i + 1}`).join(',');
      const current = await env.DB.prepare(
        `SELECT id, collection, data, version, updated_at, deleted, seq FROM records WHERE id IN (${placeholders})`,
      )
        .bind(...conflicted.map((o) => o.id))
        .all<RecordRow>();
      const byId = new Map(current.results.map((r) => [r.id, r]));
      for (const op of conflicted) {
        const row = byId.get(op.id);
        if (!row) results.set(op.opId, { opId: op.opId, id: op.id, status: 'rejected', reason: 'not_found' });
        else if (row.collection !== op.collection) {
          results.set(op.opId, { opId: op.opId, id: op.id, status: 'rejected', reason: 'collection_mismatch' });
        } else if (op.data === null && row.deleted === 1) {
          // Deleting something already deleted is a no-op success.
          results.set(op.opId, { opId: op.opId, id: op.id, status: 'ok', version: row.version, seq: row.seq, updatedAt: row.updated_at });
        } else results.set(op.opId, { opId: op.opId, id: op.id, status: 'conflict', server: rowToRecord(row) });
      }
    }

    // Persist outcomes of accepted/rejected ops for idempotent replays (conflicts are not logged: the client resolves and retries with a new op).
    const toLog = unique
      .map((op) => results.get(op.opId))
      .filter((r): r is PushResult => !!r && r.status !== 'conflict');
    if (toLog.length > 0) {
      await env.DB.batch(
        toLog.map((r) =>
          env.DB.prepare('INSERT OR IGNORE INTO op_log (op_id, result, created_at) VALUES (?1, ?2, ?3)').bind(r.opId, JSON.stringify(r), now),
        ),
      );
    }
  }

  return ops.map((op) => {
    const o = op as Partial<PushOp>;
    return results.get(String(o.opId)) ?? { opId: String(o.opId), id: String(o.id), status: 'rejected', reason: 'unprocessed' };
  });
}

export async function handleSync(env: Env, request: Request, path: string): Promise<Response> {
  if (path === '/api/sync/pull' && request.method === 'GET') {
    const url = new URL(request.url);
    const since = Math.max(0, Number.parseInt(url.searchParams.get('since') ?? '0', 10) || 0);
    const limit = Math.min(SYNC_LIMITS.pullPageSize, Math.max(1, Number.parseInt(url.searchParams.get('limit') ?? '500', 10) || 500));
    const rows = await env.DB.prepare(
      'SELECT id, collection, data, version, updated_at, deleted, seq FROM records WHERE seq > ?1 ORDER BY seq LIMIT ?2',
    )
      .bind(since, limit + 1)
      .all<RecordRow>();
    const hasMore = rows.results.length > limit;
    const page = rows.results.slice(0, limit).map(rowToRecord);
    const cursor = page.length > 0 ? page[page.length - 1]!.seq : since;
    const body: PullResponse = { records: page, cursor, hasMore, serverTime: Date.now() };
    return json(body);
  }

  if (path === '/api/sync/push' && request.method === 'POST') {
    const body = await readJson<PushRequest>(request);
    if (!body || !Array.isArray(body.ops)) throw new HttpError(400, 'invalid_body');
    if (body.ops.length > SYNC_LIMITS.maxOpsPerPush) throw new HttpError(413, 'too_many_ops');
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId : 'unknown';
    const results = await applyOps(env, deviceId, body.ops);
    const response: PushResponse = { results, serverTime: Date.now() };
    return json(response);
  }

  if (path === '/api/sync/stats' && request.method === 'GET') {
    const rows = await env.DB.prepare(
      'SELECT collection, COUNT(*) AS n FROM records WHERE deleted = 0 GROUP BY collection',
    ).all<{ collection: string; n: number }>();
    const max = await env.DB.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM records').first<{ seq: number }>();
    return json({ collections: rows.results, cursor: max?.seq ?? 0 });
  }

  throw new HttpError(404, 'not_found');
}

/** Server-side write used by the collector (e.g. "new player record" alerts). */
export async function serverUpsert(env: Env, id: string, collection: CollectionName, data: Record<string, unknown>): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO records (id, collection, data, version, updated_at, deleted, seq, device_id)
     VALUES (?1, ?2, ?3, 1, ?4, 0, (SELECT COALESCE(MAX(seq), 0) + 1 FROM records), 'server')
     ON CONFLICT(id) DO UPDATE SET data = excluded.data, version = records.version + 1,
       updated_at = excluded.updated_at, deleted = 0, seq = excluded.seq, device_id = 'server'`,
  )
    .bind(id, collection, JSON.stringify(data), Date.now())
    .run();
}
