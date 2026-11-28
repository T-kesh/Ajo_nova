import { api, readJson } from '../../../../lib/api';
import { parsePrepareInput } from '../../../../lib/stellar/transaction';
import { prepareTransaction } from '../../../../lib/stellar/server';
export const runtime = 'nodejs';
export function POST(request: Request) { return api(request, async () => prepareTransaction(parsePrepareInput(await readJson(request)))); }
export function OPTIONS(request: Request) { return api(request, () => null); }
