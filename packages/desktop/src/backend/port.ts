import net from 'node:net';

export type PortProbe = (port: number, host: string) => Promise<boolean>;

/** True when `host:port` can be bound right now. */
export const isPortFree: PortProbe = (port, host) =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.listen({ port, host, exclusive: true }, () => {
      server.close(() => resolve(true));
    });
  });

/** A port the OS considers free (bind to 0, read it back, release it). */
export const ephemeralPort = (host: string): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen({ port: 0, host }, () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => (port > 0 ? resolve(port) : reject(new Error('Could not read the ephemeral port'))));
    });
  });

export interface PickPortOptions {
  host?: string;
  /** Ports to try first, in order; the OS picks one when none is free. */
  preferred?: number[];
  probe?: PortProbe;
  fallback?: (host: string) => Promise<number>;
}

/**
 * Pick a port for the local backend. The preferred ports keep the URL stable across launches
 * (the renderer's localStorage does not care, but logs and bookmarks do); there is a small
 * race between picking and the backend binding, which a failed start reports as a crash and
 * the restart picks again.
 */
export async function pickFreePort(options: PickPortOptions = {}): Promise<number> {
  const host = options.host ?? '127.0.0.1';
  const probe = options.probe ?? isPortFree;
  for (const port of options.preferred ?? []) {
    if (Number.isInteger(port) && port > 0 && port < 65536 && (await probe(port, host))) return port;
  }
  return (options.fallback ?? ephemeralPort)(host);
}
