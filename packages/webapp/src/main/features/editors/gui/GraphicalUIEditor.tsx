import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'react-redux';
import type { Editor } from 'grapesjs';
import type { Store } from '@reduxjs/toolkit';
import { toast } from 'react-toastify';
import { AlertTriangle, Check, Loader2 } from 'lucide-react';
import '../../../shared/styles/grapesjs-styles.css';
import './phonePanel.css';
import { getClassOptions, getAttributeOptionsByClassId, getClassMetadata, getScreenClasses } from './diagram-helpers';
import { GuiEmptyState } from './GuiEmptyState';
import { NavigationMapDialog } from './navigation/NavigationMapDialog';
import { useAppDispatch, useAppSelector } from '../../../app/store/hooks';
import type { RootState } from '../../../app/store/store';
import {
  isSavedByOtherTab, selectOtherTabRevision, selectProject, switchDiagramTypeThunk, syncProjectFromStorage, type DiagramTarget,
} from '../../../app/store/workspaceSlice';
import { escapeHtml, openVersionsOf, setupPageSystem, loadDefaultPages } from './setup/setupPageSystem';
import { followPagesInVersions, keepCopiesTogether, pointAtCopy } from './navigation/pageOperations';
import { CANVAS_CSS, CANVAS_FRAME_CONTENT, CANVAS_STYLES, registerAllComponents } from './registerAllComponents';
import { BINDING_SETTINGS, isDataBindable, removeUnusedBinding } from './utils/dataBinding';
import { ensureDesignSystemStyles } from './designSystem';
import { addImageFiles, listEmbeddedImages, withoutEmbeddedAssets } from './setup/embeddedImages';
import { registerLoginComponent } from './component-registrars/registerLoginComponent';
import { addBlockToPage, setupPalette } from './setup/setupPalette';
import {
  nameBackgroundKinds,
  panelNames,
  removeHtmlImport,
  setupAutoOpenSettings,
  setupBackgroundColor,
  setupColorFields,
  setupDialogs,
  setupEmptyPage,
  setupPanelButtons,
  styleSectors,
} from './setup/setupPanels';
import { setupButtonText } from './setup/setupButtonText';
import { setupPreview } from './setup/setupPreview';
import { setupThemePanel } from './theme/setupThemePanel';
import { nameFormParts } from './setup/formTypes';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { GrapesJSProjectData, isGrapesJSProjectData, normalizeToGrapesJSProjectData, createDefaultGUITemplate, getActiveDiagram, getReferencedDiagram } from '../../../shared/types/project';
import { downloadFile } from '../../../shared/utils/download';
import { globalAlert, globalConfirm } from '../../../shared/services/confirm/globalConfirm';
import { askWhichVersion, isAskedAbout, untilVersionsPicked } from '../otherTabQuestion';
import { validateDiagram } from '../../../shared/services/validation/validateDiagram';
import { reportError } from '../../../shared/services/errors/reportError';
import { describeNetworkError } from '../../../shared/utils/describeNetworkError';
import { markTextEditable } from '../../../shared/utils/markTextEditable';
import {
  mergeGuiEdit, pageToShow, sameGuiPage, sameGuiPart, type GuiFlushRequest, type GuiLoadRequest, type GuiLoadResult,
} from '../../../shared/utils/guiAssistantEdit';
import { PROJECT_REPLACED_EVENT } from '../../../shared/services/project-import/projectImport';
import { BASE_SNAPSHOT_FIELD, getPageVariants, VARIANT_FIELD, VERSION_FIELDS } from '../../../shared/utils/buildWebAppVersions';
import { setGuiFocusReader } from '../../../shared/services/guiFocus';
import { setOpenGuiPagesReader } from '../../../shared/services/openGuiPages';
import { appNameOf } from '../../../shared/utils/appNameInScreens';
import { buildDefaultScreens, followAppName } from './defaultScreens';
import { addMissingPages, applyAdditions, fillPage, hasContent } from './screenAdditions';
import type { ScreenNaming } from './screenNames';
import { canRestoreScreens, keepScreens, noteMadeScreens, restoreScreens } from './screensBackup';
import { GuiProblems, liveModel } from './GuiProblems';
import { followModel, followModelInData, followModelInReply } from './followModel';
import { followModelWhileOpen } from './followModelInProject';
import { matchDarkTheme } from './theme/theme';
import { dropFormerTableHeight } from './component-registrars/registerTableComponent';
import { GenerateScreensDialog, type ScreensRequest } from './GenerateScreensDialog';
import { renamePages } from './screenRenames';
import { pluralize, readableLabel } from '../../../shared/utils/displayNames';
import { guiTraceRecorderOf } from './guiTraceRecording';
import { hasGuiBaseline, setGuiBaseline } from '../../../shared/traceability/traceStore';
import { UNSAVED_PAGE_EDITS_EVENT, type UnsavedPageEditsRequest } from '../../../shared/utils/unsavedPageEdits';
import i18n from '@/main/shared/i18n';
import { track, trackFailure } from '../../../shared/services/analytics/events';
import grapesjsLocaleLb from './i18n/grapesjsLocaleLb';

// Personalization variant data lives on live GrapesJS page objects (set via
// page.set(...) in setupPageSystem.ts). It must survive into the STORED GUI
// model because per-version web-app generation reads from project storage, not
// the live editor. GrapesJS may already serialize these custom page attributes,
// but we copy them explicitly to be robust regardless of its serializer.
function applyVariantFieldsToSerializedPages(
  editor: Editor,
  grapesData: GrapesJSProjectData,
): GrapesJSProjectData {
  try {
    const byId = new Map<string, any>();
    (editor.Pages?.getAll?.() ?? []).forEach((p: any) => {
      const id = p?.getId?.();
      if (id) byId.set(id, p);
    });
    (grapesData.pages ?? []).forEach((page: any) => {
      const live = page?.id ? byId.get(page.id) : undefined;
      if (!live) return;
      VERSION_FIELDS.forEach((field) => {
        const value = live.get?.(field);
        if (value !== undefined && value !== null) page[field] = value;
      });
      // Without versions it would only double what the page holds, its pictures too.
      if ([undefined, '[]'].includes(page[VARIANT_FIELD])) delete page[BASE_SNAPSHOT_FIELD];
    });
  } catch (err) {
    console.warn('[GraphicalUIEditor] Failed to persist variant fields:', err);
  }
  return grapesData;
}

/** The editor's data as the project keeps it. */
const projectForStorage = (editor: Editor, data: unknown): GrapesJSProjectData =>
  applyVariantFieldsToSerializedPages(editor, withoutEmbeddedAssets(normalizeToGrapesJSProjectData(data)));

/** The whole GUI as the editor would save it now. */
const currentGui = (editor: Editor): GrapesJSProjectData => projectForStorage(editor, editor.getProjectData());

/**
 * What a loaded GUI needs before it is edited: the design system, its pictures in the chooser, the names of today.
 * The GUI opens without a step that fails.
 */
function prepareLoadedGui(editor: Editor): void {
  [ensureDesignSystemStyles, listEmbeddedImages, followModel, matchDarkTheme, dropFormerTableHeight].forEach((step) => {
    try {
      step(editor);
    } catch (error) {
      console.error(`[GraphicalUIEditor] ${step.name} failed:`, error);
      editor.UndoManager.start(); // the step may have failed inside `skip`, which leaves it stopped
    }
  });
}

/** Puts a whole GUI in the place of the one in the editor. */
function replaceGui(editor: Editor, gui: GrapesJSProjectData): void {
  [...editor.Pages.getAll()].forEach((page) => editor.Pages.remove(page));
  editor.loadProjectData(structuredClone(gui));
  prepareLoadedGui(editor);
}

/** The open page and the place of the selected element in it. */
export function readFocus(editor: Editor) {
  const pageName = editor.Pages.getSelected()?.getName();
  if (!pageName) return null;
  const path: number[] = [];
  for (let element = editor.getSelected(); element?.parent(); element = element.parent()) path.unshift(element.index());
  return { pageName, path };
}

/**
 * Whether an editor that keeps its pages in the project holds them: not before it has loaded them, nor after a load that
 * failed. Until then a save would put an empty or half-loaded editor over the stored pages.
 */
const holdsStoredPages = new WeakMap<Editor, boolean>();

/**
 * Save the GUI to the diagram this editor was opened for. Another diagram or project may be the open one by now, and an
 * imported copy of a project has the same diagram ids. Where another browser tab changed the pages, what is stored is
 * decided when the returned promise ends.
 */
export function saveToDiagram(editor: Editor, projectId: string, diagramId: string): Promise<void> | undefined {
  if (holdsStoredPages.get(editor) === false) throw new Error('The page editor has not loaded the stored pages');
  const settling = otherTabs.get(editor)?.settle();
  if (settling) return settling;
  const data = editor.getProjectData();
  if (!isGrapesJSProjectData(data)) return;
  const model = projectForStorage(editor, data);
  storePages(projectId, diagramId, model);
  otherTabs.get(editor)?.saved(model);
}

/**
 * Save what is on screen now, for a generation or a message to the assistant. While the user is asked which version
 * stays, the answer waits too. Uses the event pattern (not window.editor, which is DEV-only) so it works in prod.
 */
