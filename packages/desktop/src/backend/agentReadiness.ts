/**
 * When the local modeling agent counts as ready.
 *
 * This is the one place to change when the agent documents a readiness signal of its own (see
 * deliverables/completion/AGENT-HANDOFF.md): `SidecarManager` calls `agentAcceptsConnections`
 * through `agentReady` and nothing else knows how readiness is decided.
 *
 * Today: BAF opens its WebSocket only after it has loaded (and, with TensorFlow, trained) its
 * classifiers, so a TCP accept on the agent's port means it can answer.
 */
import net from 'node:net';

import { LOCAL_HOST } from './urls';

export const agentAcceptsConnections = (port: number, host = LOCAL_HOST): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(1_500, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
