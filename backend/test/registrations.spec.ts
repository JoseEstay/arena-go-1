import { env, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const URL = 'https://example.com';
const { DB } = env as unknown as { DB: D1Database };

const enviar = (cookie: string, metodo: 'POST' | 'PATCH', ruta: string, body: object = {}) =>
  SELF.fetch(`${URL}${ruta}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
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
async function crearJugador(): Promise<string> {
  const { cookie } = await registrar();
  const res = await enviar(cookie, 'PATCH', '/me', { riotId: `Jugador${++numero}#LAS` });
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

    const res = await inscribir(await crearJugador(), id, {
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
    await inscribir(await crearJugador(), id, { teamName: 'Gama', members: cinco('Gama') });

    const res = await inscribir(await crearJugador(), id, {
      teamName: 'Delta',
      members: [...cinco('Delta').slice(0, 4), { riotId: 'Gama1#LAS' }],
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'RIOT_ID_IN_USE' });

    // Solo está Gama: de Delta no quedó ni la inscripción.
    expect(await contar(id, 'APROBADO')).toBe(1);
    expect(await contar(id, 'EN_REVISION')).toBe(0);
  });
});
