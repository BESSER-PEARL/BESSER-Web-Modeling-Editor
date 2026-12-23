import { isDefaultDiagramTitle } from '../../../../shared/utils/diagramTitles';
import { isDefaultProjectName } from '../../../../shared/utils/projectName';

/**
 * The app name a generated page shows: the project's, else the class diagram's, never an editor default.
 * Same rule as the backend's `besser/utilities/app_name.py`, which names the generated app.
 */
export function resolveAppName(projectName: string, classDiagramTitle: string): string {
  const readable = (name: string) => name.replace(/_/g, ' ').trim().replace(/\s+/g, ' ');
  const project = readable(projectName);
  if (project && !isDefaultProjectName(project)) return project;
  const diagram = readable(classDiagramTitle);
  if (diagram && !isDefaultDiagramTitle('ClassDiagram', diagram)) return diagram;
  return 'Generated app';
}
