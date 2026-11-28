import { api, readJson } from '../../../../lib/api';
import { parseCreateInput } from '../../../../lib/stellar/creation';
import { prepareCreation } from '../../../../lib/registry/creation-service';
export const runtime = 'nodejs';
export function POST(request: Request) { return api(request, async () => prepareCreation(parseCreateInput(await readJson(request)))); }
export function OPTIONS(request: Request) { return api(request, () => null); }
