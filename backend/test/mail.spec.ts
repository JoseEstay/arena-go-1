import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Env } from '../src/env.js';

const URL = 'https://example.com';
const testEnv = env as unknown as Env;

const pedir = (metodo: string, ruta: string, { cookie = '', body }: { cookie?: string; body?: object } = {}) =>
  SELF.fetch(`${URL}${ruta}`, {
    method: metodo,
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/json',
      Origin: testEnv.FRONTEND_URL,
      Cookie: cookie,
      // Otra IP cada vez: si no, el límite de intentos frena a los tests.
      'CF-Connecting-IP': crypto.randomUUID(),
    },
    body: body && JSON.stringify(body),
  });

/** Reemplaza a Resend: guarda los correos en vez de enviarlos. */
function simularResend(estado = 200) {
  const correos: { to: string; html: string }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    expect(url).toBe('https://api.resend.com/emails');
    correos.push(JSON.parse(init.body));
    return new Response('{}', { status: estado });
  });
  return correos;
}

// En los demás tests Resend no está configurado.
beforeEach(() => void (testEnv.RESEND_API_KEY = 'de-mentira'));
afterEach(() => {
  delete testEnv.RESEND_API_KEY;
  vi.unstubAllGlobals();
});

async function registrar(name = 'Ana') {
  const email = `${crypto.randomUUID()}@mail.com`;
  const res = await pedir('POST', '/api/auth/sign-up/email', { body: { name, email, password: 'clave-segura-123' } });
  expect(res.status).toBe(200);
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  return { email, cookie };
}

describe('confirmar el correo', () => {
  it('sin confirmar no se inscribe; con el enlace del correo, sí', async () => {
    const correos = simularResend();
    const host = await registrar();
    await testEnv.DB.prepare(`UPDATE "user" SET "role" = 'HOST' WHERE "email" = ?`).bind(host.email).run();
    const torneo = await pedir('POST', '/tournaments', {
      cookie: host.cookie,
      body: { name: 'Copa', game: 'LOL', format: 'SINGLE_ELIM', teamSize: 1, maxSlots: 2, paymentMode: 'FREE' },
    });
    const { id } = (await torneo.json()) as { id: string };
    await pedir('POST', `/tournaments/${id}/open`, { cookie: host.cookie });

    const { email, cookie } = await registrar('<a href="https://malo.com">Premio</a>');
    const perfil = await pedir('PATCH', '/me', { cookie, body: { riotId: 'Kael#LAS' } });
    expect(await perfil.json()).toMatchObject({ mustVerifyEmail: true });

    // Decir que ya está confirmado no sirve.
    await pedir('POST', '/api/auth/update-user', { cookie, body: { name: 'Ana', emailVerified: true } });
    const antes = await pedir('POST', `/tournaments/${id}/registrations`, { cookie, body: {} });
    expect(antes.status).toBe(422);
    expect(await antes.json()).toMatchObject({ code: 'EMAIL_NOT_VERIFIED' });

    // El correo va a quien se registró y no repite el nombre que escribió.
    const correo = correos.at(-1)!;
    expect(correo.to).toBe(email);
    expect(correo.html).not.toContain('malo.com');

    const enlace = correo.html.match(/href="([^"]+)"/)![1].replaceAll('&amp;', '&');
    const confirmar = await pedir('GET', enlace.replace(testEnv.BETTER_AUTH_URL, ''));
    expect(confirmar.status).toBe(302);
    expect(confirmar.headers.get('Location')).toBe(`${testEnv.FRONTEND_URL}/perfil`);

    expect(await (await pedir('GET', '/me', { cookie })).json()).toMatchObject({ mustVerifyEmail: false });
    const despues = await pedir('POST', `/tournaments/${id}/registrations`, { cookie, body: {} });
    expect(despues.status).toBe(201);
  });

  it('no se puede pedir un correo tras otro', async () => {
    const correos = simularResend();
    const { email, cookie } = await registrar();
    expect(correos).toHaveLength(1);

    const otro = await pedir('POST', '/api/auth/send-verification-email', { cookie, body: { email } });
    expect(otro.status).toBe(429);
    expect(correos).toHaveLength(1);
  });

  it('si Resend falla, la cuenta se crea igual', async () => {
    simularResend(500);
    const { cookie } = await registrar();
    expect((await pedir('GET', '/me', { cookie })).status).toBe(200);
  });

  it('sin RESEND_API_KEY no se envía ni se exige', async () => {
    delete testEnv.RESEND_API_KEY;
    const correos = simularResend();
    const { cookie } = await registrar();
    expect(await (await pedir('GET', '/me', { cookie })).json()).toMatchObject({ mustVerifyEmail: false });
    expect(correos).toHaveLength(0);
  });
});
