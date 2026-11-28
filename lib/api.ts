import { ApiError, jsonSafe } from './stellar/transaction';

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
    return Response.json(jsonSafe(await action()), { headers });
  } catch (error) {
    const known = error instanceof ApiError;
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
  const body = await request.text();
  if (Buffer.byteLength(body, 'utf8') > 4096) throw new ApiError(413, 'BODY_TOO_LARGE', 'Request body exceeds 4 KB.');
  try { return JSON.parse(body) as unknown; } catch { throw new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON.'); }
}
