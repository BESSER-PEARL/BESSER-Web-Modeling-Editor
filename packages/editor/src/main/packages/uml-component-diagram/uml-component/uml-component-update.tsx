import React from 'react';
import { useDispatch } from 'react-redux';
import { Divider } from '../../../components/controls/divider/divider';
import { ElementPickerField } from '../../../components/element-picker/ElementPickerField';
import type { I18nContext } from '../../../components/i18n/i18n-context';
import { localized } from '../../../components/i18n/localized';
import { UMLElementRepository } from '../../../services/uml-element/uml-element-repository';
import type { Dispatch } from '../../../utils/actions/actions';
import type { IUMLComponent } from '../../common/uml-component/uml-component';
import { UMLComponentUpdate } from '../../common/uml-component/uml-component-update';
import { changeComponentStereotype } from '../component-edits';
import { ComponentStereotypeFields } from '../component-stereotype-fields';
import { COMPONENT_STEREOTYPE_PRESETS } from '../component-tokens';
import type { UMLComponentComponent } from './uml-component-component';

export const ComponentProfileUpdate = localized(function ComponentProfileUpdate({
  element,
  translate,
}: { element: UMLComponentComponent } & I18nContext) {
  const dispatch = useDispatch<Dispatch>();
  return (
    <UMLComponentUpdate element={element}>
      <ComponentStereotypeFields
        key={element.id}
        value={element.stereotype}
        presets={COMPONENT_STEREOTYPE_PRESETS}
        placeholderKey="packages.ComponentDiagram.ComponentStereotypePlaceholder"
        onChange={(value) => dispatch(changeComponentStereotype(element.id, value))}
        translate={translate}
      />
      <section>
        <Divider />
        <ElementPickerField
          label={translate('packages.ComponentDiagram.Realizes')}
          selected={element.realizes ?? []}
          typeTokens={['Class', 'AbstractClass', 'Interface', 'Enumeration']}
          onChange={(realizes) => dispatch(UMLElementRepository.update<IUMLComponent>(element.id, { realizes }))}
        />
      </section>
    </UMLComponentUpdate>
  );
});
