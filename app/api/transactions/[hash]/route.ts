import { api } from '../../../../lib/api';
import { transactionStatus } from '../../../../lib/stellar/server';
export const runtime = 'nodejs';
export function GET(request: Request, context: { params: Promise<{ hash: string }> }) {
  return api(request, async () => transactionStatus((await context.params).hash));
}
export function OPTIONS(request: Request) { return api(request, () => null); }
