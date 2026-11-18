import { describe, expect, it } from 'vitest';

import {
  MAX_PROJECT_FILES,
  normalizeProjectFiles,
  normalizeSettings,
  projectForFile,
  setProjectFile,
} from '../src/settings/settings';
import { contentHash } from '../src/files/projectFiles';
import { buildUnsavedQuery, choiceOf, unsavedDialog, validUnsaved } from '../src/files/unsavedChanges';
import { translate } from '../src/i18n/desktopI18n';

const abs = (name: string) => (process.platform === 'win32' ? `C:\\p\\${name}` : `/p/${name}`);

describe('project files across restarts', () => {
  it('keeps valid project → file records and drops the rest', () => {
    expect(
      normalizeProjectFiles({
        'p-1': { path: abs('a.besser'), savedFingerprint: 'abcdef0123456789' },
        'p 2': { path: abs('b.besser') },
        p3: { path: 'relative.besser' },
        p4: { path: abs('c.besser'), savedFingerprint: 'NOT-HEX' },
        p5: 'nope',
      }),
    ).toEqual({ 'p-1': { path: abs('a.besser'), savedFingerprint: 'abcdef0123456789' }, p4: { path: abs('c.besser') } });
    expect(normalizeProjectFiles([1, 2])).toEqual({});
    expect(normalizeSettings({}).projectFiles).toEqual({});
  });

  it('puts the latest project first and caps the list', () => {
    let files = {};
    for (let i = 0; i < MAX_PROJECT_FILES + 5; i += 1) files = setProjectFile(files, `p${i}`, { path: abs(`${i}.besser`) });
    const ids = Object.keys(files);
    expect(ids).toHaveLength(MAX_PROJECT_FILES);
    expect(ids[0]).toBe(`p${MAX_PROJECT_FILES + 4}`);
    expect(ids).not.toContain('p0');
    files = setProjectFile(files, 'p10', { path: abs('moved.besser'), savedFingerprint: 'aaaaaaaa' });
    expect(Object.keys(files)[0]).toBe('p10');
    expect((files as Record<string, unknown>).p10).toEqual({ path: abs('moved.besser'), savedFingerprint: 'aaaaaaaa' });
  });

  it('links one project per file: a new link to the same path replaces the old one', () => {
    let files = setProjectFile({}, 'old', { path: abs('shared.besser') });
    files = setProjectFile(files, 'other', { path: abs('other.besser') });
    files = setProjectFile(files, 'new', { path: abs('shared.besser') });
    expect(Object.keys(files)).toEqual(['new', 'other']);
    expect(projectForFile(files, abs('shared.besser'))?.projectId).toBe('new');
    expect(projectForFile(files, abs('nowhere.besser'))).toBeNull();
  });

  it('keeps the hash of what the app last wrote or read, and only a well-formed one', () => {
    const hash = contentHash('{"a":1}');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(contentHash('{"a":2}')).not.toBe(hash);
    expect(
      normalizeProjectFiles({ a: { path: abs('a.besser'), fileHash: hash }, b: { path: abs('b.besser'), fileHash: 'xyz' } }),
    ).toEqual({ a: { path: abs('a.besser'), fileHash: hash }, b: { path: abs('b.besser') } });
  });
});

describe('save before quit', () => {
  const files = {
    a: { path: abs('a.besser'), savedFingerprint: '11111111' },
    b: { path: abs('b.besser') },
  };

  it('asks the editor about every project with a file', () => {
    expect(buildUnsavedQuery(files)).toEqual({
      projects: [{ projectId: 'a', savedFingerprint: '11111111' }, { projectId: 'b' }],
    });
  });

  it('trusts only well-formed answers for known projects that really changed', () => {
    const answer = [
      { projectId: 'a', name: 'A', fingerprint: '22222222', content: '{}' },
      { projectId: 'a', name: 'A', fingerprint: '11111111', content: '{}' },
      { projectId: 'zzz', name: 'Z', fingerprint: '3', content: '{}' },
      { projectId: 'b', name: 'B', fingerprint: '4' },
      null,
    ];
    expect(validUnsaved(answer, files)).toEqual([{ projectId: 'a', name: 'A', fingerprint: '22222222', content: '{}' }]);
    expect(validUnsaved('nope', files)).toEqual([]);
  });

  it('names the project and its file, and maps the buttons', () => {
    const one = unsavedDialog([{ projectId: 'a', name: 'Library', fingerprint: 'x', content: '' }], files, (k, v) =>
      translate('en', k, v),
    );
    expect(one.message).toContain('"Library"');
    expect(one.detail).toContain(abs('a.besser'));
    expect(one.buttons).toEqual(['Save', "Don't Save", 'Cancel']);
    const de = unsavedDialog([{ projectId: 'a', name: 'L', fingerprint: 'x', content: '' }], files, (k, v) => translate('de', k, v));
    expect(de.buttons).toEqual(['Speichern', 'Nicht speichern', 'Abbrechen']);
    expect([0, 1, 2, -1].map(choiceOf)).toEqual(['save', 'discard', 'cancel', 'cancel']);
  });
});