export async function answerFlushRequest(event: Event, save: () => Promise<void> | undefined): Promise<void> {
  let detail: { ok: boolean; error?: string } = { ok: true };
  try {
    const settling = save();
    const request = (event as CustomEvent<GuiFlushRequest | null>).detail;
    if (settling && request) request.waitFor = settling;
    if (settling) await settling; // without a question the answer comes at once
  } catch (error) {
    console.warn('[GraphicalUIEditor] flush-for-generation failed:', error);
    detail = { ok: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
  window.dispatchEvent(new CustomEvent('wme:flush-gui-for-generation-done', { detail }));
}

/** Another version is about to take the place of the project (`unsavedPageEdits.ts`): say what is not saved, or save it. */
export function answerUnsavedEdits(editor: Editor, event: Event, save: () => Promise<void> | undefined): void {
  const request = (event as CustomEvent<UnsavedPageEditsRequest>).detail;
  if (!typedText(editor)) leaveField(editor); // while text is typed in the page, that would stop the typing
  request.found = otherTabs.get(editor)?.hasEdits();
  if (request.found && request.save) request.waitFor = endTyping(editor).then(save);
}

function storePages(projectId: string, diagramId: string, model: GrapesJSProjectData): void {
  const diagram = ProjectStorageRepository.loadProject(projectId)?.diagrams.GUINoCodeDiagram?.find((d) => d.id === diagramId);
  if (!diagram) return;
  const openProjectId = ProjectStorageRepository.getLatestProjectId();
  ProjectStorageRepository.updateDiagramById(projectId, 'GUINoCodeDiagram', {
    ...diagram,
    model,
    lastUpdate: new Date().toISOString(),
  });
  // Saving a project makes it the open one
  if (openProjectId) ProjectStorageRepository.setLatestProjectId(openProjectId);
}

/**
 * Once a restored or pulled version took the place of the stored project, what the editor holds is not saved any more, and
 * `reopen` is to open the pages of that version. Returns the function that stops it.
 */
export function giveWayToReplacedProject(editor: Editor, projectId: string | undefined, reopen: () => void): () => void {
  const onReplaced = (event: Event) => {
    if ((event as CustomEvent<string>).detail !== projectId) return;
    holdsStoredPages.set(editor, false);
    reopen();
  };
  window.addEventListener(PROJECT_REPLACED_EVENT, onReplaced);
  return () => window.removeEventListener(PROJECT_REPLACED_EVENT, onReplaced);
}

/** The GUI last loaded, as it was given or stored and as the editor writes it back, which is not the same JSON. */
export interface LoadedGui {
  gui?: { given: GrapesJSProjectData[]; written: GrapesJSProjectData };
}

/** The view of a text while it is typed in. */
type TypedText = {
  disableEditing?(): Promise<void>;
  syncContent(options: { content: string }): Promise<void>;
  getChildrenContainer(): HTMLElement;
  lastContent?: string;
};
const typedText = (editor: Editor) => editor.getEditing()?.view as unknown as TypedText | undefined;

/** The text being typed, when the model does not hold it yet. */
const unsavedText = (editor: Editor) => {
  const text = typedText(editor);
  const content = text?.getChildrenContainer().innerHTML;
  return text && content !== undefined && content !== text.lastContent ? { text, content } : undefined;
};

/** Text being typed is in the model only once its editing ends, or once the field of a panel is left. */
const endTyping = async (editor: Editor): Promise<void> => {
  await typedText(editor)?.disableEditing?.();
  leaveField(editor);
};

function leaveField(editor: Editor): void {
  const field = document.activeElement as HTMLElement | null;
  if (editor.getContainer()?.contains(field)) field?.blur();
}

/** Keeps the pages open here and those another browser tab saves from erasing each other. */
interface OtherTab {
  /**
   * Call it before a save. Where another tab saved the pages meanwhile, they come into the editor, or the user picks a
   * version when an edit made here is not saved yet: there is nothing left to save then, and the promise ends with it.
   * Until then every call gets the same promise, so there is one question.
   */
  settle(): Promise<void> | undefined;
  /** The editor holds what is stored: `model`, as it writes it. */
  saved(model: GrapesJSProjectData): void;
  /** Whether `model` is only what was taken over from the other tab: saving it would make the two answer each other. */
  isTakenOver(model: GrapesJSProjectData): boolean;
  /** Whether the editor holds an edit, or text being typed, that the project does not. */
  hasEdits(): boolean;
  /** The editor is about to be destroyed: nothing is put into it any more. */
  close(): void;
}

const otherTabs = new WeakMap<Editor, OtherTab>();

export function watchOtherTab(
  editor: Editor,
  store: Pick<Store<RootState>, 'dispatch' | 'getState'>,
  target: DiagramTarget,
  loaded: LoadedGui,
  { cancelSave, setSaveStatus }: { cancelSave: () => void; setSaveStatus: (status: 'saved' | 'error') => void },
): OtherTab {
  let written = '';
  let takenOver: string | undefined;
  let seenRevision = selectOtherTabRevision(store.getState());
  let isOpen = true;
  let settling: Promise<void> | undefined;

  const read = () => {
    const project = ProjectStorageRepository.loadProject(target.projectId);
    return { project, diagram: project?.diagrams.GUINoCodeDiagram.find((d) => d.id === target.diagramId) };
  };

  // Without a wait inside, so that no edit comes between the comparison and the other tab's pages
  const takeOver = () => {
    const { project, diagram } = read();
    if (!isOpen || !project || !isGrapesJSProjectData(diagram?.model)) return;
    store.dispatch(syncProjectFromStorage(project));
    seenRevision = selectOtherTabRevision(store.getState());
    const openPage = String(editor.Pages.getSelected()?.getId() ?? '');
    try {
      replaceGui(editor, nameFormParts(structuredClone(diagram.model)));
    } catch (error) {
      // As after a load that failed: the editor holds a part of the pages
      holdsStoredPages.set(editor, false);
      setSaveStatus('error');
      reportError(i18n.t('editors.gui.pagesNotOpened'), { error, autoClose: false, toastId: 'gui-pages-not-opened' });
      return;
    }
    if (editor.Pages.get(openPage)) editor.Pages.select(openPage);
    editor.UndoManager.clear();
    const now = currentGui(editor);
    loaded.gui = { given: [diagram.model], written: now };
    written = takenOver = JSON.stringify(now);
    // The other tab recorded its edits itself
    if (hasGuiBaseline(target.diagramId)) setGuiBaseline(target.diagramId, editor.getProjectData());
    cancelSave(); // what was loaded is no edit
    setSaveStatus('saved');
  };

  const ask = (mine: GrapesJSProjectData, title: string) => askWhichVersion(store, target, title, (keepsThis) => {
    if (!keepsThis) {
      takeOver();
      return isOpen;
    }
    const model = isOpen ? currentGui(editor) : mine;
    storePages(target.projectId, target.diagramId, model);
    otherTab.saved(model);
    seenRevision = selectOtherTabRevision(store.getState());
    setSaveStatus('saved');
    const { project, diagram } = read();
    if (isOpen && project && diagram) guiTraceRecorderOf(editor).record(project, diagram, model);
    return isOpen;
  });

  const compare = async () => {
    // An editor that closes cannot wait: `close` has put the text into the model
    if (isOpen) await endTyping(editor);
    const { diagram } = read();
    if (!diagram) return;
    const mine = currentGui(editor);
    if (JSON.stringify(mine) === written || sameGuiPart(mine, diagram.model)) takeOver();
    else await ask(mine, diagram.title);
  };

  const otherTab: OtherTab = {
    settle() {
      if (settling) return settling;
      // An earlier editor of these pages asks: this one shows what is stored once that is answered
      if (isAskedAbout(target.diagramId)) return untilVersionsPicked();
      if (holdsStoredPages.get(editor) === false) return undefined;
      const state = store.getState();
      if (selectOtherTabRevision(state) === seenRevision && !isSavedByOtherTab(selectProject(state), target)) return undefined;
      const { diagram } = read();
      if (!diagram) return undefined;
      // The first save of a project only writes its pages in the editor's own form: no reason to interrupt who types here
      if (written && sameGuiPart(diagram.model, JSON.parse(written))) {
        seenRevision = selectOtherTabRevision(state);
        return undefined;
      }
      settling = compare().finally(() => { settling = undefined; });
      return settling;
    },
    saved(model) {
      written = JSON.stringify(model);
      takenOver = undefined;
    },
    isTakenOver: (model) => takenOver !== undefined && JSON.stringify(model) === takenOver,
    hasEdits: () =>
      !!holdsStoredPages.get(editor) && written !== ''
      && (!!unsavedText(editor) || JSON.stringify(currentGui(editor)) !== written),
    close() {
      const unsaved = unsavedText(editor);
      if (unsaved) void unsaved.text.syncContent({ content: unsaved.content }); // given the content, it does not wait
      isOpen = false;
    },
  };
  otherTabs.set(editor, otherTab);
  return otherTab;
}

const pageOf = (gui: GrapesJSProjectData | undefined, id: unknown) => gui?.pages.find((page: any) => page.id === id);

/** Put a GUI the assistant answered with, or the one before its edit, into the open editor, and save it. */
export async function loadAssistantGui(
  editor: Editor,
  request: GuiLoadRequest,
  loaded: LoadedGui,
): Promise<GuiLoadResult> {
  if (!request.model || !isGrapesJSProjectData(request.model)) throw new Error('Invalid GrapesJS model data');
  // Written with the names the class diagram had when the assistant was asked, or before the edit that is undone
  const modelNames = request.model.modelNames ?? request.base?.modelNames;
  const reply = followModelInReply({ ...request.model, ...(modelNames && { modelNames }) });
  const base = request.base && followModelInData(request.base);
  // A load still under way would replace the model put here.
  await new Promise<void>((resolve) => editor.onReady(() => resolve()));
  // The answer would be merged with a part of the pages, and stored
  if (holdsStoredPages.get(editor) === false) throw new Error(i18n.t('editors.gui.pagesNotOpened'));
  const settling = otherTabs.get(editor)?.settle();
  if (settling) request.onAsk?.();
  await settling;
  await endTyping(editor);

  const isUntouched = (now: any, before: any): boolean =>
    sameGuiPage(now, before) ||
    (Boolean(loaded.gui) &&
      loaded.gui!.given.some((gui) => sameGuiPage(pageOf(gui, now.id), before)) &&
      sameGuiPage(pageOf(loaded.gui!.written, now.id), now));

  // The edit goes to the version it was made for; the user may have opened another one since.
  const wantedPages = mergeGuiEdit({ reply, base, live: currentGui(editor), changedPages: request.changedPages, isUntouched }).changed;
  const versions = openVersionsOf(editor, reply, wantedPages);
  const live = currentGui(editor);
  const edit = { reply, base, live, changedPages: request.changedPages, isUntouched };
  let merged = mergeGuiEdit(edit);
  const clashes = merged.clashes;
  let keptPages: string[] = [];
  if (clashes.length > 0) {
    request.onAsk?.();
    const pages = clashes.map((page) => page.name).join(', ');
    const question = request.source === 'user' ? 'undoClash' : 'clash';
    const replace = await globalConfirm({
      title: i18n.t(`assistant.guiEdit.${question}Title`, { pages }),
      description: i18n.t(`assistant.guiEdit.${question}Description`, { pages }),
      confirmLabel: i18n.t(`assistant.guiEdit.${question}Replace`),
      cancelLabel: i18n.t(`assistant.guiEdit.${question}Keep`),
    });
    // The question about the versions took the place of this one: start again from the version that stays
    const picking = otherTabs.get(editor)?.settle();
    if (picking) {
      versions.reopen();
      await picking;
      return loadAssistantGui(editor, request, loaded);
    }
    if (!replace) {
      merged = mergeGuiEdit({ ...edit, keep: clashes.map((page) => page.id) });
      keptPages = clashes.map((page) => page.name);
    }
  }
  // Nothing to load (an older agent also answers a refusal with the model): the undo history stays.
  if (sameGuiPart(merged.model, live)) {
    versions.reopen();
    return { ok: true, keptPages };
  }

  // A copy: the live pages in it are also the undo.
  const model = structuredClone(merged.model);
  const selectedId = String(editor.Pages.getSelected()?.getId() ?? '');
  const isWorking = versions.pages.includes(selectedId) || (Boolean(base) && !isUntouched(pageOf(live, selectedId) ?? {}, pageOf(base, selectedId) ?? {}));

  // Only a component with both type 'text' and `editable` opens for typing on a double-click, and
  // loadProjectData takes the components as they are: mark them in the model, for the editor and the saved copy.
  markTextEditable(model);
  nameFormParts(model);

  const putIntoEditor = (gui: GrapesJSProjectData) => {
    const before = [...editor.Pages.getAll()];
    replaceGui(editor, gui);
    followPagesInVersions(editor, before);
  };
  const heldPages = holdsStoredPages.get(editor);
  try {
    putIntoEditor(model);
  } catch (error) {
    // The editor holds a part of the answer: nothing is saved until it has the pages from before again
    holdsStoredPages.set(editor, false);
    putIntoEditor(live);
    if (selectedId) editor.Pages.select(selectedId);
    editor.UndoManager.clear();
    versions.reopen();
    if (heldPages === undefined) holdsStoredPages.delete(editor);
    else holdsStoredPages.set(editor, heldPages);
    throw error;
  }
  const written = currentGui(editor);
  loaded.gui = { given: [merged.model, model], written };

  const added = merged.changed.filter((id) => !pageOf(live, id));
  const wanted = pageToShow(selectedId, merged.changed, added, isWorking, model.pages.map((page) => page.id));
  if (wanted) editor.Pages.select(wanted);
  versions.reopen();

  // The undo stack now spans two unrelated documents — Ctrl+Z would
  // walk back into a mix of the old and new pages. Programmatic loads
  // are a fresh baseline, not an edit: clear the history.
  editor.UndoManager?.clear?.();

  // Persist to ProjectStorageRepository (Redux sync happens
  // automatically via useStorageSync listening to notifyChange)
  const project = ProjectStorageRepository.getCurrentProject();
  const diagram = project && getActiveDiagram(project, 'GUINoCodeDiagram');
  if (project && diagram) {
    const model = currentGui(editor);
    ProjectStorageRepository.updateDiagram(project.id, 'GUINoCodeDiagram', {
      ...diagram,
      model,
      lastUpdate: new Date().toISOString(),
    });
    otherTabs.get(editor)?.saved(model);
    guiTraceRecorderOf(editor).recordLoaded(project, diagram, request.source ?? 'assistant');
  }
  // The menus follow in every version, so a page where only the menu changed is the same in all.
  const withoutMenus = (page: any) =>
    JSON.parse(JSON.stringify((page?.frames ?? []).map((frame: any) => frame.component), (_key, value) =>
      value?.tagName === 'nav' ? null : value));
  const otherVersions = written.pages
    .filter((page) => {
      const old = pageOf(live, page.id);
      return old && getPageVariants(page).length > 0 && !sameGuiPart(withoutMenus(old), withoutMenus(page));
    })
    .map((page) => page.name);
  // As the editor writes it, so that an undo after another undo still knows the pages the user left alone.
  return { ok: true, keptPages, otherVersions, undo: { model: live, base: written } };
}

export const GraphicalUIEditor: React.FC = () => {
  const editorRef = useRef<Editor | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  // Empty-page guidance: shown over the canvas while the current page has no components.
  const [isPageEmpty, setIsPageEmpty] = useState(false);
  const [isDraggingBlock, setIsDraggingBlock] = useState(false);
  const [canvasEl, setCanvasEl] = useState<HTMLElement | null>(null);
  const [statusSlot, setStatusSlot] = useState<HTMLElement | null>(null);
  const [isNavigationMapOpen, setIsNavigationMapOpen] = useState(false);
  const [isEditorLoaded, setIsEditorLoaded] = useState(false);
  /** Opened by the wand button, or for the empty page that is open. */
  const [screensDialog, setScreensDialog] = useState<'all' | 'open-page' | null>(null);
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const otherTabRevision = useAppSelector(selectOtherTabRevision);
  const saveIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  // Track the active language so a switch remounts the editor (see the init
  // effect's dependency array). GrapesJS labels come from many imperative
  // subsystems (blocks, traits, DOM-built panels); remounting re-runs every
  // registrar/setup/config so they all read the new language. Canvas content
  // survives via the remote StorageManager (autosave/autoload) plus the unmount
  // flush; the only tradeoff is that undo history resets on a language switch.
  const [lang, setLang] = useState(i18n.language);
  /** How often another version took the place of the stored pages: the editor opens them again. */
  const [replacedCount, setReplacedCount] = useState(0);

  useEffect(() => {
    const handleLanguageChanged = (lng: string) => setLang(lng);
    i18n.on('languageChanged', handleLanguageChanged);
    return () => {
      i18n.off('languageChanged', handleLanguageChanged);
    };
  }, []);

  useEffect(() => {
    if (!containerRef.current) return;

    let cancelled = false;
    let cleanupFn: (() => void) | undefined;

    (async () => {
    try {
      // Capture which diagram this editor instance belongs to BEFORE any async
      // operations or tab switches can change the active index.  This prevents
      // the unmount cleanup from accidentally saving to the wrong diagram slot.
      const mountProject = ProjectStorageRepository.getCurrentProject();
      const mountDiagramIndex = mountProject?.currentDiagramIndices?.GUINoCodeDiagram ?? 0;
      const mountDiagram = mountProject?.diagrams?.GUINoCodeDiagram?.[mountDiagramIndex];
      const mountDiagramId = mountDiagram?.id ?? null;

      // Initialize GrapesJS editor (async - dynamically imports GrapesJS and plugins)
      const editor = await initializeEditor(containerRef.current!);
      if (cancelled) { editor.destroy(); return; }

      // Store editor reference
      editorRef.current = editor;
      if (import.meta.env.DEV) {
        (window as any).editor = editor;
      }

      // Setup all editor features
      const cleanup = setupEditorFeatures(editor, setSaveStatus, saveIntervalRef, saveTimeoutRef);

      editor.Commands.add('open-navigation-map', {
        run() {
          setIsNavigationMapOpen(true);
          track('editor_action', { editor: 'gui', action: 'navigation_map_opened', pages_count: editor.Pages.getAll().length });
        },
      });

      editor.Commands.add('auto-generate-gui', { run: () => setScreensDialog('all') });

      const loaded: LoadedGui = {};
      const otherTab = mountProject && mountDiagramId
        ? watchOtherTab(editor, store, { projectId: mountProject.id, diagramType: 'GUINoCodeDiagram', diagramId: mountDiagramId }, loaded, {
          cancelSave: () => {
            if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
            saveTimeoutRef.current = null;
          },
          setSaveStatus,
        })
        : undefined;
      const handleAssistantAutoGenerate = async (event: Event) => {
        try {
          const onlyMissing = (event as CustomEvent<{ onlyMissing?: boolean } | null>).detail?.onlyMissing;
          const pagesCount = await autoGenerateGUIFromClassDiagram(editor, { onlyMissing });
          track('editor_action', { editor: 'gui', action: 'generate_from_classes', pages_count: pagesCount, kind: 'assistant' });
          window.dispatchEvent(
            new CustomEvent('wme:assistant-auto-generate-gui-done', {
              detail: { ok: true },
            }),
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : i18n.t('editors.gui.unknownError');
          console.error('[Assistant Auto-Generate] Error:', error);
          trackFailure('editor_action_failed', error, {
            editor: 'gui',
            action: 'generate_from_classes',
            reason: generationFailureReason(error),
          });
          window.dispatchEvent(
            new CustomEvent('wme:assistant-auto-generate-gui-done', {
              detail: { ok: false, error: message },
            }),
          );
        }
      };

      const handleAssistantLoadModel = async (event: Event) => {
        const result = await loadAssistantGui(editor, (event as CustomEvent).detail, loaded).catch((error): GuiLoadResult => {
          console.error('[Assistant Load Model] Error:', error);
          return { ok: false, error: error instanceof Error ? error.message : 'Unknown error' };
        });
        window.dispatchEvent(new CustomEvent('wme:assistant-load-gui-model-done', { detail: result }));
      };

      const saveNow = () => (mountProject && mountDiagramId ? saveToDiagram(editor, mountProject.id, mountDiagramId) : undefined);
      const handleFlushForGeneration = (event: Event) => void answerFlushRequest(event, saveNow);
      const handleUnsavedEdits = (event: Event) => answerUnsavedEdits(editor, event, saveNow);

      openEditor = editor;
      setGuiFocusReader(() => readFocus(editor));
      setOpenGuiPagesReader(() => (mountDiagramId && holdsStoredPages.get(editor) ? { diagramId: mountDiagramId, ...liveModel(editor) } : null));
      window.addEventListener('wme:assistant-auto-generate-gui', handleAssistantAutoGenerate as EventListener);
      window.addEventListener('wme:assistant-load-gui-model', handleAssistantLoadModel as EventListener);
      window.addEventListener('wme:flush-gui-for-generation', handleFlushForGeneration as EventListener);
      window.addEventListener(UNSAVED_PAGE_EDITS_EVENT, handleUnsavedEdits);
      const stopFollowingAppName = followAppName(editor, mountDiagramId);
      const stopFollowingModel = followModelWhileOpen(editor, mountDiagramId);
      const stopGivingWay = giveWayToReplacedProject(editor, mountProject?.id, () => setReplacedCount((count) => count + 1));

      // Empty-page state: re-check after anything that can add/remove components or switch pages.
      const updateEmptyState = () => {
        const wrapper = editor.getWrapper();
        setIsPageEmpty(Boolean(wrapper) && wrapper!.components().length === 0);
        setCanvasEl(editor.Canvas.getElement() ?? null);
      };
      const deferEmptyCheck = () => setTimeout(updateEmptyState, 0);
      const onBlockDragStart = () => {
        setIsDraggingBlock(true);
        document.body.classList.add('gui-dragging-block');
      };
      // GrapesJS passes the dropped component (undefined when the drop was cancelled) and the palette block.
      const onBlockDragStop = (component?: unknown, block?: { getId?: () => string }) => {
        setIsDraggingBlock(false);
        document.body.classList.remove('gui-dragging-block');
        deferEmptyCheck();
        if (component) track('editor_action', { editor: 'gui', action: 'block_added', block_id: block?.getId?.() });
      };
      editor.on('load page:select component:add component:remove undo redo', deferEmptyCheck);
      editor.on('block:drag:start', onBlockDragStart);
      editor.on('block:drag:stop', onBlockDragStop);
      updateEmptyState();
      (window as any).__WME_GUI_EDITOR_READY__ = true;
      window.dispatchEvent(new CustomEvent('wme:gui-editor-ready'));

      // Custom components, blocks and traits are registered once in
      // setupEditorFeatures() via registerAllComponents().

      // Stored data is loaded by the StorageManager itself (autoload: true in
      // the init config) — no manual re-load here: a second load re-imported
      // the project on top of the already-loaded document.

      // Blank/manual projects get the baseline ds-* stylesheet so palette
      // blocks render in the same design language as agent-generated pages.
      // (Agent projects already carry their own themed ds-* rules — no-op.)
      editor.on('load', () => {
        prepareLoadedGui(editor);
        const stored = mountDiagram?.model;
        if (isGrapesJSProjectData(stored)) loaded.gui = { given: [stored], written: currentGui(editor) };
        otherTab?.saved(loaded.gui?.written ?? currentGui(editor));
        setIsEditorLoaded(true);
      });

      // Store cleanup so the synchronous teardown can call it
      cleanupFn = () => {
        otherTab?.close();
        // Clear save interval
        if (saveIntervalRef.current) {
          clearInterval(saveIntervalRef.current);
          saveIntervalRef.current = null;
        }

        // Flush pending debounced save instead of discarding it
        if (saveTimeoutRef.current) {
          clearTimeout(saveTimeoutRef.current);
          saveTimeoutRef.current = null;
          // Immediately persist current editor state so edits aren't lost.
          if (editorRef.current && mountProject && mountDiagramId) {
            try {
              saveToDiagram(editorRef.current, mountProject.id, mountDiagramId);
            } catch (e) {
              console.warn('[GraphicalUIEditor] Failed to flush pending save on unmount:', e);
            }
          }
        }

        // Call cleanup function
        if (cleanup) cleanup();

        openEditor = null;
        setGuiFocusReader(null);
        setOpenGuiPagesReader(null);
        window.removeEventListener('wme:assistant-auto-generate-gui', handleAssistantAutoGenerate as EventListener);
        window.removeEventListener('wme:assistant-load-gui-model', handleAssistantLoadModel as EventListener);
        window.removeEventListener('wme:flush-gui-for-generation', handleFlushForGeneration as EventListener);
        window.removeEventListener(UNSAVED_PAGE_EDITS_EVENT, handleUnsavedEdits);
        editor.off('load page:select component:add component:remove undo redo', deferEmptyCheck);
        stopFollowingAppName();
        stopFollowingModel();
        stopGivingWay();
        editor.off('block:drag:start', onBlockDragStart);
        editor.off('block:drag:stop', onBlockDragStop);
        document.body.classList.remove('gui-dragging-block');
        (window as any).__WME_GUI_EDITOR_READY__ = false;

        // Destroy editor and clean up global reference
        if (editorRef.current) {
          editorRef.current.destroy();
          editorRef.current = null;
        }
        if (import.meta.env.DEV) {
          delete (window as any).editor;
        }

        console.log('[GraphicalUIEditor] Cleanup complete');
      };
    } catch (error) {
      console.error('[GraphicalUIEditor] Failed to initialize editor:', error);
    }
    })();

    // Synchronous cleanup returned to React
    return () => {
      cancelled = true;
      // The map, the dialog and the notice read this editor instance, which is about to be destroyed.
      setIsNavigationMapOpen(false);
      setScreensDialog(null);
      setIsEditorLoaded(false);
      if (cleanupFn) cleanupFn();
    };
    // `lang` is a dependency so switching language remounts the editor and every
    // GrapesJS registrar/config re-runs in the new language (see the `lang` state above).
  }, [lang, replacedCount]);

  // Another browser tab changed the open pages: show them, or ask when an edit made here is not saved yet.
  useEffect(() => {
    if (isEditorLoaded && editorRef.current) void otherTabs.get(editorRef.current)?.settle();
  }, [otherTabRevision, isEditorLoaded]);

  useEffect(() => setStatusSlot(document.getElementById('editor-status')), []);

  // Stamp the "Saved · hh:mm" time whenever a save round-trip completes.
  useEffect(() => {
    if (saveStatus === 'saved') {
      setLastSavedAt(new Date());
    }
  }, [saveStatus]);

  // Classes of the referenced class diagram, read when the empty state is about to show.
  const emptyStateClasses = useMemo(
    () =>
      isPageEmpty
        ? getClassOptions().map((c) => ({ name: c.label, attributes: getAttributeOptionsByClassId(c.value).map((a) => a.label) }))
        : [],
    [isPageEmpty],
  );

  const openBlocksPanel = () => {
    const button = editorRef.current?.Panels?.getButton?.('views', 'open-blocks');
    if (button && !button.get('active')) button.set('active', true);
  };

  const describeScreen = () => {
    const first = emptyStateClasses.find((c) => c.attributes.length > 0) ?? emptyStateClasses[0];
    const prompt = first
      ? i18n.t('editors.gui.emptyState.starterPrompt', { page: pluralize(first.name).toLowerCase() })
      : i18n.t('editors.gui.emptyState.starterPromptNoClasses');
    // Opens the bottom assistant with the prompt typed in (not sent), so the user can adjust it.
    window.dispatchEvent(new CustomEvent('wme:assistant-prefill', { detail: { prompt } }));
  };

  const statusText = {
    saving: i18n.t('editors.gui.statusSaving'),
    saved: i18n.t('editors.gui.statusSaved'),
    error: i18n.t('editors.gui.statusErrorSaving'),
  }[saveStatus];

  return (
    <div className="relative h-full min-h-0">
      <div ref={containerRef} id="gjs"></div>
      {isPageEmpty &&
        !isDraggingBlock &&
        canvasEl &&
        createPortal(
          <GuiEmptyState
            classes={emptyStateClasses}
            onGenerate={() => setScreensDialog('open-page')}
            onOpenBlocks={openBlocksPanel}
            onDescribe={describeScreen}
            onAddClasses={() => void dispatch(switchDiagramTypeThunk({ diagramType: 'ClassDiagram' }))}
          />,
          canvasEl,
        )}
      <NavigationMapDialog
        editor={editorRef.current}
        open={isNavigationMapOpen}
        onOpenChange={setIsNavigationMapOpen}
      />
      {isEditorLoaded && editorRef.current && <GuiProblems editor={editorRef.current} />}
      {screensDialog && editorRef.current && (
        <GenerateScreensDialog
          editor={editorRef.current}
          fillOpenPage={screensDialog === 'open-page'}
          canRestore={canRestoreScreens()}
          onClose={() => setScreensDialog(null)}
          onRequest={(request) => void runScreensRequest(editorRef.current!, request)}
        />
      )}
      {/* Save status — the only user-visible confirmation that edits persist, driven by the storage listeners above.
          In the row of diagram tabs: every corner of the canvas can hold a button or a card. When the tabs need
          the room, the time wraps out of sight. */}
      {statusSlot && createPortal(
        <div aria-live="polite" className="flex h-5 gap-1.5 overflow-hidden text-[11px] font-medium leading-5">
          {saveStatus === 'saving' && <Loader2 className="size-3 shrink-0 animate-spin self-center text-brand" />}
          {saveStatus === 'saved' && <Check className="size-3 shrink-0 self-center text-emerald-600 dark:text-emerald-400" />}
          {saveStatus === 'error' && <AlertTriangle className="size-3 shrink-0 self-center text-destructive" />}
          <span className={saveStatus === 'error' ? 'text-destructive' : 'text-muted-foreground'}>
            <span className="whitespace-nowrap">{statusText}</span>{' '}
            {saveStatus === 'saved' && lastSavedAt && (
              <span className="whitespace-nowrap font-mono text-[10px]">
                · {lastSavedAt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </span>
        </div>,
        statusSlot,
      )}
    </div>
  );
};

// ============================================
// EDITOR INITIALIZATION
// ============================================

/**
 * Initialize GrapesJS editor with configuration.
 * GrapesJS core and plugins are dynamically imported so they are only
 * loaded when this editor component is actually mounted.
 */
async function initializeEditor(container: HTMLDivElement): Promise<Editor> {
  const [
    { default: grapesjs },
    { default: gjsPresetWebpage },
    { default: gjsStyleBg },
    { default: gjsBlocksBasic },
    { default: gjsLocaleDe },
    { default: gjsLocaleFr },
    { default: gjsLocaleEs },
    { default: gjsLocaleCa },
  ] = await Promise.all([
    import('grapesjs'),
    import('grapesjs-preset-webpage'),
    import('grapesjs-style-bg'),
    // @ts-ignore
    import('grapesjs-blocks-basic'),
    // GrapesJS built-in locale packs translate the editor's own chrome
    // (Style Manager property labels, panel tooltips, selector/trait managers).
    // No pack ships for `lb`; we provide `grapesjsLocaleLb` in `messagesAdd`.
    // @ts-ignore - locale subpaths have no bundled type declarations
    import('grapesjs/locale/de'),
    // @ts-ignore
    import('grapesjs/locale/fr'),
    // @ts-ignore
    import('grapesjs/locale/es'),
    // @ts-ignore
    import('grapesjs/locale/ca'),
  ]);
  // Load GrapesJS CSS as a side-effect
  await import('grapesjs/dist/css/grapes.min.css');

  // Match GrapesJS's own locale to the app language (base code, no region).
  const grapesjsLocale = (i18n.language || 'en').split('-')[0];

  const editor = grapesjs.init({
    container,
    height: '100%',
    width: 'auto',
    fromElement: false,
    telemetry: false,
    components: '', // Empty initially - pages will load default content

    canvasCss: CANVAS_CSS,
    canvas: {
      styles: CANVAS_STYLES,
      scripts: [],
      frameContent: CANVAS_FRAME_CONTENT,
    },

    // Translate GrapesJS's built-in UI chrome. `en` is the default; `lb` uses our
    // own pack (`grapesjsLocaleLb`) since GrapesJS ships none.
    //  - `detectLocale: false` — otherwise GrapesJS overrides `locale` with the
    //    browser language, ignoring the app's selected language.
    //  - `messagesAdd` (not `messages`) — extends the built-in `en` set instead
    //    of replacing it, so the English base and fallback stay intact.
    i18n: {
      locale: grapesjsLocale,
      localeFallback: 'en',
      detectLocale: false,
      messagesAdd: {
        de: gjsLocaleDe,
        fr: gjsLocaleFr,
        es: gjsLocaleEs,
        ca: gjsLocaleCa,
        // GrapesJS ships no `lb` pack; supply our own so the editor's own chrome
        // (Settings/Trait panel title, managers, device names) is translated in
        // Luxembourgish instead of falling back to English.
        lb: grapesjsLocaleLb,
      },
    },

    // Pages for 25 classes take more than the 500 steps GrapesJS keeps, and one undo then took back a part of them
    undoManager: { maximumStackLength: 10_000 },

    // Storage configuration
    storageManager: {
      type: 'remote',
      autosave: true,
      autoload: true,
      stepsBeforeSave: 1,
    },

    // A function gets no options from `pluginsOpts`, which goes by plugin name: pass them here.
    plugins: [
      panelNames,
      setupColorFields,
      (ed) => gjsPresetWebpage(ed, { blocks: ['link-block', 'text-basic'], showStylesOnChange: false, useCustomTheme: false }),
      (ed) => gjsStyleBg(ed, { propExtender: nameBackgroundKinds }),
      (ed) => gjsBlocksBasic(ed, { blocks: ['text', 'link', 'image'] }),
    ],

    styleManager: { sectors: styleSectors() as any },
    // The Style panel changes the selected element. To style everything of a class, click the class in the panel.
    selectorManager: { componentFirst: true },
    blockManager: { appendOnClick: addBlockToPage },
    assetManager: {
      uploadFile: (event: DragEvent, done?: any) => void addImageFiles(editor, event, done),
    } as any,

    showOffsets: true,
  });
  return editor;
}

/**
 * Setup all editor features in organized order
 */
function setupEditorFeatures(
  editor: Editor,
  setSaveStatus: (status: 'saved' | 'saving' | 'error') => void,
  saveIntervalRef: React.MutableRefObject<NodeJS.Timeout | null>,
  saveTimeoutRef: React.MutableRefObject<NodeJS.Timeout | null>,
): () => void {
  // Core features
  const cleanupStorage = setupProjectStorageIntegration(editor, setSaveStatus, saveIntervalRef, saveTimeoutRef);
  setupCommands(editor);
  setupKeyboardShortcuts(editor);
  keepCopiesTogether(editor);

  // Page system (consolidated)
  if (editor.Pages) {
    setupPageSystem(editor);
    addAutoGenerateGUIButton(editor);
  } else {
    console.warn('[GraphicalUIEditor] Pages API not available');
  }

  setupThemePanel(editor);
  setupPanelButtons(editor);
  setupDialogs(editor);
  setupAutoOpenSettings(editor);
  setupPreview(editor);
  setupEmptyPage(editor);
  removeHtmlImport(editor);
  setupBackgroundColor(editor);
  keepToolbarInReach(editor);

  // Additional features
  setupDataBindingTraits(editor);
  setupButtonText(editor);
  // Shared components, blocks and traits (also used by AgentGUIEditor).
  registerAllComponents(editor);
  // Not for the replies of an agent: people sign in on a page
  registerLoginComponent(editor);
  setupPalette(editor);

  // Return cleanup function
  return cleanupStorage;
}

/**
 * On a phone, the toolbar of a part that nearly fills the canvas goes to the top of the canvas, where GrapesJS puts it
 * for a taller part. Below such a part it would lie under the assistant's button or off the screen.
 */
function keepToolbarInReach(editor: Editor) {
  const assistantButton = 64; // its height and its distance from the bottom
  editor.on('canvas:tools:update', ({ type, top, height }: { type: string; top: number; height: number }) => {
    if (type !== 'global' || window.innerWidth >= 768) return;
    const toolbar = editor.Canvas.getToolbarEl()!;
    const barHeight = toolbar.offsetHeight;
    const room = editor.Canvas.getElement().clientHeight - assistantButton;
    if (top < barHeight && top + height + barHeight > room) toolbar.style.top = `${Math.min(-top, height)}px`;
  });
}

// ============================================
// STORAGE INTEGRATION
// ============================================

/**
 * Setup ProjectStorageRepository integration
 */
export function setupProjectStorageIntegration(
  editor: Editor,
  setSaveStatus: (status: 'saved' | 'saving' | 'error') => void,
  saveIntervalRef: React.MutableRefObject<NodeJS.Timeout | null>,
  saveTimeoutRef: React.MutableRefObject<NodeJS.Timeout | null>,
): () => void {
  const sm = editor.StorageManager;

  // Capture the diagram ID at init time to prevent saving to the wrong diagram
  // if a tab switch races with a pending save.
  const initProject = ProjectStorageRepository.getCurrentProject();
  const initDiagramId = initProject
    ? (initProject.diagrams?.GUINoCodeDiagram?.[initProject.currentDiagramIndices?.GUINoCodeDiagram ?? 0]?.id ?? null)
    : null;

  holdsStoredPages.set(editor, false);
  let hasFailed = false;
  // A load that went through ends with `project:load`: a page or a part that cannot be built throws before it
  editor.on('project:load', () => holdsStoredPages.set(editor, !hasFailed));
  const tellIfNotOpened = () => {
    if (holdsStoredPages.get(editor) || editor.getModel().destroyed) return;
    // For good: an answer of the assistant would be merged with the part of the pages that the editor holds
    hasFailed = true;
    setSaveStatus('error');
    // One message, also when the editor was opened twice
    reportError(i18n.t('editors.gui.pagesNotOpened'), { autoClose: false, toastId: 'gui-pages-not-opened' });
  };

  sm.add('remote', {
    async load() {
      try {
        const project = ProjectStorageRepository.getCurrentProject();
        const model = project ? getActiveDiagram(project, 'GUINoCodeDiagram')?.model : undefined;

        // If model exists and has valid GrapesJS data with pages, load it
        if (isGrapesJSProjectData(model)) {
          if (Array.isArray(model.pages) && model.pages.length > 0) {
            // console.log('[Storage] Loading GrapesJS data from project storage');
            return nameFormParts(model);
          }

          // Model exists but has no pages - this is a new/empty diagram (first visit)
          const activeDiagram = project ? getActiveDiagram(project, 'GUINoCodeDiagram') : undefined;
          if (project && activeDiagram && Array.isArray(model.pages) && model.pages.length === 0) {
            console.log('[Storage] First visit to GUI editor - initializing with default template');
            const defaultTemplate = createDefaultGUITemplate();

            // Save the template to the project (Redux sync via useStorageSync)
            ProjectStorageRepository.updateDiagram(
              project.id,
              'GUINoCodeDiagram',
              {
                ...activeDiagram,
                model: defaultTemplate,
                lastUpdate: new Date().toISOString(),
              }
            );

            return defaultTemplate;
          }

          // console.log('[Storage] Stored data has no pages, keeping defaults');
          return {};
        }

        // console.log('[Storage] No GrapesJS data found, starting fresh');
        return {};
      } catch (error) {
        console.error('[Storage] Error loading:', error);
        setSaveStatus('error');
        hasFailed = true;
        return {};
      } finally {
        // GrapesJS builds the pages right after this, before the next task
        setTimeout(tellIfNotOpened);
      }
    },

    async store(data: unknown) {
      try {
        if (!holdsStoredPages.get(editor)) {
          console.warn('[Storage] The stored pages are not loaded — skipping save');
          setSaveStatus('error');
          return;
        }
        setSaveStatus('saving');
        const project = ProjectStorageRepository.getCurrentProject();

        if (!project) {
          console.warn('[Storage] No active project found');
          setSaveStatus('error');
          return;
        }

        if (!isGrapesJSProjectData(data)) {
          console.warn('[Storage] Invalid GrapesJS format, skipping save');
          setSaveStatus('error');
          return;
        }

        // Verify this editor is still for the active GUI diagram to prevent
        // saving stale data to the wrong diagram slot during tab or project switches.
        const activeIndex = project.currentDiagramIndices?.GUINoCodeDiagram ?? 0;
        const activeDiagram = project.diagrams?.GUINoCodeDiagram?.[activeIndex];
        const isOtherDiagram = activeDiagram && initDiagramId && activeDiagram.id !== initDiagramId;
        if (project.id !== initProject?.id || isOtherDiagram) {
          console.warn('[Storage] Editor diagram mismatch — skipping save (stale editor)');
          setSaveStatus('error');
          return;
        }

        const otherTab = otherTabs.get(editor);
        if (otherTab?.settle()) return;

        const grapesData = projectForStorage(editor, data);
        if (otherTab?.isTakenOver(grapesData)) {
          setSaveStatus('saved');
          return;
        }
        const targetDiagram = activeDiagram || getActiveDiagram(project, 'GUINoCodeDiagram');
        const updated = ProjectStorageRepository.updateDiagram(
          project.id,
          'GUINoCodeDiagram',
          {
            ...targetDiagram,
            model: grapesData,
            lastUpdate: new Date().toISOString(),
          }
        );

        if (updated) {
          // Redux sync happens automatically via useStorageSync
          setSaveStatus('saved');
          otherTab?.saved(grapesData);
          if (targetDiagram) guiTraceRecorderOf(editor).record(project, targetDiagram, grapesData);
        } else {
          console.error('[Storage] Failed to save data');
          setSaveStatus('error');
          track('editor_action_failed', { editor: 'gui', action: 'save', reason: 'storage' });
        }
      } catch (error) {
        console.error('[Storage] Error saving:', error);
        setSaveStatus('error');
        trackFailure('editor_action_failed', error, { editor: 'gui', action: 'save', reason: 'exception' });
      }
    },
  });

  // Listen to storage events
  editor.on('storage:start', () => {
    setSaveStatus('saving');
  });

  // Loads only: `storage:end` also follows a failed or skipped save, whose status store() has set.
  editor.on('storage:end:load', () => {
    setSaveStatus('saved');
  });

  editor.on('storage:error', () => {
    setSaveStatus('error');
  });

  // Wait for editor to be fully loaded before setting up auto-save
  let isEditorReady = false;

  editor.on('load', () => {
    // Add a delay to ensure everything is fully initialized
    setTimeout(() => {
      // The project trace compares each save with the model as it loaded (ids given to traced components).
      const traceRecorder = guiTraceRecorderOf(editor, () => ProjectStorageRepository.getCurrentProject());
      traceRecorder.start();
      editor.on('component:add', (component: any) => traceRecorder.added(component));
      isEditorReady = true;
      // console.log('[Storage] Editor fully loaded, auto-save enabled');

      let isEditingText = false;
      let pendingSaveDuringEdit = false;

      // Fix #437: Track when user is editing text inline (RTE = Rich Text Editor)
      // to avoid auto-save resetting the cursor position
      editor.on('rte:enable', () => {
        isEditingText = true;
        // Cancel any pending save to prevent cursor reset
        if (saveTimeoutRef.current) {
          clearTimeout(saveTimeoutRef.current);
          saveTimeoutRef.current = null;
          pendingSaveDuringEdit = true;
        }
      });

      editor.on('rte:disable', () => {
        isEditingText = false;
        // Save any pending changes now that editing is done
        if (pendingSaveDuringEdit) {
          pendingSaveDuringEdit = false;
          debouncedSave();
        }
      });

      // Safe save function that checks if editor is ready
      const safeSave = () => {
        if (!isEditorReady) {
          console.log('[Storage] Editor not ready, skipping save');
          return;
        }

        // Fix #437: Defer save while user is editing text to avoid cursor reset
        if (isEditingText) {
          pendingSaveDuringEdit = true;
          return;
        }

        // Check if editor and its internals are still available
        if (!editor || !(editor as any).em || !(editor as any).em.storables) {
          console.log('[Storage] Editor not available or destroyed, skipping save');
          return;
        }

        try {
          // console.log('[Storage] Auto-saving changes...');
          editor.store();
        } catch (error) {
          console.error('[Storage] Auto-save error:', error);
        }
      };

      // Debounced save function to avoid too many saves
      const debouncedSave = () => {
        if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = setTimeout(safeSave, 2000); // Wait 2 seconds after last change
      };

      // Auto-save on changes
      editor.on('component:add component:remove component:update', debouncedSave);
      editor.on('page:add page:remove page:update', debouncedSave);
      editor.on('style:update', debouncedSave);

      // Periodic backup save every 30 seconds - store in ref so we can clear it.
      // Skipped when nothing changed: each store replaces the whole project
      // and re-renders the shell.
      saveIntervalRef.current = setInterval(() => {
        if (editor.getDirtyCount() === 0) return;
        safeSave();
      }, 30000);

      // console.log('[Storage] Auto-save listeners initialized');
    }, 2000); // Wait 2 seconds after load event
  });

  // Return cleanup function
  return () => {
    // console.log('[Storage] Cleaning up storage integration');
    isEditorReady = false;

    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }

    if (saveIntervalRef.current) {
      clearInterval(saveIntervalRef.current);
      saveIntervalRef.current = null;
    }
  };
}

// ============================================
// COMMANDS
// ============================================

/**
 * Setup custom commands for export, JSON, etc.
 */
/**
 * Setup custom commands for export, JSON, etc.
 */
function setupCommands(editor: Editor) {
  // Export template command
  editor.Commands.add('export-template', {
    run(editor: Editor) {
      const html = editor.getHtml() || '';
      const css = editor.getCss() || '';
      const fullCode = generateHTMLTemplate(html, css);

      const downloadBtn = createDownloadButton('download-html-btn', `📥 ${i18n.t('editors.gui.downloadHtml')}`);

      editor.Modal
        .setTitle(i18n.t('editors.gui.exportTemplate'))
        .setContent(createModalContent(downloadBtn, fullCode, 'export-code-textarea'))
        .open();

      setTimeout(() => {
        attachDownloadHandler('download-html-btn', fullCode, 'index.html', 'text/html');
      }, 100);
    },
  });

  // Show JSON command
  editor.Commands.add('show-json', {
    run(editor: Editor) {
      const projectData = JSON.stringify(editor.getProjectData(), null, 2);
      const downloadBtn = createDownloadButton('download-json-btn', `📥 ${i18n.t('editors.gui.downloadJson')}`);

      editor.Modal
        .setTitle(i18n.t('editors.gui.projectJson'))
        .setContent(createModalContent(downloadBtn, projectData, 'json-data-textarea'))
        .open();

      setTimeout(() => {
        attachDownloadHandler('download-json-btn', projectData, 'project.json', 'application/json');
      }, 100);
    },
  });

}

/**
 * Generate HTML template with CSS
 */
function generateHTMLTemplate(html: string, css: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
${css}
  </style>
</head>
<body>
${html}
  <script>
    console.log('Page loaded successfully');
  </script>
</body>
</html>`;
}

/**
 * Create download button HTML
 */
function createDownloadButton(id: string, label: string): string {
  return `
    <button id="${id}" style="margin-bottom: 15px; background: hsl(var(--brand)); color: hsl(var(--brand-foreground)); border: none; padding: 12px 24px; border-radius: 6px; cursor: pointer; font-weight: bold; font-size: 14px;">
      ${label}
    </button>
  `;
}

/**
 * Create modal content with textarea
 */
function createModalContent(downloadBtn: string, content: string, textareaId: string): string {
  return `
    <div style="padding: 20px;">
      ${downloadBtn}
      <textarea id="${textareaId}" style="width:100%; height: 450px; font-family: 'Courier New', monospace; font-size: 12px; padding: 15px; border: 1px solid hsl(var(--border)); border-radius: 8px; background: hsl(var(--muted)); color: hsl(var(--foreground));">${escapeHtml(content)}</textarea>
    </div>
  `;
}

/**
 * Attach download handler to button
 */
function attachDownloadHandler(buttonId: string, content: string, filename: string, mimeType: string) {
  const btn = document.getElementById(buttonId);
  if (btn) {
    btn.addEventListener('click', () => {
      downloadFile(content, filename, mimeType);
    });
  }
}

// ============================================
// KEYBOARD SHORTCUTS
// ============================================

/**
 * Setup keyboard shortcuts
 */
/**
 * Setup keyboard shortcuts
 */
export function setupKeyboardShortcuts(editor: Editor) {
  editor.on('load', () => {
    const keymaps = editor.Keymaps;
    // Keymaps ignores a handler's return value; only opts.prevent stops the browser's own
    // Save / Print / Bookmark dialog. Copy and paste keep the default so native text copy works.
    const prevent = { prevent: true };
    
    const shortcuts = [
      { id: 'core:save', keys: 'ctrl+s, ⌘+s', action: () => { editor.store(); }, opts: prevent },
      { id: 'core:preview-toggle', keys: 'ctrl+p, ⌘+p', action: () => {
        if (editor.Commands.isActive('preview')) editor.stopCommand('preview');
        else editor.runCommand('preview');
      }, opts: prevent },
      { id: 'core:undo', keys: 'ctrl+z, ⌘+z', action: () => { editor.runCommand('core:undo'); }, opts: prevent },
      { id: 'core:redo', keys: 'ctrl+shift+z, ⌘+shift+z', action: () => { editor.runCommand('core:redo'); }, opts: prevent },
      { id: 'core:copy', keys: 'ctrl+c, ⌘+c', action: () => { editor.runCommand('core:copy'); return false; } },
      { id: 'core:paste', keys: 'ctrl+v, ⌘+v', action: () => { editor.runCommand('core:paste'); return false; } },
      { id: 'core:component-delete', keys: 'delete, backspace', action: () => { 
        const selected = editor.getSelected();
        if (selected) selected.remove();
        return false;
      }},
      { id: 'core:component-duplicate', keys: 'ctrl+d, ⌘+d', action: () => {
        const selected = editor.getSelected();
        if (selected) {
          const cloned = selected.clone();
          const parent = selected.parent();
          if (parent) {
            const [added] = parent.append(cloned);
            pointAtCopy(editor, [selected], [added]);
            editor.select(added);
          }
        }
      }, opts: prevent },
      { id: 'core:component-select-parent', keys: 'escape', action: () => {
        const selected = editor.getSelected();
        if (selected) {
          const parent = selected.parent();
          if (parent && parent.get('type') !== 'wrapper') {
            editor.select(parent);
          }
        }
        return false;
      }},
      { id: 'core:export', keys: 'ctrl+e, ⌘+e', action: () => { editor.runCommand('export-template'); }, opts: prevent },
      { id: 'core:show-json', keys: 'ctrl+j, ⌘+j', action: () => { editor.runCommand('show-json'); }, opts: prevent },
    ];
    
    shortcuts.forEach(({ id, keys, action, opts }) => {
      keymaps.add(id, keys, action, opts);
    });

    // console.log('[Keyboard] Shortcuts registered');
  });
}

// ============================================
// PAGE ROUTING
// ============================================

/**
 * Add Auto-Generate GUI button to the devices panel
 */
function addAutoGenerateGUIButton(editor: Editor) {
  editor.on('load', () => {
    const panelManager = editor.Panels;

    // Add button to devices panel (where monitor, tablet, cellphone icons are)
    if (!panelManager.getButton('devices-c', 'auto-generate-gui')) {
      panelManager.addButton('devices-c', {
        id: 'auto-generate-gui',
        command: 'auto-generate-gui',
        context: 'auto-generate-gui', // not one of the devices: they keep their mark
        attributes: { title: i18n.t('editors.gui.autoGenerateTitle') },
        label: '<svg viewBox="0 0 24 24" style="width: 18px; height: 18px; fill: currentColor;"><path d="M7.5,5.6L5,7L6.4,4.5L5,2L7.5,3.4L10,2L8.6,4.5L10,7L7.5,5.6M19.5,15.4L22,14L20.6,16.5L22,19L19.5,17.6L17,19L18.4,16.5L17,14L19.5,15.4M22,2L20.6,4.5L22,7L19.5,5.6L17,7L18.4,4.5L17,2L19.5,3.4L22,2M13.34,12.78L15.78,10.34L13.66,8.22L11.22,10.66L13.34,12.78M14.37,7.29L16.71,9.63C17.1,10 17.1,10.65 16.71,11.04L5.04,22.71C4.65,23.1 4,23.1 3.63,22.71L1.29,20.37C0.9,20 0.9,19.35 1.29,18.96L12.96,7.29C13.35,6.9 14,6.9 14.37,7.29Z" /></svg>',
      });
    }

  });
}

/** The editor on screen. A message can outlive the one that showed it: opening the diagram again makes another. */
let openEditor: Editor | null = null;

/** Do what the user asked for in the dialog of the wand button, and say what came of it. */
export async function runScreensRequest(editor: Editor, request: ScreensRequest) {
  const restore = { label: i18n.t('editors.gui.generateScreens.restore'), run: () => runScreensRequest(editor, { kind: 'restore' }) };
  try {
    if (request.kind === 'restore') {
      if (await restoreScreens(openEditor)) toast.success(i18n.t('editors.gui.generateScreens.restored'));
      else toast.info(i18n.t('editors.gui.generateScreens.notRestored'));
      return;
    }
    let message = '';
    let isReplaced = false;
    const pagesCount = await changeScreensFromClassDiagram(editor, async (appName) => {
      if (request.kind === 'create') {
        isReplaced = editor.Pages.getAll().some(hasContent);
        const count = await replaceScreens(editor, appName, request.classIds, request.naming);
        message = i18n.t('editors.gui.generateScreens.created', { count });
        return count;
      }
      if (request.kind === 'fill') {
        await fillPage(editor, request.page, request.classId);
        message = i18n.t('editors.gui.generateScreens.filled', {
          name: request.page.getName(), className: readableLabel(getClassMetadata(request.classId)?.name ?? ''),
        });
        return 1;
      }
      // Pages are renamed first: the pages that are added are then placed among the names they have now
      const { renamed, recordsKept } = request.renames?.length ? renamePages(editor, request.renames) : { renamed: [], recordsKept: [] };
      const { added, pagesWithoutMenu } = request.additions.length > 0
        ? await applyAdditions(editor, request.additions, request.naming)
        : { added: [], pagesWithoutMenu: [] };
      if (renamed.length > 0 && request.additions.length === 0) await editor.store();
      const parts = [
        ...(renamed.length > 0 ? [i18n.t('editors.gui.generateScreens.renamed', { names: renamed.join(', ') })] : []),
        ...(added.length > 0 ? [i18n.t('editors.gui.generateScreens.added', { names: added.join(', ') })] : []),
      ];
      message = parts.length > 0 ? parts.join(' ') : i18n.t('editors.gui.generateScreens.updated');
      if (recordsKept.length > 0) message += ` ${i18n.t('editors.gui.generateScreens.recordsKept', { names: recordsKept.join(', ') })}`;
      if (pagesWithoutMenu.length > 0) message += ` ${i18n.t('editors.gui.generateScreens.withoutMenu', { names: pagesWithoutMenu.join(', ') })}`;
      return added.length + renamed.length;
    }, request.kind === 'create');
    track('editor_action', { editor: 'gui', action: 'generate_from_classes', pages_count: pagesCount, kind: 'manual' });
    toast.success(<ActionToast message={message} action={isReplaced ? restore : undefined} />);
  } catch (error) {
    console.error('[Auto-Generate] Error:', error);
    trackFailure('editor_action_failed', error, {
      editor: 'gui',
      action: 'generate_from_classes',
      reason: generationFailureReason(error),
    });
    // An invalid class diagram already shows its errors in a modal.
    if (!(error instanceof ClassDiagramInvalidError)) {
      reportError(i18n.t('editors.gui.errorGeneratingGui', { message: (error as Error).message }), { error });
    }
  }
}

const ActionToast: React.FC<{ message: string; action?: { label: string; run: () => void }; closeToast?: () => void }> = ({
  message, action, closeToast,
}) => (
  <div className="flex flex-col items-start gap-1">
    <span>{message}</span>
    {action && (
      <button
        type="button"
        className="text-sm font-medium text-brand-dark underline-offset-2 hover:underline dark:text-brand-light"
        onClick={() => {
          closeToast?.();
          action.run();
        }}
      >
        {action.label}
      </button>
    )}
  </div>
);

/** Replace all pages by the default screens; those there were can be restored. */
async function replaceScreens(editor: Editor, appName: string, classIds?: string[], naming?: ScreenNaming): Promise<number> {
  if (editor.Pages.getAll().some(hasContent)) keepScreens(editor);
  const count = await buildDefaultScreens(editor, appName, classIds, naming);
  // The new fields get the ids of their attributes
  followModel(editor);
  noteMadeScreens(editor);
  return count;
}

/** Thrown once the class diagram failed validation; its errors are already shown in a dialog. */
class ClassDiagramInvalidError extends Error {
  constructor() {
    super(i18n.t('editors.gui.qualityCheckFailed'));
    this.name = 'ClassDiagramInvalidError';
  }
}

const generationFailureReason = (error: unknown): string =>
  error instanceof ClassDiagramInvalidError ? 'validation' : 'exception';

/** Resolves once the editor holds what is stored, which would replace anything built before; or once it is closed. */
const untilLoaded = (editor: Editor) => new Promise<void>((resolve) => {
  if (editor.getModel().destroyed) return resolve(); // it says neither any more
  editor.onReady(() => resolve());
  editor.once('destroy', () => resolve());
});

/**
 * Replace the pages by the default screens of the class diagram, or with `onlyMissing` add pages for the classes that
 * have none. Resolves to the number of pages created.
 */
export const autoGenerateGUIFromClassDiagram = (editor: Editor, { onlyMissing = false } = {}): Promise<number> =>
  changeScreensFromClassDiagram(editor, (appName) => (onlyMissing ? addMissingPages(editor) : replaceScreens(editor, appName)), !onlyMissing);

/**
 * Check the class diagram, then let `change` make pages from it for the app called `appName`. When the editor is
 * closed before it comes to that, it rejects and the stored GUI stays as it was. `derivesAll`: `change` replaces the
 * pages, so the trace takes every element it rebuilt as derived from the class diagram as it is now.
 */
async function changeScreensFromClassDiagram(
  editor: Editor, change: (appName: string) => Promise<number>, derivesAll = false,
): Promise<number> {
  // Get class diagram model for validation
  const project = ProjectStorageRepository.getCurrentProject();
  if (!project) {
    throw new Error(i18n.t('editors.gui.noActiveProject'));
  }
  const activeGUI = getActiveDiagram(project, 'GUINoCodeDiagram');
  const classDiagramData = getReferencedDiagram(project, activeGUI, 'ClassDiagram');
  const classDiagramModel = classDiagramData?.model;
  if (!classDiagramModel) {
    throw new Error(i18n.t('editors.gui.noClassDiagramFound'));
  }

  // Run backend validation before generating GUI
  // Suppress toasts for GUI generation validation
  const result: any = await validateDiagram(null, 'ClassDiagram', { ...classDiagramModel, _suppressToasts: true });
  if (result.checkFailed) {
    // The check itself failed (server unreachable, timeout): that says nothing about the diagram.
    throw new Error(describeNetworkError(result.failure));
  }
  if (!result.isValid) {
    const errors: string[] = result.errors?.length ? result.errors : [i18n.t('editors.gui.unknownError')];
    void globalAlert({
      title: i18n.t('editors.gui.qualityCheckFailed'),
      description: [i18n.t('editors.gui.qualityCheckFailedMessage'), ...errors.map((e) => `\u2022 ${e}`)].join('\n\n'),
    });
    throw new ClassDiagramInvalidError();
  }

  await untilLoaded(editor);
  if (editor.getModel().destroyed) {
    throw new Error(i18n.t('editors.gui.closedBeforeScreens'));
  }

  if (getClassOptions().length === 0) {
    throw new Error(i18n.t('editors.gui.noClassesFound'));
  }
  if (getScreenClasses().length === 0) {
    throw new Error(i18n.t('editors.gui.generateScreens.noClassToShow'));
  }

  // From clearing the pages to the last save, the GUI generator's saves are one run in the project trace.
  const traceRecorder = guiTraceRecorderOf(editor);
  traceRecorder.beginDerivation({ all: derivesAll });
  try {
    // The project can have been renamed during the check
    const current = ProjectStorageRepository.loadProject(project.id) ?? project;
    const pagesCount = await change(appNameOf(current, current.diagrams.GUINoCodeDiagram.find(({ id }) => id === activeGUI?.id)));
    // The new fields get the ids of their attributes
    followModel(editor);
    return pagesCount;
  } finally {
    traceRecorder.endDerivation();
  }
}

// ============================================
// DATA BINDING
// ============================================

/**
 * Setup data binding traits for components
 */
/**
 * Setup data binding traits for components
 */
export function setupDataBindingTraits(editor: Editor) {
  // Bindings are picked from the class diagram, never typed by hand: the
  // class dropdown lists the referenced diagram's classes, and the two field
  // dropdowns list the chosen class's attributes. Options are rebuilt on
  // every selection so they track class-diagram changes.
  const fieldOptions = (classId: string) => {
    const meta = classId ? getClassMetadata(classId) : null;
    const attrs = (meta?.attributes || []).map((a: any) => ({ value: a.name, label: a.name }));
    return [{ value: '', label: '—' }, ...attrs];
  };

  const currentValue = (component: any, name: string) =>
    component.get(name) ?? component.getAttributes()[name] ?? '';

  const rebuildBindingTraits = (component: any) => {
    const traits = component.get('traits');
    const classId = currentValue(component, 'data-source');
    const defs = [
      {
        type: 'select',
        label: i18n.t('editors.gui.traitDataSource'),
        name: 'data-source',
        options: [{ value: '', label: '—' }, ...getClassOptions()],
        changeProp: 1,
      },
      {
        type: 'select',
        label: i18n.t('editors.gui.traitDisplayField'),
        name: 'label-field',
        options: fieldOptions(classId),
        changeProp: 1,
      },
      {
        type: 'select',
        label: i18n.t('editors.gui.traitValueField'),
        name: 'value-field',
        options: fieldOptions(classId),
        changeProp: 1,
      },
    ];
    defs.forEach((def) => {
      // Update a field in place: removing it while the panel is open makes it disappear from the panel.
      const existing = traits.where({ name: def.name })[0];
      if (existing) existing.set(def);
      else traits.add({ ...def, value: currentValue(component, def.name) });
    });
  };

  editor.on('component:selected', (component: any) => {
    if (!component || !isDataBindable(component)) return;
    // What a form saves is chosen in the settings of the form and its inputs
    if (!['list', 'data-list'].includes(component.get('type')) && component.closest('form')) return;

    rebuildBindingTraits(component);

    if (!component.__dsBindingWired) {
      component.__dsBindingWired = true;
      // Mirror binding values into HTML attributes (what the generator
      // reads) and refresh the field dropdowns when the class changes.
      BINDING_SETTINGS.forEach((name) => {
        component.on(`change:${name}`, () => {
          const attrs = { ...component.getAttributes() };
          attrs[name] = component.get(name) || '';
          component.setAttributes(attrs);
        });
      });
      component.on('change:data-source', () => rebuildBindingTraits(component));
    }
  });

  editor.on('load', () => {
    editor.Pages.getAll().forEach((page) => page.getMainComponent().onAll(removeUnusedBinding));
  });

  // Visual indicator for components with data binding
  editor.on('component:update', (component: any) => {
    const attrs = component.getAttributes();
    if (attrs['data-source'] || attrs['data-bind']) {
      component.addClass('has-data-binding');
    } else {
      component.removeClass('has-data-binding');
    }
  });

  console.log('[Data Binding] System initialized');
}
