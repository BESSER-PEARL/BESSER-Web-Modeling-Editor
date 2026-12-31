/**
 * What the user gets back from Generate and Deploy: one request however often they click, a button that shows the run, and for
 * a failure one message in plain words. The dialogs, the hooks, the model check and the toasts are the real ones;
 * only `fetch` answers for the server.
 */
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultProject, type SupportedDiagramType } from '../../../shared/types/project';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { loadPageTools } from '../../editors';
import { GeneratorConfigDialogs } from '../dialogs/GeneratorConfigDialogs';
import { useGeneratorExecution, type UseGeneratorExecutionReturn } from '../useGeneratorExecution';

const project = vi.hoisted(() => ({ current: null as unknown }));

vi.mock('../../../app/store/hooks', () => ({ useAppDispatch: () => () => ({ unwrap: () => Promise.resolve() }), useAppSelector: vi.fn() }));
vi.mock('../../../app/store/workspaceSlice', () => ({ switchDiagramTypeThunk: vi.fn(), setGeneratorOptionsThunk: vi.fn(), refreshApplicationViewThunk: vi.fn() }));
vi.mock('../../../app/hooks/useProject', () => ({ useProject: () => ({ currentProject: project.current }) }));
vi.mock('../../../shared/services/file-download/useFileDownload', () => ({ useFileDownload: () => vi.fn() }));
vi.mock('../../../shared/services/githubStarPrompt', () => ({ promptForGitHubStarOnce: vi.fn() }));

const classModel = {
  version: '4.0.0', id: 'cd', title: 'Class Diagram', type: 'ClassDiagram', edges: [], assessments: {},
  nodes: [{ id: 'c1', type: 'class', position: { x: 0, y: 0 }, width: 160, height: 100, data: { name: 'Cake', attributes: [], methods: [] } }],
};
const guiModel = (components: unknown[]) => ({ pages: [{ id: 'p', name: 'Home', frames: [{ component: { type: 'wrapper', components } }] }], styles: [] });

const VALID = { isValid: true, message: 'ok', errors: [], warnings: [], valid_constraints: [], invalid_constraints: [], failure: null };
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

const DECLARED = {
  generators: ['django', 'sql'].map((id) => ({
    id, label: id,
    options: [{ name: 'flag', label: 'Flag', description: 'A flag', type: 'boolean', choices: [], suggestions: [], default: false, names: null, optional: false, needs: null }],
  })),
};

/** The server: `check` answers the model check, `generate` the generation and the local deployment. */
function serve({ check = () => json(VALID), generate }: { check?: () => Promise<Response>; generate: () => Promise<Response> }) {
  const fetchMock = vi.fn((url: string) => {
    if (url.endsWith('/generators')) return json(DECLARED);
    return url.includes('/validate-diagram') ? check() : generate();
  });
  vi.stubGlobal('fetch', fetchMock);
  return () => fetchMock.mock.calls.filter(([url]) => /\/(generate-output|deploy-app)/.test(String(url))).length;
}

let hook: UseGeneratorExecutionReturn;
function openEditor({ screens = true, tab = 'ClassDiagram' as SupportedDiagramType } = {}) {
  const created = createDefaultProject('Shop', '', 'Ada');
  created.settings = { ...created.settings, traceabilityEnabled: false };
  created.currentDiagramType = tab;
  created.diagrams.ClassDiagram[0].model = classModel as never;
  created.diagrams.QuantumCircuitDiagram[0].model = { cols: [['H']] } as never;
  created.diagrams.GUINoCodeDiagram[0].model = guiModel(screens ? [{ tagName: 'h1' }] : []) as never;
  ProjectStorageRepository.saveProject(created);
  project.current = created;
  const Harness = () => {
    hook = useGeneratorExecution({ model: classModel } as never);
    return (
      <>
        <GeneratorConfigDialogs {...hook.configState} isGenerating={hook.isGenerating} isLocalEnvironment />
        <ToastContainer />
      </>
    );
  };
  render(<MemoryRouter><Harness /></MemoryRouter>);
}
/** SQL and Django open their options as from the menu; a dialog of its own opens directly. */
const open = (dialog: 'sql' | 'django' | 'qiskit' | 'web_app_checklist') =>
  act(async () => (dialog === 'sql' || dialog === 'django' ? hook.handleGenerateRequest(dialog) : hook.configState.setConfigDialog(dialog)));
const submit = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /generate/i }));
const errorToasts = () => [...document.querySelectorAll<HTMLElement>('.Toastify__toast--error')];

