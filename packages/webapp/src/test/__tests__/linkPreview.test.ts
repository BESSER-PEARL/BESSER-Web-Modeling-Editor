import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const webapp = path.resolve(__dirname, '../../..');
const page = new DOMParser().parseFromString(readFileSync(path.join(webapp, 'index.html'), 'utf-8'), 'text/html');

/** Open Graph tags are found by `property`, the others by `name`. */
const content = (tag: string): string => {
  const attribute = tag.startsWith('og:') ? 'property' : 'name';
  return page.querySelector(`meta[${attribute}="${tag}"]`)?.getAttribute('content') ?? '';
};

describe('link preview of the editor', () => {
  it('has a title and one sentence', () => {
    expect(content('og:title')).toBe('BESSER: draw a model, get a working app');
    expect(page.title).toBe(content('og:title'));
    expect(content('og:description')).toMatch(/FastAPI.*React.*Django/);
    expect(content('description')).toBe(content('og:description'));
  });

  it('names the public page and asks for the large card', () => {
    expect(content('og:url')).toBe('https://editor.besser-pearl.org/');
    expect(content('og:type')).toBe('website');
    expect(content('twitter:card')).toBe('summary_large_image');
  });

  // The server answers a missing file with the page itself, so a wrong path would go unnoticed.
  it('points to a 1200 x 630 PNG that is published with the page', () => {
    const url = content('og:image');
    expect(url).toMatch(/^https:\/\/editor\.besser-pearl\.org\/images\//);

    const file = path.join(webapp, 'assets', new URL(url).pathname);
    expect(existsSync(file)).toBe(true);
    const png = readFileSync(file);
    expect(png.toString('latin1', 1, 4)).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(png.length).toBeLessThan(300_000);
  });
});

describe('search engines and AI crawlers', () => {
  // The same build runs on test servers, and the server answers every route with this page.
  it('names the public editor as the one page to index', () => {
    expect(page.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://editor.besser-pearl.org/');
  });

  it('says what BESSER is without JavaScript', () => {
    expect(page.querySelector('noscript')?.textContent).toMatch(/open-source low-code editor/);
  });

  // Without these files the server answers with the page itself.
  it('publishes robots.txt and the sitemap it points to', () => {
    const robots = readFileSync(path.join(webapp, 'assets/robots.txt'), 'utf-8');
    const sitemapUrl = robots.match(/^Sitemap: (.+)$/m)?.[1] ?? '';
    expect(sitemapUrl).toMatch(/^https:\/\/editor\.besser-pearl\.org\//);
    expect(readFileSync(path.join(webapp, 'assets', new URL(sitemapUrl).pathname), 'utf-8')).toContain(
      '<loc>https://editor.besser-pearl.org/</loc>',
    );
  });
});
