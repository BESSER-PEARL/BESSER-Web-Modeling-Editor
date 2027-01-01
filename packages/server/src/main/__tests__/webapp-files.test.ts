/** Every asset was sent with `max-age=0`, so each visit asked the server again about files that never change. */
import fs from 'fs';
import { AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import express from 'express';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { webappFiles } from '../webapp-files';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'webapp-files-'));
let server: ReturnType<ReturnType<typeof express>['listen']>;

beforeAll(async () => {
  fs.mkdirSync(path.join(root, 'assets'));
  for (const file of ['index.html', 'theme-init.js', 'assets/index-BJ7ZdJGW.js']) fs.writeFileSync(path.join(root, file), file);
  const app = express();
  app.use(webappFiles(root));
  app.get('/*', (_req, res) => res.sendFile(path.join(root, 'index.html')));
  await new Promise<void>((resolve) => {
    server = app.listen(0, resolve);
  });
});
afterAll(() => {
  server.close();
  fs.rmSync(root, { recursive: true });
});

const cacheControl = async (url: string) =>
  (await fetch(`http://localhost:${(server.address() as AddressInfo).port}${url}`)).headers.get('cache-control');

it('lets the browser keep a file with a content hash in its name', async () => {
  expect(await cacheControl('/assets/index-BJ7ZdJGW.js')).toBe('public, max-age=31536000, immutable');
});

// The last one is a file of an older build: the page is sent in its place and must not be kept under that name.
it.each(['/', '/index.html', '/theme-init.js', '/assets/index-old.js'])('has the browser check %s on every visit', async (url) => {
  expect(await cacheControl(url)).toBe('public, max-age=0');
});
