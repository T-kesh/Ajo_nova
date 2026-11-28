import { BASE_FEE, Contract, rpc, scValToNative, TransactionBuilder } from '@stellar/stellar-sdk';
import { stellarConfig } from './config';
import { ApiError, normaliseCircleState } from './transaction';
import { lookupAccount } from './account';
import type { CircleRecord } from '../registry/store';

export const server = new rpc.Server(stellarConfig.rpcUrl, { timeout: 15_000, headers: { 'User-Agent': 'AjoNova/0.2' } });
export function requireSuccess(simulation: rpc.Api.SimulateTransactionResponse) {
  if (rpc.Api.isSimulationError(simulation)) {
    console.error('Stellar simulation failed:', simulation.error.slice(0, 1500));
    throw new ApiError(422, 'SIMULATION_FAILED', 'Stellar could not simulate this action. Refresh the circle, check your test XLM and token balance, and retry. A frozen token account or changed circle state may block the transfer.');
  }
  if (rpc.Api.isSimulationRestore(simulation)) throw new ApiError(409, 'RESTORE_REQUIRED', 'Archived contract data needs restoration. The maintenance worker can restore it; try again after maintenance.');
  if (!rpc.Api.isSimulationSuccess(simulation) || !simulation.result) throw new ApiError(502, 'INVALID_RPC_RESPONSE', 'RPC returned no simulation result.');
  return simulation;
}
export async function inclusionFee() {
  const fees = await server.getFeeStats();
  const fee = BigInt(fees.inclusionFee.p90) > BigInt(BASE_FEE) ? BigInt(fees.inclusionFee.p90) : BigInt(BASE_FEE);
  if (fee > BigInt(1000000)) throw new ApiError(503, 'NETWORK_BUSY', 'Stellar fees are unusually high. Try again later.');
  return fee.toString();
}
export async function readRegisteredCircle(record: CircleRecord) {
  let account;
  for (const address of [...new Set([record.creator, ...record.members, stellarConfig.members[0]])]) {
    try { account = await lookupAccount(server, address); break; }
    catch (error) { if (!(error instanceof ApiError) || error.code !== 'ACCOUNT_NOT_FUNDED') throw error; }
  }
  if (!account) throw new ApiError(409, 'READ_ACCOUNT_UNAVAILABLE', 'No funded read account is available.');
  const transaction = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: stellarConfig.networkPassphrase })
    .addOperation(new Contract(record.id).call('get_circle')).setTimeout(30).build();
  const simulation = requireSuccess(await server.simulateTransaction(transaction));
  return { network: stellarConfig.network, contractId: record.id, ledger: simulation.latestLedger,
    circle: normaliseCircleState(scValToNative(simulation.result!.retval)), metadata: record };
}