// The app loads them when a project opens
beforeAll(async () => { await loadPageTools(); });
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Generate, clicked more than once', () => {
  it.each<[string, 'sql' | 'web_app_checklist', () => void]>([
    ['SQL', 'sql', () => hook.configState.onOptionsGenerate()],
    ['Web Application', 'web_app_checklist', () => hook.configState.onWebAppGenerate()],
  ])('sends one %s request for ten clicks and shows the run on the button', async (_name, dialog, click) => {
    let answer!: (response: Response) => void;
    const requests = serve({ generate: () => new Promise((resolve) => { answer = resolve; }) });
    openEditor();
    await open(dialog);

    // Ten clicks before React has rendered the busy button.
    act(() => { for (let i = 0; i < 10; i++) click(); });

    const button = within(screen.getByRole('dialog')).getByRole('button', { name: 'Generating…' });
    expect(button).toBeDisabled();
    await waitFor(() => expect(requests()).toBe(1));

    await act(async () => answer(new Response('zip')));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(requests()).toBe(1);
    expect(hook.isGenerating).toBe(false);
  });

  it('sends one request for a generator that starts from the menu, and can start again afterwards', async () => {
    const requests = serve({ generate: () => Promise.resolve(new Response('code')) });
    openEditor();
    await act(async () => { await Promise.all(Array.from({ length: 10 }, () => hook.handleGenerateRequest('python'))); });
    expect(requests()).toBe(1);

    await act(async () => { await hook.handleGenerateRequest('python'); });
    expect(requests()).toBe(2);
  });

  it('creates the screens of a project without any once, with the dialog open and busy', async () => {
    const requests = serve({ generate: () => Promise.resolve(new Response('zip')) });
    openEditor({ screens: false });
    const createScreens = vi.fn(() => {
      expect(screen.getByRole('button', { name: 'Generating…' })).toBeDisabled();
      const stored = ProjectStorageRepository.loadProject((project.current as { id: string }).id)!;
      ProjectStorageRepository.updateDiagram(stored.id, 'GUINoCodeDiagram', { ...stored.diagrams.GUINoCodeDiagram[0], model: guiModel([{ tagName: 'nav' }]) as never });
      window.dispatchEvent(new CustomEvent('wme:assistant-auto-generate-gui-done', { detail: { ok: true } }));
    });
    (window as any).__WME_GUI_EDITOR_READY__ = true;
    const flushed = () => window.dispatchEvent(new CustomEvent('wme:flush-gui-for-generation-done', { detail: { ok: true } }));
    window.addEventListener('wme:assistant-auto-generate-gui', createScreens);
    window.addEventListener('wme:flush-gui-for-generation', flushed);
    try {
      await open('web_app_checklist');
      act(() => { for (let i = 0; i < 10; i++) hook.configState.onWebAppGenerate(); });
      await waitFor(() => expect(requests()).toBe(1));
      expect(createScreens).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    } finally {
      window.removeEventListener('wme:assistant-auto-generate-gui', createScreens);
      window.removeEventListener('wme:flush-gui-for-generation', flushed);
      delete (window as any).__WME_GUI_EDITOR_READY__;
    }
  });
});

const deploy = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Deploy' }));

describe('Deploy, clicked more than once', () => {
  it('sends one request for ten clicks, and shows it on Deploy and not on Generate', async () => {
    let answer!: (response: Response) => void;
    const requests = serve({ generate: () => new Promise((resolve) => { answer = resolve; }) });
    openEditor();
    await open('django');
    act(() => { for (let i = 0; i < 10; i++) hook.configState.onDjangoDeploy(); });
    await waitFor(() => expect(requests()).toBe(1));

    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('button', { name: 'Deploy' })).toBeDisabled();
    expect(dialog.getByRole('button', { name: 'Generate' })).toBeEnabled();
    expect(hook.isGenerating).toBe(false);

    await act(async () => answer(new Response(null, { status: 204 })));
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Deploy' })).toBeEnabled());
    expect(requests()).toBe(1);
  });
});

