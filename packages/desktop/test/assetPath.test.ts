import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { resolveAssetPath } from '../src/protocol/assetPath';

const root = path.resolve('/srv/webapp');
const files = new Set(
  ['index.html', 'assets/app.js', 'images/logo.png', 'demo-agentic/index.html'].map((f) => path.join(root, f)),
);
const exists = (f: string) => files.has(f);

describe('resolveAssetPath', () => {
  it('serves index.html at the root and files by path', () => {
    expect(resolveAssetPath(root, '/', exists)).toEqual({
      kind: 'file',
      filePath: path.join(root, 'index.html'),
      spaFallback: false,
    });
    expect(resolveAssetPath(root, '/assets/app.js', exists)).toMatchObject({
      filePath: path.join(root, 'assets/app.js'),
    });
    expect(resolveAssetPath(root, '/demo-agentic/', exists)).toMatchObject({
      filePath: path.join(root, 'demo-agentic/index.html'),
    });
  });

  it('falls back to index.html for client-side routes only', () => {
    expect(resolveAssetPath(root, '/agent-config', exists)).toEqual({
      kind: 'file',
      filePath: path.join(root, 'index.html'),
      spaFallback: true,
    });
    expect(resolveAssetPath(root, '/assets/missing.js', exists)).toEqual({ kind: 'not-found' });
  });

  it('does not answer the web server API with HTML', () => {
    expect(resolveAssetPath(root, '/api/uml-agent/rate-limit/check', exists)).toEqual({ kind: 'not-found' });
  });

  it('refuses traversal, encoded traversal and bad encodings', () => {
    expect(resolveAssetPath(root, '/../etc/passwd', exists).kind).not.toBe('file');
    expect(resolveAssetPath(root, '/%2e%2e/%2e%2e/etc/passwd', exists)).toEqual({ kind: 'forbidden' });
    expect(resolveAssetPath(root, '/..%5c..%5cwindows', exists).kind).not.toBe('file');
    expect(resolveAssetPath(root, '/%E0%A4%A', exists)).toEqual({ kind: 'forbidden' });
    expect(resolveAssetPath(root, '/a%00.js', exists)).toEqual({ kind: 'forbidden' });
  });
});
