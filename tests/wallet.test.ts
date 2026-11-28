import assert from 'node:assert/strict';
import test from 'node:test';
import { Account, Contract, Keypair, Networks, rpc, TransactionBuilder } from '@stellar/stellar-sdk';
import { stellarConfig } from '../lib/stellar/config';
import { buildInvocation } from '../lib/stellar/transaction';
import { readVarial, signWithVarial, walletRequest, type VarialProvider } from '../lib/wallet/varial';
import { loadVarialProvider } from '../lib/wallet/provider';
import { apiJson, submitAction, validatePreparedAction, validateSignedTransaction, type Prepared } from '../lib/wallet/client';

const source = stellarConfig.members[0];

test('wallet requests time out instead of leaving every action permanently busy', async () => {
  await assert.rejects(walletRequest(new Promise(() => {}), 10), /Varial did not respond/);
  assert.equal(await walletRequest(Promise.resolve('ready'), 1000), 'ready');
});

test('API failures report usable connection and response errors', async context => {
  context.mock.method(globalThis, 'fetch', async () => new Response('<html>Unavailable</html>', { status: 503 }));
  await assert.rejects(apiJson('/api/circles'), /unreadable response \(503\)/);
  context.mock.method(globalThis, 'fetch', async () => { throw new Error('Failed to fetch'); });
  await assert.rejects(apiJson('/api/circles'), /could not reach its API/);
});

test('loads actual Varial SDK methods rather than its dynamic-import wrapper', async () => {
  const actual = await loadVarialProvider();
  for (const method of ['isConnected', 'isAllowed', 'requestAccess', 'getAddress', 'getNetworkDetails', 'signTransaction'] as const) assert.equal(typeof actual[method], 'function', method);
});
function provider(overrides: Partial<VarialProvider> = {}): VarialProvider {
  return {
    isConnected: async () => ({ isConnected: true }), isAllowed: async () => ({ isAllowed: true }),
    requestAccess: async () => ({ address: source }), getAddress: async () => ({ address: source }),
    getNetworkDetails: async () => ({ networkPassphrase: stellarConfig.networkPassphrase }),
    signTransaction: async () => ({ signedTxXdr: 'signed', signerAddress: source }), ...overrides,
  };
}

test('connects only to an available extension and testnet', async () => {
  assert.equal(await readVarial(provider(), true), source);
  await assert.rejects(readVarial(provider({ isConnected: async () => ({ isConnected: false }) }), true), /did not respond/);
  assert.equal(await readVarial(provider({ isConnected: async () => ({ isConnected: false }) }), false), null);
  await assert.rejects(readVarial(provider({ getNetworkDetails: async () => ({ networkPassphrase: Networks.PUBLIC }) }), true), /Stellar Testnet/);
});

test('retries a delayed extension bridge before declaring it unavailable', async () => {
  let checks = 0;
  const p = provider({ isConnected: async () => ({ isConnected: ++checks >= 2 }) });
  assert.equal(await readVarial(p, true), source);
  assert.equal(checks, 2);
});

test('restores access silently without opening a permission popup', async () => {
  let prompts = 0;
  const p = provider({ requestAccess: async () => { prompts++; return { address: source }; } });
  assert.equal(await readVarial(p, false), source);
  assert.equal(prompts, 0);
  assert.equal(await readVarial(provider({ isAllowed: async () => ({ isAllowed: false }) }), false), null);
});

test('handles permission rejection and empty wallet addresses', async () => {
  await assert.rejects(readVarial(provider({ requestAccess: async () => ({ address: '', error: { message: 'User declined' } }) }), true), /User declined/);
  await assert.rejects(readVarial(provider({ requestAccess: async () => ({ address: '' }) }), true), /public address/);
});

test('checks the selected account before and after signing', async () => {
  let selected = source;
  let signCalls = 0;
  const p = provider({ getAddress: async () => ({ address: selected }), signTransaction: async () => {
    signCalls++; selected = stellarConfig.members[1]; return { signedTxXdr: 'signed', signerAddress: source };
  } });
  await assert.rejects(signWithVarial(p, 'unsigned', source), /changed while signing/);
  assert.equal(signCalls, 1);
  await assert.rejects(signWithVarial(p, 'unsigned', source), /account changed/);
  assert.equal(signCalls, 1);
});

test('preserves a user signature rejection and validates the reported signer', async () => {
  await assert.rejects(signWithVarial(provider({ signTransaction: async () => ({ signedTxXdr: '', signerAddress: source, error: { message: 'Signature declined' } }) }), 'unsigned', source), /Signature declined/);
  await assert.rejects(signWithVarial(provider({ signTransaction: async () => ({ signedTxXdr: 'signed', signerAddress: stellarConfig.members[1] }) }), 'unsigned', source), /expected account/);
});

