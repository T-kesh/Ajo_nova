import { api } from '../../../../../lib/api';
import { registry } from '../../../../../lib/registry';
import { registeredCircle } from '../../../../../lib/stellar/server';
import { ApiError } from '../../../../../lib/stellar/transaction';
export const runtime = 'nodejs';
export function GET(request: Request, context: { params: Promise<{ id: string }> }) { return api(request, async () => {
  const id = (await context.params).id; await registeredCircle(id);
  const value = new URL(request.url).searchParams.get('before');
  const before = value === null ? Number.MAX_SAFE_INTEGER : Number(value);
  const beforeId = new URL(request.url).searchParams.get('beforeId') || '';
  if (!Number.isSafeInteger(before) || before < 0) throw new ApiError(400, 'INVALID_CURSOR', 'Use a valid before ledger.');
  if (beforeId.length > 160) throw new ApiError(400, 'INVALID_CURSOR', 'Invalid event cursor.');
  const store = registry();
  const events = await store.events(id, before, 50, beforeId);
  const last = events.at(-1);
  return { events, nextCursor: events.length === 50 && last ? { before: last.ledger, beforeId: last.id } : null, checkpoint: await store.checkpoint(id), gap: await store.state(`gap:${id}`) || null, indexed: store.writable };
}); }
export function OPTIONS(request: Request) { return api(request, () => null); }
