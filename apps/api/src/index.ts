import { createApp } from './app.js';
import { createDb } from './db/client.js';
import { parseEnv } from './env.js';
import { createLogger } from './lib/logger.js';
import { createConsoleMailer, createSmtpMailer } from './mail/mailer.js';

const env = parseEnv();
const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.NODE_ENV === 'development' });
const dbHandle = createDb(env.DATABASE_URL);
const mailer =
  env.MAIL_TRANSPORT === 'console'
    ? createConsoleMailer(logger)
    : createSmtpMailer({
        from: env.MAIL_FROM,
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        user: env.SMTP_USER,
        password: env.SMTP_PASSWORD,
      });

const app = createApp({ env, db: dbHandle.db, mailer, logger });

const server = app.listen(env.PORT, env.HOST, () => {
  logger.info(`api listening on http://${env.HOST}:${env.PORT} (${env.NODE_ENV})`);
});

function shutdown(signal: NodeJS.Signals): void {
  logger.info(`received ${signal}, shutting down`);
  server.close((err) => {
    void dbHandle.close().finally(() => {
      if (err) {
        logger.error({ err }, 'error while closing server');
        process.exit(1);
      }
      process.exit(0);
    });
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
