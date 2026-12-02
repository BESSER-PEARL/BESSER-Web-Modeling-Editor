import { describe, expect, it } from 'vitest';
import { BPMNDiagramConverter } from '../converters/BPMNDiagramConverter';
import type { ModelModification } from '../modifiers/base';
import type { BESSERModel } from '../UMLModelingService';
import { ModifierFactory } from '../modifiers/factory';

const byName = (model: BESSERModel, name: string) => model.nodes.find((n) => n.data?.name === name)!;

// A swarm with one agentic lane and one plain (human) lane.
const swarmSpec = {
  systemName: 'Review swarm',
  pools: [
    {
      id: 'swarm',
      name: 'Swarm',
      lanes: [
        { id: 'bots', name: 'Reviewer Agents', isAgentic: true, role: 'solution', trustScore: 80, multiplicity: 3 },
        { id: 'user', name: 'User', isAgentic: false, role: 'solution', trustScore: 0, multiplicity: 1 },
      ],
    },
  ],
  nodes: [
    {
      id: 'submit',
      name: 'Submit',
      type: 'task',
      poolId: 'swarm',
      laneId: 'user',
      isAgentic: false,
      reflectionMode: 'none',
      trustScore: 0,
    },
    {
      id: 'split',
      name: 'Split',
      type: 'gateway',
      gatewayType: 'parallel',
      poolId: 'swarm',
      laneId: 'bots',
      isAgentic: true,
      gatewayRole: 'diverging',
    },
    {
      id: 'review',
      name: 'Review',
      type: 'task',
      poolId: 'swarm',
      laneId: 'bots',
      isAgentic: true,
      reflectionMode: 'self',
      trustScore: 70,
    },
    {
      id: 'merge',
      name: 'Merge',
      type: 'gateway',
      gatewayType: 'parallel',
      poolId: 'swarm',
      laneId: 'bots',
      isAgentic: true,
      gatewayRole: 'merging',
    },
    {
      id: 'route',
      name: 'Route',
      type: 'gateway',
      gatewayType: 'exclusive',
      poolId: 'swarm',
      laneId: 'user',
      isAgentic: false,
      gatewayRole: 'diverging',
    },
  ],
  flows: [
    { source: 'submit', target: 'split' },
    { source: 'split', target: 'review' },
    { source: 'review', target: 'merge' },
    { source: 'merge', target: 'route' },
  ],
};

const convert = () => new BPMNDiagramConverter().convertCompleteSystem(swarmSpec) as BESSERModel;

describe('assistant BPMN: one modify_model batch', () => {
  // useModelInjection applies a batch in order with the 'BPMN' modifier; the agent
  // names a reviewer lane that an earlier change of the same batch adds.
  it('resolves a reviewer lane added earlier in the same batch by its name', () => {
    const modifier = ModifierFactory.getModifier('BPMN');
    const batch: ModelModification[] = [
      {
        action: 'add_swimlane',
        target: { nodeName: 'QA Reviewer' },
        changes: { poolName: 'Swarm', isAgentic: true, role: 'supervision', trustScore: 90 },
      },
      {
        action: 'modify_node',
        target: { nodeName: 'Review' },
        changes: { reflectionMode: 'cross', reflectionReviewerLaneId: 'QA Reviewer' },
      },
    ];
    const model = batch.reduce((m, mod) => modifier.applyModification(m, mod), convert());
    const qa = byName(model, 'QA Reviewer');
    expect(qa).toMatchObject({ type: 'bpmnSwimlane', data: { isAgentic: true, role: 'supervision', trustScore: 90 } });
    expect(byName(model, 'Review').data).toMatchObject({ reflectionMode: 'cross', reflectionReviewerLaneId: qa.id });
  });
});
