import { DeepPartial } from 'redux';
import { ComponentRelationshipType } from '..';
import { UMLDependency } from '../../common/uml-dependency/uml-component-dependency';
import { IUMLRelationship } from '../../../services/uml-relationship/uml-relationship';
import * as Apollon from '../../../typings';
import { assign } from '../../../utils/fx/assign';

function withoutPermission(stereotype?: string): string | undefined {
  return typeof stereotype === 'string' ? stereotype.replace(/\s*\{permission:[^}]*\}/gi, '') : stereotype;
}

export interface IUMLComponentDependency extends IUMLRelationship {
  stereotype?: string;
  interfaceBinding?: Apollon.InterfaceBinding;
  collaborationDirection?: Apollon.CollaborationDirection;
}

export class UMLComponentDependency extends UMLDependency implements IUMLComponentDependency {
  type = ComponentRelationshipType.ComponentDependency;
  stereotype?: string;
  interfaceBinding?: Apollon.InterfaceBinding;
  collaborationDirection?: Apollon.CollaborationDirection;

  constructor(values?: DeepPartial<IUMLComponentDependency>) {
    super();
    assign<IUMLComponentDependency>(this, values);
  }

  serialize(): Apollon.UMLComponentDependency {
    return {
      ...super.serialize(),
      type: this.type,
      stereotype: withoutPermission(this.stereotype),
      ...(this.interfaceBinding !== undefined && { interfaceBinding: this.interfaceBinding }),
      ...(this.collaborationDirection !== undefined && { collaborationDirection: this.collaborationDirection }),
    };
  }

  deserialize<T extends Apollon.UMLModelElement>(values: T): void {
    super.deserialize(values);
    const assert = (v: Apollon.UMLModelElement): v is Apollon.UMLComponentDependency =>
      v.type === ComponentRelationshipType.ComponentDependency;
    if (!assert(values)) {
      return;
    }
    this.stereotype = withoutPermission(values.stereotype);
    this.interfaceBinding = values.interfaceBinding;
    this.collaborationDirection = values.collaborationDirection;
  }
}
