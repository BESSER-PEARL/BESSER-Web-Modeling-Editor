/**
 * The header of an app's screens shows the app's name. Here is what stored screens need to follow a new name; the GUI
 * editor's own copy follows in `features/editors/gui/defaultScreens.ts`.
 */
import { getReferencedDiagram, type BesserProject, type ProjectDiagram } from '../types/project';
import { appDisplayName, NEUTRAL_APP_NAME } from './displayNames';

/**
 * Class of the header that shows the app's name. Its `appName` property is the name the editor last wrote there, or
 * null when the text was the user's before the editor kept this.
 */
export const APP_NAME_CLASS = 'screen-app-name';

/** Page fields that hold other versions of the page (its base and its personalized ones), as JSON text. */
export const PAGE_VERSION_FIELDS = ['besserPageVariants', 'besserBaseSnapshot'];

/**
 * Headers of the example apps by their id, with the texts they came with: a copy of an example opened before these
 * headers had `APP_NAME_CLASS` is told by them.
 */
const EXAMPLE_HEADERS = new Map([
  ['i7thg', ['Library', 'BESSER']],
  ['iopqh', ['Library', 'BESSER']],
  ['i3xv3', ['Library', 'BESSER']],
  ['ie8gx', ['Luxembourg Museum']],
]);

export interface AppRename {
  /** The GUI diagram whose app is renamed. */
  diagramId: string;
  /** What a header holds that the editor wrote before it kept `appName`. */
  from: string[];
  to: string;
}

/** An import adds " (2)" to a name that is taken; the headers in the file have the name without it. */
const withoutNumber = (name: string): string => name.replace(/\s\(\d+\)$/, '');

/** The app's name as its users read it, for the app of the GUI diagram `gui`. */
export const appNameOf = (project: BesserProject, gui: ProjectDiagram | undefined): string =>
  appDisplayName(project.name, getReferencedDiagram(project, gui, 'ClassDiagram')?.title);

/** What the change from `before` to `after`, one project, means for the name of each of its apps. */
export function appRenames(before: BesserProject, after: BesserProject): AppRename[] {
  return after.diagrams.GUINoCodeDiagram.flatMap((gui): AppRename[] => {
    const earlier = before.diagrams.GUINoCodeDiagram.find((diagram) => diagram.id === gui.id);
    if (!earlier || appNameOf(before, earlier) === appNameOf(after, gui)) return [];
    const unnumbered = { ...before, name: withoutNumber(before.name) };
    const from = [appNameOf(before, earlier), appNameOf(unnumbered, earlier), NEUTRAL_APP_NAME];
    return [{ diagramId: gui.id, from, to: appNameOf(after, gui) }];
  });
}

/** Carry the change from `before` to `after` into the headers of `after`'s stored screens, in place. */
export function renameAppInProject(before: BesserProject, after: BesserProject): void {
  for (const rename of appRenames(before, after)) {
    renameHeaders(after.diagrams.GUINoCodeDiagram.find(({ id }) => id === rename.diagramId)?.model, rename);
  }
}

/** Rename the headers anywhere in stored GUI data, in place. Whether one changed. */
export function renameHeaders(data: any, rename: AppRename): boolean {
  if (!data || typeof data !== 'object') return false;
  if (isAppHeader(Array.isArray(data.classes) ? data.classes.map((name: any) => name?.name ?? name) : [], data.attributes?.id)) {
    return renameHeader(data, rename);
  }
  let renamed = false;
  for (const [key, value] of Object.entries(data)) {
    const versions = PAGE_VERSION_FIELDS.includes(key) ? renameVersions(value, rename) : null;
    if (versions) data[key] = versions;
    renamed = Boolean(versions) || renameHeaders(value, rename) || renamed;
  }
  return renamed;
}

export function renameVersions(json: unknown, rename: AppRename): string | null {
  if (typeof json !== 'string') return null;
  try {
    const versions = JSON.parse(json);
    return renameHeaders(versions, rename) ? JSON.stringify(versions) : null;
  } catch {
    return null;
  }
}

/** Put the new name in a header that still holds what the editor wrote. Whether the header changed. */
function renameHeader(header: any, rename: AppRename): boolean {
  const node = onlyText([header]);
  const written = node && isWritten(node.content, header.appName, header.attributes?.id, rename);
  if (written ? header.appName === rename.to : header.appName !== undefined) return false;
  if (written) node.content = rename.to;
  header.appName = written ? rename.to : null;
  return true;
}

export const isAppHeader = (classes: string[], id = ''): boolean => classes.includes(APP_NAME_CLASS) || EXAMPLE_HEADERS.has(id);

/**
 * Whether the editor wrote a header's `text`. Screens of an earlier version, and those read from a B-UML file, do not
 * say what that was (`appName`): such a header is judged by the names it can have on the first rename only, so that a
 * later name, or a half-typed one, never matches the user's text.
 */
export function isWritten(text = '', appName: string | null | undefined, id = '', { from }: AppRename): boolean {
  if (appName !== undefined) return text === appName;
  return from.includes(text) || from.includes(withoutNumber(text)) || Boolean(EXAMPLE_HEADERS.get(id)?.includes(text));
}

/** The text node in `components`, of the open editor or of stored data, when they hold exactly one. */
export function onlyText(components: any[]): any {
  const textNodes = (component: any): any[] => {
    const live = typeof component.get === 'function';
    if ((live ? component.get('type') : component.type) === 'textnode') return [component];
    const children = live ? component.components().models : component.components;
    return Array.isArray(children) ? children.flatMap(textNodes) : [];
  };
  const found = components.flatMap(textNodes);
  return found.length === 1 ? found[0] : undefined;
}
