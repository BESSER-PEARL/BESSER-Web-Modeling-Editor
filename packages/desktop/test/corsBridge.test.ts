import { describe, expect, it } from 'vitest';

import {
  bridgeTargetsFor,
  findTarget,
  rewriteRequestHeaders,
  rewriteResponseHeaders,
} from '../src/protocol/corsBridge';

const hosted = 'https://editor.besser-pearl.org';
const target = { backendOrigin: hosted, acceptedOrigin: hosted };

describe('CORS bridge', () => {
  it('matches http and ws URLs on the bridged host only', () => {
    expect(findTarget('https://editor.besser-pearl.org/besser_api/x', [target])).toBe(target);
    expect(findTarget('wss://editor.besser-pearl.org/agent', [target])).toBe(target);
    expect(findTarget('https://evil.example/besser_api', [target])).toBeUndefined();
    expect(findTarget('https://editor.besser-pearl.org.evil.example/', [target])).toBeUndefined();
  });

  it('rewrites only the app origin on the way out', () => {
    expect(rewriteRequestHeaders({ Origin: 'app://besser', A: '1' }, target)).toEqual({ Origin: hosted, A: '1' });
    expect(rewriteRequestHeaders({ Origin: 'https://other.example' }, target)).toEqual({
      Origin: 'https://other.example',
    });
  });

  it('points the allowed origin back at the app on the way in', () => {
    expect(rewriteResponseHeaders({ 'access-control-allow-origin': [hosted] }, target)).toEqual({
      'access-control-allow-origin': ['app://besser'],
    });
    expect(rewriteResponseHeaders({ 'Access-Control-Allow-Origin': '*' }, target)).toEqual({
      'Access-Control-Allow-Origin': '*',
    });
  });

  it('bridges the hosted host when the backend or the agent is on it', () => {
    expect(
      bridgeTargetsFor(['http://127.0.0.1:19000/besser_api', 'wss://editor.besser-pearl.org/agent'], hosted),
    ).toEqual([target]);
    expect(bridgeTargetsFor(['http://127.0.0.1:19000/besser_api', 'ws://localhost:8765'], hosted)).toEqual([]);
  });
});
