import assert from 'node:assert/strict';
import test from 'node:test';
import { Account, Address, scValToNative, type Transaction } from '@stellar/stellar-sdk';
import { api, readJson } from '../lib/api';
import { stellarConfig } from '../lib/stellar/config';
import { lookupAccount } from '../lib/stellar/account';
import { ApiError, buildInvocation, jsonSafe, normaliseCircleState, parsePrepareInput } from '../lib/stellar/transaction';

const source = stellarConfig.members[0];

test('does not misreport network failures as unfunded accounts', async () => {
  const failure = new Error('RPC unavailable');
  await assert.rejects(lookupAccount({ getLedgerEntries: async () => { throw failure; } }, source), error => error === failure);
});

test('reports genuinely missing account entries as unfunded', async () => {
  await assert.rejects(lookupAccount({ getLedgerEntries: async () => ({ entries: [], latestLedger: 1 }) }, source),
    error => error instanceof ApiError && error.code === 'ACCOUNT_NOT_FUNDED');
});

function invocationOf(tx: Transaction) {
  const operation = tx.operations[0];
  assert.equal(operation.type, 'invokeHostFunction');
  if (operation.type !== 'invokeHostFunction') throw new Error('Expected contract invocation');
  assert.equal(operation.func.type, 'hostFunctionTypeInvokeContract');
  if (operation.func.type !== 'hostFunctionTypeInvokeContract') throw new Error('Expected invoke function');
  return operation.func.invokeContract;
}

test('rejects untrusted contract, member, fee and secret-key fields', () => {
  for (const key of ['contractId', 'member', 'fee', 'secretKey', 'rpcUrl']) {
    assert.throws(() => parsePrepareInput({ source, method: 'join', [key]: 'untrusted' }), ApiError);
  }
  for (const method of ['__constructor', 'transfer', 'get_circle', 'anything']) {
    assert.throws(() => parsePrepareInput({ source, method }), /Unsupported/);
  }
});

test('validates zero-based rounds without coercing strings or fractions', () => {
  for (const round of [-1, 3, 0.5, '0', null, undefined]) assert.throws(() => parsePrepareInput({ source, method: 'contribute', round }), ApiError);
  assert.deepEqual(parsePrepareInput({ source, method: 'contribute', round: 0 }), { source, method: 'contribute', round: 0 });
  assert.throws(() => parsePrepareInput({ source, method: 'claim', round: 0 }), ApiError);
});

test('accepts only public Stellar accounts and restricts member actions', () => {
  assert.throws(() => parsePrepareInput({ source: stellarConfig.contractId, method: 'join' }), /public G-address/);
  assert.throws(() => parsePrepareInput({ source: 'secret', method: 'join' }), /public G-address/);
  const outsider = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
  assert.throws(() => parsePrepareInput({ source: outsider, method: 'join' }), /not a member/);
  assert.equal(parsePrepareInput({ source: outsider, method: 'flag_missed' }).method, 'flag_missed');
});

test('builds an unsigned transaction bound to testnet, the pinned contract, signer and round', () => {
  const input = parsePrepareInput({ source, method: 'contribute', round: 2 });
  const tx = buildInvocation(new Account(source, '10'), input, '200');
  assert.equal(tx.source, source);
  assert.equal(tx.sequence, '11');
  assert.equal(tx.networkPassphrase, stellarConfig.networkPassphrase);
  assert.equal(tx.fee, '200');
  assert.equal(tx.signatures.length, 0);
  assert.equal(tx.operations.length, 1);
  const invocation = invocationOf(tx);
  assert.equal(Address.fromScAddress(invocation.contractAddress).toString(), stellarConfig.contractId);
  assert.equal(invocation.functionName.toString(), 'contribute');
  assert.equal(scValToNative(invocation.args[0]), source);
  assert.equal(scValToNative(invocation.args[1]), 2);
  assert.ok(Number(tx.timeBounds!.maxTime) > Date.now() / 1000);
  assert.ok(Number(tx.timeBounds!.maxTime) <= Date.now() / 1000 + 121);
});

test('binds payout retries to a round for any funded source', () => {
  const outsider = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
  const input = parsePrepareInput({ source: outsider, method: 'retry_payout', round: 1 });
  const invocation = invocationOf(buildInvocation(new Account(outsider, '0'), input, '100'));
  assert.equal(invocation.functionName.toString(), 'retry_payout');
  assert.deepEqual(invocation.args.map(value => scValToNative(value)), [1]);
  for (const round of [-1, 3, 0.5, '1', null, undefined]) assert.throws(() => parsePrepareInput({ source: outsider, method: 'retry_payout', round }), ApiError);
});

test('permissionless expiry calls carry no forged member authorization argument', () => {
  const input = parsePrepareInput({ source, method: 'cancel_expired' });
  const tx = buildInvocation(new Account(source, '0'), input, '100');
  const invocation = invocationOf(tx);
  assert.equal(invocation.args.length, 0);
  assert.throws(() => buildInvocation(new Account(stellarConfig.members[1], '0'), input, '100'), /does not match/);
});

test('preserves i128 values as decimal strings in JSON', () => {
  assert.deepEqual(jsonSafe({ amount: BigInt('170141183460469231731687303715884105727'), nested: [BigInt(0)] }), {
    amount: '170141183460469231731687303715884105727', nested: ['0'],
  });
});

test('normalises Soroban status tuples and rejects incompatible circle responses', () => {
  assert.deepEqual(normaliseCircleState({ status: ['Forming'], deposit: BigInt(5000000) }), { status: 'Forming', deposit: '5000000' });
  assert.deepEqual(normaliseCircleState({ status: 'Active' }), { status: 'Active' });
  assert.deepEqual(normaliseCircleState({ status: ['PayoutPending'] }), { status: 'PayoutPending' });
  assert.throws(() => normaliseCircleState({ status: ['Unknown'] }), ApiError);
  assert.throws(() => normaliseCircleState(null), ApiError);
});

test('returns actionable validation errors and rejects malformed or oversized JSON', async () => {
  const request = (body: string, type = 'application/json') => new Request('http://localhost/api/transactions/prepare', { method: 'POST', headers: { 'Content-Type': type }, body });
  let response = await api(request('{'), () => readJson(request('{')));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'INVALID_JSON');
  response = await api(request('{}', 'text/plain'), () => readJson(request('{}', 'text/plain')));
  assert.equal(response.status, 415);
  response = await api(request(' '.repeat(4097)), () => readJson(request(' '.repeat(4097))));
  assert.equal(response.status, 413);
});

test('allows only the configured cross-origin frontend and handles preflight', async () => {
  const saved = process.env.FRONTEND_ORIGIN;
  process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
  try {
    const allowed = new Request('http://localhost:3000/api/config', { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173' } });
    const response = await api(allowed, () => assert.fail('preflight must not execute the action'));
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'http://localhost:5173');
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    const denied = new Request('http://localhost:3000/api/config', { headers: { Origin: 'http://localhost:5173.evil' } });
    const rejected = await api(denied, () => assert.fail('a rejected origin must not execute the action'));
    assert.equal(rejected.status, 403);
    assert.equal(rejected.headers.get('Access-Control-Allow-Origin'), null);
  } finally {
    if (saved === undefined) delete process.env.FRONTEND_ORIGIN;
    else process.env.FRONTEND_ORIGIN = saved;
  }
});
