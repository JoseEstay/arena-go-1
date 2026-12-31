import { env, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const URL = 'https://example.com';
const { DB, FRONTEND_URL } = env as unknown as { DB: D1Database; FRONTEND_URL: string };
const clave = 'clave-segura-123';

const post = (ruta: string, body: object, headers: Record<string, string> = {}) =>
  SELF.fetch(`${URL}/api/auth${ruta}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: FRONTEND_URL,
      // Otra IP cada vez, salvo que el test fije una.
      'CF-Connecting-IP': crypto.randomUUID(),
      ...headers,
    },
    body: JSON.stringify(body),
  });

const cookieDe = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');

async function registrar(cambios: object = {}) {
  const email = `${crypto.randomUUID()}@mail.com`;
  const res = await post('/sign-up/email', { name: 'Ana', email, password: clave, ...cambios });
  return { res, email, cookie: cookieDe(res) };
}

const me = (cookie: string) => SELF.fetch(`${URL}/me`, { headers: { Cookie: cookie } });

describe('límite de intentos', () => {
  /** Estados de n intentos seguidos con la clave equivocada. */
  async function intentar(n: number, ip: (i: number) => string) {
    const estados: number[] = [];
    for (let i = 0; i < n; i++) {
      const res = await post(
        '/sign-in/email',
        { email: 'nadie@mail.com', password: 'equivocada' },
        // X-Forwarded-For lo puede inventar cualquiera: no debe servir para saltarse el límite.
        { 'CF-Connecting-IP': ip(i), 'X-Forwarded-For': `9.9.9.${i}` },
      );
      estados.push(res.status);
    }
    return estados;
  }

  it('después de 20 intentos desde una IP responde 429, y otra IP sigue entrando', async () => {
    const estados = await intentar(21, () => '203.0.113.7');
    expect(estados.slice(0, 20)).toEqual(Array(20).fill(401));
    expect(estados[20]).toBe(429);

    const res = await post('/sign-in/email', {}, { 'CF-Connecting-IP': '203.0.113.7' });
    expect(res.headers.get('Retry-After')).toBe('60');
    expect(await res.json()).toMatchObject({ statusCode: 429, code: 'TOO_MANY_REQUESTS' });

    expect(await intentar(1, () => '203.0.113.8')).toEqual([401]);
  });

  it('cambiar de IPv6 dentro de la misma red no lo evita', async () => {
    const estados = await intentar(21, (i) => (i % 2 ? `2001:db8::${i}` : `2001:db8:0:0:a:b:c:${i}`));
    expect(estados[20]).toBe(429);
    expect(await intentar(1, () => '2001:db8:0:1::1')).toEqual([401]);
  });
});

describe('datos del usuario', () => {
  it('no se registra con un nombre, correo o imagen fuera de los límites', async () => {
    const largo = 'x'.repeat(100_000);
    const malos = [
      { name: largo },
      { name: ' \u200b ' },
      { email: `${largo}@mail.com` },
      { image: 'javascript:alert(1)' },
      { image: `https://mail.com/${largo}` },
    ];
    for (const malo of malos) {
      const { res } = await registrar(malo);
      expect(res.status, JSON.stringify(malo).slice(0, 60)).toBe(400);
    }
    const { total } = (await DB.prepare('SELECT COUNT(*) AS "total" FROM "user" WHERE length("name") > 60').first<{
      total: number;
    }>())!;
    expect(total).toBe(0);
  });

  it('update-user tiene los mismos límites que /me', async () => {
    const { cookie } = await registrar({ name: '  Ana   María ' });
    expect(await (await me(cookie)).json()).toMatchObject({ name: 'Ana María' });

    for (const malo of [{ name: 'x'.repeat(61) }, { name: '' }, { name: null }, { name: 5 }, { image: 'javascript:1' }]) {
      const res = await post('/update-user', malo, { Cookie: cookie });
      expect(res.status, JSON.stringify(malo).slice(0, 60)).toBe(400);
    }
    expect((await post('/update-user', { name: 'Otra' }, { Cookie: cookie })).status).toBe(200);
    expect(await (await me(cookie)).json()).toMatchObject({ name: 'Otra' });
  });

  it('la sesión no guarda un navegador de miles de letras', async () => {
    const { email } = await registrar();
    const res = await post('/sign-in/email', { email, password: clave }, { 'User-Agent': 'x'.repeat(5000) });
    expect(res.status).toBe(200);
    const fila = await DB.prepare('SELECT MAX(length("userAgent")) AS "largo" FROM "session"').first<{ largo: number }>();
    expect(fila!.largo).toBe(300);
  });
});

describe('cambiar la clave', () => {
  it('cierra las demás sesiones aunque el cliente pida lo contrario', async () => {
    const { email, cookie: vieja } = await registrar();
    const actual = cookieDe(await post('/sign-in/email', { email, password: clave }));

    const res = await post(
      '/change-password',
      { currentPassword: clave, newPassword: 'otra-clave-456', revokeOtherSessions: false },
      { Cookie: actual },
    );
    expect(res.status).toBe(200);
    expect((await me(vieja)).status).toBe(401);
    // Quien la cambió sigue adentro, con la cookie nueva.
    expect((await me(cookieDe(res))).status).toBe(200);
  });
});

describe('salas de /live', () => {
  const entrar = (cookie: string, room: string) =>
    SELF.fetch(`${URL}/live?room=${encodeURIComponent(room)}`, {
      headers: { Upgrade: 'websocket', Cookie: cookie },
    });

  it('solo existen las de los torneos, y un BORRADOR es solo de su dueño', async () => {
    const host = await registrar();
    await DB.prepare(`UPDATE "user" SET "role" = 'HOST' WHERE "email" = ?`).bind(host.email).run();
    const jugador = await registrar();

    const res = await SELF.fetch(`${URL}/tournaments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: host.cookie },
      body: JSON.stringify({
        name: 'Copa',
        game: 'LOL',
        format: 'SINGLE_ELIM',
        teamSize: 1,
        maxSlots: 2,
        paymentMode: 'FREE',
      }),
    });
    const { id } = (await res.json()) as { id: string };
    const sala = `torneo:${id}`;

    expect((await entrar(jugador.cookie, 'inventada')).status).toBe(404);
    expect((await entrar(jugador.cookie, id)).status).toBe(404);
    expect((await entrar(jugador.cookie, sala)).status).toBe(404);

    const deHost = await entrar(host.cookie, sala);
    expect(deHost.status).toBe(101);
    deHost.webSocket!.accept();
    deHost.webSocket!.close();

    await SELF.fetch(`${URL}/tournaments/${id}/open`, { method: 'POST', headers: { Cookie: host.cookie } });
    const deJugador = await entrar(jugador.cookie, sala);
    expect(deJugador.status).toBe(101);
    deJugador.webSocket!.accept();
    deJugador.webSocket!.close();
  });
});
