/** The forms of a web app ask for every link its API requires; the diagram itself stays as it was drawn. */
import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const generateFromProject = vi.hoisted(() => vi.fn());
vi.mock('../../../../shared/api/generation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../shared/api/generation')>()),
  generateFromProject,
}));
vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), success: vi.fn(), warn: vi.fn() } }));
vi.mock('../../../../shared/services/file-download/useFileDownload', () => ({ useFileDownload: () => vi.fn() }));
vi.mock('../../../../shared/services/githubStarPrompt', () => ({ promptForGitHubStarOnce: vi.fn() }));

import { useGenerateCode } from '../useGenerateCode';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject } from '../../../../shared/types/project';
import dpp from '../../../../templates/pattern/structural/dpp.json';

afterEach(() => vi.restoreAllMocks());

it('sends the Use a Reparation needs as a link the form can follow, for a web app only', async () => {
  const project = createDefaultProject('Digital Product Passport', '', '');
  project.diagrams.ClassDiagram[0].model = structuredClone(dpp) as any;
  vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockReturnValue(project);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  generateFromProject.mockResolvedValue({ blob: new Blob(['zip']), headers: new Headers() });

  const { result } = renderHook(() => useGenerateCode());
  const openEnds = async (generator: string) => {
    await act(async () => { await result.current(null, generator, 'Digital Product Passport'); });
    const { edges } = generateFromProject.mock.lastCall![0].diagrams.ClassDiagram[0].model;
    return edges.filter((edge: any) => edge.data.sourceNavigable).map((edge: any) => edge.data.sourceRole);
  };

  expect(await openEnds('web_app')).toEqual(['stage']);
  expect(await openEnds('qiskit')).toEqual([]);
  expect((project.diagrams.ClassDiagram[0].model as any).edges).toEqual(dpp.edges);
});
