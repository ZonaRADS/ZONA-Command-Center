-- ZONA initial schema (Cloudflare D1 / SQLite).
-- Design notes are in DATA-MODEL.md. Every user-owned document lives in `records`.

-- ── Synced user data ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS records (
  id          TEXT    PRIMARY KEY,
  collection  TEXT    NOT NULL,
  data        TEXT,                       -- JSON document; NULL for tombstones
  version     INTEGER NOT NULL,           -- optimistic concurrency version (1, 2, 3...)
  updated_at  INTEGER NOT NULL,           -- server time (ms) of the last accepted write
  deleted     INTEGER NOT NULL DEFAULT 0, -- 1 = tombstone, kept so deletions propagate
  seq         INTEGER NOT NULL,           -- global, monotonically increasing change cursor
  device_id   TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_records_seq ON records (seq);
CREATE INDEX IF NOT EXISTS idx_records_collection ON records (collection, deleted);

-- Idempotency log: replays of the same client operation return the original result.
CREATE TABLE IF NOT EXISTS op_log (
  op_id      TEXT    PRIMARY KEY,
  result     TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_op_log_created ON op_log (created_at);

-- ── Owner authentication (passkeys / WebAuthn) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS credentials (
  id           TEXT    PRIMARY KEY,       -- base64url credential id
  public_key   TEXT    NOT NULL,          -- base64url COSE public key
  counter      INTEGER NOT NULL DEFAULT 0,
  transports   TEXT,
  device_name  TEXT,
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash       TEXT    PRIMARY KEY,      -- SHA-256 of the session token; the token itself is never stored
  credential_id TEXT,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  last_seen_at  INTEGER NOT NULL,
  user_agent    TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS auth_challenges (
  id         TEXT    PRIMARY KEY,
  challenge  TEXT    NOT NULL,
  kind       TEXT    NOT NULL,            -- 'register' | 'login'
  expires_at INTEGER NOT NULL
);

-- One-time codes that let a signed-in device authorise passkey enrolment on another device.
CREATE TABLE IF NOT EXISTS link_codes (
  code_hash  TEXT    PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  used       INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key          TEXT    PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL
);

-- ── Roblox public statistics (written by the cron collector) ───────────────────
CREATE TABLE IF NOT EXISTS roblox_games (
  universe_id          INTEGER PRIMARY KEY,
  place_id             INTEGER,
  name                 TEXT,
  creator_name         TEXT,
  icon_url             TEXT,
  description          TEXT,
  created              TEXT,
  updated              TEXT,
  max_players          INTEGER,
  playing              INTEGER,
  visits               INTEGER,
  favorites            INTEGER,
  up_votes             INTEGER,
  down_votes           INTEGER,
  last_polled_at       INTEGER,
  last_ok_at           INTEGER,
  last_error           TEXT,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  next_poll_at         INTEGER NOT NULL DEFAULT 0,
  record_peak          INTEGER NOT NULL DEFAULT 0,
  record_peak_at       INTEGER
);

-- Raw samples (default retention 14 days).
CREATE TABLE IF NOT EXISTS roblox_obs (
  universe_id INTEGER NOT NULL,
  ts          INTEGER NOT NULL,
  playing     INTEGER NOT NULL,
  visits      INTEGER,
  favorites   INTEGER,
  PRIMARY KEY (universe_id, ts)
) WITHOUT ROWID;

-- Hourly aggregates (default retention 120 days).
CREATE TABLE IF NOT EXISTS roblox_hourly (
  universe_id INTEGER NOT NULL,
  hour        INTEGER NOT NULL,           -- epoch ms truncated to the hour (UTC)
  samples     INTEGER NOT NULL,
  playing_sum INTEGER NOT NULL,
  playing_max INTEGER NOT NULL,
  visits_last INTEGER,
  PRIMARY KEY (universe_id, hour)
) WITHOUT ROWID;

-- Daily aggregates (kept indefinitely; ~365 rows per game per year).
CREATE TABLE IF NOT EXISTS roblox_daily (
  universe_id    INTEGER NOT NULL,
  day            TEXT    NOT NULL,        -- YYYY-MM-DD (UTC)
  samples        INTEGER NOT NULL,
  playing_sum    INTEGER NOT NULL,
  playing_max    INTEGER NOT NULL,
  visits_last    INTEGER,
  favorites_last INTEGER,
  PRIMARY KEY (universe_id, day)
) WITHOUT ROWID;

-- ── Integrations + server key/value settings ───────────────────────────────────
CREATE TABLE IF NOT EXISTS integration_status (
  id          TEXT    PRIMARY KEY,
  state       TEXT    NOT NULL,
  last_ok_at  INTEGER,
  last_error  TEXT,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS kv (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
