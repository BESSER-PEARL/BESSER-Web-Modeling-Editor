/**
 * An assistant edit of the class diagram sent while another editor (the GUI
 * editor) is open. Prod 8.11, 2026-12-08: the reply said "Applied 2 changes",
 * the class diagram's lastUpdate moved, and the saved diagram did not have the
 * change. With the Class editor open the same edit was kept.
 *
 * The assistant switches to the class diagram and applies the change through
 * the modeling service. That service's editor is the class editor from BEFORE
 * the GUI tab was opened (it is never cleared on unmount), while the class
 * editor the switch mounts loads the diagram as it was at the switch. When the
 * new editor is not ready yet, the change goes to the old editor, the visible
 * one shows the old model, and its next change event saves the old model back.
 *
 * Real store, storage, assistant logic, injection, modeling service and editor
 * component; only the canvas engine and the WebSocket client are fakes.
 */

import React, { useState } from 'react';
import { UMLDiagramType } from '@besser/wme';
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { Provider, useSelector } from 'react-redux';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { InjectionCommand } from '../../services';
import { switchDiagramIndexThunk, switchDiagramTypeThunk, syncProjectFromOtherTab, workspaceReducer } from '../../../../app/store/workspaceSlice';
import { errorReducer } from '../../../../app/store/errorManagementSlice';
import { specDrivenReducer } from '../../../../features/spec-driven';
import { BesserEditorProvider } from '../../../editors';
// eslint-disable-next-line no-restricted-imports -- the real editor component, not in editors/index.ts
import { BesserEditorComponent } from '../../../editors/uml/BesserEditorComponent';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, createEmptyDiagram, getActiveDiagram } from '../../../../shared/types/project';
import type { BesserProject } from '../../../../shared/types/project';
import { ModifierFactory } from '../../services/modifiers/factory';
// Loaded up front so the injection's dynamic imports resolve at once.
import '../../services/modifiers/base';
import '../../services/converters';
import { conversationStore } from '../assistantConversationStore';
import { noteGeneration } from '../../../../shared/services/generatedCode';
import { clearUndoStack, lastEdit } from '../../services/undoStack';
import { setGlobalConfirmHandler } from '../../../../shared/services/confirm/globalConfirm';

/* ---- fakes: canvas engine and WebSocket client ---- */

type Deferred = { promise: Promise<void>; resolve: () => void };
const deferred = (): Deferred => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};

interface FakeEditorInstance {
  model: any;
  ready: Promise<void>;
  destroyed: boolean;
  applyModel(model: any): void;
  emitChange(): void;
}

const engine = vi.hoisted(() => ({
  editors: [] as any[],
  /** Readiness of the next editor created; a resolved one by default. */
  nextReady: undefined as Promise<void> | undefined,
  /** Emit once right after the host subscribes, as React Flow's first measurement of the loaded nodes. */
  measureOnLoad: false,
}));

vi.mock('@besser/wme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@besser/wme')>();
  class FakeEditor {
    private current: any = undefined;
    private subscribers = new Map<number, (model: any) => void>();
    private nextId = 1;
    ready: Promise<void>;
    destroyed = false;
    canvasView = { x: 0, y: 0, zoom: 1 };
    constructor() {
      this.ready = engine.nextReady ?? Promise.resolve();
      engine.nextReady = undefined;
      engine.editors.push(this);
    }
    get nextRender() {
      return this.ready;
    }
    /** A load: no change event, as the real setter runs before the host subscribes. */
    set model(model: any) {
      this.current = JSON.parse(JSON.stringify(model));
    }
    get model() {
      return this.current;
    }
    /** An in-place edit: the real editor's store update notifies the subscribers. */
    applyModel(model: any) {
      this.current = JSON.parse(JSON.stringify(model));
      this.emitChange();
    }
    /** Any later change event: React Flow measuring the loaded nodes, a click, a drag. */
    emitChange() {
      for (const callback of this.subscribers.values()) callback(this.current);
    }
    subscribeToModelChange(callback: (model: any) => void) {
      const id = this.nextId++;
      this.subscribers.set(id, callback);
      if (engine.measureOnLoad) setTimeout(() => this.emitChange(), 0);
      return id;
    }
    unsubscribeFromModelChange(id: number) {
      this.subscribers.delete(id);
    }
    subscribeToBesserErrors() {
      return 0;
    }
    setAgentDiagramLinker() {}
    setLineageProvider() {}
    setElementPickerProvider() {}
    setTraceabilityProvider() {}
    restoreView() {}
    destroy() {
      this.destroyed = true;
    }
  }
  return { ...actual, BesserEditor: FakeEditor };
});

const client = vi.hoisted(() => ({
  onInjection: undefined as ((command: unknown) => void) | undefined,
  onAction: new Set<(payload: unknown) => void>(),
}));

