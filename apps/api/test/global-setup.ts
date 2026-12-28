/**
 * Prepares a fresh `showflow_test` database for the database-backed tests.
 *
 * Without a reachable Postgres, database tests are reported as skipped and a
 * warning is printed; they never pass silently. With REQUIRE_DB=1 (set in CI)
 * a missing database fails the run instead.
 */
import pg from 'pg';
import type { TestProject } from 'vitest/node';

import { runMigrations } from '../src/db/migrate.js';

export interface TestDbUrls {
  /** Table-owning role, for fixtures and assertions that bypass RLS. */
  ownerUrl: string;
  /** Runtime role showflow_app, subject to RLS. */
  appUrl: string;
}

declare module 'vitest' {
  export interface ProvidedContext {
    testDb: TestDbUrls | null;
    testDbSkipReason: string;
  }
}

/** Another name lets parts of the suite (vitest --shard) run at the same time. */
const TEST_DB_NAME = process.env.TEST_DB_NAME ?? 'showflow_test';
if (!/^showflow_test\w*$/.test(TEST_DB_NAME))
  throw new Error('TEST_DB_NAME must start with showflow_test');

function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.href;
}

export default async function setup(project: TestProject): Promise<void> {
  const adminUrl =
    process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://showflow:showflow@localhost:5432/postgres';
  const appPassword = process.env.TEST_APP_DB_PASSWORD ?? 'showflow_app';
  const required = process.env.REQUIRE_DB === '1';

  const admin = new pg.Client({ connectionString: adminUrl, connectionTimeoutMillis: 3000 });
  try {
    await admin.connect();
  } catch (err) {
    const host = new URL(adminUrl).host;
    const e = err as Error & { code?: string; errors?: Error[] };
    const detail = e.message || e.code || e.errors?.[0]?.message || 'connection failed';
    const reason = `no Postgres reachable at ${host} (${detail})`;
    if (required) {
      throw new Error(`REQUIRE_DB=1 but ${reason}`, { cause: err });
    }
    const line = '!'.repeat(78);
    console.warn(
      `\n${line}\n  DATABASE TESTS SKIPPED: ${reason}.\n` +
        `  Start Postgres with "pnpm db:up" to run RLS and integration tests.\n${line}\n`,
    );
    project.provide('testDb', null);
    project.provide('testDbSkipReason', reason);
    await admin.end().catch(() => undefined);
    return;
  }

  try {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB_NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${TEST_DB_NAME}`);
  } finally {
    await admin.end();
  }

  const ownerUrl = withDatabase(adminUrl, TEST_DB_NAME);
  await runMigrations(ownerUrl);

  // The migration creates showflow_app without login; give it one for tests.
  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  try {
    const { rows } = await owner.query<{ stmt: string }>(
      `SELECT format('ALTER ROLE showflow_app LOGIN PASSWORD %L', $1::text) AS stmt`,
      [appPassword],
    );
    await owner.query(rows[0]!.stmt);
  } finally {
    await owner.end();
  }

  const app = new URL(ownerUrl);
  app.username = 'showflow_app';
  app.password = appPassword;

  project.provide('testDb', { ownerUrl, appUrl: app.href });
  project.provide('testDbSkipReason', '');
}
