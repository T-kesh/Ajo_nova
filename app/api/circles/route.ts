import { api } from '../../../lib/api';
import { registry } from '../../../lib/registry';
import { StrKey } from '@stellar/stellar-sdk';
import { ApiError } from '../../../lib/stellar/transaction';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export function GET(request: Request) { return api(request, () => {
  const member = new URL(request.url).searchParams.get('member') || undefined;
  if (member && !StrKey.isValidEd25519PublicKey(member)) throw new ApiError(400, 'INVALID_SOURCE', 'Use a public wallet address.');
  return { circles: registry().list(member) };
}); }
export function OPTIONS(request: Request) { return api(request, () => null); }
