import { describe, expect, it } from 'vitest';
import { ApollonEditor, UMLDiagramType } from '@besser/wme';
import type { UMLElement, UMLComponentDependency, UMLModel, UMLRelationship } from '@besser/wme';
import { ModelState } from '../../../../../../editor/src/main/components/store/model-state';
import { createReduxStore } from '../../../../../../editor/src/main/components/store/model-store';
import {
  cancelComponentEdit,
  changeComponentRelationship,
  changeComponentStereotype,
  resolveComponentEdit,
} from '../../../../../../editor/src/main/packages/uml-component-diagram/component-edits';
import { Patcher, PatcherActionTypes, type Patch } from '../../../../../../editor/src/main/services/patcher';
import { Direction } from '../../../../../../editor/src/main/services/uml-element/uml-element-port';
import { UMLElementRepository } from '../../../../../../editor/src/main/services/uml-element/uml-element-repository';
import { UndoRepository } from '../../../../../../editor/src/main/services/undo/undo-repository';
import type { Dispatch } from '../../../../../../editor/src/main/utils/actions/actions';

const port = (element: string, direction = Direction.Right) => ({ element, direction });
const bounds = { x: 0, y: 0, width: 120, height: 70 };
const element = (id: string, type: UMLElement['type'], x: number, y: number, stereotype?: string): UMLElement => ({
  id,
  type,
  name: id,
  owner: null,
  bounds: { ...bounds, x, y, ...(type === 'ComponentInterface' && { width: 20, height: 20 }) },
  ...(stereotype && { stereotype }),
});
const relationship = (id: string, source: string, target: string, type: UMLRelationship['type']): UMLRelationship => ({
  id,
  source: port(source),
  target: port(target, Direction.Left),
  type,
  bounds,
  name: '',
  owner: null,
  path: [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
  ],
});
const dependency = (id: string, source: string, target: string, stereotype = 'uses'): UMLComponentDependency => ({
  ...relationship(id, source, target, 'ComponentDependency'),
  stereotype,
});
const read = relationship('provide-read', 'repo', 'read', 'ComponentInterfaceProvided');
const write = relationship('provide-write', 'repo', 'write', 'ComponentInterfaceProvided');
const query = relationship('require-query', 'agent', 'query', 'ComponentInterfaceRequired');
const uses = dependency('uses', 'agent', 'repo');
const explicit = { ...uses, interfaceBinding: { required: 'query', provided: 'read' } };

function snapshot(...relationships: UMLRelationship[]): UMLModel {
  return {
    version: '3.0.0',
    type: UMLDiagramType.ComponentDiagram,
    size: { width: 800, height: 600 },
    assessments: {},
    interactive: { elements: {}, relationships: {} },
    elements: Object.fromEntries(
      [
        element('agent', 'Component', 20, 20, 'solution'),
        element('agent2', 'Component', 20, 150, 'solution'),
        element('supervisor', 'Component', 20, 280, 'supervision'),
        element('repo', 'Component', 550, 20, 'tool'),
        element('read', 'ComponentInterface', 450, 25),
        element('write', 'ComponentInterface', 450, 140),
        element('query', 'ComponentInterface', 220, 25),
      ].map((node) => [node.id, node]),
    ),
    relationships: Object.fromEntries(relationships.map((edge) => [edge.id, edge])),
  };
}

function editor(model: UMLModel, patcher?: Patcher<UMLModel>) {
  const store = createReduxStore(ModelState.fromModel(model), null, patcher);
  const dispatch = store.dispatch as Dispatch;
  const serialize = () => JSON.parse(JSON.stringify(ModelState.toModel(store.getState()))) as UMLModel;
  const edge = (id: string) => serialize().relationships[id] as UMLComponentDependency | undefined;
  const connect = (from: string, to: string) => {
    dispatch(UMLElementRepository.startConnecting(Direction.Right, from));
    dispatch(UMLElementRepository.connect(port(to, Direction.Left)));
  };
  return { dispatch, serialize, edge, connect, state: store.getState };
}

