/** No file the user downloads and may hand to others holds an agent's keys. */
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { BesserEditor } from '@besser/wme';

const files = vi.hoisted(() => [] as unknown[]);
const answer = vi.hoisted(() => async (body: unknown) => { files.push(body); return { blob: new Blob(['x']), headers: new Headers() }; });
vi.mock('react-toastify', () => ({ toast: { info: vi.fn(), success: vi.fn(), warn: vi.fn() } }));
vi.mock('../../../shared/api/conversion', () => ({ exportProjectAsBuml: answer, exportBuml: answer }));
vi.mock('../../../shared/services/besserVersion', () => ({ loadBesserVersion: async () => undefined, getCachedBesserVersion: () => undefined }));
vi.mock('../../../shared/utils/download', () => ({ downloadFile: vi.fn(), downloadJson: (data: unknown) => files.push(data) }));
vi.mock('../../../shared/services/file-download/useFileDownload', () => ({
  useFileDownload: () => ({ file }: { file: Blob }) => files.push(file),
}));
vi.mock('../../../shared/services/validation/validateDiagram', () => ({ validateDiagram: async () => ({ isValid: true }) }));

import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject } from '../../../shared/types/project';
import { exportProjectAsJson } from '../useExportProjectJSON';
import { exportProjectAsSingleBUMLFile } from '../useExportProjectBUML';
import { useProjectBumlPreview } from '../useProjectBumlPreview';
import { useExportJSON } from '../useExportJson';
import { useExportBUML } from '../useExportBuml';

const project = createDefaultProject('Shop', '', '');
const diagram = project.diagrams.AgentDiagram[0];
Object.assign(diagram, {
  agentConfigForm: { nlp: { openai_api_key: 'my-secret' } },
  configYaml: 'nlp:\n  openai:\n    api_key: my-secret',
  model: {
    version: '4.0.0', id: 'm', title: 'Agent', type: 'AgentDiagram', edges: [], assessments: {},
    nodes: [{ id: 's', type: 'AgentState', position: { x: 0, y: 0 }, width: 1, height: 1, data: { name: 'greeting' } }],
    components: { l: { id: 'l', type: 'AgentLLM', name: 'gpt', provider: 'openai', parameters: { api_key: 'my-secret' } } },
  },
});
const editor = { model: diagram.model } as unknown as BesserEditor;

const readText = (blob: Blob) => new Promise<string>((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.readAsText(blob);
});

beforeEach(() => {
  files.length = 0;
  ProjectStorageRepository.saveProject(project);
});

it.each([
  ['project as JSON', () => exportProjectAsJson(project)],
  ['project as Python', () => exportProjectAsSingleBUMLFile(project)],
  ['project as Python, asked for in the chat', () => renderHook(() => useProjectBumlPreview()).result.current(project).catch(() => undefined)],
  ['diagram as JSON', () => renderHook(() => useExportJSON()).result.current(editor, diagram)],
  ['diagram as Python', () => renderHook(() => useExportBUML()).result.current(editor, 'Agent')],
])('%s', async (_name, run) => {
  await run();
  const text = files[0] instanceof Blob ? await readText(files[0]) : JSON.stringify(files[0]);
  expect(text).toContain('greeting');
  expect(text).toContain('[REDACTED]');
  expect(text).not.toContain('my-secret');
  expect(JSON.stringify(ProjectStorageRepository.loadProject(project.id))).toContain('my-secret');
});
