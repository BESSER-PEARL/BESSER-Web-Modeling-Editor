import React from 'react';
import type { TFunction } from 'i18next';
import { Shapes } from 'lucide-react';
import { getTypeLabel } from '@besser/wme';
import { toEditorLocale } from '../../i18n/languages';
import {
  SIDEBAR_DIAGRAM_ORDER,
  hasCustomEditor,
  isPerspectiveVisible,
  isUMLModel,
  type BesserProject,
  type PerspectiveSettings,
  type SupportedDiagramType,
} from '../../types/project';
import type { CommandAction } from './CommandPalette';

/** Where an element is: `index` is the position of its diagram among those of the type. */
export interface ElementLocation {
  elementId: string;
  diagramId: string;
  diagramType: SupportedDiagramType;
  index: number;
}

interface ElementData {
  name?: unknown;
  stereotype?: unknown;
  attributes?: unknown;
  methods?: unknown;
}

/** The member rows of a class-like node. A neural-network layer has an object of settings here instead. */
const rowsOf = (value: unknown): { id: string; name?: unknown }[] => (Array.isArray(value) ? value : []);

const textOf = (name: unknown): string => (typeof name === 'string' ? name.trim() : '');

/**
 * One entry per named node, attribute and method of the project's diagrams.
 * GUI, quantum and knowledge-graph diagrams have editors of their own, which
 * cannot be asked to focus an element.
 */
export function buildElementActions(
  project: BesserProject | null | undefined,
  options: {
    perspectives?: PerspectiveSettings;
    language: string;
    t: TFunction;
    onOpenElement: (location: ElementLocation) => void;
  },
): CommandAction[] {
  if (!project) return [];
  const { perspectives, t, onOpenElement } = options;
  const locale = toEditorLocale(options.language);
  const actions: CommandAction[] = [];

  for (const diagramType of SIDEBAR_DIAGRAM_ORDER) {
    if (hasCustomEditor(diagramType) || !isPerspectiveVisible(perspectives, diagramType)) continue;
    (project.diagrams[diagramType] ?? []).forEach((diagram, index) => {
      if (!isUMLModel(diagram.model)) return;
      const add = (elementId: string, name: string, ...where: string[]) => {
        if (!name) return;
        actions.push({
          id: `element-${diagram.id}-${elementId}`,
          label: name,
          detail: [...where, diagram.title].filter(Boolean).join(' · '),
          icon: <Shapes className="size-4" />,
          category: 'Elements',
          onSelect: () => onOpenElement({ elementId, diagramId: diagram.id, diagramType, index }),
        });
      };
      for (const node of diagram.model.nodes) {
        const data = (node.data ?? {}) as ElementData;
        const owner = textOf(data.name);
        const isEnumeration = node.type === 'class' && data.stereotype === 'Enumeration';
        const kind = (type: string) => getTypeLabel(type, diagramType, locale);
        add(node.id, owner, kind(isEnumeration ? 'Enumeration' : node.type));
        const rowKind = isEnumeration
          ? t('shared.commandPalette.enumerationLiteral', { defaultValue: 'Literal' })
          : kind('ClassAttribute');
        for (const row of rowsOf(data.attributes)) add(row.id, textOf(row.name), rowKind, owner);
        for (const row of rowsOf(data.methods)) add(row.id, textOf(row.name), kind('ClassMethod'), owner);
      }
    });
  }
  return actions;
}
