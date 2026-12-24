import type { GeneratorMenuMode, GeneratorType } from '../../../shared/types/workspace-types';

export interface GeneratorMenuAction {
  kind: 'action';
  label: string;
  /** Optional i18n key; falls back to `label` (e.g. product/format names stay in English). */
  labelKey?: string;
  /** i18n key of a short line under the label, for a result the label alone does not explain. */
  hintKey?: string;
  generator: GeneratorType;
  config?: Record<string, any>;
}

export interface GeneratorMenuGroup {
  kind: 'group';
  label: string;
  /** Optional i18n key; falls back to `label` (e.g. product names stay in English). */
  labelKey?: string;
  actions: GeneratorMenuAction[];
}

export interface GeneratorMenuNotice {
  kind: 'notice';
  label: string;
  /** Optional i18n key; falls back to `label`. */
  labelKey?: string;
}

export type GeneratorMenuEntry = GeneratorMenuAction | GeneratorMenuGroup | GeneratorMenuNotice;

const WEB_APPLICATION: GeneratorMenuAction = {
  kind: 'action',
  label: 'Web Application',
  labelKey: 'menu.generate.actions.webApplication',
  hintKey: 'menu.generate.actions.webApplicationHint',
  generator: 'web_app',
};

const CLASS_GENERATORS: GeneratorMenuEntry[] = [
  {
    kind: 'group',
    label: 'Web',
    labelKey: 'menu.generate.groups.web',
    actions: [
      // First: the only one here that makes an app somebody without programming knowledge can use.
      WEB_APPLICATION,
      { kind: 'action', label: 'Django Project', labelKey: 'menu.generate.actions.djangoProject', generator: 'django' },
      { kind: 'action', label: 'Spring Project', labelKey: 'menu.generate.actions.springProject', generator: 'spring' },
      { kind: 'action', label: 'Full Backend', labelKey: 'menu.generate.actions.fullBackend', generator: 'backend' },
    ],
  },
  {
    kind: 'group',
    label: 'Database',
    labelKey: 'menu.generate.groups.database',
    actions: [
      { kind: 'action', label: 'SQL DDL', generator: 'sql' },
      { kind: 'action', label: 'Supabase', generator: 'supabase' },
      { kind: 'action', label: 'SQLAlchemy DDL', generator: 'sqlalchemy' },
    ],
  },
  {
    kind: 'group',
    label: 'OOP',
    labelKey: 'menu.generate.groups.oop',
    actions: [
      { kind: 'action', label: 'Python Classes', labelKey: 'menu.generate.actions.pythonClasses', generator: 'python' },
      { kind: 'action', label: 'Java Classes', labelKey: 'menu.generate.actions.javaClasses', generator: 'java' },
    ],
  },
  {
    kind: 'group',
    label: 'Testing',
    actions: [
      { kind: 'action', label: 'Python Test Cases', generator: 'test_case' },
    ],
  },
  {
    kind: 'group',
    label: 'Schema',
    labelKey: 'menu.generate.groups.schema',
    actions: [
      {
        kind: 'action',
        label: 'Pydantic Models',
        labelKey: 'menu.generate.actions.pydanticModels',
        generator: 'pydantic',
      },
      { kind: 'action', label: 'JSON Schema', generator: 'jsonschema' },
      { kind: 'action', label: 'Smart Data Models', generator: 'smartdata' },
    ],
  },
  {
    kind: 'group',
    label: 'Formal Methods',
    labelKey: 'menu.generate.groups.formalMethods',
    actions: [
      {
        kind: 'action',
        label: 'Alloy Specification',
        labelKey: 'menu.generate.actions.alloySpecification',
        generator: 'alloy',
      },
    ],
  },
];

const AGENT_GENERATORS: GeneratorMenuEntry[] = [
  { kind: 'action', label: 'BESSER Agent', labelKey: 'menu.generate.actions.besserAgent', generator: 'agent' },
];

const GUI_GENERATORS: GeneratorMenuEntry[] = [WEB_APPLICATION];