function transactionFixture() {
  const key = Keypair.random();
  const address = key.publicKey();
  const tx = buildInvocation(new Account(address, '10'), { source: address, method: 'contribute', round: 0 }, '100');
  const prepared: Prepared = { unsignedXdr: tx.toXDR(), source: address, contractId: stellarConfig.contractId,
    networkPassphrase: stellarConfig.networkPassphrase, expiresAt: Number(tx.timeBounds!.maxTime) };
  tx.sign(key);
  return { key, address, tx, prepared };
}

test('accepts only the requested member, action, round and contract before prompting to sign', () => {
  const { prepared } = transactionFixture();
  validatePreparedAction(prepared, 'contribute', 0);
  assert.throws(() => validatePreparedAction(prepared, 'contribute', 1), /member or round/);
  assert.throws(() => validatePreparedAction(prepared, 'claim'), /requested action/);
  const other = new TransactionBuilder(new Account(prepared.source, '10'), { fee: '100', networkPassphrase: stellarConfig.networkPassphrase })
    .addOperation(new Contract(stellarConfig.token.contract_id).call('transfer')).setTimeout(120).build();
  assert.throws(() => validatePreparedAction({ ...prepared, unsignedXdr: other.toXDR() }, 'contribute', 0), /requested action/);
});

test('binds a payout retry to its round without a member argument', () => {
  const key = Keypair.random();
  const address = key.publicKey();
  const tx = buildInvocation(new Account(address, '10'), { source: address, method: 'retry_payout', round: 1 }, '100');
  const prepared: Prepared = { unsignedXdr: tx.toXDR(), source: address, contractId: stellarConfig.contractId,
    networkPassphrase: stellarConfig.networkPassphrase, expiresAt: Number(tx.timeBounds!.maxTime) };
  validatePreparedAction(prepared, 'retry_payout', 1);
  assert.throws(() => validatePreparedAction(prepared, 'retry_payout', 0), /member or round/);
  assert.throws(() => validatePreparedAction(prepared, 'claim'), /requested action/);
});

test('rejects wrong-network, expired, unsigned and modified transaction envelopes', () => {
  const { prepared, tx, key, address } = transactionFixture();
  assert.equal(validateSignedTransaction(prepared, tx.toXDR()).source, address);
  assert.throws(() => validateSignedTransaction({ ...prepared, networkPassphrase: Networks.PUBLIC }, tx.toXDR()), /network or contract/);
  assert.throws(() => validateSignedTransaction({ ...prepared, expiresAt: 0 }, tx.toXDR()), /expired/);
  assert.throws(() => validateSignedTransaction(prepared, prepared.unsignedXdr), /does not match/);
  const changed = buildInvocation(new Account(address, '10'), { source: address, method: 'contribute', round: 0 }, '200');
  changed.sign(key);
  assert.throws(() => validateSignedTransaction(prepared, changed.toXDR()), /does not match/);
});

test('submits the signed envelope and confirms only a successful RPC receipt', async context => {
  const { prepared, key, address } = transactionFixture();
  const hash = Array.from(validateSignedTransaction(prepared, (() => {
    const tx = TransactionBuilder.fromXDR(prepared.unsignedXdr, stellarConfig.networkPassphrase);
    tx.sign(key); return tx.toXDR();
  })()).hash(), byte => byte.toString(16).padStart(2, '0')).join('');
  context.mock.method(globalThis, 'fetch', async (path: string | URL | Request) => Response.json(String(path).includes('/prepare') ? prepared : { status: 'SUCCESS' }));
  context.mock.method(rpc.Server.prototype, 'sendTransaction', async () => ({ status: 'PENDING', hash, latestLedger: 1, latestLedgerCloseTime: 0 }));
  let recorded = '';
  const result = await submitAction(address, 'contribute', 0, async unsigned => {
    const tx = TransactionBuilder.fromXDR(unsigned, stellarConfig.networkPassphrase); tx.sign(key); return tx.toXDR();
  }, value => { recorded = value; });
  assert.equal(recorded, hash);
  assert.equal(result.status, 'SUCCESS');
});

test('does not ask for a signature when the API returns a different action', async context => {
  const { prepared, address } = transactionFixture();
  context.mock.method(globalThis, 'fetch', async () => Response.json(prepared));
  let requested = false;
  await assert.rejects(submitAction(address, 'join', undefined, async () => { requested = true; return ''; }, () => {}), /requested action/);
  assert.equal(requested, false);
});
