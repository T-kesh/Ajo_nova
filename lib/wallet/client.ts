import { Account, Address, rpc, scValToNative, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { stellarConfig } from '../stellar/config';
import { buildCreation, contractIdFor, creationMemo, parseCreateInput } from '../stellar/creation';
import type { Method } from '../stellar/transaction';
import type { CircleRecord, IndexedEvent } from '../registry/store';

export type CircleStatus = 'Forming' | 'Active' | 'PayoutPending' | 'Completed' | 'Cancelled';
export type CircleState = {
  amount: string; deposit: string; penalty: string; deadline: string;
  members: string[]; joined: string[]; paid: string[]; missed: string[];
  claims: Record<string, string>; round: number;
  status: CircleStatus;
};
export type Prepared = { unsignedXdr: string; source: string; networkPassphrase: string; contractId: string; expiresAt: number; sequence?: string };
export type Submission = { hash: string; status: 'SUCCESS' | 'FAILED' | 'PENDING' | 'NOT_SUBMITTED' | 'EXPIRED' | 'UNKNOWN'; method: Method | 'create'; source?: string; contractId?: string; sequence?: string; expiresAt?: number; submittedAt?: number; intentId?: string; registrationPending?: boolean };
export type CircleForm = { source: string; name: string; members: string[]; amount: string; deposit: string; penalty: string; roundSeconds: number };
type Created = Prepared & { intentId: string; salt: string; nonce: string };
type SubmittedCallback = (hash: string, context?: Partial<Submission>) => void;

export async function apiJson<T>(path: string, options?: RequestInit): Promise<T> {
  let response: Response;
  try { response = await fetch(path, { ...options, signal: AbortSignal.timeout(45000), cache: 'no-store' }); }
  catch { throw new Error('The app could not reach its API. Check your connection and retry. Any submitted transaction remains saved in Activity.'); }
  let body;
  try { body = await response.json(); }
  catch { throw new Error(`The API returned an unreadable response (${response.status}). Refresh the app or retry shortly.`); }
  if (!response.ok) throw new Error(body.error?.message || `API request failed (${response.status}).`);
  return body as T;
}
export async function fetchCircles(member?: string) {
  return (await apiJson<{ circles: CircleRecord[] }>(`/api/circles${member ? `?member=${encodeURIComponent(member)}` : ''}`)).circles;
}
export async function fetchCircle(id = stellarConfig.contractId) {
  return apiJson<{ circle: CircleState; ledger: number; metadata: CircleRecord }>(`/api/circles/${id}`);
}
export async function fetchActivity(id: string) {
  return (await apiJson<{ events: IndexedEvent[] }>(`/api/circles/${id}/activity`)).events;
}
export type TokenInfo = { code: string; decimals: number; creationAvailable?: boolean };
export async function fetchToken(): Promise<TokenInfo> {
  const config = await apiJson<{ token?: { code?: unknown; decimals?: unknown }; storage?: { writable?: boolean } }>('/api/config');
  const code = typeof config.token?.code === 'string' && config.token.code ? config.token.code : 'USDC';
  const decimals = Number.isInteger(config.token?.decimals) ? Number(config.token?.decimals) : 7;
  return { code, decimals, creationAvailable: config.storage?.writable !== false };
}
function operationXdr(transaction: Transaction) {
  const operation = transaction.operations[0];
  if (operation.type !== 'invokeHostFunction') throw new Error('Unexpected transaction operation.');
  return operation.func.toXDR('hex');
}
function assertPrepared(prepared: Prepared, expectedContract = stellarConfig.contractId) {
  if (prepared.networkPassphrase !== stellarConfig.networkPassphrase || prepared.contractId !== expectedContract) throw new Error('Unexpected transaction network or contract.');
  if (!Number.isSafeInteger(prepared.expiresAt) || prepared.expiresAt <= Date.now() / 1000) throw new Error('Transaction expired. Prepare it again.');
  const unsigned = TransactionBuilder.fromXDR(prepared.unsignedXdr, stellarConfig.networkPassphrase);
  if (!(unsigned instanceof Transaction)) throw new Error('Unexpected transaction envelope.');
  const operation = unsigned.operations[0];
  const creation = operation?.type === 'invokeHostFunction' && operation.func.type === 'hostFunctionTypeCreateContractV2';
  const feeCap = creation ? 500000000n : 10000000n;
  if (unsigned.source !== prepared.source || unsigned.signatures.length || Number(unsigned.timeBounds?.maxTime) !== prepared.expiresAt || BigInt(unsigned.fee) > feeCap) throw new Error('Unexpected prepared transaction source, expiry, or fee.');
  return unsigned;
}
export function validatePreparedAction(prepared: Prepared, method: Method, round?: number, id = stellarConfig.contractId) {
  const unsigned = assertPrepared(prepared, id);
  const operation = unsigned.operations[0];
  if (unsigned.operations.length !== 1 || operation.type !== 'invokeHostFunction' || operation.func.type !== 'hostFunctionTypeInvokeContract' || (operation.source && operation.source !== prepared.source)) throw new Error('Unexpected prepared transaction operation.');
  const invocation = operation.func.invokeContract;
  if (Address.fromScAddress(invocation.contractAddress).toString() !== id || invocation.functionName.toString() !== method) throw new Error('Prepared transaction does not match the requested action.');
  const args = invocation.args.map(value => scValToNative(value));
  const expected = ['join', 'claim', 'contribute'].includes(method) ? [prepared.source, ...(method === 'contribute' ? [round] : [])] : method === 'retry_payout' ? [round] : [];
  if (JSON.stringify(args) !== JSON.stringify(expected)) throw new Error('Prepared transaction has unexpected member or round arguments.');
}
export function validatePreparedCreation(prepared: Created, form: CircleForm) {
  const unsigned = assertPrepared(prepared, prepared.contractId);
  if (!/^[a-f0-9]{64}$/.test(prepared.salt) || prepared.source !== form.source) throw new Error('Invalid creation intent.');
  const salt = Uint8Array.from(prepared.salt.match(/../g)!, byte => parseInt(byte, 16));
  if (!/^[a-f0-9]{64}$/.test(prepared.nonce) || !creationMemo(parseCreateInput(form), prepared.nonce).every((byte, index) => byte === salt[index])) throw new Error('Deployment metadata does not match the approved circle.');
  const expected = buildCreation(new Account(form.source, (BigInt(unsigned.sequence) - BigInt(1)).toString()), parseCreateInput(form), stellarConfig.wasmHash, salt, unsigned.fee);
  const operation = unsigned.operations[0];
  if (operation.type !== 'invokeHostFunction' || operation.func.type !== 'hostFunctionTypeCreateContractV2' || (operation.source && operation.source !== form.source)) throw new Error('Unexpected deployment operation.');
  const args = operation.func.createContractV2.toXDR('hex');
  if (operation.auth?.some(entry => entry.credentials.type !== 'sorobanCredentialsSourceAccount' || entry.rootInvocation.function.type !== 'sorobanAuthorizedFunctionTypeCreateContractV2HostFn' || entry.rootInvocation.function.createContractV2HostFn.toXDR('hex') !== args || entry.rootInvocation.subInvocations.length !== 0)) throw new Error('Unexpected deployment authorization.');
  if (contractIdFor(form.source, salt) !== prepared.contractId || unsigned.operations.length !== 1 || operationXdr(unsigned) !== operationXdr(expected) || unsigned.memo.toXDRObject().toXDR('hex') !== expected.memo.toXDRObject().toXDR('hex')) throw new Error('Deployment does not match the circle details you approved.');
}
export function validateSignedTransaction(prepared: Prepared, signedXdr: string, id = stellarConfig.contractId) {
  const unsigned = assertPrepared(prepared, id);
  const signed = TransactionBuilder.fromXDR(signedXdr, stellarConfig.networkPassphrase);
  if (!(signed instanceof Transaction) || signed.source !== prepared.source || signed.signatures.length === 0 || !unsigned.hash().every((byte, index) => byte === signed.hash()[index])) throw new Error('The signed transaction does not match the prepared request.');
  return signed;
}
async function sendPrepared(prepared: Prepared, method: Submission['method'], sign: (xdr: string) => Promise<string>, onSubmitted: SubmittedCallback, intentId?: string) {
  const signed = validateSignedTransaction(prepared, await sign(prepared.unsignedXdr), prepared.contractId);
  const server = new rpc.Server(stellarConfig.rpcUrl, { timeout: 15000 });
  const hash = Array.from(signed.hash(), byte => byte.toString(16).padStart(2, '0')).join('');
  const context: Partial<Submission> = { source: prepared.source, contractId: prepared.contractId, sequence: signed.sequence, expiresAt: prepared.expiresAt, submittedAt: Date.now(), intentId };
  onSubmitted(hash, context);
  const result = await server.sendTransaction(signed);
  if (result.status === 'ERROR') return { hash, method, ...context, status: 'FAILED' } as Submission;
  if (result.status === 'TRY_AGAIN_LATER') return { hash, method, ...context, status: 'NOT_SUBMITTED' } as Submission;
  return { ...await waitForTransaction(hash, method), ...context };
}
export async function submitAction(source: string, method: Method, round: number | undefined,
  sign: (xdr: string) => Promise<string>, onSubmitted: SubmittedCallback, id = stellarConfig.contractId): Promise<Submission> {
  const prepared = await apiJson<Prepared>(`/api/circles/${id}/prepare`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source, method, ...(round === undefined ? {} : { round }) }),
  });
  if (prepared.source !== source) throw new Error('The prepared transaction has an unexpected signer.');
  validatePreparedAction(prepared, method, round, id);
  return sendPrepared(prepared, method, sign, onSubmitted);
}
export async function submitCreation(form: CircleForm, sign: (xdr: string) => Promise<string>, onSubmitted: SubmittedCallback): Promise<Submission> {
  const prepared = await apiJson<Created>('/api/circles/prepare', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
  validatePreparedCreation(prepared, form);
  const result = await sendPrepared(prepared, 'create', sign, onSubmitted, prepared.intentId);
  if (result.status === 'SUCCESS') {
    try { await finaliseCreation(result); } catch { result.registrationPending = true; }
  }
  return result;
}
export function finaliseCreation(transaction: Submission) {
  return apiJson<{ circle: CircleRecord }>('/api/circles/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ intentId: transaction.intentId, transactionHash: transaction.hash }) });
}
export async function waitForTransaction(hash: string, method: Submission['method']): Promise<Submission> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const result = await apiJson<{ status: string }>(`/api/transactions/${hash}`);
    if (result.status === 'SUCCESS' || result.status === 'FAILED') return { hash, method, status: result.status };
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  return { hash, method, status: 'PENDING' };
}
