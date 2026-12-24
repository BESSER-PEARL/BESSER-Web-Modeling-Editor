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
import { switchDiagramIndexThunk, switchDiagramTypeThunk, workspaceReducer } from '../../../../app/store/workspaceSlice';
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
import { clearUndoStack, getUndoStackSize } from '../../services/undoStack';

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

const client = vi.hoisted(() => ({ onInjection: undefined as ((command: unknown) => void) | undefined }));

vi.mock('../../services', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services')>();
  const noopUnsub = () => {};
  class FakeAssistantClient {
    onMessage() { return noopUnsub; }
    onInjection(handler: (command: unknown) => void) {
      client.onInjection = handler;
      return noopUnsub;
    }
    onAction() { return noopUnsub; }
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
    // Switched, modification computed (its undo snapshot is pushed), now waiting.
    await waitFor(() => expect(getUndoStackSize()).toBe(1));
    expect(store.getState().workspace.activeDiagramType).toBe('ClassDiagram');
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
    expect(getUndoStackSize()).toBe(0);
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
    expect(getUndoStackSize()).toBe(0);
  }, 10000);
});