vi.mock('../../services', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services')>();
  const noopUnsub = () => {};
  class FakeAssistantClient {
    onMessage() { return noopUnsub; }
    onInjection(handler: (command: unknown) => void) {
      client.onInjection = handler;
      return noopUnsub;
    }
    onAction(handler: (payload: unknown) => void) {
      client.onAction.add(handler);
      return () => client.onAction.delete(handler);
    }
    onConnection() { return noopUnsub; }
    onTyping() { return noopUnsub; }
    clearHandlers() {}
    connect() { return Promise.resolve(); }
    disconnect() {}
    resetSession() {}
    setContextProvider() {}
    setHistoryProvider() {}
    get turnId() { return null; }
    sendMessage() { return 'sent'; }
    sendVoiceMessage() { return 'sent'; }
    sendFrontendEvent() { return 'sent'; }
    get connected() { return true; }
    get connectionState() { return 'connected'; }
  }
  const sharedFake = new FakeAssistantClient();
  return { ...actual, AssistantClient: FakeAssistantClient, getSharedAssistantClient: () => sharedFake };
});

vi.mock('../../../../shared/services/validation/validateDiagram', () => ({
  validateDiagram: vi.fn(async () => ({ isValid: true, errors: [], warnings: [] })),
}));
vi.mock('../../../inter-diagram', () => ({
  useAgentDiagramLinker: () => null,
  useElementPickerProvider: () => null,
}));
vi.mock('../../../traceability', () => ({ useTraceabilityProvider: () => null }));
vi.mock('react-toastify', () => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn(), warn: vi.fn() },
}));
vi.mock('../../../../shared/services/analytics/events', () => ({
  track: vi.fn(),
  errorProperties: () => ({ error_type: 'Error', network_error: false }),
}));

import { useAssistantLogic } from '../useAssistantLogic';
import { validateDiagram } from '../../../../shared/services/validation/validateDiagram';

/* ---- the workspace: editor area + assistant ---- */

const classNames = (model: any): string[] =>
  (model?.nodes ?? []).filter((n: any) => n.type === 'class').map((n: any) => n.data?.name);

function libraryProject(): BesserProject {
  const project = createDefaultProject('Library', '', '');
  const classDiagram = project.diagrams.ClassDiagram[0];
  classDiagram.model = ModifierFactory.getModifier('ClassDiagram').applyModification(classDiagram.model as any, {
    action: 'add_class',
    target: { className: 'Book' },
    changes: { className: 'Book' },
  } as any) as any;
  project.currentDiagramType = 'ClassDiagram';
  return project;
}

function renderWorkspace(project: BesserProject, openType: 'ClassDiagram' | 'GUINoCodeDiagram' = 'ClassDiagram') {
  project.currentDiagramType = openType;
  ProjectStorageRepository.saveProject(project);
  const initial = workspaceReducer(undefined, { type: '@@init' });
  const workspace = {
    ...initial,
    project,
    activeDiagramType: openType,
    activeDiagramIndex: 0,
    activeDiagram: getActiveDiagram(project, openType)!,
    editorRevision: 1,
  };
  const reducer = combineReducers({ workspace: workspaceReducer, errors: errorReducer, specDriven: specDrivenReducer });
  const store = configureStore({
    reducer,
    preloadedState: { workspace } as never,
    middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false }),
  });

  // As WorkspaceShell's handleAssistantSwitchDiagram: switch, then two frames.
  const switchDiagram = async (diagramType: string) => {
    try {
      await store.dispatch(switchDiagramTypeThunk({ diagramType: diagramType as never })).unwrap();
    } catch {
      return false;
    }
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    return true;
  };

  let visibleEditor: FakeEditorInstance | undefined;

  // As EditorView: the UML canvas is unmounted while the GUI editor is open.
  function EditorArea() {
    const type = useSelector((s: any) => s.workspace.activeDiagramType);
    return type === 'GUINoCodeDiagram' ? <div data-testid="gui-editor" /> : <BesserEditorComponent />;
  }
  function Assistant() {
    useAssistantLogic({ isActive: true, switchDiagram, surface: 'workspace' });
    return null;
  }
  function Workspace() {
    const [editor, setEditor] = useState<any>(undefined);
    visibleEditor = editor;
    return (
      <BesserEditorProvider value={{ editor, setEditor }}>
        <EditorArea />
        <Assistant />
      </BesserEditorProvider>
    );
  }

  render(
    <Provider store={store}>
      <Workspace />
    </Provider>,
  );

  const storedClassModel = (tab = 0) =>
    ProjectStorageRepository.loadProject(project.id)!.diagrams.ClassDiagram[tab].model;
  const storedGuiModel = () => ProjectStorageRepository.loadProject(project.id)!.diagrams.GUINoCodeDiagram[0].model;
  return { store, storedClassModel, storedGuiModel, visible: () => visibleEditor };
}

const addGenre = (diagramId: string): InjectionCommand =>
  ({
    action: 'modify_model',
    diagramType: 'ClassDiagram',
    diagramId,
    message: 'Applied 1 change: added class Genre',
    modifications: [{ action: 'add_class', target: { className: 'Genre' }, changes: { className: 'Genre' } }],
  }) as unknown as InjectionCommand;

