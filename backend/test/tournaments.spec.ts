import { env, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const URL = 'https://example.com';
const { DB } = env as unknown as { DB: D1Database };

/** Registra un usuario nuevo, le pone el rol y devuelve su cookie de sesión. */
async function registrar(rol: 'PLAYER' | 'HOST'): Promise<string> {
  // Correo al azar: los tests de un mismo archivo comparten la base y no se puede repetir.
  const email = `${crypto.randomUUID()}@mail.com`;

  const res = await SELF.fetch(`${URL}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: rol, email, password: 'clave-segura-123' }),
  });
  expect(res.status).toBe(200);

  // Todos se registran como PLAYER: el rol se cambia directo en la base de prueba.
  await DB.prepare('UPDATE "user" SET "role" = ? WHERE "email" = ?').bind(rol, email).run();

  return res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
}

const leer = (cookie: string, ruta: string) =>
  SELF.fetch(`${URL}${ruta}`, { headers: { Cookie: cookie } });

/** Crea un torneo pagado y lo devuelve. Nace en BORRADOR. */
async function crearTorneo(cookie: string) {
  const res = await SELF.fetch(`${URL}/tournaments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      name: 'Copa Hospicio',
      game: 'VALORANT',
      format: 'SINGLE_ELIM',
      teamSize: 5,
      maxSlots: 8,
      paymentMode: 'PROOF',
      entryFee: 5000,
      bankDetails: {
        bank: 'BancoEstado',
        accountType: 'CuentaRUT',
        accountNumber: '12345678',
        holderName: 'Juan Pérez',
        rut: '12.345.678-5',
        email: 'pagos@mail.com',
      },
    }),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; joinCode: string };
}

/** Todavía no existe la ruta para abrir un torneo (#10): se cambia en la base de prueba. */
const abrir = (id: string) =>
  DB.prepare(`UPDATE "tournament" SET "status" = 'ABIERTO' WHERE "id" = ?`).bind(id).run();

describe('ver torneos (/tournaments)', () => {
  it('el HOST ve solo sus torneos', async () => {
    const host = await registrar('HOST');
    const otroHost = await registrar('HOST');
    const torneo = await crearTorneo(host);

    expect(await (await leer(host, '/tournaments')).json()).toMatchObject([{ id: torneo.id }]);
    expect(await (await leer(otroHost, '/tournaments')).json()).toEqual([]);
  });

  it('solo el dueño puede ver el detalle', async () => {
    const host = await registrar('HOST');
    const otroHost = await registrar('HOST');
    const { id } = await crearTorneo(host);

    expect((await leer(host, `/tournaments/${id}`)).status).toBe(200);
    expect((await leer(otroHost, `/tournaments/${id}`)).status).toBe(403);
    expect((await leer(host, '/tournaments/no-existe')).status).toBe(404);
  });
});

describe('buscar por código (/tournaments/by-code/:code)', () => {
  it('un código válido devuelve el torneo, sin los datos bancarios', async () => {
    const host = await registrar('HOST');
    const jugador = await registrar('PLAYER');
    const { id, joinCode } = await crearTorneo(host);
    await abrir(id);

    const res = await leer(jugador, `/tournaments/by-code/${joinCode}`);
    expect(res.status).toBe(200);

    const ficha = await res.json();
    expect(ficha).toMatchObject({ id, name: 'Copa Hospicio', status: 'ABIERTO' });
    expect(ficha).not.toHaveProperty('bankDetails');
  });

  it('un código inexistente responde 404', async () => {
    const jugador = await registrar('PLAYER');
    const res = await leer(jugador, '/tournaments/by-code/XXXXXX');
    expect(res.status).toBe(404);
  });

  it('un torneo en BORRADOR no se puede ver por código', async () => {
    const host = await registrar('HOST');
    const { joinCode } = await crearTorneo(host);

    const res = await leer(host, `/tournaments/by-code/${joinCode}`);
    expect(res.status).toBe(404);
  });
});
