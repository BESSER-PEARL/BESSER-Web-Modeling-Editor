import { importProjectFromJson } from '../../shared/services/project-import/projectImport';
import { trackProjectCreated } from '../../shared/services/analytics/interfaceChoice';
import { track, trackFailure } from '../../shared/services/analytics/events';
import { createDefaultProject, toSupportedDiagramType, type BesserProject, type SupportedDiagramType } from '../../shared/types/project';
import type { UMLDiagramType } from '@besser/wme';
import { renameAppInScreens } from '../editors';
import { centerModelOnOrigin } from './centerModelOnOrigin';
import { TemplateFactory } from './create-diagram-from-template-modal/template-factory';
import {
  FULL_PROJECT_DIAGRAM_TYPE,
  type SoftwarePatternTemplate,
  type SoftwarePatternType,
} from './create-diagram-from-template-modal/software-pattern/software-pattern-types';

/** A project file holding the template: a full-project one is such a file already, any other becomes its one diagram. */
function projectFileOf(template: SoftwarePatternTemplate): { project: BesserProject } {
  if (template.diagramType === FULL_PROJECT_DIAGRAM_TYPE) return template.diagram as { project: BesserProject };
  const type = template.isUMLDiagram
    ? toSupportedDiagramType(template.diagramType as UMLDiagramType)
    : (template.diagramType as SupportedDiagramType);
  const name = template.type.trim();
  const project = createDefaultProject(name, '', '', undefined, undefined, type);
  Object.assign(project.diagrams[type][0], { title: name, model: centerModelOnOrigin(template.diagram) });
  return { project };
}

/**
 * Open a template as a new project, next to the ones already saved (a name already taken gets a number).
 * This module holds every template, so load it only when one is opened.
 */
export async function openTemplateAsProject(
  type: SoftwarePatternType,
  loadProject: (projectId: string) => Promise<unknown>,
): Promise<void> {
  try {
    const template = TemplateFactory.createSoftwarePattern(type);
    const content = projectFileOf(template);
    const file = new File([JSON.stringify(content)], `${type}.json`, { type: 'application/json' });
    const project = await importProjectFromJson(file);
    // A name already taken got a number, which the app's header shows like its browser tab.
    renameAppInScreens({ ...project, name: content.project.name }, project);
    await loadProject(project.id);
    track('template_used', {
      mode: 'project',
      had_model: false,
      ...(template.diagramType === FULL_PROJECT_DIAGRAM_TYPE ? {} : { diagram_type: template.diagramType }),
    });
    trackProjectCreated(project.settings?.preferredInterface ?? 'model', 'template');
  } catch (error) {
    trackFailure('project_creation_failed', error, { via: 'template', reason: 'exception' });
    trackFailure('template_failed', error, {});
    throw error;
  }
}
