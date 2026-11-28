import { api } from '../../../lib/api';
import { readCircle } from '../../../lib/stellar/server';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export function GET(request: Request) { return api(request, readCircle); }
export function OPTIONS(request: Request) { return api(request, () => null); }
