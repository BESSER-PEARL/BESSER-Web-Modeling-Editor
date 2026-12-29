import { getActiveDiagram, type BesserProject, type GrapesJSProjectData } from '../../../shared/types/project';
import { readOpenGuiPages } from '../../../shared/services/openGuiPages';
import { buildAllWebAppVersions, type WebAppVersionMode } from '../../../shared/utils/buildWebAppVersions';

/** The sign-in box of the page editor (`registerLoginComponent`). */
const isOrHoldsSignIn = (component: any): boolean =>
  component?.type === 'login' || (Array.isArray(component?.components) && component.components.some(isOrHoldsSignIn));

const hasSignIn = (gui: GrapesJSProjectData): boolean =>
  (gui.pages ?? []).some((page: any) => (page?.frames ?? []).some((frame: any) => isOrHoldsSignIn(frame?.component)));

/**
 * Whether a page of the app has a sign-in box: the generated app then has accounts, whatever the options say. With
 * several versions of the app, whether each of them has one.
 */
export function appHasSignIn(project: BesserProject | null, mode: WebAppVersionMode, profileId: string): boolean {
  const diagram = project ? getActiveDiagram(project, 'GUINoCodeDiagram') : undefined;
  // The open page editor stores an edit later: read what it holds
  const gui = (readOpenGuiPages(diagram?.id) ?? diagram?.model) as GrapesJSProjectData | undefined;
  if (!Array.isArray(gui?.pages)) return false;
  const versions = buildAllWebAppVersions(gui, mode, profileId || null);
  return versions.length > 0 ? versions.every(({ guiModel }) => hasSignIn(guiModel)) : hasSignIn(gui);
}
