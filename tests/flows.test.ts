import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Account, Keypair, rpc } from '@stellar/stellar-sdk';
import { RegistryStore, type CircleRecord, type IndexedEvent } from '../lib/registry/store';
import { buildCreation, contractIdFor, creationMemo, parseCreateInput, tokenUnits } from '../lib/stellar/creation';
import { validatePreparedCreation, type CircleState, type Submission } from '../lib/wallet/client';
import { decodeHistory, unresolved } from '../lib/wallet/history';
import { checkAction, checkBalance } from '../lib/stellar/preflight';
import { nextAction } from '../lib/registry/maintenance';
import { stellarConfig as config } from '../lib/stellar/config';
import { reconcile } from '../lib/stellar/reconcile';
import { server } from '../lib/stellar/chain';
import { readJson } from '../lib/api';

const members = config.members;
const form = { source: members[0], name: 'Test savers', members, amount: '1.0000001', deposit: '0.5', penalty: '0.25', roundSeconds: 86400 };
const record: CircleRecord = { id: config.contractId, name: form.name, creator: form.source, members,
  terms: parseCreateInput(form).terms, wasmHash: config.wasmHash, transactionHash: 'a'.repeat(64), createdAt: Date.now() };
const circle: CircleState = { amount: '10000000', deposit: '5000000', penalty: '2500000', deadline: '1000', members, joined: members, paid: [], missed: [], claims: {}, round: 0, status: 'Active' };

test('creation uses exact token units and enforces contract-compatible terms', () => {
  assert.equal(tokenUnits('9007199254740993.1234567'), '90071992547409931234567');
  for (const bad of ['0', '-1', '1e3', '1.00000001', 1]) assert.throws(() => tokenUnits(bad));
  assert.equal(parseCreateInput(form).terms.amount, '10000001');
  for (const change of [{ members: [members[0], members[0]] }, { members: [members[1], members[2]] }, { penalty: '0.6' }, { roundSeconds: 32 * 86400 }]) assert.throws(() => parseCreateInput({ ...form, ...change }));
  assert.throws(() => parseCreateInput({ ...form, members: [form.source, ...Array.from({ length: 9 }, () => Keypair.random().publicKey())], amount: '999999999999999999999999999999', deposit: '999999999999999999999999999999' }), /limit/);
});

test('wallet binds deployment code, payout order, metadata and terms before signing', () => {
  const input = parseCreateInput(form); const nonce = '1'.repeat(64); const salt = creationMemo(input, nonce);
  const tx = buildCreation(new Account(form.source, '10'), input, config.wasmHash, salt, '100');
  const prepared = { unsignedXdr: tx.toXDR(), source: form.source, contractId: contractIdFor(form.source, salt), networkPassphrase: config.networkPassphrase, expiresAt: Number(tx.timeBounds!.maxTime), intentId: 'test', salt: Buffer.from(salt).toString('hex'), nonce };
  validatePreparedCreation(prepared, form);
  for (const change of [{ name: 'Changed title' }, { amount: '2' }, { members: [...members].reverse() }, { deposit: '1' }, { roundSeconds: 300 }]) assert.throws(() => validatePreparedCreation(prepared, { ...form, ...change }), /match/);
  const altered = buildCreation(new Account(form.source, '10'), input, 'f'.repeat(64), salt, '100');
  assert.throws(() => validatePreparedCreation({ ...prepared, unsignedXdr: altered.toXDR(), expiresAt: Number(altered.timeBounds!.maxTime) }, form), /match/);
});

test('registry survives reopening, deduplicates events and paginates same-ledger events', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ajonova-')); const path = join(directory, 'test.sqlite');
  let db = new RegistryStore(path);
  try {
    db.put(record); db.put({ ...record, name: 'Cannot overwrite' });
    const event = (id: string): IndexedEvent => ({ id, contractId: record.id, ledger: 5, transactionHash: record.transactionHash, kind: 'paid', topics: [], data: {} });
    db.index(record.id, [event('a'), event('b'), event('c')], 'cursor1', 5);
    db.index(record.id, [event('b')], 'cursor2', 5);
    assert.equal(db.events(record.id).length, 3);
    const page = db.events(record.id, Number.MAX_SAFE_INTEGER, 2);
    assert.deepEqual(page.map(value => value.id), ['c', 'b']);
    assert.deepEqual(db.events(record.id, 5, 2, 'b').map(value => value.id), ['a']);
    db.close(); db = new RegistryStore(path);
    assert.equal(db.get(record.id)?.name, record.name); assert.equal(db.checkpoint(record.id).cursor, 'cursor2');
    assert.equal(db.list(members[1]).length, 1); assert.equal(db.list(Keypair.random().publicKey()).length, 0);
  } finally { db.close(); rmSync(directory, { recursive: true }); }
});

