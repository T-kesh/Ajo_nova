import { api, readJson } from '../../../../lib/api';
import { registerCreation } from '../../../../lib/registry/creation-service';
import { ApiError } from '../../../../lib/stellar/transaction';
export const runtime = 'nodejs';
export function POST(request: Request) { return api(request, async () => {
  const body = await readJson(request) as Record<string, unknown>;
  if (!body || typeof body.intentId !== 'string' || typeof body.transactionHash !== 'string' || Object.keys(body).some(key => !['intentId', 'transactionHash'].includes(key))) throw new ApiError(400, 'INVALID_RECEIPT', 'Provide intentId and transactionHash.');
  return { circle: await registerCreation(body.intentId, body.transactionHash) };
}); }
export function OPTIONS(request: Request) { return api(request, () => null); }
