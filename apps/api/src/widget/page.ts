import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Locale } from '@showflow/shared';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Changes with the built script and styles. Browsers cache both for minutes, and an old
 * script cannot read the config of a newer API.
 */
export function assetVersion(assetsDir: string): string {
  const hash = createHash('sha256');
  try {
    for (const file of ['frame.js', 'frame.css']) {
      hash.update(readFileSync(join(assetsDir, 'assets', file)));
    }
  } catch {
    // The widget is not built (tests, API-only development).
    return 'dev';
  }
  return hash.digest('hex').slice(0, 10);
}

/**
 * HTML shell of the form iframe. Paths are relative so the page also works
 * behind a path prefix (e.g. /api/widget/f/<key>).
 */
export function framePage(params: { locale: Locale; title: string; version: string }): string {
  return `<!doctype html>
<html lang="${params.locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(params.title)}</title>
<link rel="stylesheet" href="../assets/frame.css?v=${params.version}">
</head>
<body>
<main id="app" aria-live="polite"></main>
<script src="../assets/frame.js?v=${params.version}"></script>
</body>
</html>
`;
}

/** Content Security Policy of the form iframe; frame-ancestors enforces allowed domains. */
export function frameCsp(allowedOrigins: string[]): string {
  const ancestors = allowedOrigins.length > 0 ? allowedOrigins.join(' ') : "'none'";
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "form-action 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    `frame-ancestors ${ancestors}`,
  ].join('; ');
}
