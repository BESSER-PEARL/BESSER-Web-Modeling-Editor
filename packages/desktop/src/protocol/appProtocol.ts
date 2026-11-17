/**
 * The `app://` scheme. The packaged webapp is served from `app://besser/` and the desktop's own
 * pages from `app://desktop/`, instead of `file://`: a standard, secure scheme gives the
 * webapp a real origin (localStorage, fetch, CORS, history routing all behave as on the web)
 * and lets us attach a Content-Security-Policy to every response.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { net, protocol, type Session } from 'electron';

import { APP_HOST, APP_SCHEME, DESKTOP_PAGES_HOST } from '../shared/contract';
import { resolveAssetPath } from './assetPath';

/** Must run before `app.whenReady()`. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
        codeCache: true,
      },
    },
  ]);
}

export interface AppProtocolOptions {
  /** Directory holding the webapp build (index.html at its root). */
  webappRoot: string;
  /** Directory holding settings.html, about.html, splash.html and their assets. */
  pagesRoot: string;
  /** CSP for webapp responses; read per request because the backend URL can change. */
  webappCsp: () => string;
  pagesCsp: string;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
};

const isFile = (file: string): boolean => {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
};

export function handleAppProtocol(session: Session, options: AppProtocolOptions): void {
  session.protocol.handle(APP_SCHEME, async (request) => {
    const url = new URL(request.url);
    const isWebapp = url.host === APP_HOST;
    const isPages = url.host === DESKTOP_PAGES_HOST;
    if (!isWebapp && !isPages) return new Response('Not found', { status: 404 });
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return new Response('Method not allowed', { status: 405 });

    const root = isWebapp ? options.webappRoot : options.pagesRoot;
    const resolved = resolveAssetPath(root, url.pathname, isFile);
    if (resolved.kind === 'forbidden') return new Response('Forbidden', { status: 403 });
    if (resolved.kind === 'not-found') {
      return new Response(JSON.stringify({ detail: 'Not found' }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      });
    }

    const fileResponse = await net.fetch(pathToFileURL(resolved.filePath).toString());
    const headers = new Headers(fileResponse.headers);
    const mime = MIME_TYPES[path.extname(resolved.filePath).toLowerCase()];
    // Module scripts are refused without a JavaScript MIME type, so do not rely on sniffing.
    if (mime) headers.set('content-type', mime);
    const isHtml = resolved.filePath.endsWith('.html');
    if (isHtml) {
      headers.set('content-security-policy', isWebapp ? options.webappCsp() : options.pagesCsp);
      headers.set('cache-control', 'no-cache');
    }
    headers.set('x-content-type-options', 'nosniff');
    headers.set('referrer-policy', 'strict-origin-when-cross-origin');
    return new Response(fileResponse.body, { status: fileResponse.status, headers });
  });
}
