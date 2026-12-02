import type { UMLModel } from '@besser/wme';
import { describe, expect, it } from 'vitest';
import gym from '../pattern/project/personalized_gym_agent.json';
import { splitUserDiagramIntoProfiles, flattenUserDiagramForBackend } from '../../shared/utils/user-profile-graph';
import { aggregateProfilePersonalization } from '../../shared/utils/personalization-aggregation';
import { collectPersonalizationConflicts } from '../../shared/utils/validate-user-profile-personalization';
import { buildMetamodelTree } from '../../features/editors/user-profile-form/metamodel-tree';
import {
  parseUserDiagramProfiles,
  buildUserDiagramModel,
} from '../../features/editors/user-profile-form/model-serialization';

describe('gym example profiles', () => {
  it('carries named profiles and their personalization on the diagram and stored snapshots', () => {
    const project = gym.project as any;
    for (const diagram of [...project.diagrams.UserDiagram, ...gym.userProfiles]) {
      const [profile] = splitUserDiagramIntoProfiles(diagram.model as any);
      expect(profile.name).toBe(diagram.title ?? diagram.name);
      expect(aggregateProfilePersonalization(profile.model).specs.length).toBeGreaterThan(0);
      expect(collectPersonalizationConflicts(diagram.model as any)).toEqual([]);
      expect(splitUserDiagramIntoProfiles(flattenUserDiagramForBackend(diagram.model))[0].name).toBe(profile.name);
    }
    const agent = project.diagrams.AgentDiagram[0];
    const config = agent.config;
    expect(
      Object.values(agent.model.components).some(
        (entry: any) => entry.type === 'AgentLLM' && entry.name === config.agentLlmName,
      ),
    ).toBe(true);
    for (const variant of config.personalizedVariants) {
      const diagram = project.diagrams.UserDiagram.find((d: any) => d.id === variant.profileId.split('::')[0]);
      expect(variant.profileId).toBe(`${diagram.id}::${splitUserDiagramIntoProfiles(diagram.model)[0].rootBoxId}`);
    }
  });
  it('shows the disability in the form and keeps it after a form edit', () => {
    const diagram = gym.project.diagrams.UserDiagram.find((d) => d.title === 'ParaplegicUser')!;
    const tree = buildMetamodelTree();
    const profiles = parseUserDiagramProfiles(diagram.model as any, tree);
    expect(profiles[0].children.Disability).toHaveLength(1);
    expect(profiles[0].children.Disability[0].attributes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'name', value: 'Paraplegia' }),
        expect.objectContaining({ name: 'affects', value: 'Mobility' }),
      ]),
    );
    const rebuilt = buildUserDiagramModel(profiles, tree, diagram.model as any);
    const classNames = (model: UMLModel) => model.nodes.map((node) => node.data.className);
    expect(classNames(rebuilt)).toContain('Disability');
    expect(classNames(flattenUserDiagramForBackend(rebuilt))).toContain('Accessibility');
  });
});
