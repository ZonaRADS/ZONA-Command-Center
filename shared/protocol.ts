/**
 * Sync protocol shared by the browser client and the Cloudflare Worker.
 *
 * Every piece of user data is a "record": an opaque JSON document that belongs to a
 * collection. The server never interprets record contents (except `robloxGames`, which the
 * collector reads), which keeps the backend tiny and lets new departments ship without
 * backend changes or migrations.
 */

export const COLLECTIONS = [
  'settings',
  'dashboards',
  // Finance
  'accounts',
  'transactions',
  'categories',
  'budgets',
  'recurring',
  // Wealth
  'assets',
  'netWorthSnapshots',
  // Business
  'businesses',
  'sales',
  'bizExpenses',
  'products',
  'customers',
  'invoices',
  // Roblox
  'robloxGames',
  'robloxFinance',
  'robloxMetrics',
  'campaigns',
  // Development + productivity
  'projects',
  'milestones',
  'tasks',
  'releases',
  'devLog',
  'events',
  'notes',
  'goals',
  'habits',
  'habitLogs',
  'timeEntries',
  // AI operations
  'aiTools',
  'prompts',
  'aiSessions',
  // Investments
  'holdings',
  'investmentTx',
  'watchlist',
  // Employment + education
  'employers',
  'shifts',
  'paychecks',
  'applications',
  'courses',
  'studySessions',
  'skills',
  'certifications',
  // Life
  'documents',
  'wellness',
  'contacts',
  'lists',
  'maintenance',
  // Custom tracking engine
  'trackers',
  'trackerEntries',
  // System
  'alerts',
  'notificationState',
] as const;

export type CollectionName = (typeof COLLECTIONS)[number];

export const COLLECTION_SET: ReadonlySet<string> = new Set(COLLECTIONS);

export function isCollection(value: unknown): value is CollectionName {
  return typeof value === 'string' && COLLECTION_SET.has(value);
}

export const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export const SYNC_LIMITS = {
  /** Ops per push request. A D1 batch counts as one query, so 50 keeps us far below the free plan's 50 queries/invocation. */
  maxOpsPerPush: 50,
  /** Serialized JSON size of a single record's data. */
  maxRecordBytes: 64 * 1024,
  /** Maximum request body accepted by any endpoint. */
  maxBodyBytes: 1024 * 1024,
  pullPageSize: 500,
} as const;

export interface SyncRecord {
  id: string;
  collection: CollectionName;
  data: Record<string, unknown> | null;
  version: number;
  updatedAt: number;
  deleted: boolean;
  seq: number;
}

export interface PushOp {
  /** Client-generated unique id. Replaying the same opId returns the original result (idempotent writes). */
  opId: string;
  id: string;
  collection: CollectionName;
  /** Version the client last saw. 0 = the client believes the record is new. */
  baseVersion: number;
  /** null = delete (tombstone). */
  data: Record<string, unknown> | null;
}

export type PushResult =
  | { opId: string; id: string; status: 'ok'; version: number; seq: number; updatedAt: number }
  | { opId: string; id: string; status: 'conflict'; server: SyncRecord }
  | { opId: string; id: string; status: 'rejected'; reason: string };

export interface PushRequest {
  deviceId: string;
  ops: PushOp[];
}

export interface PushResponse {
  results: PushResult[];
  serverTime: number;
}

export interface PullResponse {
  records: SyncRecord[];
  cursor: number;
  hasMore: boolean;
  serverTime: number;
}

export interface SessionInfo {
  authenticated: boolean;
  setupRequired: boolean;
  passkeys?: number;
  devAuth?: boolean;
}

export type IntegrationState =
  | 'connected'
  | 'not_configured'
  | 'working'
  | 'stale'
  | 'rate_limited'
  | 'auth_failed'
  | 'unavailable';

export interface IntegrationStatus {
  id: string;
  name: string;
  state: IntegrationState;
  lastOkAt: number | null;
  lastError: string | null;
  detail?: string;
}

/** Public Roblox stats as served by /api/roblox/summary. */
export interface RobloxGameStats {
  universeId: number;
  placeId: number | null;
  name: string;
  creatorName: string | null;
  iconUrl: string | null;
  description: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  maxPlayers: number | null;
  playing: number | null;
  visits: number | null;
  favorites: number | null;
  upVotes: number | null;
  downVotes: number | null;
  lastPolledAt: number | null;
  lastOkAt: number | null;
  lastError: string | null;
  recordPeak: number;
  recordPeakAt: number | null;
  peakToday: number | null;
  peakWeek: number | null;
  peakMonth: number | null;
  avgToday: number | null;
  avgWeek: number | null;
  visitsDelta24h: number | null;
}

export interface RobloxSeriesPoint {
  t: number;
  playing: number;
  max?: number;
  visits?: number;
}