describe('Generate, when it fails', () => {
  const RAW = "'NoneType' object has no attribute 'name'";
  const stopped = () => Promise.reject(new TypeError('Failed to fetch'));
  const timedOut = () => Promise.reject(new DOMException('Request timed out after 300000ms', 'TimeoutError'));
  const failures: [string, () => Promise<Response>, RegExp, string | null][] = [
    ['the server is stopped', stopped, /^Couldn.t reach the server\. Check your connection and try again\.$/, null],
    ['a 422', () => json({ detail: [{ loc: ['body', 'model'], msg: 'Field required' }] }, 422), /^The server could not use this model or its options\. Open Details to see what to change, then try again\./, 'model: Field required'],
    ['a 500', () => json({ detail: RAW }, 500), /^Something went wrong on the server\. Try again\./, RAW],
    ['a 502 without an explanation', () => Promise.resolve(new Response('<html>', { status: 502 })), /^Something went wrong on the server\. Try again\./, '502'],
    ['a time-out', timedOut, /[Tt]ry again/, null],
  ];

  const expectOneMessage = async (plain: RegExp, technical: string | null) => {
    await waitFor(() => expect(hook.isGenerating || hook.configState.isDeploying).toBe(false));
    await waitFor(() => expect(errorToasts()).toHaveLength(1));
    const [message] = errorToasts();
    const details = message.querySelector('details');
    if (technical === null) {
      expect(details).toBeNull();
    } else {
      expect(details).not.toHaveAttribute('open');
      expect(details).toHaveTextContent(technical);
      details!.remove();
    }
    expect(message.textContent).toMatch(plain);
    expect(message.textContent).not.toMatch(/NoneType|HTTP|fetch|Field required|\d{3}/);
  };

  it.each(failures)('says one plain thing when the generation meets %s', async (_name, generate, plain, technical) => {
    serve({ generate });
    openEditor();
    await open('web_app_checklist');
    submit();
    await expectOneMessage(plain, technical);
  });

  it.each(failures)('says one plain thing when the model check before it meets %s', async (_name, check, plain, technical) => {
    const requests = serve({ check, generate: () => Promise.resolve(new Response('code')) });
    openEditor();
    await open('sql');
    submit();
    await expectOneMessage(plain, technical);
    expect(requests()).toBe(0);
  });

  it.each(failures)('says one plain thing when Deploy meets %s', async (_name, generate, plain, technical) => {
    serve({ generate });
    openEditor();
    await open('django');
    deploy();
    await expectOneMessage(plain, technical);
    // The model check before it passed: that is no news either.
    expect(document.querySelector('.Toastify__toast--success')).toBeNull();
  });

  it.each(failures)('says one plain thing when the model check before Deploy meets %s', async (_name, check, plain, technical) => {
    const requests = serve({ check, generate: () => Promise.resolve(new Response(null, { status: 204 })) });
    openEditor();
    await open('django');
    deploy();
    await expectOneMessage(plain, technical);
    expect(requests()).toBe(0);
  });

  it('points to the reason when the screens cannot be created', async () => {
    serve({ generate: () => Promise.resolve(new Response('zip')) });
    openEditor({ screens: false });
    const refuse = () => window.dispatchEvent(new CustomEvent('wme:assistant-auto-generate-gui-done', { detail: { ok: false, error: 'model: Field required' } }));
    const flushed = () => window.dispatchEvent(new CustomEvent('wme:flush-gui-for-generation-done', { detail: { ok: true } }));
    (window as any).__WME_GUI_EDITOR_READY__ = true;
    window.addEventListener('wme:assistant-auto-generate-gui', refuse);
    window.addEventListener('wme:flush-gui-for-generation', flushed);
    try {
      await open('web_app_checklist');
      submit();
      await expectOneMessage(/^The screens could not be created from your classes\. Open Details to see why, then try again\.$/, 'model: Field required');
    } finally {
      window.removeEventListener('wme:assistant-auto-generate-gui', refuse);
      window.removeEventListener('wme:flush-gui-for-generation', flushed);
      delete (window as any).__WME_GUI_EDITOR_READY__;
    }
  });

  it('shows the errors of an invalid model once', async () => {
    serve({ check: () => json({ ...VALID, isValid: false, message: '❌ Validation failed', errors: ['Duplicate class name: Cake'] }), generate: () => Promise.resolve(new Response('code')) });
    openEditor();
    await open('sql');
    submit();
    await waitFor(() => expect(errorToasts()).toHaveLength(1));
    await waitFor(() => expect(hook.isGenerating).toBe(false));
    expect(errorToasts()).toHaveLength(1);
    expect(errorToasts()[0]).toHaveTextContent('Duplicate class name: Cake');
  });

  it('keeps the message open while its details are read', async () => {
    serve({ generate: () => json({ detail: RAW }, 500) });
    openEditor();
    await open('web_app_checklist');
    submit();
    await waitFor(() => expect(errorToasts()).toHaveLength(1));
    const details = errorToasts()[0].querySelector('details')!;
    fireEvent.click(within(details).getByText('Details'));
    act(() => { details.open = true; });
    fireEvent(details, new Event('toggle'));
    await waitFor(() => expect(errorToasts()[0].querySelector('.Toastify__progress-bar--animated')).toBeNull());
    expect(errorToasts()[0].querySelector('details')).toHaveAttribute('open');
  });

  it('keeps the dialog whose settings have to be corrected open while the details are read', async () => {
    serve({ generate: () => json({ detail: 'Unknown backend' }, 400) });
    openEditor({ tab: 'QuantumCircuitDiagram' });
    await open('qiskit');
    submit();
    await waitFor(() => expect(hook.isGenerating).toBe(false));
    await waitFor(() => expect(errorToasts()).toHaveLength(1));
    // The dialog starts listening for a press outside it one task after it opened.
    await act(() => new Promise((resolve) => { setTimeout(resolve, 10); }));
    const summary = within(errorToasts()[0]).getByText('Details');
    fireEvent.pointerDown(summary, { button: 0 });
    fireEvent.click(summary);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(errorToasts()).toHaveLength(1);

    fireEvent.pointerDown(document.body, { button: 0 });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
