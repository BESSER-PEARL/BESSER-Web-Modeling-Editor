/**
 * "Save before quit" for project files. The app's projects always survive a quit (the editor
 * keeps them in its own storage); what can be lost is the *file*: a project saved to or opened
 * from a `.besser` file and edited since. Before quitting, the main process asks the editor which
 * of those projects differ from their file (by content fingerprint) and offers to write them.
 */
import type { ProjectFileRecord, UnsavedProject, UnsavedQuery } from '../shared/contract';

export function buildUnsavedQuery(projectFiles: Record<string, ProjectFileRecord>): UnsavedQuery {
  return {
    projects: Object.entries(projectFiles).map(([projectId, record]) => ({
      projectId,
      ...(record.savedFingerprint ? { savedFingerprint: record.savedFingerprint } : {}),
    })),
  };
}

/** The editor's answer, kept to well-formed projects the app has a file for. */
export function validUnsaved(answer: unknown, projectFiles: Record<string, ProjectFileRecord>): UnsavedProject[] {
  if (!Array.isArray(answer)) return [];
  return answer.filter(
    (p): p is UnsavedProject =>
      !!p &&
      typeof p === 'object' &&
      typeof p.projectId === 'string' &&
      Object.prototype.hasOwnProperty.call(projectFiles, p.projectId) &&
      typeof p.name === 'string' &&
      typeof p.fingerprint === 'string' &&
      typeof p.content === 'string' &&
      projectFiles[p.projectId].savedFingerprint !== p.fingerprint,
  );
}

export type UnsavedChoice = 'save' | 'discard' | 'cancel';

/** The question's text: one project by name and file, or a list. */
export function unsavedDialog(
  unsaved: UnsavedProject[],
  projectFiles: Record<string, ProjectFileRecord>,
): { message: string; detail: string; buttons: string[] } {
  const lines = unsaved.map((p) => `${p.name} — ${projectFiles[p.projectId]?.path ?? ''}`);
  return {
    message:
      unsaved.length === 1
        ? `Save the changes to "${unsaved[0].name}" in its project file before quitting?`
        : `Save the changes to ${unsaved.length} projects in their project files before quitting?`,
    detail: `${lines.join('\n')}\n\nThe projects stay in the app either way; only their .besser files would be out of date.`,
    buttons: ['Save', "Don't Save", 'Cancel'],
  };
}

export const choiceOf = (response: number): UnsavedChoice =>
  response === 0 ? 'save' : response === 1 ? 'discard' : 'cancel';
