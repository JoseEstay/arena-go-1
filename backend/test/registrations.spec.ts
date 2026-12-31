import { env, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const URL = 'https://example.com';
const { DB } = env as unknown as { DB: D1Database };

const enviar = (cookie: string, metodo: 'POST' | 'PATCH', ruta: string, body: object = {}) =>
  SELF.fetch(`${URL}${ruta}`, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie,
      // Otra IP cada vez: si no, el límite de intentos frena a los tests.
      'CF-Connecting-IP': crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });

/** Registra un usuario nuevo y devuelve su cookie de sesión. */
async function registrar(): Promise<{ cookie: string; email: string }> {
  const email = `${crypto.randomUUID()}@mail.com`;
  const res = await enviar('', 'POST', '/api/auth/sign-up/email', {
    name: 'Usuario',
    email,
    password: 'clave-segura-123',
  });
  expect(res.status).toBe(200);

  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  return { cookie, email };
}

let numero = 0;

/** Un jugador con su Riot ID listo para inscribirse. */
async function crearJugador(riotId = `Jugador${++numero}#LAS`): Promise<string> {
  const { cookie } = await registrar();
  const res = await enviar(cookie, 'PATCH', '/me', { riotId });
  expect(res.status).toBe(200);
  return cookie;
}

/** Crea un torneo y lo abre. Por defecto: individual, gratis y con 2 cupos. */
async function crearTorneo(cambios: object = {}): Promise<{ id: string; host: string }> {
  const { cookie: host, email } = await registrar();
  await DB.prepare(`UPDATE "user" SET "role" = 'HOST' WHERE "email" = ?`).bind(email).run();

  const res = await enviar(host, 'POST', '/tournaments', {
    name: 'Copa Hospicio',
    game: 'VALORANT',
    format: 'SINGLE_ELIM',
    teamSize: 1,
    maxSlots: 2,
    paymentMode: 'FREE',
    ...cambios,
  });
  expect(res.status).toBe(201);

  const { id } = (await res.json()) as { id: string };
  expect((await enviar(host, 'POST', `/tournaments/${id}/open`)).status).toBe(201);
  return { id, host };
}

const inscribir = (cookie: string, torneoId: string, body: object = {}) =>
  enviar(cookie, 'POST', `/tournaments/${torneoId}/registrations`, body);

/** Cinco titulares: Alfa1#LAS, Alfa2#LAS... */
const cinco = (nombre: string) =>
  [1, 2, 3, 4, 5].map((n) => ({ riotId: `${nombre}${n}#LAS` }));

/** Cuántas inscripciones tiene el torneo en ese estado. */
async function contar(torneoId: string, estado: string): Promise<number> {
  const fila = await DB.prepare(
    'SELECT COUNT(*) AS "total" FROM "registration" WHERE "tournament_id" = ? AND "status" = ?',
  )
    .bind(torneoId, estado)
    .first<{ total: number }>();
  return fila!.total;
}

describe('inscripción individual', () => {
  it('sin Riot ID en el perfil responde 422', async () => {
    const { id } = await crearTorneo();
    const { cookie } = await registrar();

    const res = await inscribir(cookie, id);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: 'RIOT_ID_REQUIRED' });
  });

  it('al llenarse los cupos, el siguiente queda en lista de espera', async () => {
    const { id } = await crearTorneo({ maxSlots: 2 });

    for (const estado of ['APROBADO', 'APROBADO', 'EN_REVISION']) {
      const res = await inscribir(await crearJugador(), id);
      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({ status: estado });
    }
  });

  it('no se pasa de los cupos aunque lleguen muchas a la vez', async () => {
    const { id } = await crearTorneo({ maxSlots: 4 });
    const jugadores: string[] = [];
    for (let i = 0; i < 10; i++) jugadores.push(await crearJugador());

    await Promise.all(jugadores.map((cookie) => inscribir(cookie, id)));

    expect(await contar(id, 'APROBADO')).toBe(4);
    expect(await contar(id, 'EN_REVISION')).toBe(6);
  });

  it('no puede inscribirse dos veces', async () => {
    const { id } = await crearTorneo();
    const jugador = await crearJugador();
    await inscribir(jugador, id);

    const res = await inscribir(jugador, id);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'ALREADY_REGISTERED' });
  });

  it('con las inscripciones cerradas responde 409', async () => {
    const { id, host } = await crearTorneo();
    await enviar(host, 'POST', `/tournaments/${id}/close`);

    const res = await inscribir(await crearJugador(), id);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'TOURNAMENT_NOT_OPEN' });
  });
});

