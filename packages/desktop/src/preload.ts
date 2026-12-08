/**
 * Preload for the main editor window. Runs sandboxed with context isolation, so it may only
 * `require('electron')`; it is bundled on its own (no shared chunks) by scripts/build.mjs.
 *
 * It exposes one narrow, typed object, `window.besserDesktop` (see BesserDesktopApi): no raw
 * ipcRenderer, no Node. Every listener wrapper strips the IpcRendererEvent so the page never
 * sees `event.sender`.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

import {
  IPC,
  type BackendStatus,
  type BesserDesktopApi,
  type DesktopRuntime,
  type MenuCommand,
  type OpenedProjectFile,
  type ProjectFileAssociation,
  type SaveProjectRequest,
  type UnsavedProject,
  type UnsavedQuery,
} from './shared/contract';

const runtime = ipcRenderer.sendSync(IPC.runtimeSync) as DesktopRuntime;

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, payload: T) => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

let announcedReady = false;

const api: BesserDesktopApi = {
  isDesktop: true,
  runtime: Object.freeze({ ...runtime }),
  getRuntimeInfo: () => ipcRenderer.invoke(IPC.getRuntimeInfo),
  getAppVersion: () => ipcRenderer.invoke(IPC.getAppVersion),
  getBackendStatus: () => ipcRenderer.invoke(IPC.getBackendStatus),
  onBackendStatus: (listener: (status: BackendStatus) => void) => subscribe(IPC.backendStatus, listener),
  openProjectFile: () => ipcRenderer.invoke(IPC.openProjectFile),
  saveProjectFile: (request: SaveProjectRequest) =>
    ipcRenderer.invoke(IPC.saveProjectFile, {
      projectId: typeof request?.projectId === 'string' ? request.projectId : undefined,
      suggestedName: String(request?.suggestedName ?? 'project'),
      content: String(request?.content ?? ''),
      saveAs: request?.saveAs === true,
      fingerprint: typeof request?.fingerprint === 'string' ? request.fingerprint : undefined,
    }),
  associateProjectFile: (association: ProjectFileAssociation) =>
    ipcRenderer.invoke(IPC.associateProjectFile, {
      projectId: String(association?.projectId ?? ''),
      filePath: String(association?.filePath ?? ''),
      fingerprint: typeof association?.fingerprint === 'string' ? association.fingerprint : undefined,
    }),
  onUnsavedQuery: (handler: (query: UnsavedQuery) => Promise<UnsavedProject[]> | UnsavedProject[]) => {
    const wrapped = async (_event: IpcRendererEvent, requestId: number, query: UnsavedQuery) => {
      let answer: UnsavedProject[] = [];
      try {
        answer = await handler(query);
      } catch {
        answer = [];
      }
      ipcRenderer.send(IPC.unsavedReply, requestId, answer);
    };
    ipcRenderer.on(IPC.unsavedQuery, wrapped);
    return () => {
      ipcRenderer.removeListener(IPC.unsavedQuery, wrapped);
    };
  },
  revealInFolder: (filePath: string) => ipcRenderer.invoke(IPC.revealInFolder, String(filePath)),
  onOpenProjectFile: (listener: (file: OpenedProjectFile) => void) => {
    const unsubscribe = subscribe(IPC.projectFileOpened, listener);
    // Files opened before the page was listening (double-click on launch) are queued in main
    // until the page says it is ready for them.
    if (!announcedReady) {
      announcedReady = true;
      ipcRenderer.send(IPC.rendererReady);
    }
    return unsubscribe;
  },
  onMenuCommand: (listener: (command: MenuCommand) => void) => subscribe(IPC.menuCommand, listener),
  checkForUpdates: () => ipcRenderer.invoke(IPC.checkForUpdates),
  openSettings: () => ipcRenderer.send(IPC.openSettings),
  useHostedAssistant: () => ipcRenderer.send(IPC.useHostedAssistant),
  signInWithGitHub: () => ipcRenderer.invoke(IPC.githubSignIn),
  signOutOfGitHub: () => ipcRenderer.invoke(IPC.githubSignOut),
  setLanguage: (language: string) => ipcRenderer.send(IPC.setLanguage, String(language)),
  setTheme: (theme: 'light' | 'dark') => ipcRenderer.send(IPC.setTheme, theme === 'dark' ? 'dark' : 'light'),
  pageStrings: () => ipcRenderer.invoke(IPC.pageStrings),
};

contextBridge.exposeInMainWorld('besserDesktop', api);
