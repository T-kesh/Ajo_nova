import { ApiError, jsonSafe } from './stellar/transaction';
import { registry } from './registry';
import { isIP } from 'node:net';

function cors(request: Request): Headers {
  const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' });
  const origin = request.headers.get('origin');
  const configured = process.env.FRONTEND_ORIGIN;
  if (origin && origin !== new URL(request.url).origin && (!configured || origin !== new URL(configured).origin)) throw new ApiError(403, 'ORIGIN_NOT_ALLOWED', 'This frontend origin is not configured.');
  if (origin) headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type');
  return headers;
}

export async function api(request: Request, action: () => Promise<unknown> | unknown): Promise<Response> {
  try {
    const headers = cors(request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    // Only trust forwarding headers when the deployment explicitly guarantees
    // that its reverse proxy overwrites them. Direct clients cannot choose keys.
    const forwarded = process.env.AJONOVA_TRUST_PROXY === '1' ? request.headers.get('x-forwarded-for')?.split(',')[0].trim() : undefined;
    const client = forwarded && isIP(forwarded) ? forwarded : 'shared';
    if (!await registry().rateLimit(`api:${client}`, client === 'shared' ? 600 : 120, 60)) throw new ApiError(429, 'RATE_LIMITED', 'Too many requests. Wait a minute and try again.');
    return Response.json(jsonSafe(await action()), { headers });
  } catch (error) {
    const known = error instanceof ApiError;
    if (!known) console.error('API request failed', { path: new URL(request.url).pathname, name: error instanceof Error ? error.name : 'UnknownError', code: typeof error === 'object' && error && 'code' in error ? error.code : undefined });
    const headers = new Headers({ 'Cache-Control': 'no-store' });
    try { cors(request).forEach((value, key) => headers.set(key, value)); } catch { /* No CORS header for rejected origins. */ }
    return Response.json({ error: { code: known ? error.code : 'UPSTREAM_UNAVAILABLE',
      message: known ? error.message : 'The service could not complete the request. Try again shortly.' } },
    { status: known ? error.status : 503, headers });
  }
}

export async function readJson(request: Request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new ApiError(415, 'INVALID_CONTENT_TYPE', 'Use application/json.');
  if (Number(request.headers.get('content-length')) > 4096) throw new ApiError(413, 'BODY_TOO_LARGE', 'Request body exceeds 4 KB.');
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = []; let size = 0;
  if (reader) try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > 4096) { await reader.cancel(); throw new ApiError(413, 'BODY_TOO_LARGE', 'Request body exceeds 4 KB.'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const body = Buffer.concat(chunks).toString('utf8');
  try { return JSON.parse(body) as unknown; } catch { throw new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON.'); }
}
