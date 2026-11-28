import { api } from '../../../../lib/api';
import { registry } from '../../../../lib/registry';
export const runtime = 'nodejs';
export function GET(request: Request) { return api(request, async () => ({ worker: await registry().state('worker') || null, storage: { mode: registry().mode, writable: registry().writable } })); }