const replyShown = () => conversationStore.getMessages().some((m) => m.content.includes('added class Genre'));
const errorShown = () => conversationStore.getMessages().find((m) => m.isError)?.content;

async function sendEdit(diagramId: string) {
  await waitFor(() => expect(client.onInjection).toBeDefined());
  await act(async () => {
    client.onInjection!(addGenre(diagramId));
  });
  await waitFor(() => expect(replyShown() || errorShown()).toBeTruthy(), { timeout: 4000 });
  expect(errorShown()).toBeUndefined();
}

/** The visible editor's next change event, then the editor component's 300 ms save debounce. */
async function nextCanvasEventSaved(editor: FakeEditorInstance) {
  await act(async () => {
    editor.emitChange();
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  engine.editors = [];
  engine.nextReady = undefined;
  engine.measureOnLoad = false;
  conversationStore.setMessages([]);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('assistant class-diagram edit while another editor is open', () => {
  it('keeps the edit when the class editor the switch mounts loads after the change is written', async () => {
    const project = libraryProject();
    const classDiagramId = project.diagrams.ClassDiagram[0].id;
    const { store, storedClassModel, visible } = renderWorkspace(project);

    // The user worked in the Class editor, then opened the GUI editor.
    await waitFor(() => expect(visible()).toBeDefined());
    await act(async () => {
      await store.dispatch(switchDiagramTypeThunk({ diagramType: 'GUINoCodeDiagram' })).unwrap();
    });
    await waitFor(() => expect(visible()).toBeUndefined());

    // The class editor the assistant's switch mounts finishes loading once
    // the assistant has written its change (or after 300 ms at the latest).
    const loaded = deferred();
    engine.nextReady = loaded.promise;
    const unsubscribe = store.subscribe(() => {
      if (classNames(storedClassModel()).includes('Genre')) loaded.resolve();
    });
    setTimeout(loaded.resolve, 300);

    await sendEdit(classDiagramId);
    unsubscribe();

    expect(store.getState().workspace.activeDiagramType).toBe('ClassDiagram');
    await waitFor(() => expect(visible()).toBeDefined());
    const shown = visible()!;
    expect(shown.destroyed).toBe(false);
    // The saved diagram keeps the change after the canvas's next change event ...
    await nextCanvasEventSaved(shown);
    expect(classNames(storedClassModel())).toEqual(expect.arrayContaining(['Book', 'Genre']));
    expect(classNames(store.getState().workspace.activeDiagram?.model)).toEqual(
      expect.arrayContaining(['Book', 'Genre']),
    );
    // ... and the canvas the user sees has it.
    expect(classNames(shown.model)).toEqual(expect.arrayContaining(['Book', 'Genre']));
  });

  it('keeps the edit when the class editor the switch mounts is ready at once', async () => {
    engine.measureOnLoad = true;
    const project = libraryProject();
    const { store, storedClassModel, visible } = renderWorkspace(project);
    await waitFor(() => expect(visible()).toBeDefined());
    await act(async () => {
      await store.dispatch(switchDiagramTypeThunk({ diagramType: 'GUINoCodeDiagram' })).unwrap();
    });
    await waitFor(() => expect(visible()).toBeUndefined());

    await sendEdit(project.diagrams.ClassDiagram[0].id);

    await waitFor(() => expect(visible()).toBeDefined());
    const shown = visible()!;
    expect(classNames(shown.model)).toEqual(expect.arrayContaining(['Book', 'Genre']));
    await nextCanvasEventSaved(shown);
    expect(classNames(storedClassModel())).toEqual(expect.arrayContaining(['Book', 'Genre']));
  });

  it('keeps the edit of another class tab, reached through two switches', async () => {
    const project = libraryProject();
    const second = { ...createEmptyDiagram('Loans', UMLDiagramType.ClassDiagram), id: 'loans-tab' };
    second.model = { ...(project.diagrams.ClassDiagram[0].model as any) };
    project.diagrams.ClassDiagram.push(second);
    const { store, storedClassModel, visible } = renderWorkspace(project);
    await waitFor(() => expect(visible()).toBeDefined());
    await act(async () => {
      await store.dispatch(switchDiagramTypeThunk({ diagramType: 'GUINoCodeDiagram' })).unwrap();
    });
    await waitFor(() => expect(visible()).toBeUndefined());

    // The editor for the first class tab, mounted by the type switch, loads late.
    const loaded = deferred();
    engine.nextReady = loaded.promise;
    const unsubscribe = store.subscribe(() => {
      if (classNames(storedClassModel(1)).includes('Genre')) loaded.resolve();
    });
    setTimeout(loaded.resolve, 300);

    await sendEdit('loans-tab');
    unsubscribe();

    await waitFor(() => expect(store.getState().workspace.activeDiagram?.id).toBe('loans-tab'));
    await waitFor(() => expect(visible()).toBeDefined());
    await nextCanvasEventSaved(visible()!);
    expect(classNames(storedClassModel(1))).toEqual(expect.arrayContaining(['Book', 'Genre']));
    expect(classNames(storedClassModel(0))).toEqual(['Book']);
    expect(classNames(visible()!.model)).toEqual(expect.arrayContaining(['Book', 'Genre']));
  });

  it.each([[true, ['Mine', 'Genre']], [false, ['Theirs', 'Genre']]])('waits while the user picks between two browser tabs, then changes that version (keep: %s)', async (keepsThis, expected) => {
    const project = libraryProject();
    const { store, storedClassModel, visible } = renderWorkspace(project);
    await waitFor(() => expect(visible()).toBeDefined());
    let answer!: (value: boolean) => void;
    setGlobalConfirmHandler(() => new Promise((resolve) => { answer = resolve; }));
    const named = (name: string) => JSON.parse(JSON.stringify(storedClassModel()).replaceAll('"Book"', `"${name}"`));
    const theirs = structuredClone(project);
    theirs.diagrams.ClassDiagram[0].model = named('Theirs');

    act(() => visible()!.applyModel(named('Mine')));
    localStorage.setItem(`besser_project_${project.id}`, JSON.stringify(theirs));
    await act(async () => { await store.dispatch(syncProjectFromOtherTab(ProjectStorageRepository.loadProject(project.id)!)); });
    act(() => client.onInjection!(addGenre(project.diagrams.ClassDiagram[0].id)));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 200)));
    expect([classNames(storedClassModel()), classNames(visible()!.model)]).toEqual([['Theirs'], ['Mine']]);

    await act(async () => answer(keepsThis));
    await waitFor(() => expect(replyShown()).toBe(true));
    await nextCanvasEventSaved(visible()!);
    expect([classNames(storedClassModel()), classNames(visible()!.model)]).toEqual([expected, expected]);
    setGlobalConfirmHandler(null);
  });

  // No class editor this session: the assistant has no modeling service and
  // writes to storage, then re-creates the editor.
  it.each([
    ['still loading', false],
    ['loaded, with its first save pending', true],
  ])('keeps the edit when the GUI editor was the first one opened (new editor %s)', async (_, loadedFirst) => {
    const project = libraryProject();
    const { store, storedClassModel, visible } = renderWorkspace(project, 'GUINoCodeDiagram');
    await waitFor(() => expect(client.onInjection).toBeDefined());
    expect(visible()).toBeUndefined();

    engine.measureOnLoad = loadedFirst;
    if (!loadedFirst) {
      const loaded = deferred();
      engine.nextReady = loaded.promise;
      setTimeout(loaded.resolve, 300);
    }

    await sendEdit(project.diagrams.ClassDiagram[0].id);

    expect(store.getState().workspace.activeDiagramType).toBe('ClassDiagram');
    await waitFor(() => expect(visible()).toBeDefined());
    await waitFor(() => expect(visible()!.model).toBeDefined());
    await nextCanvasEventSaved(visible()!);
    expect(classNames(storedClassModel())).toEqual(expect.arrayContaining(['Book', 'Genre']));
    expect(classNames(visible()!.model)).toEqual(expect.arrayContaining(['Book', 'Genre']));
  });

  it('keeps the edit with the Class editor open (control)', async () => {
    const project = libraryProject();
    const { storedClassModel, visible } = renderWorkspace(project);
    await waitFor(() => expect(visible()).toBeDefined());

    await sendEdit(project.diagrams.ClassDiagram[0].id);

    const shown = visible()!;
    expect(classNames(shown.model)).toEqual(expect.arrayContaining(['Book', 'Genre']));
    await nextCanvasEventSaved(shown);
    expect(classNames(storedClassModel())).toEqual(expect.arrayContaining(['Book', 'Genre']));
  });
});

