import { z } from 'zod';

import { storable } from './intake.js';

/** Of a custom form's code, in UTF-8. Images in it are data addresses, so it can be long. */
export const MAX_CODE_BYTES = 1_048_576;

/** What the code has to connect before visitors may see the form. */
export type CodeIssue = 'submit' | 'consents';

/** A look at the text only: it finds what was forgotten, not what does not work. */
export function codeIssues(code: string): CodeIssue[] {
  const issues: CodeIssue[] = [];
  if (!/showflow\s*\.\s*submit\s*\(/.test(code)) issues.push('submit');
  if (!code.includes('data-showflow-consents')) issues.push('consents');
  return issues;
}

export const codeBytes = (code: string) => new TextEncoder().encode(code).length;

export const formCodeBodySchema = z.object({
  code: z
    .string()
    .transform(storable)
    .refine((code) => codeBytes(code) <= MAX_CODE_BYTES, 'The code is too long'),
});
