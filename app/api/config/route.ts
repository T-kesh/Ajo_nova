import { api } from '../../../lib/api';
import { stellarConfig } from '../../../lib/stellar/config';
import { registry } from '../../../lib/registry';
export const dynamic = 'force-dynamic';
export function GET(request: Request) { return api(request, () => ({ ...stellarConfig, storage: { mode: registry().mode, writable: registry().writable } })); }
export function OPTIONS(request: Request) { return api(request, () => null); }
