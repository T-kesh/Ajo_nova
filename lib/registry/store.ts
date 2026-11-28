import { DatabaseSync } from 'node:sqlite';

export type CircleRecord = { id: string; name: string; creator: string; members: string[]; terms: { amount: string; deposit: string; penalty: string; round_seconds: number }; wasmHash: string; transactionHash: string; createdAt: number; legacy?: boolean };
export type CreationIntent = CircleRecord & { intentId: string; unsignedHash: string; expiresAt: number; salt: string; nonce: string };
export type IndexedEvent = { id: string; contractId: string; ledger: number; transactionHash: string; kind: string; topics: unknown; data: unknown };

export class RegistryStore {
  readonly db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS circles (id TEXT PRIMARY KEY, payload TEXT NOT NULL, cursor TEXT, last_ledger INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS intents (id TEXT PRIMARY KEY, payload TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, circle_id TEXT NOT NULL, ledger INTEGER NOT NULL, payload TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS event_circle_ledger ON events(circle_id,ledger);
      CREATE TABLE IF NOT EXISTS leases (id TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS job_state (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS rate_limits (id TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);`);
  }
  list(member?: string): CircleRecord[] {
    const rows = this.db.prepare('SELECT payload FROM circles ORDER BY rowid DESC').all() as { payload: string }[];
    return rows.map(row => JSON.parse(row.payload) as CircleRecord).filter(circle => !member || circle.members.includes(member));
  }
  get(id: string): CircleRecord | undefined {
    const row = this.db.prepare('SELECT payload FROM circles WHERE id=?').get(id) as { payload: string } | undefined;
    return row ? JSON.parse(row.payload) : undefined;
  }
  put(circle: CircleRecord) { this.db.prepare('INSERT INTO circles(id,payload) VALUES(?,?) ON CONFLICT(id) DO NOTHING').run(circle.id, JSON.stringify(circle)); }
  intent(value: CreationIntent) {
    this.db.prepare('DELETE FROM intents WHERE expires<?').run(Date.now() / 1000 - 7 * 86400);
    this.db.prepare('INSERT INTO intents(id,payload,expires) VALUES(?,?,?)').run(value.intentId, JSON.stringify(value), value.expiresAt);
  }
  getIntent(id: string): CreationIntent | undefined {
    const row = this.db.prepare('SELECT payload FROM intents WHERE id=?').get(id) as { payload: string } | undefined;
    return row ? JSON.parse(row.payload) : undefined;
  }
  pendingIntents(): CreationIntent[] {
    return (this.db.prepare('SELECT payload FROM intents WHERE expires>?').all(Date.now() / 1000 - 7 * 86400) as { payload: string }[]).map(row => JSON.parse(row.payload)).filter(value => !this.get(value.id));
  }
  state<T>(id: string): T | undefined {
    const row = this.db.prepare('SELECT payload FROM job_state WHERE id=?').get(id) as { payload: string } | undefined;
    return row ? JSON.parse(row.payload) : undefined;
  }
  saveState(id: string, value: unknown) { this.db.prepare('INSERT INTO job_state(id,payload) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(id, JSON.stringify(value)); }
  index(id: string, events: IndexedEvent[], cursor: string | null, ledger: number) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const insert = this.db.prepare('INSERT OR IGNORE INTO events(id,circle_id,ledger,payload) VALUES(?,?,?,?)');
      for (const event of events) insert.run(event.id, id, event.ledger, JSON.stringify(event));
      this.db.prepare('UPDATE circles SET cursor=?,last_ledger=? WHERE id=?').run(cursor, ledger, id);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  checkpoint(id: string) { return this.db.prepare('SELECT cursor,last_ledger FROM circles WHERE id=?').get(id) as { cursor: string | null; last_ledger: number }; }
  events(id: string, before = Number.MAX_SAFE_INTEGER, limit = 50, beforeId = ''): IndexedEvent[] {
    const rows = this.db.prepare('SELECT payload FROM events WHERE circle_id=? AND (ledger<? OR (ledger=? AND id<?)) ORDER BY ledger DESC,id DESC LIMIT ?').all(id, before, before, beforeId, limit) as { payload: string }[];
    return rows.map(row => JSON.parse(row.payload));
  }
  acquire(id: string, owner: string, seconds = 300) {
    const now = Math.floor(Date.now() / 1000);
    return this.db.prepare('INSERT INTO leases(id,owner,expires) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,expires=excluded.expires WHERE leases.expires<?').run(id, owner, now + seconds, now).changes > 0;
  }
  release(id: string, owner: string) { this.db.prepare('DELETE FROM leases WHERE id=? AND owner=?').run(id, owner); }
  rateLimit(id: string, max: number, seconds: number) {
    const now = Math.floor(Date.now() / 1000);
    this.db.prepare('INSERT INTO rate_limits(id,count,expires) VALUES(?,1,?) ON CONFLICT(id) DO UPDATE SET count=CASE WHEN rate_limits.expires<=? THEN 1 ELSE rate_limits.count+1 END,expires=CASE WHEN rate_limits.expires<=? THEN excluded.expires ELSE rate_limits.expires END').run(id, now + seconds, now, now);
    const row = this.db.prepare('SELECT count FROM rate_limits WHERE id=?').get(id) as { count: number };
    return row.count <= max;
  }
  close() { this.db.close(); }
}
