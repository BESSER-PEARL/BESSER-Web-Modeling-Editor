import { describe, expect, it } from 'vitest';
import { Direction, type UMLComponentDependency, type UMLModel, type UMLRelationship } from '@besser/wme';
import { ModelState } from '../../../../../../editor/src/main/components/store/model-state';
import { createReduxStore } from '../../../../../../editor/src/main/components/store/model-store';
import { CopyRepository } from '../../../../../../editor/src/main/services/copypaste/copy-repository';
import type { Dispatch } from '../../../../../../editor/src/main/utils/actions/actions';

const bounds = { x: 0, y: 0, width: 20, height: 20 };

function relationship(id: string, type: UMLRelationship['type'], source: string, target: string): UMLRelationship {
  return {
    id,
    type,
    name: '',
    owner: null,
    bounds,
    path: [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
    ],
    source: { element: source, direction: Direction.Right },
    target: { element: target, direction: Direction.Left },
  };
}

function fixture(requiredOwner = 'agent'): UMLModel {
  const binding: UMLComponentDependency = {
    ...relationship('bound', 'ComponentDependency', 'agent', 'provider'),
    stereotype: 'uses',
    interfaceBinding: { required: 'query', provided: 'read' },
  };
  const agent = {
    id: 'agent',
    type: 'Component',
    name: 'Agent',
    owner: 'subsystem',
    bounds,
    stereotype: 'solution',
  } as const;
  return {
    version: '3.0.0',
    type: 'ComponentDiagram',
    size: { width: 600, height: 400 },
    interactive: { elements: {}, relationships: {} },
    assessments: {},
    elements: {
      subsystem: { id: 'subsystem', type: 'Subsystem', name: 'Core', owner: null, bounds },
      agent,
      provider: { id: 'provider', type: 'Component', name: 'Repository', owner: 'subsystem', bounds },
      query: { id: 'query', type: 'ComponentInterface', name: 'Query', owner: null, bounds },
      read: { id: 'read', type: 'ComponentInterface', name: 'Read', owner: null, bounds },
    },
    relationships: {
      bound: binding,
      required: relationship('required', 'ComponentInterfaceRequired', requiredOwner, 'query'),
      provided: relationship('provided', 'ComponentInterfaceProvided', 'provider', 'read'),
      plain: relationship('plain', 'ComponentDependency', 'agent', 'provider'),
    },
  };
}

function paste(original: UMLModel, selected: string[]) {
  const store = createReduxStore(ModelState.fromModel(original));
  const dispatch = store.dispatch as Dispatch;
  dispatch(CopyRepository.copy(selected));
  dispatch(CopyRepository.paste());
  const result = ModelState.toModel(store.getState());
  return {
    elements: Object.values(result.elements).filter(({ id }) => !original.elements[id]),
    relationships: Object.values(result.relationships).filter(({ id }) => !original.relationships[id]),
  };
}

describe('Component binding copy and paste', () => {
  it('copies a binding to the cloned components and interfaces, including nested components', () => {
    const cloned = paste(fixture(), ['subsystem', 'query', 'read']);
    const ids = Object.fromEntries(cloned.elements.map(({ id, name }) => [name, id]));
    expect(cloned.relationships).toHaveLength(4);
    expect(cloned.relationships).toContainEqual(
      expect.objectContaining({
        type: 'ComponentDependency',
        stereotype: 'uses',
        source: expect.objectContaining({ element: ids.Agent }),
        target: expect.objectContaining({ element: ids.Repository }),
        interfaceBinding: { required: ids.Query, provided: ids.Read },
      }),
    );
  });

  it.each([
    { selection: ['subsystem', 'query'], requiredOwner: 'agent' },
    { selection: ['subsystem', 'query', 'read'], requiredOwner: 'provider' },
  ])('keeps the ordinary dependency when a matching ownership link is missing', ({ selection, requiredOwner }) => {
    const cloned = paste(fixture(requiredOwner), selection);
    const dependencies = cloned.relationships.filter(({ type }) => type === 'ComponentDependency');
    expect(dependencies).toHaveLength(1);
    expect(dependencies[0]).not.toHaveProperty('interfaceBinding');
  });
});
