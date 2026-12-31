import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const URL = 'https://example.com';

/** Registra un usuario y devuelve su cookie de sesión. */
async function registrar(nombre: string): Promise<string> {
  const res = await SELF.fetch(`${URL}/api/auth/sign-up/email`, {
    method: 'POST',
    // Otra IP cada vez: si no, el límite de intentos frena a los tests.
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': crypto.randomUUID() },
    body: JSON.stringify({
      name: nombre,
      email: `${nombre}@mail.com`,
      password: 'clave-segura-123',
    }),
  });
  expect(res.status).toBe(200);
  return res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
}

const leer = (cookie: string) => SELF.fetch(`${URL}/me`, { headers: { Cookie: cookie } });

const editar = (cookie: string, body: object) =>
  SELF.fetch(`${URL}/me`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(body),
  });

describe('perfil (/me)', () => {
  it('sin sesión responde 401', async () => {
    const res = await SELF.fetch(`${URL}/me`);
    expect(res.status).toBe(401);
  });

  it('guarda el Riot ID y después lo devuelve', async () => {
    const cookie = await registrar('guarda');

    const res = await editar(cookie, { riotId: 'Jose#LAS' });
    expect(res.status).toBe(200);

    const perfil = await (await leer(cookie)).json();
    expect(perfil).toMatchObject({ name: 'guarda', role: 'PLAYER', riotId: 'Jose#LAS' });
  });

  it('cambiar solo el nombre no borra el Riot ID', async () => {
    const cookie = await registrar('nombre');
    await editar(cookie, { riotId: 'Nombre#LAS' });
    await editar(cookie, { name: 'Nuevo' });

    const perfil = await (await leer(cookie)).json();
    expect(perfil).toMatchObject({ name: 'Nuevo', riotId: 'Nombre#LAS' });
  });

  it('un Riot ID sin tag responde 400', async () => {
    const cookie = await registrar('formato');
    const res = await editar(cookie, { riotId: 'Jose' });
    expect(res.status).toBe(400);
  });

  it('un Riot ID repetido responde 409, aunque cambien las mayúsculas', async () => {
    const primero = await registrar('primero');
    const segundo = await registrar('segundo');
    await editar(primero, { riotId: 'Repetido#LAS' });

    const res = await editar(segundo, { riotId: 'repetido#las' });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'RIOT_ID_IN_USE' });
  });

  it('guarda el Riot ID sin espacios de más ni caracteres invisibles', async () => {
    const primero = await registrar('limpio');
    const segundo = await registrar('sucio');

    // Así llega al copiarlo desde el cliente del juego.
    const res = await editar(primero, { riotId: ' \u2066Hide  on\u200b bush #KR1\u2069 ' });
    expect(await res.json()).toMatchObject({ riotId: 'Hide on bush#KR1' });

    expect((await editar(segundo, { riotId: 'Hide on bush\u3164#KR1' })).status).toBe(409);
    expect((await editar(segundo, { riotId: '     #LAS' })).status).toBe(400);
    expect((await editar(segundo, { name: ' \u200b ' })).status).toBe(400);
  });
});
