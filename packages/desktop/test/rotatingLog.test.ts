import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { RotatingLog, rotatedName } from '../src/logging/RotatingLog';

describe('RotatingLog', () => {
  it('rotates by size and keeps maxFiles old files', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'besser-log-'));
    const file = path.join(dir, 'backend.log');
    const log = new RotatingLog(file, { maxBytes: 100, maxFiles: 2 });
    for (let i = 0; i < 20; i++) log.write(`line ${i} ${'x'.repeat(30)}`);
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.existsSync(rotatedName(file, 1))).toBe(true);
    expect(fs.existsSync(rotatedName(file, 2))).toBe(true);
    expect(fs.existsSync(rotatedName(file, 3))).toBe(false);
    expect(fs.statSync(file).size).toBeLessThanOrEqual(100);
    expect(fs.readFileSync(file, 'utf8')).toContain('line 19');
    fs.rmSync(dir, { recursive: true });
  });

  it('names rotated files before the extension', () => {
    expect(rotatedName('/l/main.log', 2)).toBe('/l/main.2.log');
  });
});
