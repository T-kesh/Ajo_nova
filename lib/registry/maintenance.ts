import type { CircleState } from '../wallet/client';
import type { CircleRecord } from './store';
import { stellarConfig } from '../stellar/config';
export function nextAction(record: CircleRecord, circle: CircleState, now: number) {
  if (record.legacy || record.wasmHash !== stellarConfig.wasmHash) return null;
  if (['Forming', 'Active', 'PayoutPending'].includes(circle.status) && Number(circle.deadline) <= now) return { method: 'cancel_expired' as const };
  if (circle.status === 'PayoutPending') return { method: 'retry_payout' as const, round: circle.round };
  return null;
}
