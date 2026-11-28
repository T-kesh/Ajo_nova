import type { Client, InStatement, InValue } from '@libsql/client';
import { registrySchema } from './schema';
import type { CircleRecord, CreationIntent, IndexedEvent } from './store';

export class RemoteRegistry {
  readonly mode = 'turso' as const;
  readonly writable = true;
  private ready?: Promise<unknown>;
  constructor(private client: Client, private seeds: CircleRecord[] = []) {}
  private init() {
    // A failed initialization can be retried without poisoning this warm function.
    if (!this.ready) this.ready = this.client.batch([
      ...registrySchema,
      ...this.seeds.map(circle => ({ sql: 'INSERT INTO circles(id,payload) VALUES(?,?) ON CONFLICT(id) DO NOTHING', args: [circle.id, JSON.stringify(circle)] })),
    ], 'write').catch(error => { this.ready = undefined; throw error; });
    return this.ready;
  }
  private async query(sql: string, args: InValue[] = []) { await this.init(); return this.client.execute({ sql, args }); }
  async list(member?: string): Promise<CircleRecord[]> {
    const result = await this.query('SELECT payload FROM circles ORDER BY rowid DESC');
    return result.rows.map(row => JSON.parse(String(row.payload)) as CircleRecord).filter(circle => !member || circle.members.includes(member));
  }
  async get(id: string): Promise<CircleRecord | undefined> { const row = (await this.query('SELECT payload FROM circles WHERE id=?', [id])).rows[0]; return row ? JSON.parse(String(row.payload)) : undefined; }
  async put(circle: CircleRecord) { await this.query('INSERT INTO circles(id,payload) VALUES(?,?) ON CONFLICT(id) DO NOTHING', [circle.id, JSON.stringify(circle)]); }
  async intent(value: CreationIntent) {
    await this.init();
    await this.client.batch([
      { sql: 'DELETE FROM intents WHERE expires<?', args: [Math.floor(Date.now() / 1000) - 7 * 86400] },
      { sql: 'INSERT INTO intents(id,payload,expires) VALUES(?,?,?)', args: [value.intentId, JSON.stringify(value), value.expiresAt] },
    ], 'write');
  }
  async getIntent(id: string): Promise<CreationIntent | undefined> { const row = (await this.query('SELECT payload FROM intents WHERE id=?', [id])).rows[0]; return row ? JSON.parse(String(row.payload)) : undefined; }
  async pendingIntents(): Promise<CreationIntent[]> {
    const [intents, circles] = await Promise.all([this.query('SELECT payload FROM intents WHERE expires>?', [Math.floor(Date.now() / 1000) - 7 * 86400]), this.list()]);
    const registered = new Set(circles.map(circle => circle.id));
    return intents.rows.map(row => JSON.parse(String(row.payload)) as CreationIntent).filter(intent => !registered.has(intent.id));
  }
  async state<T>(id: string): Promise<T | undefined> { const row = (await this.query('SELECT payload FROM job_state WHERE id=?', [id])).rows[0]; return row ? JSON.parse(String(row.payload)) : undefined; }
  async saveState(id: string, value: unknown) { await this.query('INSERT INTO job_state(id,payload) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload', [id, JSON.stringify(value)]); }
  async index(id: string, events: IndexedEvent[], cursor: string | null, ledger: number) {
    await this.init();
    const statements: InStatement[] = events.map(event => ({ sql: 'INSERT OR IGNORE INTO events(id,circle_id,ledger,payload) VALUES(?,?,?,?)', args: [event.id, id, event.ledger, JSON.stringify(event)] }));
    statements.push({ sql: 'UPDATE circles SET cursor=?,last_ledger=? WHERE id=?', args: [cursor, ledger, id] });
    await this.client.batch(statements, 'write');
  }
  async checkpoint(id: string) { const row = (await this.query('SELECT cursor,last_ledger FROM circles WHERE id=?', [id])).rows[0]; return { cursor: row?.cursor == null ? null : String(row.cursor), last_ledger: Number(row?.last_ledger || 0) }; }
  async events(id: string, before = Number.MAX_SAFE_INTEGER, limit = 50, beforeId = ''): Promise<IndexedEvent[]> {
    return (await this.query('SELECT payload FROM events WHERE circle_id=? AND (ledger<? OR (ledger=? AND id<?)) ORDER BY ledger DESC,id DESC LIMIT ?', [id, before, before, beforeId, limit])).rows.map(row => JSON.parse(String(row.payload)));
  }
  async acquire(id: string, owner: string, seconds = 300) {
    const now = Math.floor(Date.now() / 1000);
    return (await this.query('INSERT INTO leases(id,owner,expires) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,expires=excluded.expires WHERE leases.expires<?', [id, owner, now + seconds, now])).rowsAffected > 0;
  }
  async renew(id: string, owner: string, seconds = 300) { return (await this.query('UPDATE leases SET expires=? WHERE id=? AND owner=?', [Math.floor(Date.now() / 1000) + seconds, id, owner])).rowsAffected > 0; }
  async release(id: string, owner: string) { await this.query('DELETE FROM leases WHERE id=? AND owner=?', [id, owner]); }
  async rateLimit(id: string, max: number, seconds: number) {
    const now = Math.floor(Date.now() / 1000);
    const result = await this.query('INSERT INTO rate_limits(id,count,expires) VALUES(?,1,?) ON CONFLICT(id) DO UPDATE SET count=CASE WHEN rate_limits.expires<=? THEN 1 ELSE rate_limits.count+1 END,expires=CASE WHEN rate_limits.expires<=? THEN excluded.expires ELSE rate_limits.expires END RETURNING count', [id, now + seconds, now, now]);
    return Number(result.rows[0].count) <= max;
  }
  close() { this.client.close(); }
}
