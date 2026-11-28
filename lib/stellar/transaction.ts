import { Account, Address, Contract, nativeToScVal, StrKey, TransactionBuilder } from '@stellar/stellar-sdk';
import { stellarConfig } from './config';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

const methods = ['join', 'contribute', 'claim', 'flag_missed', 'cancel_expired', 'retry_payout', 'maintain'] as const;
export type Method = typeof methods[number];
export type PrepareInput = { source: string; method: Method; round?: number };

export function parsePrepareInput(value: unknown, members: readonly string[] = stellarConfig.members): PrepareInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'INVALID_INPUT', 'Expected a JSON object.');
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some(key => !['source', 'method', 'round'].includes(key))) throw new ApiError(400, 'INVALID_INPUT', 'Only source, method, and round are accepted.');
  if (typeof body.source !== 'string' || !StrKey.isValidEd25519PublicKey(body.source)) throw new ApiError(400, 'INVALID_SOURCE', 'source must be a Stellar public G-address. Never send a secret key.');
  if (typeof body.method !== 'string' || !(methods as readonly string[]).includes(body.method)) throw new ApiError(400, 'INVALID_METHOD', 'Unsupported contract method.');
  if (body.method === 'contribute' || body.method === 'retry_payout') {
    if (typeof body.round !== 'number' || !Number.isInteger(body.round) || body.round < 0 || body.round >= members.length) throw new ApiError(400, 'INVALID_ROUND', 'This action requires a zero-based round within this circle.');
  } else if (body.round !== undefined) throw new ApiError(400, 'INVALID_ROUND', 'round is accepted only for contribute.');
  if (['join', 'contribute', 'claim'].includes(body.method) && !members.includes(body.source)) throw new ApiError(403, 'NOT_MEMBER', 'This address is not a member of this circle. Open an invitation or create a circle with your wallet.');
  return { source: body.source, method: body.method as Method, ...(body.round === undefined ? {} : { round: body.round as number }) };
}

export function buildInvocation(account: Account, input: PrepareInput, fee: string, contractId = stellarConfig.contractId) {
  if (account.accountId() !== input.source) throw new ApiError(400, 'SOURCE_MISMATCH', 'The loaded account does not match the requested signer.');
  const args = ['join', 'contribute', 'claim'].includes(input.method) ? [new Address(input.source).toScVal()] : [];
  if (input.method === 'contribute' || input.method === 'retry_payout') args.push(nativeToScVal(input.round, { type: 'u32' }));
  return new TransactionBuilder(account, { fee, networkPassphrase: stellarConfig.networkPassphrase })
    .addOperation(new Contract(contractId).call(input.method, ...args))
    .setTimeout(120)
    .build();
}

export function jsonSafe(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item));
}

export function normaliseCircleState(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(502, 'INVALID_RPC_RESPONSE', 'RPC returned an invalid circle.');
  const circle = value as Record<string, unknown>;
  // Soroban enum decoding can yield a one-element tuple rather than a plain string.
  const status = Array.isArray(circle.status) ? circle.status[0] : circle.status;
  if (typeof status !== 'string' || !['Forming', 'Active', 'PayoutPending', 'Completed', 'Cancelled'].includes(status)) throw new ApiError(502, 'INVALID_RPC_RESPONSE', 'RPC returned an unknown circle status.');
  return jsonSafe({ ...circle, status });
}
