import { createHmac } from 'node:crypto';

/**
 * Signing secret of one webhook, derived from the server key. Nothing secret is stored;
 * raising the version gives a new secret.
 */
export function webhookSecret(key: string, webhookId: string, version: number): string {
  const digest = createHmac('sha256', key).update(`webhook:${webhookId}:${version}`);
  return `whsec_${digest.digest('base64url')}`;
}

/** Signature header over the timestamp (seconds) and the exact body. */
export function signature(secret: string, timestamp: number, body: string): string {
  const digest = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return `t=${timestamp},v1=${digest}`;
}
