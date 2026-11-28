import { api } from '../../../lib/api';
import { stellarConfig } from '../../../lib/stellar/config';
export const dynamic = 'force-dynamic';
export function GET(request: Request) { return api(request, () => stellarConfig); }
export function OPTIONS(request: Request) { return api(request, () => null); }
