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
    // Otra IP cada vez: si no, el límite de intentos frena a los tests.
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': crypto.randomUUID() },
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

const PAGADO = {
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
};

const crear = (cookie: string, body: object) =>
  SELF.fetch(`${URL}/tournaments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(body),
  });

/** Crea un torneo pagado y lo devuelve. Nace en BORRADOR. */
async function crearTorneo(cookie: string) {
  const res = await crear(cookie, PAGADO);
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; joinCode: string };
}

/** Deja el torneo ABIERTO directo en la base, para los tests que no prueban ese paso. */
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

describe('crear torneo: datos inválidos', () => {
  it('ningún campo en null o demasiado grande llega a la base', async () => {
    const host = await registrar('HOST');
    const largo = 'x'.repeat(5000);
    const { bankDetails } = PAGADO;

    // Estos aceptan null: quedan vacíos.
    const opcionales = { description: null, startsAt: null, prize: null };
    expect((await crear(host, { ...PAGADO, ...opcionales })).status).toBe(201);

    const malos: object[] = [
      ...[...Object.keys(PAGADO), 'substitutes', 'grandFinalReset'].map((campo) => ({ [campo]: null })),
      { substitutes: 3 },
      { entryFee: 1_000_001 },
      { prize: largo },
      { description: largo },
      { bankDetails: [bankDetails] },
      ...Object.keys(bankDetails).map((campo) => ({ bankDetails: { ...bankDetails, [campo]: largo } })),
    ];
    for (const malo of malos) {
      const res = await crear(host, { ...PAGADO, ...malo });
      expect(res.status, JSON.stringify(malo).slice(0, 80)).toBe(400);
    }
  });
});

describe('estados del torneo', () => {
  const cambiar = (cookie: string, id: string, accion: 'open' | 'close' | 'cancel') =>
    SELF.fetch(`${URL}/tournaments/${id}/${accion}`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });

  const editar = (cookie: string, id: string, body: object) =>
    SELF.fetch(`${URL}/tournaments/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(body),
    });

  it('se abre, se cierra y se cancela, y cada cambio sube la versión', async () => {
    const host = await registrar('HOST');
    const { id } = await crearTorneo(host);

    const abierto = await (await cambiar(host, id, 'open')).json();
    expect(abierto).toMatchObject({ status: 'ABIERTO', version: 1 });

    const cerrado = await (await cambiar(host, id, 'close')).json();
    expect(cerrado).toMatchObject({ status: 'CERRADO', version: 2 });

    const cancelado = await (await cambiar(host, id, 'cancel')).json();
    expect(cancelado).toMatchObject({ status: 'CANCELADO', version: 3 });
  });

  it('un cambio de estado inválido responde 409', async () => {
    const host = await registrar('HOST');
    const { id } = await crearTorneo(host);

    // En BORRADOR no se puede cerrar.
    const res = await cambiar(host, id, 'close');
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'INVALID_STATE' });

    // Abierto no se puede abrir de nuevo, y cancelado no se puede cancelar de nuevo.
    await cambiar(host, id, 'open');
    expect((await cambiar(host, id, 'open')).status).toBe(409);
    await cambiar(host, id, 'cancel');
    expect((await cambiar(host, id, 'cancel')).status).toBe(409);
  });

  it('otro HOST no puede editarlo ni cambiar su estado', async () => {
    const host = await registrar('HOST');
    const otroHost = await registrar('HOST');
    const { id } = await crearTorneo(host);

    expect((await editar(otroHost, id, { name: 'Robado' })).status).toBe(403);
    expect((await cambiar(otroHost, id, 'open')).status).toBe(403);
    expect((await cambiar(otroHost, id, 'close')).status).toBe(403);
    expect((await cambiar(otroHost, id, 'cancel')).status).toBe(403);
  });

  it('se edita hasta que se cierran las inscripciones', async () => {
    const host = await registrar('HOST');
    const { id } = await crearTorneo(host);

    const editado = await (await editar(host, id, { name: 'Copa Iquique' })).json();
    expect(editado).toMatchObject({ name: 'Copa Iquique', maxSlots: 8, version: 1 });

    await cambiar(host, id, 'open');
    expect((await editar(host, id, { maxSlots: 16 })).status).toBe(200);

    await cambiar(host, id, 'close');
    expect((await editar(host, id, { maxSlots: 32 })).status).toBe(409);
  });

  it('el estado no se puede cambiar editando', async () => {
    const host = await registrar('HOST');
    const { id } = await crearTorneo(host);

    const res = await editar(host, id, { status: 'FINALIZADO' });
    expect(res.status).toBe(400);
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