// The edit waits up to ~3 s for the editor that shows the target diagram. A
// tab switch by the user in that time must not send it to another diagram.
describe('assistant class-diagram edit when the user leaves the target diagram during the wait', () => {
  beforeEach(() => clearUndoStack());

  /** GUI open after the Class editor; the class editor the assistant's switch mounts never finishes loading. */
  async function editWhileTargetLoads(project: BesserProject) {
    const workspace = renderWorkspace(project);
    const { store, visible } = workspace;
    await waitFor(() => expect(visible()).toBeDefined());
    await act(async () => {
      await store.dispatch(switchDiagramTypeThunk({ diagramType: 'GUINoCodeDiagram' })).unwrap();
    });
    await waitFor(() => expect(visible()).toBeUndefined());
    engine.nextReady = deferred().promise;

    await waitFor(() => expect(client.onInjection).toBeDefined());
    await act(async () => {
      client.onInjection!(addGenre(project.diagrams.ClassDiagram[0].id));
    });
    // Switched, modification computed, now waiting.
    await waitFor(() => expect(store.getState().workspace.activeDiagramType).toBe('ClassDiagram'));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    return workspace;
  }

  async function settled() {
    await waitFor(() => expect(replyShown() || errorShown()).toBeTruthy(), { timeout: 5000 });
  }

  it('does not write the edit into the class tab the user opens', async () => {
    const project = libraryProject();
    const loans = { ...createEmptyDiagram('Loans', UMLDiagramType.ClassDiagram), id: 'loans-tab' };
    loans.model = ModifierFactory.getModifier('ClassDiagram').applyModification(loans.model as any, {
      action: 'add_class',
      target: { className: 'Loan' },
      changes: { className: 'Loan' },
    } as any) as any;
    project.diagrams.ClassDiagram.push(loans);
    const { store, storedClassModel, visible } = await editWhileTargetLoads(project);

    await act(async () => {
      await store.dispatch(switchDiagramIndexThunk({ diagramType: 'ClassDiagram', index: 1 })).unwrap();
    });
    await settled();

    expect(store.getState().workspace.activeDiagram?.id).toBe('loans-tab');
    expect(classNames(storedClassModel(1))).toEqual(['Loan']);
    expect(classNames(storedClassModel(0))).toEqual(['Book']);
    await waitFor(() => expect(visible()).toBeDefined());
    expect(classNames(visible()!.model)).toEqual(['Loan']);
    await nextCanvasEventSaved(visible()!);
    expect(classNames(storedClassModel(1))).toEqual(['Loan']);
    expect(errorShown()).toMatch(/nothing was changed/);
    // Undo must not write the first tab's model into the tab now open.
    expect(lastEdit(project.id)).toBeUndefined();
  }, 10000);

  it('does not write the edit into the diagram of another type the user opens', async () => {
    const project = libraryProject();
    const guiBefore = JSON.stringify(project.diagrams.GUINoCodeDiagram[0].model);
    const { store, storedClassModel, storedGuiModel } = await editWhileTargetLoads(project);

    await act(async () => {
      await store.dispatch(switchDiagramTypeThunk({ diagramType: 'GUINoCodeDiagram' })).unwrap();
    });
    await settled();

    expect(store.getState().workspace.activeDiagramType).toBe('GUINoCodeDiagram');
    expect(JSON.stringify(storedGuiModel())).toBe(guiBefore);
    expect(classNames(storedClassModel(0))).toEqual(['Book']);
    expect(errorShown()).toMatch(/nothing was changed/);
    expect(lastEdit(project.id)).toBeUndefined();
  }, 10000);
});

