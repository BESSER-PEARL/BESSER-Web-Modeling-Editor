import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  projectFilesFromArgv,
  readProjectFile,
  suggestedFileName,
  withProjectExtension,
  writeProjectFile,
} from '../src/files/projectFiles';

describe('projectFilesFromArgv', () => {
  it('picks .besser files and resolves them against the working directory', () => {
    const argv = ['.', '--inspect', 'model.besser', '/abs/Other.BESSER', 'package.json', '--flag=x.besser'];
    expect(projectFilesFromArgv(argv, '/home/u')).toEqual([
      path.resolve('/home/u/model.besser'),
      path.resolve('/abs/Other.BESSER'),
    ]);
  });
});

describe('file names', () => {
  it('suggests a safe .besser name', () => {
    expect(suggestedFileName('My project!')).toBe('My_project_.besser');
    expect(suggestedFileName('')).toBe('project.besser');
    expect(suggestedFileName('x.json')).toBe('x.besser');
  });

  it('adds the extension when the dialog did not', () => {
    expect(withProjectExtension('/a/b')).toBe('/a/b.besser');
    expect(withProjectExtension('/a/b.json')).toBe('/a/b.json');
  });
});

describe('read and write', () => {
  it('round-trips a project and rejects bad files', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'besser-files-'));
    const file = path.join(dir, 'p.besser');
    writeProjectFile(file, JSON.stringify({ project: { name: 'p' } }));
    expect(readProjectFile(file)).toMatchObject({ filePath: file, name: 'p.besser' });
    expect(() => writeProjectFile(file, 'not json')).toThrow();
    fs.writeFileSync(path.join(dir, 'x.txt'), '{}');
    expect(() => readProjectFile(path.join(dir, 'x.txt'))).toThrow(/Not a project file/);
    fs.writeFileSync(path.join(dir, 'bad.besser'), 'nope');
    expect(() => readProjectFile(path.join(dir, 'bad.besser'))).toThrow();
    fs.rmSync(dir, { recursive: true });
  });
});
