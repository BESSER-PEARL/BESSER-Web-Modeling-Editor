/**
 * Project files in the main process: the queue of files to hand to the editor, File › Open,
 * Save / Save As, the paths this session may reveal, and the "save before quitting?" question.
 */
import fs from 'node:fs';
import path from 'node:path';
import { app, dialog, ipcMain, type BrowserWindow, type IpcMainEvent } from 'electron';

import { buildUnsavedQuery, choiceOf, unsavedDialog, validUnsaved } from '../files/unsavedChanges';
import {
  contentHash,
  PROJECT_FILE_FILTERS,
  readProjectFile,
  suggestedFileName,
  withProjectExtension,
  writeProjectFile,
} from '../files/projectFiles';
import { addRecentFile, projectForFile, setProjectFile, type SettingsStore } from '../settings/settings';
import {
  IPC,
  type OpenedProjectFile,
  type ProjectFileAssociation,
  type SaveProjectRequest,
} from '../shared/contract';

export interface ProjectFileControllerOptions {
  settings: SettingsStore;
  mainWindow: () => BrowserWindow | null;
  /** The editor listens for opened files (it said so with `rendererReady`). */
  rendererReady: () => boolean;
  /** The recent files changed: rebuild File › Open Recent. */
  recentFilesChanged: () => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  log: (message: string) => void;
}

export class ProjectFileController {
  private readonly queue: string[] = [];
  /** Paths this session opened or saved; the only ones `revealInFolder` will show. */
  private readonly knownPaths = new Set<string>();
  /** Set once the unsaved-files question was answered for this quit (or close of the window). */
  private unsavedChecked = false;
  private unsavedRequestId = 0;
  private lastOpenedPath: string | undefined;
  /** The hash of each file as this session read it, for the link `associate` records. */
  private readonly readHashes = new Map<string, string>();

  constructor(private readonly options: ProjectFileControllerOptions) {
    const settings = options.settings.get();
    for (const file of settings.recentFiles) this.knownPaths.add(file);
    for (const record of Object.values(settings.projectFiles)) this.knownPaths.add(record.path);
  }

  /** Queue files (OS open, argv, Open Recent) and hand them over once the editor listens. */
  enqueue(...files: string[]): void {
    this.queue.push(...files);
  }

  /** A new editor window must answer the unsaved-files question again. */
  resetUnsavedCheck(): void {
    this.unsavedChecked = false;
  }

  /** The question was answered for this quit (or nothing needs one). */
  get unsavedAnswered(): boolean {
    return this.unsavedChecked;
  }

  flush(): void {
    const win = this.options.mainWindow();
    if (!this.options.rendererReady() || !win) return;
    while (this.queue.length > 0) {
      const filePath = this.queue.shift()!;
      try {
        this.deliver(readProjectFile(filePath));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.options.log(`Could not open ${filePath}: ${message}`);
        void dialog.showMessageBox(win, {
          type: 'error',
          message: 'Could not open the project file',
          detail: `${filePath}\n\n${message}`,
        });
      }
    }
  }

  /**
   * Hand a file to the editor. A file already linked to a project says which one (and whether
   * the file changed since the app last wrote or read it), so the editor switches to that
   * project instead of importing a copy that would save to the same file.
   */
  deliver(file: OpenedProjectFile): void {
    this.rememberRead(file);
    this.options.mainWindow()?.webContents.send(IPC.projectFileOpened, this.withLink(file));
  }

  withLink(file: OpenedProjectFile): OpenedProjectFile {
    const linked = projectForFile(this.options.settings.get().projectFiles, file.filePath);
    if (!linked) return file;
    const fileChanged = !linked.record.fileHash || linked.record.fileHash !== contentHash(file.content);
    return { ...file, linkedProject: { projectId: linked.projectId, fileChanged } };
  }

  private rememberRead(file: OpenedProjectFile): void {
    this.rememberPath(file.filePath);
    this.lastOpenedPath = file.filePath;
    this.readHashes.set(file.filePath, contentHash(file.content));
  }

  /** File › Open from the editor: the file, remembered, or null. */
  async openFromEditor(): Promise<OpenedProjectFile | null> {
    const file = await this.openProjectDialog();
    if (!file) return null;
    this.rememberRead(file);
    return this.withLink(file);
  }

  /** File › Open from the menu: the file goes to the editor like an OS open. */
  async openFromMenu(): Promise<void> {
    const file = await this.openProjectDialog();
    if (file) this.deliver(file);
  }

  /** Later Saves of `projectId` go to a file this app opened or saved. */
  associate(association: ProjectFileAssociation): boolean {
    // Only a file this app opened or saved, for a project id of a sane shape.
    if (
      !association ||
      typeof association.projectId !== 'string' ||
      !/^[\w.:-]{1,200}$/.test(association.projectId) ||
      typeof association.filePath !== 'string' ||
      !this.knownPaths.has(association.filePath)
    ) {
      return false;
    }
    this.rememberProjectFile(
      association.projectId,
      association.filePath,
      association.fingerprint,
      this.readHashes.get(association.filePath),
    );
    return true;
  }

  reveal(filePath: unknown): string | null {
    if (typeof filePath !== 'string' || !this.knownPaths.has(filePath) || !fs.existsSync(filePath)) return null;
    return filePath;
  }

