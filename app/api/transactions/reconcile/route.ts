import { api, readJson } from '../../../../lib/api';
import { reconcile } from '../../../../lib/stellar/reconcile';
export const runtime = 'nodejs';
export function POST(request: Request) { return api(request, async () => reconcile(await readJson(request))); }
export function OPTIONS(request: Request) { return api(request, () => null); }
