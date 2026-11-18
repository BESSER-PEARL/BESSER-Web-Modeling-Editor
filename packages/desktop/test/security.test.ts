import { describe, expect, it } from 'vitest';

import { allowedMainOrigins, buildWebappCsp, isInternalUrl, isSafeExternalUrl, originOf } from '../src/window/security';

describe('navigation policy', () => {
  it('computes origins for app:// and web URLs', () => {
    expect(originOf('app://besser/agent-config?x=1')).toBe('app://besser');
    expect(originOf('https://editor.besser-pearl.org/a')).toBe('https://editor.besser-pearl.org');
    expect(originOf('not a url')).toBeNull();
  });

  it('keeps navigation inside the app origin (and the dev server in dev)', () => {
    expect(isInternalUrl('app://besser/project-settings', allowedMainOrigins())).toBe(true);
    expect(isInternalUrl('app://evil/x', allowedMainOrigins())).toBe(false);
    expect(isInternalUrl('https://github.com/login', allowedMainOrigins())).toBe(false);
    expect(isInternalUrl('http://localhost:8080/x', allowedMainOrigins('http://localhost:8080'))).toBe(true);
    expect(isInternalUrl('http://localhost:8081/x', allowedMainOrigins('http://localhost:8080'))).toBe(false);
  });

  it('only opens web and mail links externally', () => {
    expect(isSafeExternalUrl('https://besser.readthedocs.io')).toBe(true);
    expect(isSafeExternalUrl('mailto:info@example.org')).toBe(true);
    expect(isSafeExternalUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalUrl('smb://share/x')).toBe(false);
  });
});

describe('buildWebappCsp', () => {
  it('allows no inline script and lists the backend and agent origins', () => {
    const csp = buildWebappCsp({
      backendUrl: 'https://editor.besser-pearl.org/besser_api',
      agentWsUrl: 'wss://editor.besser-pearl.org/agent',
    });
    const scriptSrc = csp.split('; ').find((d) => d.startsWith('script-src'))!;
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
    const connect = csp.split('; ').find((d) => d.startsWith('connect-src'))!;
    expect(connect).toContain('https://editor.besser-pearl.org');
    expect(connect).toContain('wss://editor.besser-pearl.org');
    expect(connect).not.toContain('localhost:*');
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it('loads styles and fonts from the app and the GUI editor icon font only (fonts are self-hosted)', () => {
    const csp = buildWebappCsp({ backendUrl: 'http://127.0.0.1:19000/besser_api', agentWsUrl: 'ws://127.0.0.1:19010' });
    const icons = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/4.7.0/';
    expect(csp).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(csp).toContain(`style-src 'self' 'unsafe-inline' ${icons};`);
    expect(csp).toContain(`font-src 'self' data: ${icons};`);
  });

  it('opens loopback ports for a local backend', () => {
    const csp = buildWebappCsp({
      backendUrl: 'http://127.0.0.1:19000/besser_api',
      agentWsUrl: 'wss://editor.besser-pearl.org/agent',
    });
    expect(csp).toContain('http://127.0.0.1:19000');
    expect(csp).toContain('ws://127.0.0.1:19000');
  });
});