test('leases prevent concurrent workers and only the owner can release a lease', () => {
  const db = new RegistryStore(':memory:');
  try {
    assert.equal(db.acquire('job', 'alice'), true); assert.equal(db.acquire('job', 'bob'), false);
    db.release('job', 'bob'); assert.equal(db.acquire('job', 'bob'), false);
    db.release('job', 'alice'); assert.equal(db.acquire('job', 'bob'), true);
    assert.equal(db.rateLimit('creator', 1, 60), true); assert.equal(db.rateLimit('creator', 1, 60), false);
  } finally { db.close(); }
});

test('public transaction recovery survives reloads and rejects malformed history', () => {
  const tx: Submission = { hash: 'a'.repeat(64), method: 'contribute', source: members[0], contractId: record.id, sequence: '42', submittedAt: 1000, expiresAt: 100, status: 'PENDING' };
  assert.deepEqual(decodeHistory(JSON.stringify([tx])), [tx]);
  assert.deepEqual(decodeHistory(JSON.stringify([{ ...tx, source: 'secret' }, { ...tx, hash: 'bad' }])), []);
  assert.deepEqual(decodeHistory('{'), []); assert.equal(unresolved(tx), true);
  assert.equal(unresolved({ ...tx, status: 'EXPIRED' }), false);
  assert.equal(unresolved({ ...tx, status: 'SUCCESS', registrationPending: true }), true);
});

test('preflight distinguishes stale rounds, duplicate payments, expiry and trustline errors', () => {
  assert.throws(() => checkAction(circle, { source: members[0], method: 'contribute', round: 1 }, 999), /advanced/);
  assert.throws(() => checkAction({ ...circle, paid: [members[0]] }, { source: members[0], method: 'contribute', round: 0 }, 999), /already recorded/);
  assert.throws(() => checkAction(circle, { source: members[0], method: 'contribute', round: 0 }, 1000), /deadline has passed/);
  assert.throws(() => checkAction(circle, { source: members[0], method: 'claim' }, 999), /no refund/);
  assert.throws(() => checkBalance([], 1n), /trustline/);
  const balance = { asset_code: config.token.code, asset_issuer: config.token.issuer, balance: '1.0000000', selling_liabilities: '0.5000000' };
  checkBalance([balance], 5000000n); assert.throws(() => checkBalance([balance], 5000001n), /insufficient/);
  assert.throws(() => checkBalance([{ ...balance, is_authorized: false }], 1n), /not authorized/);
});

test('keeper retries blocked payouts and settles expiry, while excluding legacy contracts', () => {
  assert.deepEqual(nextAction(record, { ...circle, status: 'PayoutPending' }, 999), { method: 'retry_payout', round: 0 });
  assert.deepEqual(nextAction(record, { ...circle, status: 'PayoutPending' }, 1000), { method: 'cancel_expired' });
  assert.equal(nextAction({ ...record, legacy: true }, circle, 1000), null);
  assert.equal(nextAction({ ...record, wasmHash: 'bad' }, circle, 1000), null);
  assert.equal(nextAction(record, { ...circle, status: 'Completed' }, 1000), null);
});

test('reconciliation never interprets a missing receipt as success or failure', async context => {
  const request = { hash: 'a'.repeat(64), source: members[0], sequence: '42', expiresAt: 1000 };
  context.mock.method(server, 'getTransaction', async () => ({ status: 'NOT_FOUND' }));
  context.mock.method(server, 'getLatestLedger', async () => ({ sequence: 10 }));
  context.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => String(url).includes('/transactions/') ? new Response(null, { status: 404 }) : Response.json({ closed_at: new Date(999000).toISOString() }));
  assert.deepEqual(await reconcile(request), { status: 'PENDING' });
  await assert.rejects(reconcile({ ...request, source: 'bad' }), /Invalid transaction/);
});

test('reconciliation expires only envelopes proven unusable by ledger time and sequence', async context => {
  const request = { hash: 'a'.repeat(64), source: members[0], sequence: '42', expiresAt: 1000 };
  context.mock.method(server, 'getTransaction', async () => ({ status: 'NOT_FOUND' }));
  context.mock.method(server, 'getLatestLedger', async () => ({ sequence: 10 }));
  let sequence = 41n;
  context.mock.method(server, 'getLedgerEntries', async () => ({ entries: [{ val: { type: 'account', value: { seqNum: sequence } } }] }));
  context.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => {
    if (String(url).includes('/accounts/')) return Response.json({ _embedded: { records: [{ source_account: members[0], source_account_sequence: '42', hash: 'b'.repeat(64), successful: true }] } });
    return String(url).includes('/transactions/') ? new Response(null, { status: 404 }) : Response.json({ closed_at: new Date(1001000).toISOString() });
  });
  assert.deepEqual(await reconcile(request), { status: 'EXPIRED' });
  sequence = 42n;
  assert.deepEqual(await reconcile(request), { status: 'EXPIRED' });
});

test('streamed oversized bodies are rejected even without Content-Length', async () => {
  const request = new Request('http://localhost/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: 'x'.repeat(5000) }) });
  await assert.rejects(readJson(request), /4 KB/);
});
