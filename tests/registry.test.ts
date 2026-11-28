import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';
import { createRegistry, seedCircles } from '../lib/registry';
import { RemoteRegistry } from '../lib/registry/remote';
import { ApiError } from '../lib/stellar/transaction';

test('Vercel without a database serves known circles without filesystem writes', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ajonova-vercel-'));
  const forbidden = join(directory, 'must-not-be-created');
  const store = createRegistry({ NODE_ENV: 'test', VERCEL: '1', AJONOVA_DATA_DIR: forbidden });
  try {
    assert.equal(store.mode, 'readonly'); assert.equal(store.writable, false);
    assert.equal((await store.list()).length, 2); assert.equal((await store.get(seedCircles[0].id))?.id, seedCircles[0].id);
    assert.equal(existsSync(forbidden), false);
    assert.throws(() => store.put(seedCircles[0]), error => error instanceof ApiError && error.code === 'STORAGE_NOT_CONFIGURED');
    assert.deepEqual(await store.events(seedCircles[0].id), []);
    assert.equal(await store.rateLimit('read', 1, 60), true); assert.equal(await store.rateLimit('read', 1, 60), false);
  } finally { store.close(); rmSync(directory, { recursive: true }); }
});

test('hosted database configuration rejects local-file URLs and missing credentials', () => {
  assert.throws(() => createRegistry({ NODE_ENV: 'test', TURSO_DATABASE_URL: 'file:/tmp/temporary.db', TURSO_AUTH_TOKEN: 'test' }), /hosted libSQL/);
  assert.throws(() => createRegistry({ NODE_ENV: 'test', TURSO_DATABASE_URL: 'libsql://example.turso.io' }), /TURSO_AUTH_TOKEN/);
});

test('remote registry shares immutable records and creation intents across clients', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ajonova-remote-'));
  const url = pathToFileURL(join(directory, 'shared.sqlite')).toString();
  const first = new RemoteRegistry(createClient({ url }), seedCircles);
  const second = new RemoteRegistry(createClient({ url }), seedCircles);
  try {
    await first.put({ ...seedCircles[0], name: 'Cannot overwrite immutable metadata' });
    assert.equal((await second.get(seedCircles[0].id))?.name, seedCircles[0].name);
    const intent = { ...seedCircles[0], id: 'new-circle', intentId: 'test-intent', unsignedHash: 'a'.repeat(64), expiresAt: Math.floor(Date.now() / 1000) + 120, salt: 'b'.repeat(64), nonce: 'c'.repeat(64) };
    await first.intent(intent); assert.equal((await second.getIntent('test-intent'))?.unsignedHash, intent.unsignedHash);
    assert.equal((await second.pendingIntents()).length, 1);
    await second.put(intent); assert.equal((await first.pendingIntents()).length, 0);
    assert.equal((await first.list(intent.members[0])).length, 3);
  } finally { first.close(); second.close(); await rm(directory, { recursive: true, maxRetries: 10, retryDelay: 50 }); }
});

test('remote event indexing is deduplicated and paginates events in the same ledger', async () => {
  const store = new RemoteRegistry(createClient({ url: 'file::memory:' }), seedCircles);
  const id = seedCircles[0].id;
  const event = (value: string) => ({ id: value, contractId: id, ledger: 5, transactionHash: 'a'.repeat(64), kind: 'paid', topics: [], data: {} });
  try {
    await store.index(id, [event('a'), event('b'), event('c')], 'cursor1', 5);
    await store.index(id, [event('b')], 'cursor2', 5);
    assert.equal((await store.events(id)).length, 3);
    assert.deepEqual((await store.events(id, 5, 2, 'b')).map(item => item.id), ['a']);
    assert.deepEqual(await store.checkpoint(id), { cursor: 'cursor2', last_ledger: 5 });
    await store.saveState('worker', { writes: 1 }); assert.deepEqual(await store.state('worker'), { writes: 1 });
  } finally { store.close(); }
});

test('remote leases and rate limits remain correct under concurrent requests', async () => {
  const store = new RemoteRegistry(createClient({ url: 'file::memory:' }), seedCircles);
  try {
    const leases = await Promise.all([store.acquire('worker', 'alice'), store.acquire('worker', 'bob')]);
    assert.equal(leases.filter(Boolean).length, 1);
    const owner = leases[0] ? 'alice' : 'bob'; const other = leases[0] ? 'bob' : 'alice';
    assert.equal(await store.renew('worker', other), false); assert.equal(await store.renew('worker', owner), true);
    await store.release('worker', other); assert.equal(await store.acquire('worker', other), false);
    await store.release('worker', owner); assert.equal(await store.acquire('worker', other), true);
    const allowed = await Promise.all(Array.from({ length: 10 }, () => store.rateLimit('same-client', 3, 60)));
    assert.equal(allowed.filter(Boolean).length, 3);
  } finally { store.close(); }
});
