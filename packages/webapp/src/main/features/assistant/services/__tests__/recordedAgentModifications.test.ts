/**
 * State-machine modifications as the modeling agent sends them (recorded from
 * its structured output, nulls included), applied to a v4 model.
 */
import { describe, expect, it } from 'vitest';

import { StateMachineModifier } from '../modifiers/StateMachineModifier';

const SM_CHANGES_NULLS = {
  name: null, stateType: null, entryAction: null, exitAction: null, doActivity: null,
  trigger: null, guard: null, effect: null, code: null, language: null,
};

function trafficLight(): any {
  const state = (id: string, name: string, x: number) => ({
    id, type: 'State', position: { x, y: 0 }, width: 160, height: 100,
    measured: { width: 160, height: 100 },
    data: { name, bodies: [{ id: `${id}-b`, name: 'light_body' }], fallbackBodies: [{ id: `${id}-f`, name: 'fallback_body' }] },
  });
  const edge = (id: string, source: string, target: string, name?: string) => ({
    id, type: 'StateTransition', source, target, sourceHandle: 'right', targetHandle: 'left',
    data: { ...(name ? { name } : {}), params: {}, points: [], isManuallyLayouted: false },
  });
  return {
    version: '4.0.0', id: 'sm', title: '', type: 'StateMachineDiagram',
    nodes: [
      { id: 'init', type: 'StateInitialNode', position: { x: -300, y: 0 }, width: 45, height: 45, data: { name: '' } },
      state('red', 'Red', 0),
      state('green', 'Green', 300),
      state('amber', 'Amber', 600),
      { id: 'fin', type: 'StateFinalNode', position: { x: 900, y: 0 }, width: 45, height: 45, data: { name: '' } },
    ],
    edges: [
      edge('t0', 'init', 'red'),
      edge('t1', 'red', 'green', 'chronometer_finished'),
      edge('t2', 'green', 'amber', 'chronometer_finished'),
      edge('t3', 'amber', 'red', 'chronometer_finished'),
    ],
    assessments: {},
  };
}

const node = (model: any, name: string) => model.nodes.find((n: any) => n.data?.name === name);

describe('StateMachineModifier — recorded modifications', () => {
  const modifier = new StateMachineModifier();

  it('modify_state rename (recorded) still works', () => {
    const result: any = modifier.applyModification(trafficLight(), {
      action: 'modify_state',
      target: { stateName: 'Green', sourceState: null, targetState: null },
      changes: { ...SM_CHANGES_NULLS, name: 'Go' },
    } as any);
    expect(node(result, 'Go')).toBeDefined();
  });

  it('remove_element with a state name removes the state and its transitions', () => {
    const result: any = modifier.applyModification(trafficLight(), {
      action: 'remove_element', target: { stateName: 'Green' }, changes: null,
    } as any);
    expect(node(result, 'Green')).toBeUndefined();
    expect(result.edges.map((e: any) => e.id)).toEqual(['t0', 't3']);
  });

  it('remove_transition by id', () => {
    const result: any = modifier.applyModification(trafficLight(), {
      action: 'remove_transition', target: { transitionId: 't1' }, changes: {},
    } as any);
    expect(result.edges.map((e: any) => e.id)).toEqual(['t0', 't2', 't3']);
  });
});
