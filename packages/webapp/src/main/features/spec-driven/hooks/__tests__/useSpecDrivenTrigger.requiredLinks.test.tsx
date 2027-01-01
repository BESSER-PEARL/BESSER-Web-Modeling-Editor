/** A Spec-Driven run builds its forms from the same links as the Web Application generator; the diagram stays as drawn. */
import React from 'react';
import { Provider } from 'react-redux';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const generateFromProject = vi.hoisted(() => vi.fn());
vi.mock('@/main/shared/api/generation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/main/shared/api/generation')>()),
  generateFromProject,
}));
vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/main/shared/services/file-download/useFileDownload', () => ({ useFileDownload: () => vi.fn() }));
vi.mock('@/main/shared/services/githubStarPrompt', () => ({ promptForGitHubStarOnce: vi.fn() }));
vi.mock('@/main/features/spec-driven/services/specDrivenSseClient', () => ({ followSpecDrivenRun: vi.fn(), startSpecDrivenRun: vi.fn() }));
vi.mock('@/main/shared/services/specDrivenConfig', async (importOriginal) => {
  const mod = await importOriginal<any>();
  return { ...mod, getSpecDrivenConfig: vi.fn(() => Promise.resolve(mod.FALLBACK_SMART_GEN_CONFIG)) };
});

import { store } from '@/main/app/store/store';
import { conversationStore } from '@/main/features/assistant';
// eslint-disable-next-line no-restricted-imports -- the other way to an app, not in generation/index.ts
import { useGenerateCode } from '@/main/features/generation/hooks/useGenerateCode';
import { useSpecDrivenTrigger } from '@/main/features/spec-driven/hooks/useSpecDrivenTrigger';
import { startSpecDrivenRun } from '@/main/features/spec-driven/services/specDrivenSseClient';
import { sessionStorageLlmApiKey, sessionStorageLlmProvider } from '@/main/shared/constants/constant';
import { modelFingerprint } from '@/main/shared/services/storage/projectGitHubLink';
import { ProjectStorageRepository } from '@/main/shared/services/storage/ProjectStorageRepository';
import { projectHoldsRunSeed, readRunSeed } from '@/main/shared/services/storage/specDrivenRunRecords';
import { createDefaultProject, type BesserProject } from '@/main/shared/types/project';
import { withLinksAsDrawn } from '@/main/shared/utils/requiredLinks';
import dpp from '@/main/templates/pattern/structural/dpp.json';

const RUN = 'e'.repeat(32);
let project: BesserProject;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  conversationStore.clear();
  window.localStorage.clear();
  window.sessionStorage.setItem(sessionStorageLlmApiKey, 'sk-test');
  window.sessionStorage.setItem(sessionStorageLlmProvider, 'anthropic');
  project = createDefaultProject('Digital Product Passport', '', '');
  project.diagrams.ClassDiagram[0].model = structuredClone(dpp) as any;
  ProjectStorageRepository.saveProject(project);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('sends the links the web app is generated with, and keeps the diagram and what it remembers of it as drawn', async () => {
  const stored = JSON.stringify(ProjectStorageRepository.loadProject(project.id)!.diagrams.ClassDiagram);
  generateFromProject.mockResolvedValue({ blob: new Blob(['zip']), headers: new Headers() });
  vi.mocked(startSpecDrivenRun).mockImplementation((params) => {
    params.onRunAccepted?.(RUN);
    return { controller: new AbortController(), abort: () => {}, events: (async function* () {})() } as any;
  });
  const api: { generate?: ReturnType<typeof useGenerateCode>; run?: ReturnType<typeof useSpecDrivenTrigger> } = {};
  const Surface = () => {
    api.generate = useGenerateCode();
    api.run = useSpecDrivenTrigger({
      currentProjectRef: React.useRef<any>(project), setMessages: conversationStore.setMessages, setIsGenerating: () => {}, onRunFinished: () => {},
    });
    return null;
  };
  render(<Provider store={store}><Surface /></Provider>);
  await act(async () => { await api.generate!(null, 'web_app', 'Digital Product Passport'); });
  await act(async () => {
    await api.run!.handleTrigger({ action: 'trigger_smart_generator', instructions: 'Build a web app.', planApproved: true });
  });

  const edgesOf = (sent: any) => sent.diagrams.ClassDiagram[0].model.edges;
  const sentToRun = edgesOf(vi.mocked(startSpecDrivenRun).mock.lastCall![0].project);
  expect(sentToRun).toEqual(edgesOf(generateFromProject.mock.lastCall![0]));
  // A reparation needs the product it is made on
  expect(sentToRun.filter(({ data }: any) => data.sourceNavigable).map(({ data }: any) => data.sourceRole)).toEqual(['stage']);

  const after = ProjectStorageRepository.loadProject(project.id)!;
  expect(JSON.stringify(after.diagrams.ClassDiagram)).toBe(stored);
  expect((project.diagrams.ClassDiagram[0].model as any).edges).toEqual(dpp.edges);
  // What a push of the run or its card compares the project with
  expect(modelFingerprint(after)).toBe(modelFingerprint(project));
  expect(projectHoldsRunSeed(RUN, after)).toBe(true);
  // The run remembers which links to give back as drawn
  const sent = vi.mocked(startSpecDrivenRun).mock.lastCall![0].project;
  expect(edgesOf(withLinksAsDrawn(sent, readRunSeed(RUN).openedLinks))).toEqual(dpp.edges);
});
