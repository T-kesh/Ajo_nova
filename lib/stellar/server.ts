import 'server-only';
import { rpc, scValToNative } from '@stellar/stellar-sdk';
import { stellarConfig } from './config';
import { ApiError, buildInvocation, jsonSafe, type PrepareInput } from './transaction';
import { lookupAccount } from './account';
import { registry } from '../registry';
import { inclusionFee, readRegisteredCircle, requireSuccess, server } from './chain';
import { checkAction, checkBalance } from './preflight';
import type { CircleState } from '../wallet/client';

export async function registeredCircle(id = stellarConfig.contractId) {
  const circle = await registry().get(id);
  if (!circle) throw new ApiError(404, 'CIRCLE_NOT_FOUND', 'This circle is not registered. Check the invitation link.');
  return circle;
}

export async function readCircle(id = stellarConfig.contractId) {
  return readRegisteredCircle(await registeredCircle(id));
}

export async function prepareTransaction(input: PrepareInput, id = stellarConfig.contractId) {
  const circle = await registeredCircle(id);
  if (circle.legacy && !['claim', 'cancel_expired'].includes(input.method)) throw new ApiError(409, 'LEGACY_CONTRACT', 'This old demo contract is read-only for new savings. Create a circle using the corrected contract. Existing deposits can still be settled and claimed.');
  const current = await readRegisteredCircle(circle);
  const state = current.circle as CircleState;
  checkAction(state, input, Math.floor(Date.now() / 1000));
  if (input.method === 'join' || input.method === 'contribute') {
    const response = await fetch(`https://horizon-testnet.stellar.org/accounts/${input.source}`, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
    if (response.status === 404) throw new ApiError(409, 'ACCOUNT_NOT_FUNDED', 'Fund your Stellar Testnet account with test XLM first.');
    if (!response.ok) throw new ApiError(503, 'BALANCE_UNAVAILABLE', 'Token balances cannot be checked right now. Try again shortly.');
    checkBalance((await response.json()).balances, BigInt(input.method === 'join' ? state.deposit : state.amount));
  }
  const [account, fee] = await Promise.all([lookupAccount(server, input.source), inclusionFee()]);
  const transaction = buildInvocation(account, input, fee, id);
  const simulation = requireSuccess(await server.simulateTransaction(transaction));
  const prepared = rpc.assembleTransaction(transaction, simulation).build();
  return { network: stellarConfig.network, networkPassphrase: stellarConfig.networkPassphrase,
    rpcUrl: stellarConfig.rpcUrl, contractId: id, source: input.source,
    method: input.method, round: input.round, unsignedXdr: prepared.toXDR(), feeStroops: prepared.fee,
    minResourceFeeStroops: simulation.minResourceFee, expiresAt: Number(prepared.timeBounds!.maxTime),
    sequence: prepared.sequence, simulatedAtLedger: simulation.latestLedger };
}

export async function transactionStatus(hash: string) {
  if (!/^[a-fA-F0-9]{64}$/.test(hash)) throw new ApiError(400, 'INVALID_HASH', 'Expected a 64-character hexadecimal transaction hash.');
  const result = await server.getTransaction(hash);
  return { network: stellarConfig.network, hash, status: result.status, latestLedger: result.latestLedger,
    ...('oldestLedger' in result ? { oldestLedger: result.oldestLedger } : {}),
    ...('ledger' in result ? { ledger: result.ledger } : {}),
    ...('returnValue' in result && result.returnValue ? { returnValue: jsonSafe(scValToNative(result.returnValue)) } : {}) };
}
