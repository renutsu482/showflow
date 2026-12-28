import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CODE_SANDBOX, type Locale } from '@showflow/shared';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Changes with the built script and styles. Browsers cache both for minutes, and an old
 * script cannot read the config of a newer API.
 */
export function assetVersion(assetsDir: string): string {
  const hash = createHash('sha256');
  try {
    for (const file of ['frame.js', 'frame.css', 'bridge.js']) {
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

/**
 * The page that runs a custom form's code. It comes without the code: the form page around it
 * sends that by message, for the live form as for the editor's preview.
 */
export const customPage = (params: { locale: Locale; scriptUrl: string }): string =>
  `<!doctype html>
<html lang="${params.locale}">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex">
<script src="${escapeHtml(params.scriptUrl)}"></script>
</head>
<body></body>
</html>
`;

/**
 * The sandbox is part of the header too, so the page is just as isolated when someone opens its
 * address directly. The code can show images and run, but not reach the network.
 */
export const customCsp = (params: {
  ancestors: string[];
  apiOrigin: string;
  images: string[];
}): string =>
  [
    `sandbox ${CODE_SANDBOX}`,
    "default-src 'none'",
    `script-src 'unsafe-inline' ${params.apiOrigin}`,
    "style-src 'unsafe-inline'",
    ['img-src data:', ...params.images].join(' '),
    'font-src data:',
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    ['frame-ancestors', params.apiOrigin, ...params.ancestors].join(' '),
  ].join('; ');
