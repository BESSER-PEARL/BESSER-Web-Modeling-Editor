import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createDefaultProject, type BesserProject } from '../../../shared/types/project';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';

let mockProject: BesserProject | null = null;
vi.mock('../../../app/hooks/useProject', () => ({ useProject: () => ({ currentProject: mockProject }) }));
vi.mock('../AgentRuntimePanel', () => ({
  AgentRuntimePanel: ({ updateAgentRuntimeConfig, agentLLMElements, agentRuntimeConfig }: any) => (
    <>
      <button onClick={() => updateAgentRuntimeConfig({ agentPlatform: 'telegram' })}>Change platform</button>
      <span data-testid="runtime-llms">{agentLLMElements.map((llm: any) => llm.name).join(',')}</span>
      <span data-testid="runtime-choice">{agentRuntimeConfig.agentLlmName}</span>
    </>
  ),
}));

import { AgentConfigurationPanel } from '../AgentConfigurationPanel';

describe('AgentConfigurationPanel', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    mockProject = createDefaultProject('P', '', 'me');
  });

  it('shows runtime configuration without a personalization tab or profile controls', () => {
    render(<AgentConfigurationPanel />);
    expect(screen.getByRole('button', { name: 'Change platform' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /personalization/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /save & apply configuration/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/map.*user profile/i)).not.toBeInTheDocument();
  });

  it('lists LLMs stored as agent components and retains the selected name', () => {
    const diagram = mockProject!.diagrams.AgentDiagram[0];
    diagram.model = {
      ...diagram.model,
      components: { llm1: { id: 'llm1', type: 'AgentLLM', name: 'museum_llm', provider: 'openai' } },
    } as any;
    diagram.config = { agentLlmName: 'museum_llm', intentRecognitionTechnology: 'llm-based' };
    render(<AgentConfigurationPanel />);
    expect(screen.getByTestId('runtime-llms')).toHaveTextContent('museum_llm');
    expect(screen.getByTestId('runtime-choice')).toHaveTextContent('museum_llm');
  });

  it('lists LLMs still kept in a legacy agentComponents location, as develop did', () => {
    const diagram = mockProject!.diagrams.AgentDiagram[0] as any;
    diagram.model = {
      ...diagram.model,
      agentComponents: { llm1: { id: 'llm1', type: 'AgentLLM', name: 'model_llm', provider: 'openai' } },
    };
    render(<AgentConfigurationPanel />);
    expect(screen.getByTestId('runtime-llms')).toHaveTextContent('model_llm');

    delete diagram.model.agentComponents;
    diagram.agentComponents = { llm2: { id: 'llm2', type: 'AgentLLM', name: 'diagram_llm', provider: 'openai' } };
    render(<AgentConfigurationPanel />);
    expect(screen.getByText('diagram_llm')).toBeInTheDocument();
  });

  it('preserves existing variant data when runtime settings change', () => {
    const diagram = mockProject!.diagrams.AgentDiagram[0];
    diagram.config = { personalizedVariants: [{ id: 'saved-variant' }], activePersonalizedVariantId: 'saved-variant' };
    vi.spyOn(ProjectStorageRepository, 'loadProject').mockReturnValue(mockProject!);
    const update = vi.spyOn(ProjectStorageRepository, 'updateDiagram').mockImplementation(() => undefined as never);
    render(<AgentConfigurationPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Change platform' }));
    expect(update).toHaveBeenCalledWith(
      mockProject!.id,
      'AgentDiagram',
      expect.objectContaining({
        config: expect.objectContaining({
          agentPlatform: 'telegram',
          personalizedVariants: [{ id: 'saved-variant' }],
          activePersonalizedVariantId: 'saved-variant',
        }),
      }),
      0,
    );
  });
});
