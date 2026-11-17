import net from 'node:net';
import { describe, expect, it } from 'vitest';

import { isPortFree, pickFreePort } from '../src/backend/port';

describe('pickFreePort', () => {
  it('returns the first free preferred port', async () => {
    const free = new Set([19001, 19002]);
    const port = await pickFreePort({
      preferred: [19000, 19001, 19002],
      probe: async (p) => free.has(p),
      fallback: async () => 1,
    });
    expect(port).toBe(19001);
  });

  it('falls back to an OS-assigned port when no preferred port is free', async () => {
    const port = await pickFreePort({ preferred: [19000], probe: async () => false, fallback: async () => 45678 });
    expect(port).toBe(45678);
  });

  it('ignores invalid preferred ports', async () => {
    const probed: number[] = [];
    await pickFreePort({
      preferred: [0, -1, 70000, 1.5],
      probe: async (p) => (probed.push(p), false),
      fallback: async () => 1,
    });
    expect(probed).toEqual([]);
  });

  it('really finds a bindable port and detects a taken one', async () => {
    const port = await pickFreePort();
    expect(port).toBeGreaterThan(0);
    const server = net.createServer();
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', () => resolve()));
    try {
      expect(await isPortFree(port, '127.0.0.1')).toBe(false);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
    expect(await isPortFree(port, '127.0.0.1')).toBe(true);
  });
});
