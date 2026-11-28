import { Account, Address, hash, nativeToScVal, Operation, StrKey, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { ApiError } from './transaction';
import { stellarConfig } from './config';

export type CircleTerms = { amount: string; deposit: string; penalty: string; round_seconds: number };
export type CreateInput = { source: string; name: string; members: string[]; terms: CircleTerms };
export function tokenUnits(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{1,30}(\.\d{1,7})?$/.test(value)) throw new ApiError(400, 'INVALID_AMOUNT', 'Use a positive decimal amount with up to seven decimal places.');
  const [whole, fraction = ''] = value.split('.');
  const result = BigInt(whole) * BigInt(10000000) + BigInt(fraction.padEnd(7, '0'));
  if (result <= BigInt(0)) throw new ApiError(400, 'INVALID_AMOUNT', 'Amounts must be greater than zero.');
  return result.toString();
}
export function parseCreateInput(value: unknown): CreateInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'INVALID_INPUT', 'Expected circle details.');
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some(key => !['source', 'name', 'members', 'amount', 'deposit', 'penalty', 'roundSeconds'].includes(key))) throw new ApiError(400, 'INVALID_INPUT', 'Unexpected circle field.');
  if (typeof body.source !== 'string' || !StrKey.isValidEd25519PublicKey(body.source)) throw new ApiError(400, 'INVALID_SOURCE', 'Connect a Stellar public account first.');
  if (typeof body.name !== 'string' || body.name.trim().length < 3 || body.name.trim().length > 64) throw new ApiError(400, 'INVALID_NAME', 'Circle names must contain 3–64 characters.');
  if (!Array.isArray(body.members) || body.members.length < 2 || body.members.length > 10 || body.members.some(member => typeof member !== 'string' || !StrKey.isValidEd25519PublicKey(member)) || new Set(body.members).size !== body.members.length || !body.members.includes(body.source)) throw new ApiError(400, 'INVALID_MEMBERS', 'Provide 2–10 unique public addresses, including your connected wallet, in payout order.');
  if (typeof body.roundSeconds !== 'number' || !Number.isInteger(body.roundSeconds) || body.roundSeconds < 60 || body.roundSeconds > 31 * 86400) throw new ApiError(400, 'INVALID_DURATION', 'Rounds must be between one minute and 31 days.');
  const terms = { amount: tokenUnits(body.amount), deposit: tokenUnits(body.deposit), penalty: tokenUnits(body.penalty), round_seconds: body.roundSeconds };
  if (BigInt(terms.penalty) > BigInt(terms.deposit)) throw new ApiError(400, 'INVALID_PENALTY', 'The penalty cannot exceed the security deposit.');
  if ((BigInt(terms.amount) + BigInt(terms.deposit)) * BigInt(body.members.length) > (BigInt(1) << BigInt(127)) - BigInt(1)) throw new ApiError(400, 'AMOUNT_TOO_LARGE', 'The circle exceeds the contract amount limit.');
  return { source: body.source, name: body.name.trim(), members: body.members as string[], terms };
}
export function contractIdFor(source: string, salt: Uint8Array) {
  const preimage = xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({ address: new Address(source).toScAddress(), salt }));
  return StrKey.encodeContract(hash(xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({ networkId: hash(new TextEncoder().encode(stellarConfig.networkPassphrase)), contractIdPreimage: preimage })).toXDR()));
}
export function creationMemo(input: CreateInput, salt: string) {
  return hash(new TextEncoder().encode(JSON.stringify({ domain: 'AjoNova circle v2', network: stellarConfig.networkPassphrase, ...input, salt })));
}
export function buildCreation(account: Account, input: CreateInput, wasmHash: string, salt: Uint8Array, fee: string) {
  if (!/^[a-f0-9]{64}$/.test(wasmHash) || salt.length !== 32 || account.accountId() !== input.source) throw new ApiError(400, 'INVALID_DEPLOYMENT', 'Invalid deployment configuration.');
  const args = [new Address(stellarConfig.token.contract_id).toScVal(), xdr.ScVal.scvVec(input.members.map(member => new Address(member).toScVal())),
    nativeToScVal(input.terms.amount, { type: 'i128' }), nativeToScVal(input.terms.round_seconds, { type: 'u64' }), nativeToScVal(input.terms.deposit, { type: 'i128' }), nativeToScVal(input.terms.penalty, { type: 'i128' })];
  return new TransactionBuilder(account, { fee, networkPassphrase: stellarConfig.networkPassphrase })
    .addOperation(Operation.createCustomContract({ address: new Address(input.source), wasmHash: Uint8Array.from(wasmHash.match(/../g)!, byte => parseInt(byte, 16)), salt, constructorArgs: args }))
    .setTimeout(180).build();
}