describe('"undo that" in the chat', () => {
  const question = vi.fn(async (_: { description: string }) => true);

  beforeEach(() => {
    clearUndoStack();
    question.mockClear();
    setGlobalConfirmHandler(question as never);
  });
  afterEach(() => setGlobalConfirmHandler(null));

  const replies = () => conversationStore.getMessages().filter((m) => m.role === 'assistant' && !m.isProgress).map((m) => m.content);

  /** One change by the assistant: a new class, in turn `turnId`. */
  async function addClass(diagramId: string, name: string, turnId?: string) {
    const said = `Added the **${name}** class.`;
    await waitFor(() => expect(client.onInjection).toBeDefined());
    await act(async () => {
      client.onInjection!({
        action: 'modify_model', diagramType: 'ClassDiagram', diagramId, turnId, message: `${said}\n\nAnything else?`,
        modifications: [{ action: 'add_class', target: { className: name }, changes: { className: name } }],
      });
    });
    await waitFor(() => expect(replies().some((text) => text.startsWith(said))).toBe(true), { timeout: 4000 });
  }

  async function undo() {
    const count = replies().length;
    await act(async () => client.onAction.forEach((handler) => handler({ action: 'undo_last_change', turnId: 'undo' })));
    await waitFor(() => expect(replies().length).toBe(count + 1), { timeout: 5000 });
    return replies().at(-1);
  }

  async function open(project: BesserProject) {
    const workspace = renderWorkspace(project);
    await waitFor(() => expect(workspace.visible()?.model).toBeDefined());
    return workspace;
  }

  /** The user changes the diagram on the canvas. */
  async function byHand(workspace: ReturnType<typeof renderWorkspace>, change: (model: any) => void) {
    const editor = workspace.visible()!;
    change(editor.model);
    await nextCanvasEventSaved(editor);
  }

  it('takes back one change after the other, names each, and says when there is none left', async () => {
    const project = libraryProject();
    const { id, title } = project.diagrams.ClassDiagram[0];
    const { storedClassModel, visible } = await open(project);
    await addClass(id, 'Genre', 't1');
    await addClass(id, 'Shelf', 't2');

    expect(await undo()).toBe(`Undone in **${title}**:\n\n> Added the **Shelf** class.`);
    expect(classNames(storedClassModel())).toEqual(['Book', 'Genre']);
    expect(classNames(visible()!.model)).toEqual(['Book', 'Genre']);
    expect(await undo()).toContain('**Genre**');
    expect(classNames(storedClassModel())).toEqual(['Book']);
    expect(await undo()).toMatch(/no change of mine left/);
    expect(classNames(storedClassModel())).toEqual(['Book']);
    expect(question).not.toHaveBeenCalled();
  });

  it.each([[true, 'Mine'], [false, 'Theirs']])('waits while the user picks between two browser tabs, then undoes in that version (keep: %s)', async (keepsThis, expected) => {
    const project = libraryProject();
    const { store, storedClassModel, visible } = await open(project);
    await addClass(project.diagrams.ClassDiagram[0].id, 'Genre', 't1');
    await nextCanvasEventSaved(visible()!);
    let answer!: (value: boolean) => void;
    question.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    const named = (name: string) => JSON.parse(JSON.stringify(storedClassModel()).replaceAll('"Book"', `"${name}"`));
    const theirs = ProjectStorageRepository.loadProject(project.id)!;
    theirs.diagrams.ClassDiagram[0].model = named('Theirs');
    act(() => visible()!.applyModel(named('Mine')));
    localStorage.setItem(`besser_project_${project.id}`, JSON.stringify(theirs));
    await act(async () => { await store.dispatch(syncProjectFromOtherTab(ProjectStorageRepository.loadProject(project.id)!)); });

    const count = replies().length;
    act(() => client.onAction.forEach((handler) => handler({ action: 'undo_last_change', turnId: 'undo' })));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 200)));
    expect([classNames(storedClassModel()), classNames(visible()!.model)]).toEqual([['Theirs', 'Genre'], ['Mine', 'Genre']]);
    await act(async () => answer(keepsThis));
    await waitFor(() => expect(replies().length).toBe(count + 1));
    expect(replies().at(-1)).toMatch(/^Undone in/);
    await nextCanvasEventSaved(visible()!);
    expect([classNames(storedClassModel()), classNames(visible()!.model)]).toEqual([[expected], [expected]]);
  });

  it('opens the tab of the change, and undoes all diagrams of one message', async () => {
    const project = libraryProject();
    project.diagrams.ClassDiagram.push({ ...createEmptyDiagram('Loans', UMLDiagramType.ClassDiagram), id: 'loans-tab' });
    const { store, storedClassModel } = await open(project);
    await addClass(project.diagrams.ClassDiagram[0].id, 'Genre', 't1');
    await addClass('loans-tab', 'Loan', 't1');
    await act(async () => {
      await store.dispatch(switchDiagramTypeThunk({ diagramType: 'GUINoCodeDiagram' })).unwrap();
    });

    const reply = await undo();
    expect(reply).toContain('Undone in **Loans**:\n\n> Added the **Loan** class.');
    expect(reply).toContain('> Added the **Genre** class.');
    expect(classNames(storedClassModel(0))).toEqual(['Book']);
    expect(classNames(storedClassModel(1))).toEqual([]);
    expect(store.getState().workspace.activeDiagramType).toBe('ClassDiagram');
  }, 10000);

  it('keeps what the user did since, and asks before undoing what both changed', async () => {
    const project = libraryProject();
    const workspace = await open(project);
    await addClass(project.diagrams.ClassDiagram[0].id, 'Genre', 't1');
    const attribute = { id: 'a1', name: 'title', attributeType: 'str', visibility: 'public' };
    await byHand(workspace, (model) => {
      model.nodes.find((n: any) => n.data.name === 'Book').data.attributes = [attribute];
      model.nodes.find((n: any) => n.data.name === 'Genre').position = { x: 900, y: 40 };
    });
    await addClass(project.diagrams.ClassDiagram[0].id, 'Shelf', 't2');
    await byHand(workspace, (model) => {
      model.nodes.find((n: any) => n.data.name === 'Shelf').data.attributes = [{ ...attribute, id: 'a2', name: 'room' }];
    });

    question.mockResolvedValueOnce(false);
    expect(await undo()).toMatch(/^Nothing was undone .* because you changed Shelf since/);
    expect(question.mock.calls[0][0].description).toContain('Shelf');
    expect(classNames(workspace.storedClassModel())).toEqual(['Book', 'Genre', 'Shelf']);

    expect(await undo()).toMatch(/^Undone in/);
    expect(classNames(workspace.storedClassModel())).toEqual(['Book', 'Genre']);
    expect(question).toHaveBeenCalledTimes(2);
    // Moving the new class is no reason to ask, and the attribute added by hand stays.
    await undo();
    expect(question).toHaveBeenCalledTimes(2);
    expect(classNames(workspace.storedClassModel())).toEqual(['Book']);
    expect((workspace.storedClassModel() as any).nodes[0].data.attributes).toEqual([attribute]);
  }, 10000);

  it('says so when the user has taken the change back already', async () => {
    const project = libraryProject();
    const workspace = await open(project);
    await addClass(project.diagrams.ClassDiagram[0].id, 'Genre', 't1');
    await byHand(workspace, (model) => { model.nodes = model.nodes.filter((n: any) => n.data.name !== 'Genre'); });
    expect(await undo()).toMatch(/^This change is no longer in/);
    expect(await undo()).toMatch(/no change of mine left/);
  });

  it('asks which change is meant once code was generated after it', async () => {
    const project = libraryProject();
    const { storedClassModel } = await open(project);
    await addClass(project.diagrams.ClassDiagram[0].id, 'Genre', 't1');
    noteGeneration();
    question.mockResolvedValueOnce(false);
    expect(await undo()).toMatch(/^Nothing was undone/);
    expect(question.mock.calls[0][0].description).toContain('Added the Genre class.');
    expect(classNames(storedClassModel())).toEqual(['Book', 'Genre']);
    expect(await undo()).toMatch(/^Undone in[^]*The code generated since then stays as it is\.$/);
    expect(classNames(storedClassModel())).toEqual(['Book']);
  });

  it('undoes a message with many changes as a whole', async () => {
    const project = libraryProject();
    const { storedClassModel } = await open(project);
    const names = Array.from({ length: 12 }, (_, index) => `Genre${index}`);
    await addClass(project.diagrams.ClassDiagram[0].id, 'Shelf', 't1');
    for (const name of names) await addClass(project.diagrams.ClassDiagram[0].id, name, 't2');
    await undo();
    expect(classNames(storedClassModel())).toEqual(['Book', 'Shelf']);
  }, 20000);

  // The canvas gives the relations nobody edited their multiplicities (`multiplicitiesAsDrawn`) when it loads a model,
  // but does not save them; this fake canvas does not even do that, so what is stored is what the assistant wrote.
  const isA = { sourceClass: 'Novel', targetClass: 'Book' };
  const added = {
    system: {
      action: 'inject_complete_system', replaceExisting: false,
      systemSpec: {
        classes: ['Book', 'Novel'].map((className) => ({ className, attributes: [], methods: [] })),
        relationships: [{ type: 'Inheritance', ...isA }],
      },
    },
    generalization: {
      action: 'modify_model',
      modifications: [{ action: 'add_relationship', target: isA, changes: { relationshipType: 'Inheritance' } }],
    },
  };
  it.each([
    ['system', 'GUINoCodeDiagram'],
    ['system', 'ClassDiagram'],
    ['generalization', 'ClassDiagram'],
  ] as const)(
    'stores the multiplicities the canvas shows after an added %s and after its undo, with %s open',
    async (what, openType) => {
      const project = libraryProject();
      const [book] = (project.diagrams.ClassDiagram[0].model as any).nodes;
      const relation = (id: string, extra: object, data: object) => ({
        id, source: book.id, target: 'loan', type: 'ClassBidirectional', sourceHandle: 'right', targetHandle: 'left',
        data: { sourceMultiplicity: '1', targetMultiplicity: '0..*', points: [], ...data }, ...extra,
      });
      Object.assign(project.diagrams.ClassDiagram[0].model as any, {
        nodes: [book, { ...book, id: 'loan', position: { x: 500, y: 0 }, data: { ...book.data, name: 'Loan' } }],
        edges: [
          relation('unedited', {}, { multiplicitiesAsDrawn: 'source' }),
          relation('locked', { locked: true }, { multiplicitiesAsDrawn: 'source' }),
          relation('older', {}, {}),
          relation('typed', {}, { sourceMultiplicity: '2..5' }),
        ],
      });
      const { store, storedClassModel } = renderWorkspace(project, openType);
      const stored = () =>
        Object.fromEntries((storedClassModel() as any).edges.map((e: any) => [e.id, e.data.sourceMultiplicity]));
      await waitFor(() => expect(client.onInjection).toBeDefined());
      await act(async () => {
        client.onInjection!({ ...added[what], diagramType: 'ClassDiagram', message: 'Added **Novel**.' });
      });
      await waitFor(() => expect(replies()).toContain('Added **Novel**.'), { timeout: 4000 });
      expect(stored()).toMatchObject({ unedited: '0..1', locked: '1', older: '1', typed: '2..5' });

      await act(async () => {
        await store.dispatch(switchDiagramTypeThunk({ diagramType: openType })).unwrap();
      });
      expect(await undo()).toMatch(/^Undone in/);
      expect(stored()).toEqual({ unedited: '1', locked: '1', older: '1', typed: '2..5' });
      expect(question).not.toHaveBeenCalled();
    },
    10000,
  );

  describe('after one request about generalizations', () => {
    const optional = { sourceMultiplicity: '0..1', targetMultiplicity: '0..*' };
    /** Managers and directors are employees, and an employee has any number of loans; then the assistant changes that. */
    async function change(modifications: object[]) {
      const project = libraryProject();
      const model = project.diagrams.ClassDiagram[0].model as any;
      const [{ ...book }] = model.nodes;
      const names = ['Manager', 'Director', 'Employee', 'Loan'];
      model.nodes = names.map((name, index) => ({ ...book, id: name, position: { x: index * 300, y: 0 }, data: { ...book.data, name } }));
      const edge = (source: string, target: string, type: string, data: object = {}) =>
        ({ id: `${source}-${target}`, source, target, type, sourceHandle: 'right', targetHandle: 'left', data: { points: [], ...data } });
      model.edges = [
        edge('Manager', 'Employee', 'ClassInheritance'),
        edge('Director', 'Employee', 'ClassInheritance'),
        edge('Employee', 'Loan', 'ClassBidirectional', { ...optional, multiplicitiesAsDrawn: 'source' }),
      ];
      const workspace = await open(project);
      vi.mocked(validateDiagram).mockClear();
      await act(async () => {
        client.onInjection!({ action: 'modify_model', diagramType: 'ClassDiagram', message: 'Changed.', modifications });
      });
      await waitFor(() => expect(replies()).toContain('Changed.'), { timeout: 4000 });
      const stored = () => Object.fromEntries((workspace.storedClassModel() as any).edges.map((e: any) =>
        [e.id, [e.type.replace('Class', ''), e.data.sourceMultiplicity, e.data.targetMultiplicity].filter(Boolean).join(' ')]));
      return { workspace, stored };
    }
    const link = (sourceClass: string, relationshipType = 'Association') => ({
      action: 'modify_relationship', target: { sourceClass, targetClass: 'Employee' },
      changes: { relationshipType, sourceMultiplicity: null, targetMultiplicity: null },
    });
    const asBefore = { 'Manager-Employee': 'Inheritance', 'Director-Employee': 'Inheritance', 'Employee-Loan': 'Bidirectional 0..1 0..*' };
    const linked = 'Bidirectional 1 0..*';

    it('undoes it without a question when the user changed nothing, and has checked what was stored', async () => {
      const { workspace, stored } = await change([link('Manager'), link('Director')]);
      expect(stored()).toEqual({ 'Manager-Employee': linked, 'Director-Employee': linked, 'Employee-Loan': linked });
      await waitFor(() => expect(validateDiagram).toHaveBeenCalledTimes(1));
      expect((vi.mocked(validateDiagram).mock.calls[0][2] as any).edges).toEqual((workspace.storedClassModel() as any).edges);

      expect(await undo()).toMatch(/^Undone in/);
      expect(question).not.toHaveBeenCalled();
      expect(stored()).toEqual(asBefore);
    });

    it('undoes it without a question when a generalization the user drew since made it optional', async () => {
      const { workspace, stored } = await change([link('Manager'), link('Director')]);
      // What the canvas makes of the relations then.
      await byHand(workspace, (model) => {
        model.edges.forEach((edge: any) => Object.assign(edge.data, optional));
        model.edges.push({ ...model.edges[0], id: 'mine', source: 'Loan', type: 'ClassInheritance', data: { points: [] } });
      });
      expect(await undo()).toMatch(/^Undone in/);
      expect(question).not.toHaveBeenCalled();
      expect(stored()).toEqual({ ...asBefore, mine: 'Inheritance' });
    });

    it('keeps a multiplicity the user typed at a relation the request did not name', async () => {
      const { workspace, stored } = await change([link('Manager'), link('Director')]);
      await byHand(workspace, (model) => {
        Object.assign(model.edges.find((edge: any) => edge.id === 'Employee-Loan').data, { sourceMultiplicity: '2..5', multiplicitiesAsDrawn: undefined });
      });
      expect(await undo()).toMatch(/^Undone in/);
      expect(question).not.toHaveBeenCalled();
      expect(stored()).toEqual({ ...asBefore, 'Employee-Loan': 'Bidirectional 2..5 0..*' });
    });
  });

  it.each([false, true])('removes the tab a change made, unless the user added to it (%s)', async (isAddedTo) => {
    const project = libraryProject();
    const workspace = await open(project);
    const { store } = workspace;
    await act(async () => {
      client.onInjection!({
        action: 'inject_complete_system', diagramType: 'ClassDiagram', createNewTab: true, message: 'Built **Shop**.',
        systemSpec: { systemName: 'Shop', classes: [{ className: 'Product', attributes: [], methods: [] }], relationships: [] },
      });
    });
    await waitFor(() => expect(replies()).toContain('Built **Shop**.'), { timeout: 4000 });
    expect(store.getState().workspace.project!.diagrams.ClassDiagram).toHaveLength(2);
    if (isAddedTo) {
      await waitFor(() => expect(classNames(workspace.visible()?.model)).toEqual(['Product']));
      await byHand(workspace, (model) => {
        model.nodes.push({ id: 'mine', type: 'class', position: { x: 0, y: 0 }, data: { name: 'Mine', attributes: [], methods: [] } });
      });
    }
    expect(await undo()).toContain('> Built **Shop**.');
    if (isAddedTo) {
      expect(classNames(workspace.storedClassModel(1))).toEqual(['Mine']);
      return;
    }
    expect(store.getState().workspace.project!.diagrams.ClassDiagram.map((d) => d.id)).toEqual([project.diagrams.ClassDiagram[0].id]);
  });
});
