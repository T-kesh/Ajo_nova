import { api, readJson } from '../../../../../lib/api';
import { prepareTransaction, registeredCircle } from '../../../../../lib/stellar/server';
import { parsePrepareInput } from '../../../../../lib/stellar/transaction';
export const runtime = 'nodejs';
export function POST(request: Request, context: { params: Promise<{ id: string }> }) { return api(request, async () => {
  const id = (await context.params).id;
  const circle = await registeredCircle(id);
  return prepareTransaction(parsePrepareInput(await readJson(request), circle.members), id);
}); }
export function OPTIONS(request: Request) { return api(request, () => null); }
