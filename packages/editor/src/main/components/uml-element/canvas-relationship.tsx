import React, { Component, ComponentClass, SVGProps } from 'react';
import { connect } from 'react-redux';
import { compose } from 'redux';
import { Components } from '../../packages/components';
import { UMLRelationshipType } from '../../packages/uml-relationship-type';
import { ApollonMode, ApollonView } from '../../services/editor/editor-types';
import { Direction } from '../../services/uml-element/uml-element-port';
import { IUMLRelationship } from '../../services/uml-relationship/uml-relationship';
import { UMLRelationshipRepository } from '../../services/uml-relationship/uml-relationship-repository';
import { AsyncDispatch } from '../../utils/actions/actions';
import { computeBoundingBox } from '../../utils/geometry/boundary';
import { IPath } from '../../utils/geometry/path';
import { Point } from '../../utils/geometry/point';
import { getClientEventCoordinates } from '../../utils/touch-event';
import { ModelState } from '../store/model-state';
import { withTheme, withThemeProps } from '../theme/styles';
import { UMLElementComponentProps } from './uml-element-component-props';
import { UMLElementSelectorType } from '../../packages/uml-element-selector-type';
import { componentRelationshipForCanvas } from '../../packages/uml-component-diagram/component-layout';
import { ComponentRelationshipType } from '../../packages/uml-component-diagram';
import { ComponentSocketHandle } from '../../packages/uml-component-diagram/component-relationship-components';

type OwnProps = UMLElementComponentProps & SVGProps<SVGSVGElement>;

type StateProps = {
  hovered: boolean;
  selected: boolean;
  remoteSelectors: UMLElementSelectorType[];
  interactive: boolean;
  interactable: boolean;
  reconnecting: boolean;
  disabled: boolean;
  relationship: IUMLRelationship;
  mode: ApollonMode;
  readonly: boolean;
  selectionBoxActive: boolean;
  zoomFactor: number;
};

type DispatchProps = {
  startwaypointslayout: AsyncDispatch<typeof UMLRelationshipRepository.startWaypointsLayout>;
  endwaypointslayout: AsyncDispatch<typeof UMLRelationshipRepository.endWaypointsLayout>;
};

type Props = OwnProps & StateProps & DispatchProps & withThemeProps;

const initialState = {
  offset: new Point(),
  handlerIndex: 0,
  path: [
    {
      x: 0,
      y: 0,
    },
  ],
};

type State = typeof initialState;

const enhance = compose<ComponentClass<OwnProps>>(
  withTheme,
  connect<StateProps, DispatchProps, OwnProps, ModelState>(
    (state, props) => ({
      hovered: state.hovered[0] === props.id,
      selected: state.selected.includes(props.id),
      remoteSelectors: state.remoteSelection[props.id] || [],
      interactive: state.interactive.includes(props.id),
      interactable: state.editor.view === ApollonView.Exporting || state.editor.view === ApollonView.Highlight,
      reconnecting: !!state.reconnecting[props.id],
      disabled: !!Object.keys(state.reconnecting).length || !!Object.keys(state.connecting).length,
      relationship: componentRelationshipForCanvas(state.elements, state.elements[props.id] as IUMLRelationship),
      mode: state.editor.mode as ApollonMode,
      readonly: state.editor.readonly || false,
      selectionBoxActive: state.editor.selectionBoxActive,
      zoomFactor: state.editor.zoomFactor,
    }),
    {
      startwaypointslayout: UMLRelationshipRepository.startWaypointsLayout,
      endwaypointslayout: UMLRelationshipRepository.endWaypointsLayout,
    },
  ),
);

export class CanvasRelationshipComponent extends Component<Props, State> {
  state = initialState;

  render() {
    const {
      hovered,
      selected,
      remoteSelectors,
      interactive,
      interactable,
      reconnecting,
      disabled,
      relationship,
      children,
      theme,
      mode,
      readonly,
      startwaypointslayout,
      endwaypointslayout,
      selectionBoxActive,
      zoomFactor: _zoomFactor,
      ...props
    } = this.props;

    // increase relationship hit box in assessment mode
    const STROKE = mode === ApollonMode.Assessment ? 35 : 15;

    const ChildComponent = Components[relationship.type as UMLRelationshipType];

    const points = relationship.path.map((point) => `${point.x} ${point.y}`).join(',');

    const midPoints: { mpX: number; mpY: number }[] = [];
    relationship.path.map((point, index) => {
      const mpX = (relationship.path[index].x + relationship.path[index + 1]?.x) / 2;
      const mpY = (relationship.path[index].y + relationship.path[index + 1]?.y) / 2;
      if (!isNaN(mpX) && !isNaN(mpY)) midPoints.push({ mpX, mpY });
    });

    midPoints.pop();
    midPoints.shift();

    const highlight =
      interactable && interactive
        ? theme.interactive.normal
        : interactable && hovered
          ? theme.interactive.hovered
          : hovered || selected
            ? `color-mix(in srgb, ${theme.color.primary} 20%, transparent)`
            : relationship.highlight
              ? relationship.highlight
              : 'transparent';

    return (
      <svg
        {...props}
        {...relationship.bounds}
        data-id={relationship.id}
        overflow={relationship.type === ComponentRelationshipType.ComponentInterfaceRequired ? 'visible' : undefined}
        visibility={reconnecting ? 'hidden' : undefined}
        pointerEvents={disabled ? 'none' : 'stroke'}
      >
        <polyline points={points} style={{ stroke: highlight }} fill="none" strokeWidth={STROKE} />
        {selected && !interactable && (
          <polyline
            points={points}
            fill="none"
            style={{ stroke: theme.color.primary }}
            strokeWidth={3}
            strokeLinejoin="round"
            pointerEvents="none"
          />
        )}
        {remoteSelectors.length > 0 &&
          remoteSelectors.map((selector) => (
            <polyline
              key={selector.name}
              points={points}
              stroke={selector.color}
              strokeOpacity="0.2"
              strokeWidth={STROKE}
              fill="none"
            />
          ))}
        <ChildComponent element={UMLRelationshipRepository.get(relationship)} />
        {children}
        {relationship.type === ComponentRelationshipType.ComponentInterfaceRequired && (
          <ComponentSocketHandle relationship={relationship} />
        )}
        {midPoints.map((point, index) => {
          return (
            <circle
              visibility={selectionBoxActive || interactive || interactable || readonly ? 'hidden' : undefined}
              pointerEvents={selectionBoxActive || interactive || interactable || readonly ? 'none' : 'all'}
              style={{ cursor: 'grab', pointerEvents: 'stroke', stroke: highlight }}
              key={props.id + '_' + point.mpX + '_' + point.mpY}
              cx={point.mpX}
              cy={point.mpY}
              r="15"
              onPointerDown={(e) => {
                this.onPointerDown(e, index, point);
              }}
              fill="transparent"
              strokeWidth="7"
            />
          );
        })}
      </svg>
    );
  }

