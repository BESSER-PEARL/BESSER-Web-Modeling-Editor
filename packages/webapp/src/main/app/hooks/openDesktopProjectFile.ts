import { toast } from 'react-toastify';
import type { TFunction } from 'i18next';

import type { BesserDesktopApi, DesktopProjectFile } from '../../shared/types/desktop';
import { importProjectFromJson, storeRepoModelAsProject } from '../../shared/services/project-import/projectImport';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { projectFingerprint } from '../../shared/utils/projectFingerprint';
import { globalConfirm } from '../../shared/services/confirm/globalConfirm';
import { reportError } from '../../shared/services/errors/reportError';
import type { AppDispatch } from '../store/store';
import { loadProjectThunk } from '../store/workspaceSlice';

/**
 * A `.besser` file the desktop app opened (File › Open, Open Recent, the OS, the command line).
 *
 * - The file is already linked to a project that is still stored (the app saved it there or
 *   opened it from there before): switch to that project rather than importing a copy, which
 *   would be a second project saving to the same file.
 *   - The file is what the app last wrote or read there: just switch. The project in the app
 *     may be newer (unsaved edits); the "save before quitting" question covers those.
 *   - The file changed since then (edited elsewhere, or the app has no record of its content):
 *     ask. "Load the file" replaces the project's content with the file's (same project, same
 *     link); "Keep the app's version" switches without touching either.
 * - Otherwise: import it as a new project and link the project to the file, so Save writes back.
 */
export async function openDesktopProjectFile(
  file: DesktopProjectFile,
  desktop: BesserDesktopApi,
  dispatch: AppDispatch,
  t: TFunction,
): Promise<void> {
  const load = async (projectId: string) => {
    const result = await dispatch(loadProjectThunk(projectId));
    if (!loadProjectThunk.fulfilled.match(result)) throw new Error(result.error?.message || 'Failed to load project');
  };
  const associate = (projectId: string) => {
    const loaded = ProjectStorageRepository.loadProject(projectId);
    void desktop
      .associateProjectFile?.({
        projectId,
        filePath: file.filePath,
        fingerprint: loaded ? projectFingerprint(loaded) : undefined,
      })
      .catch(() => undefined);
  };

  try {
    const linked = file.linkedProject;
    const existing = linked ? ProjectStorageRepository.loadProject(linked.projectId) : null;
    if (linked && existing) {
      const loadFile =
        linked.fileChanged &&
        (await globalConfirm({
          title: t('desktop.reopen.changedTitle'),
          description: t('desktop.reopen.changedDescription', { name: existing.name, file: file.name }),
          confirmLabel: t('desktop.reopen.loadFile'),
          cancelLabel: t('desktop.reopen.keepApp'),
        }));
      const project = loadFile ? storeRepoModelAsProject(JSON.parse(file.content), existing.id) : existing;
      await load(existing.id);
      if (loadFile) associate(existing.id);
      toast.success(t(loadFile ? 'desktop.toasts.reloaded' : 'desktop.toasts.switched', { name: project.name }));
      return;
    }

    const imported = await importProjectFromJson(new File([file.content], file.name, { type: 'application/json' }));
    await load(imported.id);
    // Save now writes back to this file, also after a restart.
    associate(imported.id);
    toast.success(t('desktop.toasts.opened', { name: imported.name }));
  } catch (error) {
    reportError(t('desktop.toasts.openFailed', { error: error instanceof Error ? error.message : String(error) }), {
      error,
    });
  }
}
