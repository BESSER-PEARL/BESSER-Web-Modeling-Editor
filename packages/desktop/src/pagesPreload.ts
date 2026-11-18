/**
 * Preload for the desktop's own pages (Settings, About, startup splash) served from
 * `app://desktop/`. Exposes `window.besserSettings`; the editor window never gets it.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

import {
  IPC,
  type BackendStatus,
  type BesserSettingsApi,
  type DesktopSettings,
  type LlmKeyProvider,
  type RuntimeInfo,
} from './shared/contract';

const api: BesserSettingsApi & { getRuntimeInfo(): Promise<RuntimeInfo> } = {
  get: () => ipcRenderer.invoke(IPC.settingsGet),
  strings: () => ipcRenderer.invoke(IPC.pageStrings),
  save: (patch: Partial<DesktopSettings>) => ipcRenderer.invoke(IPC.settingsSave, patch),
  setLlmKey: (provider: LlmKeyProvider, key: string) => ipcRenderer.invoke(IPC.settingsSetLlmKey, provider, key),
  clearLlmKey: () => ipcRenderer.invoke(IPC.settingsClearLlmKey),
  pickPython: () => ipcRenderer.invoke(IPC.settingsPickPython),
  pickCheckout: () => ipcRenderer.invoke(IPC.settingsPickCheckout),
  restartBackend: () => ipcRenderer.invoke(IPC.settingsRestartBackend),
  openLogs: () => ipcRenderer.invoke(IPC.settingsOpenLogs),
  checkEngines: () => ipcRenderer.invoke(IPC.settingsCheckEngines),
  onBackendStatus: (listener: (status: BackendStatus) => void) => {
    const wrapped = (_event: IpcRendererEvent, status: BackendStatus) => listener(status);
    ipcRenderer.on(IPC.backendStatus, wrapped);
    return () => {
      ipcRenderer.removeListener(IPC.backendStatus, wrapped);
    };
  },
  getRuntimeInfo: () => ipcRenderer.invoke(IPC.getRuntimeInfo),
};

contextBridge.exposeInMainWorld('besserSettings', api);
