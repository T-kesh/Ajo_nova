import { ApiError, type PrepareInput } from './transaction';
import type { CircleState } from '../wallet/client';
import { stellarConfig } from './config';

export function checkAction(circle: CircleState, input: PrepareInput, now: number) {
  const live = ['Forming', 'Active', 'PayoutPending'].includes(circle.status);
  const expired = live && Number(circle.deadline) <= now;
  const fail = (code: string, message: string): never => { throw new ApiError(409, code, message); };
  if (['join', 'contribute', 'claim'].includes(input.method) && !circle.members.includes(input.source)) throw new ApiError(403, 'NOT_MEMBER', 'Use a wallet invited to this circle.');
  if (input.method === 'maintain') return;
  if (input.method === 'claim') { if (BigInt(circle.claims[input.source] || '0') <= 0n) fail('NOTHING_TO_CLAIM', 'There is no refund or deposit available for this wallet yet.'); return; }
  if (input.method === 'cancel_expired' || input.method === 'flag_missed') {
    if (!live || (input.method === 'flag_missed' && circle.status !== 'Active')) fail('WRONG_STATUS', 'This circle does not need missed-round settlement.');
    if (!expired) fail('TOO_EARLY', 'The contribution deadline has not passed. Refresh after the deadline.'); return;
  }
  if (expired) fail('ROUND_EXPIRED', 'The deadline has passed. Settle the expired circle before claiming refunds.');
  if (input.method === 'join') {
    if (circle.status !== 'Forming') fail('WRONG_STATUS', 'Enrollment has closed. Refresh the circle.');
    if (circle.joined.includes(input.source)) fail('ALREADY_JOINED', 'Your wallet has already joined and paid its deposit.');
  }
  if (input.method === 'contribute') {
    if (circle.status !== 'Active') fail('WRONG_STATUS', 'Contributions are accepted only during an active round.');
    if (input.round !== circle.round) fail('STALE_ROUND', 'The circle advanced to another round. Refresh before contributing.');
    if (circle.paid.includes(input.source)) fail('ALREADY_PAID', 'Your contribution for this round is already recorded.');
  }
  if (input.method === 'retry_payout' && (circle.status !== 'PayoutPending' || input.round !== circle.round)) fail('PAYOUT_NOT_PENDING', 'There is no pending payout for that round. Refresh the circle.');
}

export function checkBalance(balances: Record<string, string | boolean>[], needed: bigint) {
  const token = balances.find(balance => balance.asset_code === stellarConfig.token.code && balance.asset_issuer === stellarConfig.token.issuer);
  if (!token) throw new ApiError(409, 'TRUSTLINE_REQUIRED', `Add the testnet ${stellarConfig.token.code} trustline in your wallet before joining or contributing.`);
  if (token.is_authorized === false) throw new ApiError(409, 'TOKEN_FROZEN', 'The token issuer has not authorized this wallet. Resolve that before paying.');
  const units = (value: string) => { const [whole, fraction = ''] = value.split('.'); return BigInt(whole) * 10000000n + BigInt(fraction.padEnd(7, '0')); };
  const available = units(String(token.balance)) - units(String(token.selling_liabilities || '0'));
  if (available < needed) throw new ApiError(409, 'INSUFFICIENT_TOKEN', `Your wallet has insufficient testnet ${stellarConfig.token.code}. Fund its token balance before approving this payment.`);
}