describe('inscripción por equipo', () => {
  it('un equipo completo queda inscrito con sus integrantes', async () => {
    const { id } = await crearTorneo({ teamSize: 5, substitutes: 1 });

    const res = await inscribir(await crearJugador('Alfa1#LAS'), id, {
      teamName: 'Los Halcones',
      members: [...cinco('Alfa'), { riotId: 'Suplente#LAS', isSubstitute: true }],
    });
    expect(res.status).toBe(201);

    const inscripcion = (await res.json()) as { members: unknown[] };
    expect(inscripcion).toMatchObject({ teamName: 'Los Halcones', status: 'APROBADO' });
    expect(inscripcion.members).toHaveLength(6);
  });

  it('un equipo incompleto o con un jugador repetido responde 422', async () => {
    const { id } = await crearTorneo({ teamSize: 5 });
    const capitan = await crearJugador();
    const cuatro = cinco('Beta').slice(0, 4);

    const incompleto = await inscribir(capitan, id, { teamName: 'Beta', members: cuatro });
    expect(incompleto.status).toBe(422);
    expect(await incompleto.json()).toMatchObject({ code: 'WRONG_TEAM_SIZE' });

    const repetido = await inscribir(capitan, id, {
      teamName: 'Beta',
      members: [...cuatro, { riotId: 'beta1#las' }],
    });
    expect(repetido.status).toBe(422);
    expect(await repetido.json()).toMatchObject({ code: 'DUPLICATED_RIOT_ID' });
  });

  it('si un jugador ya está en otro equipo, no queda nada guardado a medias', async () => {
    const { id } = await crearTorneo({ teamSize: 5 });
    await inscribir(await crearJugador('Gama1#LAS'), id, { teamName: 'Gama', members: cinco('Gama') });

    const res = await inscribir(await crearJugador('Delta1#LAS'), id, {
      teamName: 'Delta',
      members: [...cinco('Delta').slice(0, 4), { riotId: 'Gama2#LAS' }],
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'RIOT_ID_IN_USE' });

    // Solo está Gama: de Delta no quedó ni la inscripción.
    expect(await contar(id, 'APROBADO')).toBe(1);
    expect(await contar(id, 'EN_REVISION')).toBe(0);
  });

  it('el capitán no puede inscribir a un equipo en el que no está', async () => {
    const { id } = await crearTorneo({ teamSize: 5 });

    const res = await inscribir(await crearJugador(), id, { teamName: 'Ajeno', members: cinco('Ajeno') });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: 'CAPTAIN_NOT_IN_TEAM' });
  });

  it('un espacio o un carácter invisible no hace pasar un Riot ID por otro', async () => {
    const { id } = await crearTorneo({ teamSize: 5 });
    await inscribir(await crearJugador('Beta1#LAS'), id, { teamName: 'Beta', members: cinco('Beta') });

    const res = await inscribir(await crearJugador('Eta1#LAS'), id, {
      teamName: 'Eta',
      members: [...cinco('Eta').slice(0, 4), { riotId: '\u2066Beta2\u200b #LAS\u2069' }],
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'RIOT_ID_IN_USE' });

    const mismoNombre = await inscribir(await crearJugador('Zeta1#LAS'), id, {
      teamName: ' Beta\u200b ',
      members: cinco('Zeta'),
    });
    expect(await mismoNombre.json()).toMatchObject({ code: 'TEAM_NAME_TAKEN' });
  });
});

