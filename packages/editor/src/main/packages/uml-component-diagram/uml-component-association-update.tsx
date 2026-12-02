import React, { Component, ComponentClass } from 'react';
import { connect } from 'react-redux';
import { compose } from 'redux';
import { ComponentElementType, ComponentRelationshipType } from '.';
import { Button } from '../../components/controls/button/button';
import { Divider } from '../../components/controls/divider/divider';
import { Dropdown } from '../../components/controls/dropdown/dropdown';
import { ExchangeIcon } from '../../components/controls/icon/exchange';
import { TrashIcon } from '../../components/controls/icon/trash';
import { Body, Header } from '../../components/controls/typography/typography';
import { I18nContext } from '../../components/i18n/i18n-context';
import { localized } from '../../components/i18n/localized';
import { ModelState } from '../../components/store/model-state';
import { styled } from '../../components/theme/styles';
import { UMLElementRepository } from '../../services/uml-element/uml-element-repository';
import { UMLRelationship } from '../../services/uml-relationship/uml-relationship';
import { ColorButton } from '../../components/controls/color-button/color-button';
import { StylePane } from '../../components/style-pane/style-pane';
import { LineageSourceLink } from '../../components/lineage/LineageSourceLink';
import { IUMLComponentDependency } from './uml-component-dependency/uml-component-dependency';
import { changeComponentRelationship } from './component-edits';
import { bindingOwnership, componentInterfaceIds, isCapabilityDependency, isComponentNode } from './component-profile';
import { ComponentStereotypeFields } from './component-stereotype-fields';
import { COMPONENT_EDGE_STEREOTYPE_PRESETS, getCollaborationDirection, getComponentEdgeKind } from './component-tokens';
import { AsyncDispatch } from '../../utils/actions/actions';
import type { CollaborationDirection } from '../../typings';

const Flex = styled.div`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
`;

type State = { colorOpen: boolean };

const Field = styled.label`
  display: grid;
  gap: 0.25em;
  margin: 0.5em 0;
  select { width: 100%; }
`;

const profileKey = (name: string) => `packages.ComponentDiagram.${name}`;

function BindingFields({ edge, elements, translate, change }: {
  edge: IUMLComponentDependency;
  elements: ModelState['elements'];
  translate: I18nContext['translate'];
  change: (changes: Partial<IUMLComponentDependency>) => void;
}) {
  const { interfaceBinding } = edge;
  const [required, setRequired] = React.useState(interfaceBinding?.required ?? '');
  const [provided, setProvided] = React.useState(interfaceBinding?.provided ?? '');
  const t = (name: string) => translate(profileKey(name));
  const requiredIds = componentInterfaceIds(elements, edge.source.element, ComponentRelationshipType.ComponentInterfaceRequired);
  const providedIds = componentInterfaceIds(elements, edge.target.element, ComponentRelationshipType.ComponentInterfaceProvided);
  const invalid = interfaceBinding !== undefined && !bindingOwnership(elements, edge);
  const changed = required !== interfaceBinding?.required || provided !== interfaceBinding?.provided;
  const picker = (label: string, value: string, ids: string[], select: (id: string) => void) => (
    <Field>
      {t(label)}
      <select value={ids.includes(value) ? value : ''} onChange={(event) => select(event.target.value)}>
        <option value="" disabled>{t('ChooseInterface')}</option>
        {ids.map((id) => <option key={id} value={id}>{elements[id]?.name || id}</option>)}
      </select>
    </Field>
  );
  return (
    <section>
      <Divider />
      {interfaceBinding === undefined && providedIds.length > 1 && <Body>{t('BindingRequired')}</Body>}
      {invalid && <Body>{t('BindingInvalid')}</Body>}
      {providedIds.length > 0 && (!requiredIds.length
        ? <Body>{t('AddRequiredSocket')}</Body>
        : <>
          {picker('RequiredInterface', required, requiredIds, setRequired)}
          {picker('ProvidedInterface', provided, providedIds, setProvided)}
          <Button
            disabled={!changed || !requiredIds.includes(required) || !providedIds.includes(provided)}
            onClick={() => change({ interfaceBinding: { required, provided }, isManuallyLayouted: false })}
          >
            {t('ApplyBinding')}
          </Button>
        </>)}
      {interfaceBinding !== undefined && providedIds.length <= 1 && (
        <Button color="link" onClick={() => change({ interfaceBinding: undefined, isManuallyLayouted: false })}>
          {t('UseComponentDependency')}
        </Button>
      )}
    </section>
  );
}

class ComponentAssociationUpdate extends Component<Props, State> {
  state = { colorOpen: false };

  private toggleColor = () => {
    this.setState((state) => ({
      colorOpen: !state.colorOpen,
    }));
  };