describe('Component capability bindings', () => {
  it('publishes the second provision and binding together and registers the new relationships on receipt', () => {
    const model = snapshot(uses, read);
    const patcher = new Patcher<UMLModel>();
    const source = editor(model, patcher);
    const receiver = editor(model, new Patcher<UMLModel>());
    const patches: Patch[] = [];
    const subscription = patcher.subscribeToDiscreteChanges((patch) => patches.push(patch));
    try {
      source.connect('repo', 'write');
      expect(patches).toHaveLength(1);
      receiver.dispatch({ type: PatcherActionTypes.PATCH, payload: patches[0], undoable: false });
      expect(receiver.serialize().relationships).toEqual(source.serialize().relationships);
      expect(receiver.edge('uses')?.interfaceBinding).toEqual({ required: 'read', provided: 'read' });
      const { ownedElements, ownedRelationships } = receiver.state().diagram;
      expect(ownedRelationships).toHaveLength(4);
      expect(ownedElements.every((id) => !ownedRelationships.includes(id))).toBe(true);
    } finally {
      patcher.unsubscribe(subscription);
    }
  });

  it('uses the selected agent socket when a required interface ID is shared', () => {
    const wme = editor(
      snapshot(
        read,
        write,
        relationship('first-socket', 'agent', 'read', 'ComponentInterfaceRequired'),
        relationship('second-socket', 'agent2', 'read', 'ComponentInterfaceRequired'),
      ),
    );
    wme.dispatch(UMLElementRepository.startConnecting(Direction.Center, 'second-socket'));
    wme.dispatch(UMLElementRepository.connect(port('write', Direction.Left)));
    const connector = Object.values(wme.serialize().relationships).find((edge) => edge.type === 'ComponentDependency');
    expect(connector).toMatchObject({
      source: { element: 'agent2' },
      target: { element: 'repo' },
      interfaceBinding: { required: 'read', provided: 'write' },
    });
  });

  it('renders a single solid assembly connector on reopen', async () => {
    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      configurable: true,
      value: () => ({ x: 0, y: 0, width: 90, height: 16 }),
    });
    const container = document.body.appendChild(document.createElement('div'));
    const canvas = new ApollonEditor(container, {
      type: UMLDiagramType.ComponentDiagram,
      model: snapshot(explicit, read, write, query),
    });
    try {
      await canvas.nextRender;
      const edges = container.querySelectorAll('svg[data-id="uses"]');
      expect(edges).toHaveLength(1);
      const assembly = edges[0].querySelector('g > polyline');
      expect(assembly?.getAttribute('points')).toBe('0 0,230 0');
      expect(assembly?.hasAttribute('marker-end')).toBe(false);
      expect(assembly?.hasAttribute('stroke-dasharray')).toBe(false);
      expect(canvas.model.relationships.uses).toMatchObject(explicit);
    } finally {
      canvas.destroy();
      container.remove();
    }
  });

  it('expands every shorthand at the second distinct provision and undoes the whole edit', () => {
    const second = dependency('another', 'agent', 'repo');
    const third = dependency('another-agent', 'agent2', 'repo');
    const wme = editor(snapshot(uses, second, third, query));
    wme.connect('repo', 'read');
    expect(wme.edge('uses')).not.toHaveProperty('interfaceBinding');
    wme.connect('repo', 'read'); // Duplicate link to the same interface still counts as one interface.
    expect(wme.edge('uses')).not.toHaveProperty('interfaceBinding');
    wme.connect('repo', 'write');
    for (const id of ['uses', 'another', 'another-agent']) {
      expect(wme.edge(id)).toMatchObject({
        id,
        source: { element: id === 'another-agent' ? 'agent2' : 'agent' },
        target: { element: 'repo' },
        interfaceBinding: { required: 'read', provided: 'read' },
      });
    }
    const requiredToRead = () =>
      Object.values(wme.serialize().relationships).filter(
        (edge) => edge.type === 'ComponentInterfaceRequired' && edge.target.element === 'read',
      );
    expect(requiredToRead()).toHaveLength(2);
    expect(wme.state().connecting).toEqual([]);

    wme.dispatch(UndoRepository.undo());
    expect(requiredToRead()).toHaveLength(0);
    expect(wme.edge('uses')).not.toHaveProperty('interfaceBinding');
    expect(wme.state().connecting).toEqual([]);
    expect(Object.values(wme.serialize().relationships).some((edge) => edge.target.element === 'write')).toBe(false);
    wme.dispatch(UndoRepository.redo());
    expect(wme.edge('uses')?.interfaceBinding).toEqual({ required: 'read', provided: 'read' });
  });

  it('draws one dependency from a socket and lollipop and round-trips the component and interface IDs', () => {
    const wme = editor(snapshot(read, write, query));
    wme.connect('query', 'read');
    const saved = wme.serialize();
    const connections = Object.values(saved.relationships).filter((edge) => edge.type === 'ComponentDependency');
    expect(connections).toHaveLength(1);
    const connector = connections[0];
    expect(connector).toMatchObject({
      stereotype: 'uses',
      source: { element: 'agent' },
      target: { element: 'repo' },
      interfaceBinding: { required: 'query', provided: 'read' },
    });
    expect(editor(saved).edge(connector.id)).toEqual(connector);
    wme.dispatch(UMLElementRepository.delete(connector.id));
    expect(wme.edge(connector.id)).toBeUndefined();
    expect(wme.edge('require-query')).toBeDefined();
    expect(wme.serialize().elements.query).toBeDefined();
  });

  it('does not bind a consensus agent as a USES provider', () => {
    const model = snapshot(read, write, query);
    model.elements.repo = { ...model.elements.repo, stereotype: 'consensus' } as UMLElement;
    const wme = editor(model);
    wme.connect('query', 'read');
    const uses = Object.values(wme.serialize().relationships).filter(
      (edge) => edge.type === 'ComponentDependency' && (edge as UMLComponentDependency).stereotype === 'uses',
    );
    expect(uses).toEqual([]);
  });

  it('retains unbound snapshots and valid binding paths through deserialization', () => {
    const ambiguous = editor(snapshot(uses, read, write));
    expect(ambiguous.edge('uses')).not.toHaveProperty('interfaceBinding');
    expect(Object.values(ambiguous.serialize().relationships)).toHaveLength(3);
    const withWaypoints: UMLComponentDependency = {
      ...explicit,
      isManuallyLayouted: true,
      path: [
        { x: 0, y: 0 },
        { x: 78, y: 0 },
        { x: 78, y: 30 },
        { x: 120, y: 30 },
      ],
    };
    expect(editor(snapshot(withWaypoints, read, query)).edge('uses')).toMatchObject(withWaypoints);
  });

  it('preserves the socket and a separate shorthand when deleting the last provision', () => {
    const shorthand = dependency('abstract', 'agent', 'repo');
    const wme = editor(snapshot(explicit, shorthand, read, query));
    wme.dispatch(UMLElementRepository.delete(read.id));
    expect(wme.state().componentEditRequest?.affected).toMatchObject([{ id: 'uses', alternatives: [] }]);
    expect(wme.edge(read.id)).toBeDefined();
    wme.dispatch(resolveComponentEdit({}));
    expect(wme.edge(read.id)).toBeUndefined();
    expect(wme.edge('uses')).toBeUndefined();
    expect(wme.edge(query.id)).toBeDefined();
    expect(wme.edge(shorthand.id)).not.toHaveProperty('interfaceBinding');
    wme.dispatch(UndoRepository.undo());
    expect(wme.edge('uses')?.interfaceBinding).toEqual(explicit.interfaceBinding);
    expect(wme.edge(read.id)).toBeDefined();
  });

  it('keeps unaffected bindings and lets the user cancel or choose a rebind', () => {
    const wme = editor(snapshot(explicit, read, write, query));
    wme.dispatch(UMLElementRepository.delete(write.id));
    expect(wme.edge('uses')?.interfaceBinding).toEqual(explicit.interfaceBinding);
    expect(wme.state().componentEditRequest).toBeNull();
    wme.dispatch(UndoRepository.undo());
    wme.dispatch(UMLElementRepository.delete(read.id));
    expect(wme.state().componentEditRequest?.affected).toMatchObject([{ id: 'uses', alternatives: ['write'] }]);
    wme.dispatch(resolveComponentEdit({}));
    expect(wme.edge(read.id)).toBeDefined();
    wme.dispatch(cancelComponentEdit());
    expect(wme.edge('uses')?.interfaceBinding).toEqual(explicit.interfaceBinding);
    wme.dispatch(UMLElementRepository.delete(read.id));
    wme.dispatch(resolveComponentEdit({ uses: 'write' }));
    expect(wme.edge('uses')?.interfaceBinding).toEqual({ required: 'query', provided: 'write' });
    expect(wme.edge(read.id)).toBeUndefined();
    expect(wme.edge(query.id)).toBeDefined();
  });

  it('expands shorthand when changing an ownership link from required to provided', () => {
    const wme = editor(snapshot(uses, read, { ...write, type: 'ComponentInterfaceRequired' }));
    wme.dispatch(changeComponentRelationship(write.id, { type: 'ComponentInterfaceProvided' }));
    expect(wme.edge('uses')?.interfaceBinding).toEqual({ required: 'read', provided: 'read' });
    wme.dispatch(UndoRepository.undo());
    expect(wme.edge('uses')).not.toHaveProperty('interfaceBinding');
    expect(wme.edge(write.id)?.type).toBe('ComponentInterfaceRequired');
  });
});

