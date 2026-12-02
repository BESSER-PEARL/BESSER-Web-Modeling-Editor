import React from 'react';
import { connect, shallowEqual, useDispatch, useSelector } from 'react-redux';
import { Text } from '../../components/controls/text/text';
import type { ModelState } from '../../components/store/model-state';
import { ThemedCircle, ThemedPath, ThemedPolyline } from '../../components/theme/themedComponents';
import { UMLDependencyComponent } from '../common/uml-dependency/uml-dependency-component';
import { UMLInterfaceComponent } from '../common/uml-interface/uml-interface-component';
import { relationshipLabelLayout, relationshipMidpoint } from '../common/relationship-label/relationship-midpoint';
import { ComponentElementType, ComponentRelationshipType } from '.';
import { bindingOwnership, isComponentInterfaceLink } from './component-profile';
import { componentSocketPosition } from './component-layout';
import { getCollaborationDirection, getComponentAgentRole } from './component-tokens';
import type { UMLComponentDependency } from './uml-component-dependency/uml-component-dependency';
import type { UMLComponentInterface } from './uml-component-interface/uml-component-interface';
import type { UMLComponentInterfaceRequired } from './uml-component-interface-required/uml-component-interface-required';
import { ApollonView } from '../../services/editor/editor-types';
import { Direction } from '../../services/uml-element/uml-element-port';
import { UMLElementRepository } from '../../services/uml-element/uml-element-repository';
import type { IUMLRelationship } from '../../services/uml-relationship/uml-relationship';
import type { Dispatch } from '../../utils/actions/actions';

export const ComponentDependencyView = connect(
  (state: ModelState, { element }: { element: UMLComponentDependency }) => ({
    assembly: !!bindingOwnership(state.elements, element),
  }),
)(({ element, assembly }: { element: UMLComponentDependency; assembly: boolean }) => {
  const reciprocal = getCollaborationDirection(element) === 'reciprocal';
  if (!assembly && !reciprocal) return <UMLDependencyComponent element={element} />;

  const label = assembly ? undefined : relationshipMidpoint(element.path);
  return (
    <g>
      <ThemedPolyline
        points={element.path.map(({ x, y }) => `${x} ${y}`).join(',')}
        fillColor="none"
        strokeColor={element.strokeColor}
        strokeWidth={1}
        strokeDasharray={reciprocal ? 7 : undefined}
      />
      {label && (
        <Text
          fill={element.textColor}
          x={label.position.x}
          y={label.position.y}
          {...relationshipLabelLayout(label.direction)}
          pointerEvents="none"
          fontSize="85%"
        >
          {`«${element.stereotype}»`}
        </Text>
      )}
    </g>
  );
});

type InterfaceProps = { element: UMLComponentInterface; fillColor?: string };
export const ComponentInterfaceView = connect((state: ModelState, { element }: InterfaceProps) => {
  const links = Object.values(state.elements)
    .filter(isComponentInterfaceLink)
    .filter((link) => link.target.element === element.id);
  return {
    socketOnly:
      links.length > 0 && links.every((link) => link.type === ComponentRelationshipType.ComponentInterfaceRequired),
  };
})(({ socketOnly, element, fillColor }: InterfaceProps & { socketOnly: boolean }) => {
  if (!socketOnly) return <UMLInterfaceComponent element={element} fillColor={fillColor} />;

  return (
    <g>
      {/* Keep the interface selectable while its required link supplies the socket glyph. */}
      <ThemedCircle cx="50%" cy="50%" r={10} strokeColor="transparent" strokeWidth={2} fillColor="transparent" />
      <Text x={25} noY dominantBaseline="auto" textAnchor="start" fill={element.textColor}>
        {element.name}
      </Text>
    </g>
  );
});

type RequiredProps = { element: UMLComponentInterfaceRequired };
export const ComponentRequiredView = connect((state: ModelState, { element }: RequiredProps) => ({
  end: componentSocketPosition(state.elements, element)?.subtract(
    state.elements[element.id].bounds.x,
    state.elements[element.id].bounds.y,
  ),
}))(({ element, end }: RequiredProps & { end?: { x: number; y: number } }) => {
  if (!end || element.path.length < 2) return null;
  const path = [...element.path.slice(0, -1), end];
  const previous = path[path.length - 2];
  const angle = (Math.atan2(end.y - previous.y, end.x - previous.x) * 180) / Math.PI;
  // The socket opens away from the ownership stem. Its center is the assembly endpoint.
  return (
    <g>
      <ThemedPolyline
        points={path.map(({ x, y }) => `${x} ${y}`).join(',')}
        fillColor="none"
        strokeColor={element.strokeColor}
        strokeWidth={1}
      />
      <ThemedPath
        transform={`translate(${end.x},${end.y}) rotate(${angle})`}
        d="M 0 -12 A 12 12 0 0 0 0 12"
        fillColor="none"
        strokeColor={element.strokeColor}
        strokeWidth={2}
      />
    </g>
  );
});

export function ComponentSocketHandle({ relationship }: { relationship: IUMLRelationship }) {
  const dispatch = useDispatch<Dispatch>();
  const end = useSelector((state: ModelState) => {
    if (
      state.editor.readonly ||
      state.editor.view !== ApollonView.Modelling ||
      !state.editor.features.connectable ||
      state.editor.selectionBoxActive ||
      state.connecting.length ||
      Object.keys(state.reconnecting).length
    )
      return undefined;
    const agent = state.elements[relationship.source.element] as { type: string; stereotype?: string } | undefined;
    if (agent?.type !== ComponentElementType.Component || !getComponentAgentRole(agent.stereotype)) return undefined;
    return componentSocketPosition(state.elements, relationship);
  }, shallowEqual);
  if (!end) return null;
  return (
    <circle
      data-cy="component-socket-handle"
      cx={end.x - relationship.bounds.x}
      cy={end.y - relationship.bounds.y}
      r={11}
      fill="transparent"
      pointerEvents="all"
      cursor="crosshair"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        dispatch(UMLElementRepository.startConnecting(Direction.Center, relationship.id));
      }}
    />
  );
}
