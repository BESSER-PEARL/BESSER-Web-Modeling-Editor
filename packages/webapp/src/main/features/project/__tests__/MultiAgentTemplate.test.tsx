import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import type { UMLModel } from '@besser/wme';
import { TemplateLibraryDialog } from '../TemplateLibraryDialog';
import { TemplateFactory } from '../create-diagram-from-template-modal/template-factory';
import {
  FULL_PROJECT_DIAGRAM_TYPE,
  SoftwarePatternCategory,
  SoftwarePatternType,
} from '../create-diagram-from-template-modal/software-pattern/software-pattern-types';
import { workspaceReducer } from '../../../app/store/workspaceSlice';
import { specDrivenReducer } from '../../spec-driven/state/specDrivenSlice';
import { importProjectFromJson } from '../../../shared/services/project-import/projectImport';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { BesserProject, diagramHasContent } from '../../../shared/types/project';
import bundle from '../../../templates/pattern/multi-agent/bug_fixing.json';
import securityLibraryMigrationBundle from '../../../templates/pattern/multi-agent/security_library_migration.json';

vi.mock('../../assistant/hooks/useModelInjection', () => ({ centerEditorViewport: vi.fn() }));

const project = bundle.project as unknown as BesserProject;
const templateFile = () => new File([JSON.stringify(bundle)], 'bug_fixing.json', { type: 'application/json' });
const credentialKey = /api[_-]?key|password|secret|(?:^|[_-])token$/i;
const credentialPlaceholders = [
  'YOUR-API-KEY', 'YOUR-TOKEN', 'YOUR-BOT-TOKEN',
  'YOUR-PERSONAL-TOKEN', 'YOUR-WEBHOOK-TOKEN', 'YOUR-DB-PASSWORD',
];

