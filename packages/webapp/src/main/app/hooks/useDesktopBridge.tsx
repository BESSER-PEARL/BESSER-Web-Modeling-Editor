import { useEffect, useRef } from 'react';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';

import { getDesktopApi, type DesktopBackendStatus } from '../../shared/types/desktop';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { buildProjectExportEnvelope } from '../../shared/utils/projectExportUtils';
import { projectFingerprint } from '../../shared/utils/projectFingerprint';
import { loadBesserVersion } from '../../shared/services/besserVersion';
import { reportError } from '../../shared/services/errors/reportError';
import { syncDesktopTheme } from '../../shared/utils/theme-switcher';
import type { ProjectHubOpenStep } from '../../features/project/ProjectHubDialog';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { selectProject } from '../store/workspaceSlice';
import { openDesktopProjectFile } from './openDesktopProjectFile';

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

  const refreshNoticeRef = useRef<(() => void) | null>(null);

  // The desktop app's own windows (Settings, About, splash, dialogs) and its notice follow the
  // editor's language.
  useEffect(() => {
    if (!language) return;
    getDesktopApi()?.setLanguage?.(language.split('-')[0]);
    refreshNoticeRef.current?.();
  }, [language]);

  useEffect(() => {
    const desktop = getDesktopApi();
    if (!desktop) return undefined;
    // The app's own windows in the theme the user chose here (the OS's until they choose one).
    syncDesktopTheme();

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
    const noticeContent = (text: string) => {
      const { t: tr } = optionsRef.current;
      return (
        <div>
          <strong>{tr('desktop.assistant.title')}</strong>
          <p className="mt-1 text-sm">{text}</p>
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
        </div>
      );
    };
    if (assistantNotice) {
      let shown = false;
      const show = (text: string) => {
        if (shown && toast.isActive(ASSISTANT_TOAST_ID)) {
          toast.update(ASSISTANT_TOAST_ID, { render: noticeContent(text) });
        } else if (!shown) {
          shown = true;
          toast.info(noticeContent(text), { toastId: ASSISTANT_TOAST_ID, autoClose: false, closeOnClick: false });
        }
      };
      // The app composed the notice in its language at load; the editor may use another one
      // (it has just told the app), so ask for it again before showing it, and on every change.
      refreshNoticeRef.current = () => {
        if (!desktop.getRuntimeInfo) {
          show(assistantNotice);
          return;
        }
        void desktop
          .getRuntimeInfo()
          .then((info) => show(info.assistantNotice || assistantNotice))
          .catch(() => show(assistantNotice));
      };
      refreshNoticeRef.current();
    }
    const offStatus = desktop.onBackendStatus((status) => {
      if (status.fallbackReason) showFallback(status);
    });

    const offFile = desktop.onOpenProjectFile((file) =>
      openDesktopProjectFile(file, desktop, dispatch, optionsRef.current.t),
    );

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
      refreshNoticeRef.current = null;
      offUnsaved?.();
      offStatus();
      offFile();
      offMenu();
    };
  }, [dispatch]);
}
