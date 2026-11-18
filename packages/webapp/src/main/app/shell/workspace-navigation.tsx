import React from 'react';
import { UMLDiagramType } from '@besser/wme';
import {
  Atom,
  Blocks,
  Bot,
  Component,
  Brain,
  Layers3,
  Network,
  PackageOpen,
  PanelsTopLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Repeat2,
  Settings,
  Share2,
  SlidersHorizontal,
  User,
  Workflow,
} from 'lucide-react';
import { SHOW_AGENT_PERSONALIZATION_BUTTON } from '../../shared/constants/constant';
import type { SupportedDiagramType, BesserProject, ProjectDiagram } from '../../shared/types/project';
import { diagramHasContent } from '../../shared/types/project';

/** Maps each diagram type to its available generators and a human-readable label. */
export const DIAGRAM_GENERATOR_MAP: Record<SupportedDiagramType, { generators: string[]; label: string }> = {
  ClassDiagram: {
    generators: ['django', 'backend', 'web_app', 'python', 'java', 'pydantic', 'sql', 'sqlalchemy', 'jsonschema'],
    label: '9 generators',
  },
  ObjectDiagram: {
    generators: ['jsonobject'],
    label: '1 generator',
  },
  StateMachineDiagram: {
    generators: [],
    label: 'Used in Class methods',
  },
  AgentDiagram: {
    generators: ['agent'],
    label: '1 generator',
  },
  ComponentDiagram: {
    generators: [],
    label: 'No generators yet',
  },
  DeploymentDiagram: {
    generators: [],
    label: 'No generators yet',
  },
  UserDiagram: {
    generators: ['jsonobject'],
    label: '1 generator',
  },
  GUINoCodeDiagram: {
    generators: ['web_app'],
    label: '1 generator',
  },
  QuantumCircuitDiagram: {
    generators: ['qiskit'],
    label: '1 generator',
  },
  BPMN: {
    generators: [],
    label: 'In development',
  },
  NNDiagram: {
    generators: ['pytorch', 'tensorflow', 'forecaster'],
    label: '3 generators',
  },
  KnowledgeGraphDiagram: {
    // Converts to a class diagram; RDF export is in the Export dialog.
    generators: ['kg_to_class'],
    label: 'Converts to class diagram',
  },
};

// Re-export for backwards compatibility
export { diagramHasContent } from '../../shared/types/project';

/** For a given diagram type, check whether *any* diagram in the array has content. */
export function diagramTypeHasContent(project: BesserProject | null, type: SupportedDiagramType): boolean {
  if (!project) return false;
  const diagrams = project.diagrams[type];
  if (!diagrams || diagrams.length === 0) return false;
  return diagrams.some(diagramHasContent);
}

/** Return the number of diagrams for a given type. */
export function diagramCount(project: BesserProject | null, type: SupportedDiagramType): number {
  if (!project) return 0;
  return project.diagrams[type]?.length ?? 0;
}

export const UML_ITEMS: Array<{ type: UMLDiagramType; label: string; labelKey: string; icon: React.ReactNode }> = [
  {
    type: UMLDiagramType.ClassDiagram,
    label: 'Class',
    labelKey: 'nav.diagram.class',
    icon: <Network className="size-4" />,
  },
  {
    type: UMLDiagramType.ObjectDiagram,
    label: 'Object',
    labelKey: 'nav.diagram.object',
    icon: <Layers3 className="size-4" />,
  },
  {
    type: UMLDiagramType.StateMachineDiagram,
    label: 'State',
    labelKey: 'nav.diagram.state',
    icon: <Repeat2 className="size-4" />,
  },
  {
    type: UMLDiagramType.AgentDiagram,
    label: 'Agent',
    labelKey: 'nav.diagram.agent',
    icon: <Bot className="size-4" />,
  },
  { type: UMLDiagramType.BPMN, label: 'BPMN', labelKey: 'nav.diagram.bpmn', icon: <Workflow className="size-4" /> },
  {
    type: UMLDiagramType.ComponentDiagram,
    label: 'Component',
    labelKey: 'nav.diagram.component',
    icon: <Component className="size-4" />,
  },
  {
    type: UMLDiagramType.DeploymentDiagram,
    label: 'Deployment',
    labelKey: 'nav.diagram.deployment',
    icon: <PackageOpen className="size-4" />,
  },
  { type: UMLDiagramType.UserDiagram, label: 'User', labelKey: 'nav.diagram.user', icon: <User className="size-4" /> },
  {
    type: UMLDiagramType.NNDiagram,
    label: 'Neural Net',
    labelKey: 'nav.diagram.neuralNet',
    icon: <Brain className="size-4" />,
  },
];

