import { describe, expect, it, vi } from 'vitest';

import { createSevenSms } from './provider.js';

const reply = (body: unknown, status = 200) =>
  vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));

const MESSAGE = { to: '+491701234567', text: 'Neue Anfrage' };

describe('seven.io SMS', () => {
  it('sends the message and returns the provider id', async () => {
    const post = reply({ success: '100', messages: [{ id: '77', success: true }] });
    const sms = createSevenSms('key-1', 'Showflow', post);
    expect(await sms.send(MESSAGE)).toEqual({ id: '77' });
    const [url, init] = post.mock.calls[0]!;
    expect(url).toBe('https://gateway.seven.io/api/sms');
    expect(init?.headers).toMatchObject({ 'X-Api-Key': 'key-1', Accept: 'application/json' });
    expect(String(init?.body)).toBe('to=%2B491701234567&from=Showflow&text=Neue+Anfrage');
  });

  it('fails with the code only, never with the number or the text', async () => {
    for (const post of [
      reply({ success: '500', messages: [] }),
      reply({ success: '100', messages: [{ id: null, success: false, error: '202' }] }),
      reply('900'),
      reply({}, 503),
    ]) {
      const error = await createSevenSms('k', 's', post)
        .send(MESSAGE)
        .catch((e: Error) => e);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toMatch(/491701234567|Anfrage/);
    }
  });
});
