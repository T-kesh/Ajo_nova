import { api } from '../../../../lib/api';
import { readCircle } from '../../../../lib/stellar/server';
export const runtime = 'nodejs';
export function GET(request: Request, context: { params: Promise<{ id: string }> }) { return api(request, async () => readCircle((await context.params).id)); }
export function OPTIONS(request: Request) { return api(request, () => null); }
