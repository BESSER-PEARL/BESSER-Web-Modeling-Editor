import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';

import { isAgentReady } from '../src/backend/agentReadiness';

const servers: http.Server[] = [];
afterEach(() => servers.splice(0).forEach((s) => s.close()));

/** A stand-in for the agent's port: `handler` answers GET /health. */
async function serve(handler: (req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<number> {
  const server = http.createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

describe('agent readiness', () => {
  it('uses the agent’s /health with the local token', async () => {
    let seen: string | undefined;
    const port = await serve((req, res) => {
      seen = req.headers['x-besser-local-token'] as string | undefined;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ status: 'ok', service: 'modeling-agent' }));
    });
    expect(await isAgentReady(port, 'tok')).toBe(true);
    expect(seen).toBe('tok');
  });

  it('is not ready while the agent says it is starting, or refuses the token', async () => {
    const starting = await serve((_req, res) => {
      res.statusCode = 503;
      res.end('{"status":"starting"}');
    });
    expect(await isAgentReady(starting, 'tok')).toBe(false);
    const refused = await serve((_req, res) => {
      res.statusCode = 401;
      res.end('{"detail":"missing or invalid local token"}');
    });
    expect(await isAgentReady(refused, 'wrong')).toBe(false);
  });

  it('falls back to the socket for an older agent without /health', async () => {
    const port = await serve((_req, res) => {
      res.statusCode = 426;
      res.end('Upgrade Required');
    });
    expect(await isAgentReady(port, 'tok')).toBe(true);
  });

  it('is not ready when nothing listens', async () => {
    const port = await serve(() => undefined);
    servers.splice(0).forEach((s) => s.close());
    await new Promise((r) => setTimeout(r, 50));
    expect(await isAgentReady(port, 'tok')).toBe(false);
  });
});
