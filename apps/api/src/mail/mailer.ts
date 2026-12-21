import type { Logger } from 'pino';
import nodemailer from 'nodemailer';

import type { Env } from '../env.js';

export interface MailAttachment {
  filename: string;
  content: string;
  contentType: string;
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: MailAttachment[];
}

export interface Mailer {
  /** Resolves with the message id when the transport reports one. */
  send(message: MailMessage): Promise<{ id?: string } | void>;
}

export interface SmtpOptions {
  from: string;
  host: string;
  port: number;
  secure: boolean;
  user?: string | undefined;
  password?: string | undefined;
}

export function createSmtpMailer(options: SmtpOptions): Mailer {
  const transport = nodemailer.createTransport({
    host: options.host,
    port: options.port,
    secure: options.secure,
    ...(options.user ? { auth: { user: options.user, pass: options.password ?? '' } } : {}),
  });
  return {
    async send(message) {
      const info = await transport.sendMail({ from: options.from, ...message });
      return { id: info.messageId };
    },
  };
}

/** Development fallback: logs the text body (which contains links) instead of sending. */
export function createConsoleMailer(logger: Logger): Mailer {
  return {
    async send(message) {
      logger.info({ subject: message.subject }, `[mail] ${message.subject}\n${message.text}`);
    },
  };
}

/** Test helper: keeps messages in memory. */
export function createMemoryMailer(): Mailer & { messages: MailMessage[] } {
  const messages: MailMessage[] = [];
  return {
    messages,
    async send(message) {
      messages.push(message);
    },
  };
}

/** The configured transport: SMTP, or the console in development. */
export function createMailer(env: Env, logger: Logger): Mailer {
  return env.MAIL_TRANSPORT === 'console'
    ? createConsoleMailer(logger)
    : createSmtpMailer({
        from: env.MAIL_FROM,
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        user: env.SMTP_USER,
        password: env.SMTP_PASSWORD,
      });
}
