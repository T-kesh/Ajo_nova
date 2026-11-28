import { StrKey } from '@stellar/stellar-sdk';
import type { Submission } from './client';

export const historyKey = 'ajonova.testnet.transactions.v2';
const methods = ['create', 'join', 'contribute', 'claim', 'flag_missed', 'cancel_expired', 'retry_payout', 'maintain'];
const statuses = ['SUCCESS', 'FAILED', 'PENDING', 'NOT_SUBMITTED', 'EXPIRED', 'UNKNOWN'];
export function decodeHistory(raw: string | null): Submission[] {
  try {
    const values: unknown = JSON.parse(raw || '[]');
    if (!Array.isArray(values)) return [];
    return values.filter((value): value is Submission => Boolean(value && typeof value === 'object' &&
      /^[a-f0-9]{64}$/.test(value.hash) && methods.includes(value.method) && statuses.includes(value.status) &&
      typeof value.source === 'string' && StrKey.isValidEd25519PublicKey(value.source) &&
      typeof value.contractId === 'string' && StrKey.isValidContract(value.contractId) &&
      /^\d+$/.test(value.sequence) && Number.isSafeInteger(value.expiresAt) &&
      Number.isSafeInteger(value.submittedAt))).slice(0, 100);
  } catch { return []; }
}
export function unresolved(tx: Submission) { return tx.status === 'PENDING' || tx.status === 'UNKNOWN' || Boolean(tx.registrationPending); }
