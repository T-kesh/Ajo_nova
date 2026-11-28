import { Address, rpc, scValToNative, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { stellarConfig } from '../stellar/config';
import type { Method } from '../stellar/transaction';

export type CircleState = {
  amount: string; deposit: string; penalty: string; deadline: string;
  members: string[]; joined: string[]; paid: string[]; missed: string[];
  claims: Record<string, string>; round: number;
  status: 'Forming' | 'Active' | 'Completed' | 'Cancelled';
};
export type Prepared = { unsignedXdr: string; source: string; networkPassphrase: string; contractId: string; expiresAt: number };
export type Submission = { hash: string; status: 'SUCCESS' | 'FAILED' | 'PENDING' | 'NOT_SUBMITTED'; method: Method };

async function apiJson<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...options, cache: 'no-store' });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error?.message || `API request failed (${response.status}).`);
  return body as T;
}

export async function fetchCircle() {
  return apiJson<{ circle: CircleState; ledger: number }>('/api/circle');
}

function assertPrepared(prepared: Prepared) {
  if (prepared.networkPassphrase !== stellarConfig.networkPassphrase || prepared.contractId !== stellarConfig.contractId) throw new Error('Unexpected transaction network or contract.');
  if (prepared.expiresAt <= Date.now() / 1000) throw new Error('Transaction expired. Prepare it again.');
  const unsigned = TransactionBuilder.fromXDR(prepared.unsignedXdr, stellarConfig.networkPassphrase);
  if (!(unsigned instanceof Transaction) || unsigned.source !== prepared.source) throw new Error('Unexpected prepared transaction source.');
  return unsigned;
}

export function validatePreparedAction(prepared: Prepared, method: Method, round?: number) {
  const unsigned = assertPrepared(prepared);
  const operation = unsigned.operations[0];
  if (unsigned.operations.length !== 1 || operation.type !== 'invokeHostFunction' || operation.func.type !== 'hostFunctionTypeInvokeContract') throw new Error('Unexpected prepared transaction operation.');
  const invocation = operation.func.invokeContract;
  if (Address.fromScAddress(invocation.contractAddress).toString() !== stellarConfig.contractId || invocation.functionName.toString() !== method) throw new Error('Prepared transaction does not match the requested action.');
  const args = invocation.args.map(value => scValToNative(value));
  const expected = ['join', 'claim', 'contribute'].includes(method) ? [prepared.source, ...(method === 'contribute' ? [round] : [])] : [];
  if (JSON.stringify(args) !== JSON.stringify(expected)) throw new Error('Prepared transaction has unexpected member or round arguments.');
}

export function validateSignedTransaction(prepared: Prepared, signedXdr: string) {
  const unsigned = assertPrepared(prepared);
  const signed = TransactionBuilder.fromXDR(signedXdr, stellarConfig.networkPassphrase);
  if (!(signed instanceof Transaction) || signed.source !== prepared.source || signed.signatures.length === 0 || !unsigned.hash().every((byte, index) => byte === signed.hash()[index])) throw new Error('The signed transaction does not match the prepared request.');
  return signed;
}

export async function submitAction(source: string, method: Method, round: number | undefined,
  sign: (xdr: string) => Promise<string>, onSubmitted: (hash: string) => void): Promise<Submission> {
  const prepared = await apiJson<Prepared>('/api/transactions/prepare', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source, method, ...(round === undefined ? {} : { round }) }),
  });
  if (prepared.source !== source) throw new Error('The prepared transaction has an unexpected signer.');
  validatePreparedAction(prepared, method, round);
  const signed = validateSignedTransaction(prepared, await sign(prepared.unsignedXdr));
  const server = new rpc.Server(stellarConfig.rpcUrl, { timeout: 15_000 });
  const hash = Array.from(signed.hash(), byte => byte.toString(16).padStart(2, '0')).join('');
  // Save the hash before sending: a timeout can occur after the network accepted it.
  onSubmitted(hash);
  const result = await server.sendTransaction(signed);
  if (result.status === 'ERROR') return { hash, method, status: 'FAILED' };
  if (result.status === 'TRY_AGAIN_LATER') return { hash, method, status: 'NOT_SUBMITTED' };
  return waitForTransaction(hash, method);
}

export async function waitForTransaction(hash: string, method: Method): Promise<Submission> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const result = await apiJson<{ status: string }>(`/api/transactions/${hash}`);
    if (result.status === 'SUCCESS' || result.status === 'FAILED') return { hash, method, status: result.status };
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  return { hash, method, status: 'PENDING' };
}
