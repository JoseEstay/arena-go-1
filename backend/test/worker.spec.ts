import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

describe('Worker', () => {
  it('GET /health responde ok sin sesión', async () => {
    const response = await SELF.fetch('https://example.com/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'ok' });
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