describe('anular una inscripción (HOST)', () => {
  const anular = (cookie: string, id: string, body: object = { reason: 'No es su equipo' }) =>
    enviar(cookie, 'POST', `/registrations/${id}/cancel`, body);
  const idDe = async (res: Response) => ((await res.json()) as { id: string }).id;

  it('libera los Riot ID, y quien fue anulado no vuelve a entrar', async () => {
    const { id, host } = await crearTorneo({ teamSize: 5 });
    const impostor = await crearJugador('Falso1#LAS');
    const members = [{ riotId: 'Falso1#LAS' }, ...cinco('Real').slice(0, 4)];
    const inscripcion = await idDe(await inscribir(impostor, id, { teamName: 'Falso', members }));

    // Los jugadores de verdad están bloqueados hasta que el HOST lo anula.
    const real = await crearJugador('Real1#LAS');
    const equipo = { teamName: 'Real', members: cinco('Real') };
    expect((await inscribir(real, id, equipo)).status).toBe(409);

    const res = await anular(host, inscripcion);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      status: 'CANCELADO',
      rejectReason: 'No es su equipo',
      members: [],
    });
    expect((await inscribir(real, id, equipo)).status).toBe(201);

    const otraVez = await inscribir(impostor, id, { teamName: 'Falso', members });
    expect(otraVez.status).toBe(403);
    expect(await otraVez.json()).toMatchObject({ code: 'REMOVED_BY_HOST' });
  });

  it('el cupo pasa al primero de la lista de espera', async () => {
    const { id, host } = await crearTorneo({ maxSlots: 2 });
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push(await idDe(await inscribir(await crearJugador(), id)));

    await anular(host, ids[0]);

    const { results } = await DB.prepare(
      'SELECT "status" FROM "registration" WHERE "tournament_id" = ? ORDER BY "created_at", "rowid"',
    )
      .bind(id)
      .all<{ status: string }>();
    expect(results.map((r) => r.status)).toEqual(['CANCELADO', 'APROBADO', 'APROBADO', 'EN_REVISION']);
  });

  it('en un torneo pagado nadie sube solo: falta revisar su pago', async () => {
    const { id, host } = await crearTorneo({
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
    });
    const primera = await idDe(await inscribir(await crearJugador(), id));
    await inscribir(await crearJugador(), id);

    expect((await anular(host, primera)).status).toBe(201);
    expect(await contar(id, 'APROBADO')).toBe(0);
    expect(await contar(id, 'EN_REVISION')).toBe(1);
  });

  it('solo el dueño, con un motivo y mientras el torneo está abierto', async () => {
    const { id, host } = await crearTorneo();
    const { host: otroHost } = await crearTorneo();
    const jugador = await crearJugador();
    const inscripcion = await idDe(await inscribir(jugador, id));

    expect((await anular(jugador, inscripcion)).status).toBe(403);
    expect((await anular(otroHost, inscripcion)).status).toBe(403);
    expect((await anular(host, 'no-existe')).status).toBe(404);
    expect((await anular(host, inscripcion, {})).status).toBe(400);

    await enviar(host, 'POST', `/tournaments/${id}/close`);
    expect((await anular(host, inscripcion)).status).toBe(409);
    expect(await contar(id, 'APROBADO')).toBe(1);
    const { total } = (await DB.prepare(
      'SELECT COUNT(*) AS "total" FROM "registration_member" WHERE "registration_id" = ?',
    )
      .bind(inscripcion)
      .first<{ total: number }>())!;
    expect(total).toBe(1);
  });
});

describe('cupos', () => {
  it('no se pueden bajar de las inscripciones aprobadas', async () => {
    const { id, host } = await crearTorneo({ maxSlots: 8 });
    for (let i = 0; i < 3; i++) await inscribir(await crearJugador(), id);

    const res = await enviar(host, 'PATCH', `/tournaments/${id}`, { name: 'Otro', maxSlots: 2 });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'SLOTS_BELOW_APPROVED' });

    // Bajar justo hasta los aprobados sí se puede.
    const justo = await enviar(host, 'PATCH', `/tournaments/${id}`, { maxSlots: 3 });
    expect(await justo.json()).toMatchObject({ name: 'Copa Hospicio', maxSlots: 3 });
  });
});
