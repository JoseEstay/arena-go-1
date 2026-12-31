import 'reflect-metadata';

import { getAuth } from './auth/auth.js';
import type { Env } from './env.js';
import { LIVE_PATH } from './realtime/realtime.constants.js';
import { worker } from './runtime.js';

export { RoomDurableObject } from './realtime/room.durable-object.js';

function corsHeaders(env: Env, request: Request): Headers {
  const headers = new Headers();
  const origin = request.headers.get('Origin');
  if (origin && origin === env.FRONTEND_URL) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Credentials', 'true');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    headers.set('Vary', 'Origin');
  }
  return headers;
}

/** IP del cliente. En IPv6 cuenta la red /64: quien tiene una de esas IP las tiene todas. */
function clientIp(request: Request): string {
  const ip = request.headers.get('CF-Connecting-IP') ?? '';
  if (!ip.includes(':')) return ip;
  const [inicio, fin] = ip.split('::').map((parte) => parte.split(':').filter(Boolean));
  const ceros = fin ? Array<string>(8 - inicio.length - fin.length).fill('0') : [];
  return [...inicio, ...ceros, ...(fin ?? [])].slice(0, 4).join(':');
}

/**
 * Punto de entrada del Worker:
 * 1. /api/auth/*  -> better-auth (Request/Response nativos, sin pasar por NestJS)
 * 2. /live?room=torneo:<id> -> valida sesión y permiso, y reenvía el WebSocket al Durable Object
 * 3. todo lo demás -> NestJS
 */
export default {
  ...worker,
  async fetch(
    request: Request<unknown, IncomingRequestCfProperties>,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/auth')) {
      const cors = corsHeaders(env, request);
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      if (request.method === 'POST') {
        const { success } = await env.AUTH_LIMIT.limit({ key: clientIp(request) });
        if (!success) {
          cors.set('Retry-After', '60');
          return Response.json(
            {
              statusCode: 429,
              code: 'TOO_MANY_REQUESTS',
              message: 'Demasiados intentos. Espera un minuto y vuelve a probar',
            },
            { status: 429, headers: cors },
          );
        }
      }
      const response = await getAuth(env).handler(request);
      const withCors = new Response(response.body, response);
      cors.forEach((value, key) => withCors.headers.set(key, value));
      return withCors;
    }

    if (url.pathname === LIVE_PATH) {
      const session = await getAuth(env).api.getSession({ headers: request.headers });
      if (!session) return new Response('Unauthorized', { status: 401 });
      const room = url.searchParams.get('room');
      if (!room) return new Response('Falta el parámetro room', { status: 400 });
      // Cada sala es de un torneo que existe. En BORRADOR solo entra su dueño.
      const [tipo, id] = room.split(':');
      const torneo = await env.DB.prepare(
        `SELECT 1 FROM "tournament" WHERE "id" = ? AND ("status" <> 'BORRADOR' OR "owner_id" = ?)`,
      )
        .bind(id ?? '', session.user.id)
        .first();
      if (tipo !== 'torneo' || !torneo) return new Response('Sala no encontrada', { status: 404 });
      return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(request);
    }

    return worker.fetch(request, env, ctx);
  },
};
