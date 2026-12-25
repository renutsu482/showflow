import type { Logger } from 'pino';

export interface SmsMessage {
  /** E.164, e.g. +491701234567. */
  to: string;
  text: string;
}

/** Sends text messages. */
export interface SmsProvider {
  /** Resolves with the provider's message id once the provider accepted the message. */
  send(message: SmsMessage): Promise<{ id: string }>;
}

/** Development: logs the message instead of sending it. */
export function createConsoleSms(logger: Logger, sender: string): SmsProvider {
  let counter = 0;
  return {
    async send(message) {
      counter += 1;
      logger.info({ sender }, `[sms] ${message.text}`);
      return { id: `console-${counter}` };
    },
  };
}

/**
 * seven.io (Germany). Errors carry only the provider's code: they are stored with the job
 * and must not contain the number or the text.
 */
export function createSevenSms(
  apiKey: string,
  sender: string,
  post: typeof fetch = fetch,
): SmsProvider {
  return {
    async send({ to, text }) {
      const res = await post('https://gateway.seven.io/api/sms', {
        method: 'POST',
        headers: { 'X-Api-Key': apiKey, Accept: 'application/json' },
        body: new URLSearchParams({ to, from: sender, text }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`SMS provider answered ${res.status}`);
      // A refused key is answered with a bare code instead of an object.
      const body = (await res.json()) as {
        success?: string;
        messages?: Array<{ id?: string | null; success?: boolean; error?: string | null }>;
      };
      const [message] = body.messages ?? [];
      if (body.success !== '100' || !message?.success || !message.id) {
        const code = message?.error ?? body.success ?? String(body);
        throw new Error(`SMS provider refused the message (${code})`);
      }
      return { id: String(message.id) };
    },
  };
}

/** Tests: keeps messages in memory. */
export function createMemorySms(): SmsProvider & { messages: SmsMessage[] } {
  const messages: SmsMessage[] = [];
  return {
    messages,
    async send(message) {
      messages.push(message);
      return { id: `memory-${messages.length}` };
    },
  };
}
