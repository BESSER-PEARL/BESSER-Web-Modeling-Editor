/**
 * Reopening a project's file (Open Recent, OS open, argv) points the editor at the project
 * already linked to it, and says whether the file changed since the app last wrote or read it.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getPath: () => os.tmpdir(), addRecentDocument: vi.fn() },
  dialog: { showSaveDialog: vi.fn(), showOpenDialog: vi.fn(), showMessageBox: vi.fn() },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
}));

import { ProjectFileController } from '../src/app/projectFileController';
import { SettingsStore } from '../src/settings/settings';
import { IPC, type OpenedProjectFile } from '../src/shared/contract';

let dir: string;
let sent: OpenedProjectFile[];
let settings: SettingsStore;
let controller: ProjectFileController;

const envelope = (name: string) => JSON.stringify({ version: '2.0.0', project: { id: 'p1', name, diagrams: {} } });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'besser-pfc-'));
  sent = [];
  settings = new SettingsStore(path.join(dir, 'settings.json'));
  const win = {
    isDestroyed: () => false,
    setRepresentedFilename: vi.fn(),
    webContents: { send: (channel: string, file: OpenedProjectFile) => channel === IPC.projectFileOpened && sent.push(file) },
  };
  controller = new ProjectFileController({
    settings,
    mainWindow: () => win as never,
    rendererReady: () => true,
    recentFilesChanged: vi.fn(),
    t: (key) => key,
    log: vi.fn(),
  });
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('ProjectFileController', () => {
  it('imports a file no project is linked to', () => {
    const file = path.join(dir, 'new.besser');
    fs.writeFileSync(file, envelope('New'));
    controller.enqueue(file);
    controller.flush();
    expect(sent).toHaveLength(1);
    expect(sent[0].linkedProject).toBeUndefined();
  });

  it('points a saved project file back at its project, unchanged', async () => {
    const file = path.join(dir, 'Library.besser');
    // A project with a file saves there without a dialog.
    settings.update({ projectFiles: { p1: { path: file } } });
    await controller.save({ projectId: 'p1', suggestedName: 'Library', content: envelope('Library'), fingerprint: 'abcdef01' });
    expect(settings.get().projectFiles.p1.fileHash).toMatch(/^[0-9a-f]{64}$/);

    controller.enqueue(file);
    controller.flush();
    expect(sent[0].linkedProject).toEqual({ projectId: 'p1', fileChanged: false });
  });

  it('says when the file changed since the app wrote it', async () => {
    const file = path.join(dir, 'Library.besser');
    settings.update({ projectFiles: { p1: { path: file } } });
    await controller.save({ projectId: 'p1', suggestedName: 'Library', content: envelope('Library') });
    fs.writeFileSync(file, envelope('Library, edited elsewhere'));
    controller.enqueue(file);
    controller.flush();
    expect(sent[0].linkedProject).toEqual({ projectId: 'p1', fileChanged: true });
  });

  it('records what it read when the editor links an opened file to a project', () => {
    const file = path.join(dir, 'Shared.besser');
    fs.writeFileSync(file, envelope('Shared'));
    controller.enqueue(file);
    controller.flush();
    expect(controller.associate({ projectId: 'p9', filePath: file })).toBe(true);
    expect(controller.associate({ projectId: 'p9', filePath: path.join(dir, 'unknown.besser') })).toBe(false);
    controller.enqueue(file);
    controller.flush();
    expect(sent[1].linkedProject).toEqual({ projectId: 'p9', fileChanged: false });
  });
});