  render() {
    const { element, elements } = this.props;
    const dependency = element as IUMLComponentDependency;
    const isDependency = element.type === ComponentRelationshipType.ComponentDependency;
    const stereotype = dependency.stereotype ?? '';
    const isCapability = isDependency && isCapabilityDependency(dependency);
    const collaborationDirection = isDependency ? getCollaborationDirection(dependency) : undefined;
    const ownershipEndpoints = isComponentNode(elements[element.source.element]) &&
      elements[element.target.element]?.type === ComponentElementType.ComponentInterface;

    return (
      <div>
        <section>
          <Flex>
            <Header gutter={false} style={{ flexGrow: 1 }}>
              {this.props.translate('popup.association')}
            </Header>
            <ColorButton onClick={this.toggleColor} />
            {isDependency && !isCapability && collaborationDirection !== 'reciprocal' && (
              <Button color="link" onClick={this.onFlip} aria-label={this.props.translate(profileKey('FlipDependency'))}>
                <ExchangeIcon />
              </Button>
            )}
            <Button color="link" tabIndex={-1} onClick={() => this.props.delete(element.id)}>
              <TrashIcon />
            </Button>
          </Flex>
          <StylePane open={this.state.colorOpen} element={element} onColorChange={this.props.update} lineColor />
          <Divider />
        </section>
        {ownershipEndpoints && (
          <section>
            <Dropdown value={element.type as keyof typeof ComponentRelationshipType} onChange={this.onChange}>
              <Dropdown.Item value={ComponentRelationshipType.ComponentInterfaceProvided}>
                {this.props.translate('packages.ComponentDiagram.ComponentInterfaceProvided')}
              </Dropdown.Item>
              <Dropdown.Item value={ComponentRelationshipType.ComponentInterfaceRequired}>
                {this.props.translate('packages.ComponentDiagram.ComponentInterfaceRequired')}
              </Dropdown.Item>
            </Dropdown>
          </section>
        )}
        {isDependency && (
          <ComponentStereotypeFields
            key={element.id}
            value={stereotype}
            presets={COMPONENT_EDGE_STEREOTYPE_PRESETS}
            placeholderKey={profileKey('ComponentDependencyStereotypePlaceholder')}
            onChange={this.onStereotypeChange}
            translate={this.props.translate}
          />
        )}
        {isCapability && (
          <BindingFields
            key={JSON.stringify([element.id, dependency.interfaceBinding])}
            edge={dependency}
            elements={elements}
            translate={this.props.translate}
            change={this.change}
          />
        )}
        {collaborationDirection && (
          <Field>
            {this.props.translate(profileKey('CollaborationDirection'))}
            <select
              value={collaborationDirection}
              onChange={(event) =>
                this.change({ collaborationDirection: event.target.value as CollaborationDirection })
              }
            >
              <option value="directed">{this.props.translate(profileKey('DirectedCollaboration'))}</option>
              <option value="reciprocal">{this.props.translate(profileKey('ReciprocalCollaboration'))}</option>
            </select>
          </Field>
        )}
        {/* Self-gating: only renders for derived ComponentDependencies. */}
        <LineageSourceLink elementId={element.id} />
      </div>
    );
  }

  private onChange = (value: keyof typeof ComponentRelationshipType) => {
    this.change({ type: value });
  };

  private onStereotypeChange = (value: string) => {
    if (((this.props.element as IUMLComponentDependency).stereotype ?? '') !== value) this.change({ stereotype: value });
  };

  private change = (changes: Partial<IUMLComponentDependency>) => this.props.change(this.props.element.id, changes);

  private onFlip = () => {
    const { source, target, stereotype } = this.props.element as IUMLComponentDependency;
    const kind = getComponentEdgeKind(stereotype);
    const flipped = kind === 'supervises' ? 'submits' : kind === 'submits' ? 'supervises' : undefined;
    this.change({
      source: target,
      target: source,
      stereotype: flipped
        ? stereotype?.replace(/(^|[,\s])([«»"']*)(supervises|submits)([«»"']*)(?=[,\s]|$)/i, `$1$2${flipped}$4`)
        : stereotype,
      isManuallyLayouted: false,
    });
  };
}

type OwnProps = {
  element: UMLRelationship;
};

type StateProps = { elements: ModelState['elements'] };

type DispatchProps = {
  update: typeof UMLElementRepository.update;
  delete: AsyncDispatch<typeof UMLElementRepository.delete>;
  change: AsyncDispatch<typeof changeComponentRelationship>;
};

type Props = OwnProps & StateProps & DispatchProps & I18nContext;

const enhance = compose<ComponentClass<OwnProps>>(
  localized,
  connect<StateProps, DispatchProps, OwnProps, ModelState>((state) => ({ elements: state.elements }), {
    update: UMLElementRepository.update,
    delete: UMLElementRepository.delete,
    change: changeComponentRelationship,
  }),
);

export const UMLComponentAssociationUpdate = enhance(ComponentAssociationUpdate);