  onPointerDown = (event: any, handlerIndex: number, point: { mpX: number; mpY: number }) => {
    // Screen px at the pointer minus the handle's model position in screen px.
    const zoom = this.props.zoomFactor || 1;
    this.setState({ handlerIndex, offset: new Point(event.clientX - point.mpX * zoom, event.clientY - point.mpY * zoom) });
    document.addEventListener('pointermove', this.onPointerMove);
    document.addEventListener('pointerup', this.onPointerUp, { once: true });
  };

  onPointerMove = (event: any) => {
    const handlerIndex = this.state.handlerIndex;
    const waypointDirection = handlerIndex % 2 ? 'horizontal' : 'vertical';

    const clientEventCoordinates = getClientEventCoordinates(event);
    const zoom = this.props.zoomFactor || 1;
    const x = (clientEventCoordinates.clientX - this.state.offset.x) / zoom;
    const y = (clientEventCoordinates.clientY - this.state.offset.y) / zoom;

    // Update relationship points here
    this.updateRelationshipPoints(waypointDirection, handlerIndex, x, y);
  };

  onPointerUp = (event: any) => {
    this.props.endwaypointslayout(this.props.id);
    document.removeEventListener('pointermove', this.onPointerMove);
  };

  updateRelationshipPoints = (waypointDirection: string, handlerIndex: number, x: number, y: number) => {
    const startPoint = handlerIndex + 1;
    const endPoint = Number(startPoint) + 1;
    // Work on a copy: the store's path (and undo snapshots sharing it) must not be mutated.
    const path = this.props.relationship.path.map((p) => ({ ...p })) as IPath;
    const sourceDirection = this.props.relationship.source.direction;
    const targetDirection = this.props.relationship.target.direction;

    // Helper function to determine if direction is vertical
    const isVerticalDirection = (direction: Direction) => {
      return direction === Direction.Up || 
             direction === Direction.Down || 
             direction === Direction.Topleft || 
             direction === Direction.Topright || 
             direction === Direction.Bottomleft || 
             direction === Direction.Bottomright;
    };

    // Helper function to determine if direction is horizontal
    const isHorizontalDirection = (direction: Direction) => {
      return direction === Direction.Left || 
             direction === Direction.Right || 
             direction === Direction.Upleft || 
             direction === Direction.Upright || 
             direction === Direction.Downleft || 
             direction === Direction.Downright;
    };

    switch (waypointDirection) {
      case 'horizontal':
        if (isVerticalDirection(sourceDirection) || isVerticalDirection(targetDirection)) {
          this.updateXCoordinate(path, startPoint, endPoint, x, y);
        } else {
          this.updateYCoordinate(path, startPoint, endPoint, x, y);
        }
        break;

      case 'vertical':
        if (isVerticalDirection(sourceDirection) || isVerticalDirection(targetDirection)) {
          this.updateYCoordinate(path, startPoint, endPoint, x, y);
        } else {
          this.updateXCoordinate(path, startPoint, endPoint, x, y);
        }
        break;

      default:
        break;
    }

    const points: Point[] = path.map((p) => new Point(p.x, p.y));

    const updatedBounds = computeBoundingBox(points);
    updatedBounds.x = this.props.relationship.bounds.x;
    updatedBounds.y = this.props.relationship.bounds.y;
    updatedBounds.width = Math.ceil(updatedBounds.width / 20) * 20;
    updatedBounds.height = Math.ceil(updatedBounds.height / 20) * 20;

    this.setState({ path });
    this.props.startwaypointslayout(this.props.id, path, updatedBounds);
  };

  updateXCoordinate = (path: IPath, startPoint: number, endPoint: number, x: number, y: number) => {
    path[startPoint].x = x;
    path[endPoint].x = x;
  };

  updateYCoordinate = (path: IPath, startPoint: number, endPoint: number, x: number, y: number) => {
    path[startPoint].y = y;
    path[endPoint].y = y;
  };
}

export const CanvasRelationship = enhance(CanvasRelationshipComponent);
