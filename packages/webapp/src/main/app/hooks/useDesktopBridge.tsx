import { useEffect, useRef } from 'react';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';

import { getDesktopApi, type DesktopBackendStatus } from '../../shared/types/desktop';
import { importProjectFromJson } from '../../shared/services/project-import/projectImport';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { buildProjectExportEnvelope } from '../../shared/utils/projectExportUtils';
import { projectFingerprint } from '../../shared/utils/projectFingerprint';
import { loadBesserVersion } from '../../shared/services/besserVersion';
import { reportError } from '../../shared/services/errors/reportError';
import type { ProjectHubOpenStep } from '../../features/project/ProjectHubDialog';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { loadProjectThunk, selectProject } from '../store/workspaceSlice';

const FALLBACK_TOAST_ID = 'desktop-backend-fallback';
const ASSISTANT_TOAST_ID = 'desktop-assistant-notice';

interface DesktopBridgeOptions {
  openProjectHub: (step?: ProjectHubOpenStep) => void;
  openExportDialog: () => void;
}

/**
 * Wires the BESSER desktop app (`packages/desktop`) into the editor: project files opened from
 * the OS or the File menu, the File menu's New/Save/Export commands, and a notice when the
 * app runs on the hosted backend because no local one could start, or when the local assistant
 * cannot work (no API key). Does nothing in a browser.
 */
export function useDesktopBridge({ openProjectHub, openExportDialog }: DesktopBridgeOptions): void {
  const { t, i18n } = useTranslation();
  const language = i18n?.resolvedLanguage ?? i18n?.language;
  const dispatch = useAppDispatch();
  const project = useAppSelector(selectProject);
  const projectRef = useRef(project);
  projectRef.current = project;
  const optionsRef = useRef({ openProjectHub, openExportDialog, t });
  optionsRef.current = { openProjectHub, openExportDialog, t };

  // The desktop app's own windows (Settings, About, splash, dialogs) follow the editor's language.
  useEffect(() => {
    if (language) getDesktopApi()?.setLanguage?.(language.split('-')[0]);
  }, [language]);

  useEffect(() => {
    const desktop = getDesktopApi();
    if (!desktop) return undefined;

    const showFallback = (status: Pick<DesktopBackendStatus, 'fallbackReason'>) => {
      const { t: tr } = optionsRef.current;
      if (!status.fallbackReason) {
        toast.dismiss(FALLBACK_TOAST_ID);
        return;
      }
      toast.warn(
        <div>
          <strong>{tr('desktop.fallback.title')}</strong>
          <p className="mt-1 text-sm">{status.fallbackReason}</p>
          <button type="button" className="mt-2 text-sm font-semibold underline" onClick={() => desktop.openSettings()}>
            {tr('desktop.fallback.openSettings')}
          </button>
        </div>,
        { toastId: FALLBACK_TOAST_ID, autoClose: false, closeOnClick: false },
      );
    };
    showFallback(desktop.runtime);

    const { assistantNotice, canUseHostedAssistant, assistantEngine } = desktop.runtime;
    // With the user's installed AI CLI as the engine, Settings is where its status is (no key needed).
    const settingsLabel =
      assistantEngine && assistantEngine !== 'api-key'
        ? 'desktop.assistant.openEngineSettings'
        : 'desktop.assistant.addKey';
    if (assistantNotice) {
      const { t: tr } = optionsRef.current;
      toast.info(
        <div>
          <strong>{tr('desktop.assistant.title')}</strong>
          <p className="mt-1 text-sm">{assistantNotice}</p>
          <div className="mt-2 flex flex-col items-start gap-1">
            <button type="button" className="text-sm font-semibold underline" onClick={() => desktop.openSettings()}>
              {tr(settingsLabel)}
            </button>
            {canUseHostedAssistant && desktop.useHostedAssistant && (
              <button
                type="button"
                className="text-sm font-semibold underline"
                onClick={() => desktop.useHostedAssistant?.()}
              >
                {tr('desktop.assistant.useHosted')}
              </button>
            )}
          </div>
        </div>,
        { toastId: ASSISTANT_TOAST_ID, autoClose: false, closeOnClick: false },
      );
    }
    const offStatus = desktop.onBackendStatus((status) => {
      if (status.fallbackReason) showFallback(status);
    });

    const offFile = desktop.onOpenProjectFile(async (file) => {
      const { t: tr } = optionsRef.current;
      try {
        const imported = await importProjectFromJson(new File([file.content], file.name, { type: 'application/json' }));
        const result = await dispatch(loadProjectThunk(imported.id));
        if (!loadProjectThunk.fulfilled.match(result))
          throw new Error(result.error?.message || 'Failed to load project');
        // Save now writes back to this file, also after a restart.
        const loaded = ProjectStorageRepository.loadProject(imported.id);
        void desktop
          .associateProjectFile?.({
            projectId: imported.id,
            filePath: file.filePath,
            fingerprint: loaded ? projectFingerprint(loaded) : undefined,
          })
          .catch(() => undefined);
        toast.success(tr('desktop.toasts.opened', { name: imported.name }));
      } catch (error) {
        reportError(
          tr('desktop.toasts.openFailed', { error: error instanceof Error ? error.message : String(error) }),
          { error },
        );
      }
    });

    const save = async (saveAs: boolean) => {
      const { t: tr } = optionsRef.current;
      const current = projectRef.current;
      if (!current) {
        reportError(tr('desktop.toasts.noProject'));
        return;
      }
      try {
        await loadBesserVersion();
        const fresh = ProjectStorageRepository.loadProject(current.id) ?? current;
        const envelope = buildProjectExportEnvelope(fresh);
        const saved = await desktop.saveProjectFile({
          projectId: fresh.id,
          suggestedName: fresh.name,
          content: JSON.stringify(envelope, null, 2),
          saveAs,
          fingerprint: projectFingerprint(fresh),
        });
        if (saved) toast.success(tr('desktop.toasts.saved', { path: saved.filePath }));
      } catch (error) {
        reportError(
          tr('desktop.toasts.saveFailed', { error: error instanceof Error ? error.message : String(error) }),
          { error },
        );
      }
    };

    const offMenu = desktop.onMenuCommand((command) => {
      const options = optionsRef.current;
      switch (command) {
        case 'new-project':
          options.openProjectHub('create');
          break;
        case 'open-project-hub':
          options.openProjectHub('open');
          break;
        case 'save-project':
          void save(false);
          break;
        case 'save-project-as':
          void save(true);
          break;
        case 'export-project':
          options.openExportDialog();
          break;
      }
    });

    // Before the app quits: the projects whose file is out of date, with the file to write.
    const offUnsaved = desktop.onUnsavedQuery?.(async (query) => {
      const unsaved = [];
      for (const { projectId, savedFingerprint } of query.projects) {
        const stored = ProjectStorageRepository.loadProject(projectId);
        if (!stored) continue;
        const fingerprint = projectFingerprint(stored);
        if (fingerprint === savedFingerprint) continue;
        await loadBesserVersion();
        unsaved.push({
          projectId,
          name: stored.name,
          fingerprint,
          content: JSON.stringify(buildProjectExportEnvelope(stored), null, 2),
        });
      }
      return unsaved;
    });

    return () => {
      offUnsaved?.();
      offStatus();
      offFile();
      offMenu();
    };
  }, [dispatch]);
}
