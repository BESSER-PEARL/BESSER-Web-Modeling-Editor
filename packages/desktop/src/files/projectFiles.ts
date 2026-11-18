/**
 * `.besser` project files. A `.besser` file is the webapp's JSON project export (the envelope
 * built by `buildProjectExportEnvelope`), so files saved by the desktop app import in the web
 * editor and vice versa (`.json` exports open too).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import type { OpenedProjectFile } from '../shared/contract';
import { PROJECT_FILE_EXTENSION } from '../shared/contract';

export const MAX_PROJECT_FILE_BYTES = 50 * 1024 * 1024;
export const OPENABLE_EXTENSIONS = [PROJECT_FILE_EXTENSION, 'json'];

export const PROJECT_FILE_FILTERS = [
  { name: 'BESSER project', extensions: [PROJECT_FILE_EXTENSION] },
  { name: 'JSON project export', extensions: ['json'] },
];

const hasExtension = (file: string, extensions: string[]): boolean =>
  extensions.includes(path.extname(file).slice(1).toLowerCase());

/**
 * Project files named on a command line (Windows/Linux file association, second instance).
 * Only `.besser` files: a stray `.json` argument is more likely a tool's config than a project.
 */
export function projectFilesFromArgv(argv: string[], cwd: string = process.cwd()): string[] {
  return argv
    .filter((arg) => !arg.startsWith('-') && hasExtension(arg, [PROJECT_FILE_EXTENSION]))
    .map((arg) => path.resolve(cwd, arg));
}

/** `My project!` → `My_project_.besser` (same rule as the webapp's JSON export). */
export function suggestedFileName(name: string): string {
  const base = name.replace(/\.(besser|json)$/i, '').replace(/[^a-z0-9]/gi, '_') || 'project';
  return `${base}.${PROJECT_FILE_EXTENSION}`;
}

/** Ensure a save path ends with a project extension (Linux dialogs do not add one). */
export function withProjectExtension(file: string): string {
  return hasExtension(file, OPENABLE_EXTENSIONS) ? file : `${file}.${PROJECT_FILE_EXTENSION}`;
}

export function readProjectFile(filePath: string): OpenedProjectFile {
  if (!hasExtension(filePath, OPENABLE_EXTENSIONS)) {
    throw new Error(`Not a project file: ${path.basename(filePath)}`);
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) throw new Error(`Not a file: ${filePath}`);
  if (stat.size > MAX_PROJECT_FILE_BYTES) throw new Error(`Project file is too large (${stat.size} bytes).`);
  const content = fs.readFileSync(filePath, 'utf8');
  JSON.parse(content); // fail here, with the path, rather than in the renderer
  return { filePath, name: path.basename(filePath), content };
}

export function writeProjectFile(filePath: string, content: string): void {
  if (Buffer.byteLength(content) > MAX_PROJECT_FILE_BYTES) throw new Error('Project is too large to save.');
  JSON.parse(content);
  const tmp = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, filePath);
}

/** SHA-256 of a project file's text: what the app wrote or read, to tell an edit made elsewhere. */
export function contentHash(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}
