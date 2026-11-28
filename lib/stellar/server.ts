import 'server-only';
import { BASE_FEE, Contract, rpc, scValToNative, TransactionBuilder } from '@stellar/stellar-sdk';
import { stellarConfig } from './config';
import { ApiError, buildInvocation, jsonSafe, normaliseCircleState, type PrepareInput } from './transaction';
import { lookupAccount } from './account';

const server = new rpc.Server(stellarConfig.rpcUrl, { timeout: 15_000, headers: { 'User-Agent': 'AjoNova/0.1' } });

function requireSuccess(simulation: rpc.Api.SimulateTransactionResponse) {
  if (rpc.Api.isSimulationError(simulation)) throw new ApiError(422, 'SIMULATION_FAILED', simulation.error.slice(0, 1500));
  if (rpc.Api.isSimulationRestore(simulation)) throw new ApiError(409, 'RESTORE_REQUIRED', 'Contract data needs restoration before this action.');
  if (!rpc.Api.isSimulationSuccess(simulation) || !simulation.result) throw new ApiError(502, 'INVALID_RPC_RESPONSE', 'RPC returned no simulation result.');
  return simulation;
}

export async function readCircle() {
  const account = await lookupAccount(server, stellarConfig.members[0]);
  const transaction = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: stellarConfig.networkPassphrase })
    .addOperation(new Contract(stellarConfig.contractId).call('get_circle')).setTimeout(30).build();
  const simulation = requireSuccess(await server.simulateTransaction(transaction));
  return { network: stellarConfig.network, contractId: stellarConfig.contractId,
    ledger: simulation.latestLedger, circle: normaliseCircleState(scValToNative(simulation.result!.retval)) };
}

export async function prepareTransaction(input: PrepareInput) {
  const [account, fees] = await Promise.all([lookupAccount(server, input.source), server.getFeeStats()]);
  // Use live inclusion-fee statistics in addition to the simulated resource fee.
  const fee = (BigInt(fees.inclusionFee.p90) > BigInt(BASE_FEE) ? BigInt(fees.inclusionFee.p90) : BigInt(BASE_FEE)).toString();
  const transaction = buildInvocation(account, input, fee);
  const simulation = requireSuccess(await server.simulateTransaction(transaction));
  const prepared = rpc.assembleTransaction(transaction, simulation).build();
  return { network: stellarConfig.network, networkPassphrase: stellarConfig.networkPassphrase,
    rpcUrl: stellarConfig.rpcUrl, contractId: stellarConfig.contractId, source: input.source,
    method: input.method, round: input.round, unsignedXdr: prepared.toXDR(), feeStroops: prepared.fee,
    minResourceFeeStroops: simulation.minResourceFee, expiresAt: Number(prepared.timeBounds!.maxTime),
    simulatedAtLedger: simulation.latestLedger };
}

export async function transactionStatus(hash: string) {
  if (!/^[a-fA-F0-9]{64}$/.test(hash)) throw new ApiError(400, 'INVALID_HASH', 'Expected a 64-character hexadecimal transaction hash.');
  const result = await server.getTransaction(hash);
  return { network: stellarConfig.network, hash, status: result.status, latestLedger: result.latestLedger,
    ...('ledger' in result ? { ledger: result.ledger } : {}),
    ...('returnValue' in result && result.returnValue ? { returnValue: jsonSafe(scValToNative(result.returnValue)) } : {}) };
}
