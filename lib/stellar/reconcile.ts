import { StrKey } from '@stellar/stellar-sdk';
import { ApiError } from './transaction';
import { lookupAccount } from './account';
import { server } from './chain';

// Never infer failure from a polling timeout. A missing receipt remains unknown until
// ledger time and account sequence prove that the signed envelope cannot execute.
export async function reconcile(value: unknown) {
  const body = value as Record<string, unknown> | null;
  if (!body || typeof body.hash !== 'string' || !/^[a-f0-9]{64}$/.test(body.hash) ||
    typeof body.source !== 'string' || !StrKey.isValidEd25519PublicKey(body.source) ||
    typeof body.sequence !== 'string' || !/^\d{1,20}$/.test(body.sequence) ||
    !Number.isSafeInteger(body.expiresAt) || Number(body.expiresAt) <= 0) throw new ApiError(400, 'INVALID_RECEIPT', 'Invalid transaction recovery details.');
  const result = await server.getTransaction(body.hash);
  if (result.status === 'SUCCESS' || result.status === 'FAILED') return { status: result.status };
  // Horizon retains receipts beyond RPC's short transaction retention window.
  const receipt = await fetch(`https://horizon-testnet.stellar.org/transactions/${body.hash}`, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
  if (receipt.ok) { const tx = await receipt.json(); return { status: tx.successful ? 'SUCCESS' : 'FAILED' }; }
  if (receipt.status !== 404) throw new ApiError(503, 'HISTORY_UNAVAILABLE', 'Transaction history is unavailable. Keep this transaction and check again shortly.');
  const ledger = await server.getLatestLedger();
  // latestLedger lacks a timestamp in some SDK versions. Read its ledger header
  // through Horizon and only use that service's confirmed close time as proof.
  const header = await fetch(`https://horizon-testnet.stellar.org/ledgers/${ledger.sequence}`, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
  if (!header.ok) return { status: 'UNKNOWN' };
  const close = Date.parse((await header.json()).closed_at) / 1000;
  if (!(close > Number(body.expiresAt))) return { status: 'PENDING' };
  const account = await lookupAccount(server, body.source);
  if (BigInt(account.sequenceNumber()) < BigInt(body.sequence)) return { status: 'EXPIRED' };
  const history = await fetch(`https://horizon-testnet.stellar.org/accounts/${body.source}/transactions?order=desc&limit=200&include_failed=true`, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
  if (history.ok) {
    const transactions = (await history.json())._embedded?.records || [];
    const consumed = transactions.find((tx: { source_account: string; source_account_sequence: string }) => tx.source_account === body.source && tx.source_account_sequence === body.sequence);
    if (consumed) {
      if (consumed.hash === body.hash) return { status: consumed.successful ? 'SUCCESS' : 'FAILED' };
      return { status: 'EXPIRED' }; // Another confirmed envelope consumed this sequence.
    }
  }
  // A consumed sequence alone does not tell us whether this hash succeeded.
  return { status: 'UNKNOWN' };
}
