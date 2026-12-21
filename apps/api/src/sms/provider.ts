import type { Logger } from 'pino';

export interface SmsMessage {
  /** E.164, e.g. +491701234567. */
  to: string;
  text: string;
}

/** Sends text messages. A real provider (EU) is added together with the hosting decision. */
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
