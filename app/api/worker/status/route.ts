import { api } from '../../../../lib/api';
import { registry } from '../../../../lib/registry';
export const runtime = 'nodejs';
export function GET(request: Request) { return api(request, () => ({ worker: registry().state('worker') || null })); }
