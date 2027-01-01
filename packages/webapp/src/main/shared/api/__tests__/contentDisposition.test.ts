import { describe, expect, it } from 'vitest';

import { filenameFromContentDisposition } from '../contentDisposition';

describe('filenameFromContentDisposition', () => {
  it.each([
    ['attachment; filename="a b.ttl"', 'a b.ttl'],
    ['attachment; filename=plain.owl', 'plain.owl'],
    ['attachment; filename=plain.owl; size=3', 'plain.owl'],
    ["attachment; filename=\"Etudiant.ttl\"; filename*=UTF-8''%C3%89tudiant.ttl", 'Étudiant.ttl'],
    ["attachment; filename=\"plain.ttl\"; filename*=UTF-8''%E0%A4%A", 'plain.ttl'],
    ['attachment', null],
    [null, null],
  ])('%s -> %s', (header, expected) => {
    expect(filenameFromContentDisposition(header)).toBe(expected);
  });
});
