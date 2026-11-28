import { randomBytes, randomUUID } from 'node:crypto';
import { rpc, scValToNative, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { requireWritableRegistry } from './index';
import { buildCreation, contractIdFor, creationMemo, type CreateInput } from '../stellar/creation';
import { stellarConfig } from '../stellar/config';
import { lookupAccount } from '../stellar/account';
import { ApiError } from '../stellar/transaction';
import { inclusionFee, requireSuccess, server } from '../stellar/chain';

export async function prepareCreation(input: CreateInput) {
  const store = requireWritableRegistry();
  if (!/^[0-9a-f]{64}$/.test(stellarConfig.wasmHash)) throw new ApiError(503, 'DEPLOYMENT_NOT_READY', 'The revised contract release is not configured yet.');
  if (!await store.rateLimit(`create:${input.source}`, 10, 3600)) throw new ApiError(429, 'RATE_LIMITED', 'Please wait before preparing more circle deployments.');
  const nonce = randomBytes(32).toString('hex');
  // Soroban forbids transaction memos. Bind immutable metadata into the
  // deployment salt, which is included in the wallet-signed transaction hash.
  const salt = Buffer.from(creationMemo(input, nonce));
  const [account, fee] = await Promise.all([lookupAccount(server, input.source), inclusionFee()]);
  const transaction = buildCreation(account, input, stellarConfig.wasmHash, salt, fee);
  const simulation = requireSuccess(await server.simulateTransaction(transaction));
  const prepared = rpc.assembleTransaction(transaction, simulation).build();
  if (BigInt(prepared.fee) > 500000000n) throw new ApiError(503, 'FEE_TOO_HIGH', 'Deployment requires more than the 50 test XLM fee limit. Try again after network fees fall.');
  const id = contractIdFor(input.source, salt);
  const intentId = randomUUID();
  const intent = { id, name: input.name, creator: input.source, members: input.members, terms: input.terms,
    wasmHash: stellarConfig.wasmHash, transactionHash: '', createdAt: Date.now(), intentId,
    unsignedHash: Array.from(prepared.hash(), byte => byte.toString(16).padStart(2, '0')).join(''),
    expiresAt: Number(prepared.timeBounds!.maxTime), salt: salt.toString('hex'), nonce };
  await store.intent(intent);
  return { ...intent, source: input.source, networkPassphrase: stellarConfig.networkPassphrase, contractId: id,
    unsignedXdr: prepared.toXDR(), feeStroops: prepared.fee, kind: 'create' };
}

export async function registerCreation(intentId: string, transactionHash: string) {
  if (!/^[a-f0-9-]{36}$/.test(intentId) || !/^[a-f0-9]{64}$/.test(transactionHash)) throw new ApiError(400, 'INVALID_RECEIPT', 'Provide a valid creation intent and transaction hash.');
  const store = requireWritableRegistry();
  const intent = await store.getIntent(intentId);
  if (!intent || intent.unsignedHash !== transactionHash) throw new ApiError(403, 'INVALID_CREATION_PROOF', 'This transaction does not match the wallet-approved creation intent.');
  const existing = await store.get(intent.id);
  if (existing) return existing;
  const result = await server.getTransaction(transactionHash);
  if (result.status !== 'SUCCESS') throw new ApiError(409, 'CREATION_NOT_CONFIRMED', 'The deployment is not confirmed yet. Check its status before retrying registration.');
  const transaction = TransactionBuilder.fromXDR(result.envelopeXdr, stellarConfig.networkPassphrase);
  if (!(transaction instanceof Transaction) || transaction.source !== intent.creator || Array.from(transaction.hash(), byte => byte.toString(16).padStart(2, '0')).join('') !== intent.unsignedHash || !result.returnValue || scValToNative(result.returnValue) !== intent.id) throw new ApiError(403, 'INVALID_CREATION_PROOF', 'The confirmed transaction does not prove this circle deployment.');
  const record = { id: intent.id, name: intent.name, creator: intent.creator, members: intent.members, terms: intent.terms,
    wasmHash: intent.wasmHash, transactionHash, createdAt: intent.createdAt };
  await store.put(record);
  return record;
}
