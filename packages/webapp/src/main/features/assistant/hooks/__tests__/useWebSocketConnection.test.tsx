/**
 * BESSER #815: the widget and the drawer share one socket. A surface that
 * mounts visible after the other one opened it showed "Connecting..." for as
 * long as the socket stayed up, because connect() resolves without a
 * connection event when the socket is already open.
 */

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock('../../../../shared/services/errors/reportError', () => ({ reportError: () => {} }));

import { useWebSocketConnection } from '../useWebSocketConnection';

function fakeClient(initiallyOpen: boolean) {
  const handlers = new Set<(connected: boolean) => void>();
  let open = initiallyOpen;
  let finish: (() => void) | null = null;
  return {
    get connected() {
      return open;
    },
    get connectionState() {
      return open ? 'connected' : 'connecting';
    },
    onConnection(handler: (connected: boolean) => void) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    // Like AssistantClient.connect(): already open resolves with no event.
    connect() {
      if (open) return Promise.resolve();
      return new Promise<void>((resolve) => {
        finish = () => {
          open = true;
          handlers.forEach((h) => h(true));
          resolve();
        };
      });
    },
    finishOpen() {
      finish?.();
    },
  };
}

describe('useWebSocketConnection status (#815)', () => {
  it('control: shows connected once a socket that was still connecting opens', async () => {
    const client = fakeClient(false);
    const { result } = renderHook(() => useWebSocketConnection({ assistantClient: client as any, isActive: true }));
    expect(result.current.connectionStatus).toBe('connecting');
    await act(async () => {
      client.finishOpen();
    });
    expect(result.current.connectionStatus).toBe('connected');
  });

  it('shows connected when it mounts visible while the shared socket is already open', async () => {
    const client = fakeClient(true);
    const { result } = renderHook(() => useWebSocketConnection({ assistantClient: client as any, isActive: true }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.connectionStatus).toBe('connected');
  });

  it('shows connected when it mounts hidden on an open socket and is then shown', async () => {
    const client = fakeClient(true);
    const { result, rerender } = renderHook(
      ({ active }: { active: boolean }) => useWebSocketConnection({ assistantClient: client as any, isActive: active }),
      { initialProps: { active: false } },
    );
    await act(async () => {
      await Promise.resolve();
    });
    rerender({ active: true });
    expect(result.current.connectionStatus).toBe('connected');
  });
});