describe('Component role edits', () => {
  it('keeps ordinary UML edges and restores both directional role edges on undo', () => {
    const wme = editor(
      snapshot(
        dependency('s', 'supervisor', 'agent', 'supervises'),
        dependency('t', 'agent', 'supervisor', 'submits'),
        dependency('u', 'agent2', 'agent', 'HTTPS'),
      ),
    );
    wme.dispatch(changeComponentStereotype('supervisor', 'solution'));
    expect(wme.state().componentEditRequest?.affected.map(({ id }) => id)).toEqual(['s', 't']);
    expect(wme.edge('s')).toBeDefined();
    wme.dispatch(cancelComponentEdit());
    expect(wme.edge('t')).toBeDefined();
    wme.dispatch(changeComponentStereotype('supervisor', 'solution'));
    wme.dispatch(resolveComponentEdit({}));
    expect(Object.keys(wme.serialize().relationships)).toEqual(['u']);
    expect(wme.serialize().elements.supervisor).toMatchObject({ stereotype: 'solution' });
    wme.dispatch(UndoRepository.undo());
    expect(Object.keys(wme.serialize().relationships)).toEqual(['s', 't', 'u']);
    expect(wme.serialize().elements.supervisor).toMatchObject({ stereotype: 'supervision' });
  });

  it.each([undefined, 'directed', 'reciprocal'] as const)(
    'reopens and renders collaboration direction %s',
    async (collaborationDirection) => {
      Object.defineProperty(SVGElement.prototype, 'getBBox', {
        configurable: true,
        value: () => ({ x: 0, y: 0, width: 90, height: 16 }),
      });
      const edge = { ...dependency('c', 'agent', 'agent2', 'collaborates'), collaborationDirection };
      const saved = editor(snapshot(edge)).serialize();
      const container = document.body.appendChild(document.createElement('div'));
      const canvas = new ApollonEditor(container, { type: UMLDiagramType.ComponentDiagram, model: saved });
      try {
        await canvas.nextRender;
        expect(canvas.model.relationships.c).toMatchObject({
          id: 'c',
          source: { element: 'agent' },
          target: { element: 'agent2' },
          stereotype: 'collaborates',
        });
        expect((canvas.model.relationships.c as UMLComponentDependency).collaborationDirection).toBe(collaborationDirection);
        const line = container.querySelector('svg[data-id="c"] g > polyline');
        expect(line?.getAttribute('stroke-dasharray')).toBe('7');
        expect(line?.hasAttribute('marker-end')).toBe(collaborationDirection === 'directed');
      } finally {
        canvas.destroy();
        container.remove();
      }
    },
  );

  it('edits and undoes collaboration direction without replacing the dependency', () => {
    const wme = editor(snapshot(dependency('c', 'agent', 'agent2', 'collaborates')));
    wme.dispatch(changeComponentRelationship('c', { collaborationDirection: 'directed' }));
    expect(wme.edge('c')).toMatchObject({ id: 'c', collaborationDirection: 'directed' });
    wme.dispatch(changeComponentRelationship('c', { stereotype: 'HTTPS' }));
    expect(wme.edge('c')).not.toHaveProperty('collaborationDirection');
    wme.dispatch(UndoRepository.undo());
    expect(wme.edge('c')).toMatchObject({ id: 'c', collaborationDirection: 'directed' });
    wme.dispatch(UndoRepository.undo());
    expect(wme.edge('c')).toMatchObject({ id: 'c', stereotype: 'collaborates' });
    expect(wme.edge('c')).not.toHaveProperty('collaborationDirection');
  });

  it.each(['none', 'solution', 'supervision'] as const)('keeps one imported collaboration between %s agents', (role) => {
    const model = snapshot(
      dependency('c', 'agent', 'agent2', 'collaborates'),
      dependency('r', 'agent2', 'agent', 'HTTPS'),
    );
    for (const id of ['agent', 'agent2']) {
      model.elements[id] = { ...model.elements[id], ...{ stereotype: role } };
    }
    const wme = editor(model);
    wme.dispatch(changeComponentRelationship('r', { stereotype: 'collaborates' }));
    expect(wme.edge('r')?.stereotype).toBe('HTTPS');
    expect(wme.edge('c')?.stereotype).toBe('collaborates');
    expect(wme.serialize().elements.agent).toMatchObject({ stereotype: role });
    expect(wme.serialize().elements.agent2).toMatchObject({ stereotype: role });
    wme.dispatch(changeComponentStereotype('agent2', role === 'solution' ? 'supervision' : 'solution'));
    expect(wme.state().componentEditRequest?.affected).toMatchObject([{ id: 'c' }]);
    wme.dispatch(resolveComponentEdit({}));
    expect(wme.edge('c')).toBeUndefined();
    wme.dispatch(UndoRepository.undo());
    expect(wme.edge('c')?.stereotype).toBe('collaborates');
  });

  it('keeps an older unrecognized stereotype as UML and discards permission metadata', () => {
    const legacy = {
      ...dependency('legacy', 'agent', 'repo', 'granted {permission: repo:write}'),
      permission: 'repo:write',
    };
    const wme = editor(snapshot(legacy));
    expect(wme.edge('legacy')).toMatchObject({ type: 'ComponentDependency', stereotype: 'granted' });
    expect(wme.edge('legacy')).not.toHaveProperty('permission');
    expect(wme.edge('legacy')).not.toHaveProperty('interfaceBinding');
  });
});
