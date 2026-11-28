import { DatabaseSync } from 'node:sqlite';
import { resolve, join } from 'node:path';
import { createClient } from '@libsql/client/web';
import type { InStatement, InValue } from '@libsql/client';
import { registrySchema } from '../lib/registry/schema';

async function main() {
  const url = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;
  if (!url || !/^(libsql|https):\/\//.test(url) || !authToken) throw new Error('Set server-side TURSO_DATABASE_URL and TURSO_AUTH_TOKEN before migrating.');
  const path = join(resolve(process.env.AJONOVA_DATA_DIR || '.data'), 'ajonova.sqlite');
  const local = new DatabaseSync(path, { readOnly: true });
  const remote = createClient({ url, authToken });
  const tables = {
    circles: ['id', 'payload', 'cursor', 'last_ledger'],
    intents: ['id', 'payload', 'expires'],
    events: ['id', 'circle_id', 'ledger', 'payload'],
    job_state: ['id', 'payload'],
  };
  try {
    await remote.batch(registrySchema, 'write');
    local.exec('BEGIN');
    for (const [table, columns] of Object.entries(tables)) {
      // Table/column identifiers come only from the fixed allowlist above.
      const rows = local.prepare(`SELECT ${columns.join(',')} FROM ${table}`).all();
      const statements: InStatement[] = rows.map(row => ({
        sql: `INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')}) ON CONFLICT(id) DO NOTHING`,
        args: columns.map(column => row[column] as InValue),
      }));
      for (let offset = 0; offset < statements.length; offset += 100) await remote.batch(statements.slice(offset, offset + 100), 'write');
      console.log(`Copied ${rows.length} ${table} records; existing remote IDs were preserved.`);
    }
    console.log('Migration complete. Configure the same remote database on Vercel and the keeper.');
  } finally { local.close(); remote.close(); }
}
void main().catch(error => { console.error(error instanceof Error ? error.message : 'Migration failed'); process.exitCode = 1; });