  async save(request: SaveProjectRequest): Promise<{ filePath: string } | null> {
    const win = this.options.mainWindow();
    let filePath =
      !request.saveAs && request.projectId
        ? this.options.settings.get().projectFiles[request.projectId]?.path
        : undefined;
    // A remembered file whose folder is gone (moved drive, deleted folder): ask again.
    if (filePath && !fs.existsSync(path.dirname(filePath))) filePath = undefined;
    if (!filePath) {
      const defaultDir = this.lastOpenedPath ? path.dirname(this.lastOpenedPath) : app.getPath('documents');
      const options: Electron.SaveDialogOptions = {
        title: 'Save Project',
        defaultPath: path.join(defaultDir, suggestedFileName(request.suggestedName)),
        filters: PROJECT_FILE_FILTERS,
      };
      const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return null;
      filePath = withProjectExtension(result.filePath);
    }
    writeProjectFile(filePath, request.content);
    if (request.projectId) {
      this.rememberProjectFile(request.projectId, filePath, request.fingerprint, contentHash(request.content));
    }
    this.rememberPath(filePath);
    win?.setRepresentedFilename(filePath);
    this.options.log(`Saved project to ${filePath}`);
    return { filePath };
  }

  /**
   * Before quitting (or closing the editor window): projects whose `.besser` file is out of date
   * get a Save / Don't Save / Cancel question. Resolves true to go on. Asked once per quit.
   */
  async confirmUnsaved(): Promise<boolean> {
    if (this.unsavedChecked) return true;
    const projectFiles = this.options.settings.get().projectFiles;
    const win = this.options.mainWindow();
    if (!win || win.isDestroyed() || !this.options.rendererReady() || Object.keys(projectFiles).length === 0) {
      this.unsavedChecked = true;
      return true;
    }
    const unsaved = validUnsaved(await this.askEditorForUnsaved(win, buildUnsavedQuery(projectFiles)), projectFiles);
    if (unsaved.length === 0) {
      this.unsavedChecked = true;
      return true;
    }
    const text = unsavedDialog(unsaved, projectFiles, this.options.t);
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message: text.message,
      detail: text.detail,
      buttons: text.buttons,
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    const choice = choiceOf(response);
    if (choice === 'cancel') return false;
    if (choice === 'save') {
      for (const project of unsaved) {
        const record = projectFiles[project.projectId];
        try {
          writeProjectFile(record.path, project.content);
          this.options.settings.update({
            projectFiles: setProjectFile(this.options.settings.get().projectFiles, project.projectId, {
              path: record.path,
              savedFingerprint: project.fingerprint,
              fileHash: contentHash(project.content),
            }),
          });
          this.options.log(`Saved project to ${record.path} before quitting.`);
        } catch (error) {
          this.options.log(`Could not save ${record.path}: ${String(error)}`);
          await dialog.showMessageBox(win, {
            type: 'error',
            message: this.options.t('dialogs.saveFailed'),
            detail: `${record.path}\n\n${error instanceof Error ? error.message : String(error)}`,
          });
          return false;
        }
      }
    }
    this.unsavedChecked = true;
    return true;
  }

  private rememberPath(filePath: string): void {
    this.knownPaths.add(filePath);
    const settings = this.options.settings;
    settings.update({ recentFiles: addRecentFile(settings.get().recentFiles, filePath) });
    if (process.platform !== 'linux') app.addRecentDocument(filePath);
    this.options.recentFilesChanged();
  }

  private rememberProjectFile(projectId: string, filePath: string, fingerprint?: string, fileHash?: string): void {
    const settings = this.options.settings;
    settings.update({
      projectFiles: setProjectFile(settings.get().projectFiles, projectId, {
        path: filePath,
        ...(fingerprint ? { savedFingerprint: fingerprint } : {}),
        ...(fileHash ? { fileHash } : {}),
      }),
    });
  }

  private async openProjectDialog(): Promise<OpenedProjectFile | null> {
    const win = this.options.mainWindow();
    const options: Electron.OpenDialogOptions = {
      title: 'Open Project',
      properties: ['openFile'],
      filters: PROJECT_FILE_FILTERS,
      defaultPath: this.lastOpenedPath ? path.dirname(this.lastOpenedPath) : undefined,
    };
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) return null;
    try {
      return readProjectFile(result.filePaths[0]);
    } catch (error) {
      await dialog.showMessageBox({
        type: 'error',
        message: 'Could not open the project file',
        detail: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /** The editor's list of projects that differ from their file; [] if it does not answer in time. */
  private askEditorForUnsaved(win: BrowserWindow, query: ReturnType<typeof buildUnsavedQuery>): Promise<unknown> {
    const requestId = ++this.unsavedRequestId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => done([]), 3_000);
      const onReply = (event: IpcMainEvent, id: unknown, answer: unknown) => {
        if (id !== requestId || event.sender !== win.webContents) return;
        done(answer);
      };
      const done = (answer: unknown) => {
        clearTimeout(timer);
        ipcMain.removeListener(IPC.unsavedReply, onReply);
        resolve(answer);
      };
      ipcMain.on(IPC.unsavedReply, onReply);
      win.webContents.send(IPC.unsavedQuery, requestId, query);
    });
  }
}
