import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

describe('Worker', () => {
  it('GET /health responde ok sin sesión', async () => {
    const response = await SELF.fetch('https://example.com/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'ok' });
  });

  it('no revela el framework (sin cabecera x-powered-by)', async () => {
    const response = await SELF.fetch('https://example.com/health');
    expect(response.headers.has('x-powered-by')).toBe(false);
  });

  it('GET /tournaments exige sesión', async () => {
    const response = await SELF.fetch('https://example.com/tournaments');
    expect(response.status).toBe(401);
  });

  it('/live exige sesión', async () => {
    const response = await SELF.fetch('https://example.com/live?room=demo', {
      headers: { Upgrade: 'websocket' },
    });
    expect(response.status).toBe(401);
  });
});