export const NON_UML_EDITOR_ITEMS: Array<{
  type: SupportedDiagramType;
  label: string;
  labelKey: string;
  icon: React.ReactNode;
}> = [
  { type: 'GUINoCodeDiagram', label: 'GUI', labelKey: 'nav.diagram.gui', icon: <PanelsTopLeft className="size-4" /> },
  { type: 'KnowledgeGraphDiagram', label: 'KG', labelKey: 'nav.diagram.kg', icon: <Share2 className="size-4" /> },
  {
    type: 'QuantumCircuitDiagram',
    label: 'Quantum',
    labelKey: 'nav.diagram.quantum',
    icon: <Atom className="size-4" />,
  },
];

const personalizationRouteItems = SHOW_AGENT_PERSONALIZATION_BUTTON
  ? [
      {
        path: '/agent-personalization',
        label: 'Agent Personalization',
        labelKey: 'nav.route.agentPersonalization',
        icon: <SlidersHorizontal className="size-4" />,
      },
      {
        path: '/agent-personalization-2',
        label: 'Agent Mappings',
        labelKey: 'nav.route.agentMappings',
        icon: <SlidersHorizontal className="size-4" />,
      },
    ]
  : [];

export const AGENT_ROUTE_ITEMS = [
  {
    path: '/agent-components',
    label: 'Components',
    labelKey: 'nav.route.agentComponents',
    icon: <Blocks className="size-4" />,
  },
  {
    path: '/agent-config',
    label: 'Agent Customization',
    labelKey: 'nav.route.agentCustomization',
    icon: <SlidersHorizontal className="size-4" />,
  },
  ...personalizationRouteItems,
] as const;

export const KG_ROUTE_ITEMS = [
  {
    path: '/kg-settings',
    label: 'KG Settings',
    labelKey: 'nav.route.kgSettings',
    icon: <SlidersHorizontal className="size-4" />,
  },
] as const;

export interface NavRouteItem {
  path: string;
  label: string;
  labelKey: string;
  icon: React.ReactNode;
}

/** The pages listed under a diagram's sidebar button (shown while its editor
 *  or one of these pages is open). A diagram type gets sub-items by having an
 *  entry here. */
export const DIAGRAM_ROUTE_ITEMS: Partial<Record<SupportedDiagramType, readonly NavRouteItem[]>> = {
  AgentDiagram: AGENT_ROUTE_ITEMS,
  KnowledgeGraphDiagram: KG_ROUTE_ITEMS,
};

export const ROUTE_ITEMS = [
  {
    path: '/project-settings',
    label: 'Settings',
    labelKey: 'nav.route.settings',
    icon: <Settings className="size-4" />,
  },
] as const;

export function navButtonClass(isActive: boolean, expanded: boolean, _isDark?: boolean) {
  return [
    `group relative flex h-8 shrink-0 items-center rounded-lg text-left text-sm transition-[background-color,color] duration-150 ease-out md:w-full ${
      expanded ? 'w-auto justify-start gap-2 px-2' : 'w-8 justify-center px-0'
    }`,
    'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/70 [&_svg:not([class*=size-])]:size-4 [&_svg]:shrink-0',
    // Active = neutral row + teal rail and icon; hover = a fainter neutral row.
    isActive
      ? 'bg-sidebar-row-active font-medium text-foreground before:absolute before:inset-y-2 before:-left-2 before:w-0.5 before:rounded-full before:bg-brand [&_svg]:text-brand'
      : 'text-sidebar-foreground hover:bg-sidebar-row-hover hover:text-foreground [&_svg]:text-muted-foreground hover:[&_svg]:text-foreground',
  ].join(' ');
}

export const SidebarToggleIcon: React.FC<{ expanded: boolean; size?: number }> = ({ expanded, size = 18 }) =>
  expanded ? <PanelLeftClose size={size} /> : <PanelLeftOpen size={size} />;
