import React, { ComponentProps } from 'react';
import { UMLComponentComponent } from '../../common/uml-component/uml-component-component';
import { isAgentStereotype } from '../component-tokens';

export function ComponentView(props: ComponentProps<typeof UMLComponentComponent>) {
  return <UMLComponentComponent {...props} showAgentIcon={isAgentStereotype(props.element.stereotype)} />;
}