function checkCredentials(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(checkCredentials);
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (credentialKey.test(key) && typeof item === 'string') expect(credentialPlaceholders).toContain(item);
      if ((key === 'configYaml' || key === 'agentConfigCustomYaml') && typeof item === 'string') {
        for (const line of item.split('\n')) {
          const field = line.match(/^\s*([\w-]+):\s*(.*)$/);
          if (field && credentialKey.test(field[1])) {
            expect(credentialPlaceholders).toContain(field[2].trim().replace(/^['"]|['"]$/g, ''));
          }
        }
      }
      checkCredentials(item);
    }
  }
}

describe('Multi-agent templates', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('registers the full project in the Multi-agent category', () => {
    const template = TemplateFactory.createSoftwarePattern(SoftwarePatternType.MULTI_AGENT_BUG_FIXING);
    expect(template.softwarePatternCategory).toBe(SoftwarePatternCategory.MULTI_AGENT);
    expect(template.diagramType).toBe(FULL_PROJECT_DIAGRAM_TYPE);
    expect(template.diagram).toBe(bundle);
    expect(project.diagrams.AgentDiagram).toHaveLength(2);
    for (const type of ['BPMN', 'ComponentDiagram', 'DeploymentDiagram'] as const) {
      expect(project.diagrams[type]).toHaveLength(1);
    }
    checkCredentials(bundle);
  });

  it('imports independent projects without losing bindings or transition priority', async () => {
    const first = await importProjectFromJson(templateFile());
    const second = await importProjectFromJson(templateFile());
    expect(first.id).not.toBe(project.id);
    expect(second.id).not.toBe(first.id);
    expect(first.currentDiagramType).toBe('BPMN');
    expect(ProjectStorageRepository.loadProject(first.id)?.name).toBe('Multi-agent Bug Fixing');
    expect(ProjectStorageRepository.loadProject(first.id)?.settings.perspectives).toEqual(project.settings.perspectives);

    for (const type of ['BPMN', 'AgentDiagram', 'ComponentDiagram', 'DeploymentDiagram'] as const) {
      expect(first.diagrams[type]).toEqual(project.diagrams[type]);
    }
    expect(first.elementLineage).toEqual(project.elementLineage);

    const coder = first.diagrams.AgentDiagram.find((diagram) => diagram.title === 'AgentCoder')!;
    const reviewer = first.diagrams.AgentDiagram.find((diagram) => diagram.title === 'AgentReviewer')!;
    const model = reviewer.model as any;
    const names = new Map(model.nodes.map((node: any) => [node.id, node.data.name]));
    // Edge order is transition priority.
    const intake = model.edges.filter((edge: any) => names.get(edge.source) === 'AgentReviewer_greet') as any[];
    expect(intake.map((edge) => names.get(edge.target))).toEqual(['Label_report', 'Address_merge_decision']);
    expect(intake[0].data.custom).toEqual({ event: 'ReceiveTextEvent', condition: [] });
    expect(intake[1].data.name).toContain(`ref=${coder.id};flow=gw-merge`);
    expect(reviewer.config?.agentPlatformUseStreamlit).toBe(true);
    expect(coder.config?.agentPlatformUseStreamlit).toBe(false);

    const nodeNamed = (diagram: any, name: string) => diagram.model.nodes.find((node: any) => node.data.name === name);
    expect(nodeNamed(first.diagrams.ComponentDiagram[0], 'AgentReviewer').data.agentModelRef).toBe(reviewer.id);
    expect(nodeNamed(first.diagrams.DeploymentDiagram[0], 'AgentCoder [2]').data.agentModelRef).toBe(coder.id);
  });

  it.each([
    { bundle, agentCount: 2, diagramCount: 5 },
    { bundle: securityLibraryMigrationBundle, agentCount: 3, diagramCount: 6 },
  ])(
    'loads $bundle.project.name with all diagrams and references from the dialog',
    async ({ bundle, agentCount, diagramCount }) => {
      const sourceProject = bundle.project;
      const store = configureStore({ reducer: { workspace: workspaceReducer, specDriven: specDrivenReducer } });
      const onOpenChange = vi.fn();
      render(
        <Provider store={store}>
          <MemoryRouter>
            <TemplateLibraryDialog open onOpenChange={onOpenChange} />
          </MemoryRouter>
        </Provider>,
      );
      fireEvent.click(screen.getByRole('button', { name: /Multi-agent/ }));
      const template = screen.getByRole('radio', { name: new RegExp(sourceProject.name) });
      expect(within(template).getByText('BPMN · Agent · Component · Deployment')).toBeInTheDocument();
      fireEvent.click(template);
      fireEvent.click(screen.getByRole('button', { name: 'Load Template' }));
      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false), { timeout: 15_000 });

      const { project: loaded, activeDiagram, activeDiagramType } = store.getState().workspace;
      expect(loaded?.name).toBe(sourceProject.name);
      expect(activeDiagramType).toBe('BPMN');
      expect(activeDiagram).toMatchObject({
        id: sourceProject.diagrams.BPMN[0].id,
        title: sourceProject.diagrams.BPMN[0].title,
      });
      const populatedDiagrams = Object.values(loaded?.diagrams ?? {}).flat().filter(diagramHasContent);
      expect(populatedDiagrams).toHaveLength(diagramCount);
      expect(loaded?.diagrams.AgentDiagram).toHaveLength(agentCount);
      for (const type of ['BPMN', 'AgentDiagram', 'ComponentDiagram', 'DeploymentDiagram'] as const) {
        expect(loaded?.diagrams[type]).toEqual(sourceProject.diagrams[type]);
      }
      expect(loaded?.elementLineage).toEqual(sourceProject.elementLineage);
      expect(loaded?.settings.perspectives).toMatchObject({
        BPMN: true,
        AgentDiagram: true,
        ComponentDiagram: true,
        DeploymentDiagram: true,
      });
    },
    20_000,
  );

  it('reopens the selected interface binding and the independent assignment directions', async () => {
    const imported = await importProjectFromJson(templateFile());
    const model = ProjectStorageRepository.loadProject(imported.id)?.diagrams.ComponentDiagram[0].model as UMLModel;
    const edge = (id: string) => model.edges.find((e) => e.id === id);
    const nameOf = (id: string) => model.nodes.find((n) => n.id === id)?.data.name;
    const knows = edge('gen-3ly122u9v')!;
    expect(knows).toMatchObject({
      id: 'gen-3ly122u9v',
      data: {
        stereotype: 'knows',
        interfaceBinding: { required: 'bug-fixing-query', provided: 'bug-fixing-run-tests' },
      },
    });
    expect(nameOf(knows.source)).toBe('AgentCoder');
    expect(nameOf(knows.target)).toBe('test_skill_2');
    expect(nameOf('bug-fixing-query')).toBe('Query');
    expect(nameOf('bug-fixing-run-tests')).toBe('Run tests');
    expect(edge('gen-chvh1q8kq')?.data).toMatchObject({ stereotype: 'supervises' });
    expect(edge('gen-f49six5mu')?.data).toMatchObject({ stereotype: 'submits' });
  });
});
