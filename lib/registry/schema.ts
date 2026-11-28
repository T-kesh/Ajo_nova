export const registrySchema = [
  'CREATE TABLE IF NOT EXISTS circles (id TEXT PRIMARY KEY, payload TEXT NOT NULL, cursor TEXT, last_ledger INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS intents (id TEXT PRIMARY KEY, payload TEXT NOT NULL, expires INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, circle_id TEXT NOT NULL, ledger INTEGER NOT NULL, payload TEXT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS event_circle_ledger ON events(circle_id,ledger)',
  'CREATE TABLE IF NOT EXISTS leases (id TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS job_state (id TEXT PRIMARY KEY, payload TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS rate_limits (id TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL)',
];
