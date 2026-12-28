import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

import { assetVersion, framePage } from './page.js';

it('links the assets with a version that follows their content', () => {
  const dir = mkdtempSync(join(tmpdir(), 'showflow-widget-'));
  expect(assetVersion(dir)).toBe('dev');
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'assets/frame.css'), 'a{}');
  writeFileSync(join(dir, 'assets/frame.js'), '1');
  writeFileSync(join(dir, 'assets/bridge.js'), '1');
  const first = assetVersion(dir);
  writeFileSync(join(dir, 'assets/frame.js'), '2');
  const second = assetVersion(dir);
  expect(first).toMatch(/^[0-9a-f]{10}$/);
  expect(second).not.toBe(first);
  writeFileSync(join(dir, 'assets/bridge.js'), '2');
  expect(assetVersion(dir)).not.toBe(second);

  const page = framePage({ locale: 'de', title: 'Weber', version: second });
  expect(page).toContain(`src="../assets/frame.js?v=${second}"`);
  expect(page).toContain(`href="../assets/frame.css?v=${second}"`);
});