const OBJECT_GENERATORS: GeneratorMenuEntry[] = [
  {
    kind: 'group',
    label: 'Data',
    labelKey: 'menu.generate.groups.data',
    actions: [
      {
        kind: 'action',
        label: 'JSON Object Export',
        labelKey: 'menu.generate.actions.jsonObjectExport',
        generator: 'jsonobject',
      },
    ],
  },
];

const USER_GENERATORS: GeneratorMenuEntry[] = [
  {
    kind: 'group',
    label: 'Data',
    labelKey: 'menu.generate.groups.data',
    actions: [
      {
        kind: 'action',
        label: 'User Profile JSON',
        labelKey: 'menu.generate.actions.userProfileJson',
        generator: 'jsonobject',
      },
    ],
  },
];

const STATEMACHINE_GENERATORS: GeneratorMenuEntry[] = [
  {
    kind: 'notice',
    label: 'State machines are used as method implementations in Class Diagrams. Generate code from the Class Diagram.',
    labelKey: 'menu.generate.notices.statemachine',
  },
];

const QUANTUM_GENERATORS: GeneratorMenuEntry[] = [
  { kind: 'action', label: 'Qiskit Code', labelKey: 'menu.generate.actions.qiskitCode', generator: 'qiskit' },
];

const BPMN_GENERATORS: GeneratorMenuEntry[] = [
  { kind: 'action', label: 'BPMN 2.0 XML', generator: 'bpmn' },
];

const NN_GENERATORS: GeneratorMenuEntry[] = [
  {
    kind: 'group',
    label: 'PyTorch',
    actions: [
      { kind: 'action', label: 'Subclassing', generator: 'pytorch', config: { generation_type: 'subclassing' } },
      { kind: 'action', label: 'Sequential', generator: 'pytorch', config: { generation_type: 'sequential' } },
      {
        kind: 'action',
        label: 'Time-Series Forecaster',
        labelKey: 'menu.generate.actions.forecaster',
        generator: 'forecaster',
      },
    ],
  },
  {
    kind: 'group',
    label: 'TensorFlow',
    actions: [
      { kind: 'action', label: 'Subclassing', generator: 'tensorflow', config: { generation_type: 'subclassing' } },
      { kind: 'action', label: 'Sequential', generator: 'tensorflow', config: { generation_type: 'sequential' } },
    ],
  },
];

const KG_GENERATORS: GeneratorMenuEntry[] = [
  {
    kind: 'group',
    label: 'Convert to B-UML',
    labelKey: 'menu.generate.groups.kgConvert',
    actions: [
      {
        kind: 'action',
        label: 'Class Diagram',
        labelKey: 'menu.generate.actions.kgToClassDiagram',
        generator: 'kg_to_class',
      },
    ],
  },
];

const UNAVAILABLE_GENERATORS: GeneratorMenuEntry[] = [
  { kind: 'notice', label: 'Not yet available for this diagram', labelKey: 'menu.generate.notices.unavailable' },
];

export const GENERATOR_MENU_CONFIG: Record<GeneratorMenuMode, GeneratorMenuEntry[]> = {
  class: CLASS_GENERATORS,
  object: OBJECT_GENERATORS,
  user: USER_GENERATORS,
  statemachine: STATEMACHINE_GENERATORS,
  agent: AGENT_GENERATORS,
  gui: GUI_GENERATORS,
  quantum: QUANTUM_GENERATORS,
  nn: NN_GENERATORS,
  bpmn: BPMN_GENERATORS,
  kg: KG_GENERATORS,
  none: UNAVAILABLE_GENERATORS,
};

/** The Generate menu's name of a generator: its action's, or its group's where the group offers it in several forms
 *  (PyTorch: Subclassing, Sequential). Undefined for a generator the menu does not offer. */
export function generatorMenuName(generator: string): Pick<GeneratorMenuAction, 'label' | 'labelKey'> | undefined {
  for (const entries of Object.values(GENERATOR_MENU_CONFIG)) {
    for (const entry of entries) {
      if (entry.kind === 'action' && entry.generator === generator) return entry;
      if (entry.kind !== 'group') continue;
      const actions = entry.actions.filter((action) => action.generator === generator);
      if (actions.length > 0) return actions.length > 1 ? entry : actions[0];
    }
  }
  return undefined;
}
