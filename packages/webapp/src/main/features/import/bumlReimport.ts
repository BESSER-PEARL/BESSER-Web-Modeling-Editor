import { toast } from 'react-toastify';
import i18n from '../../shared/i18n';
import type { UMLModel } from '@besser/wme';
import type { components } from '../../shared/api/generated/besser-openapi';
import { globalConfirm } from '../../shared/services/confirm/globalConfirm';
import { reportImportRepairs } from '../../shared/services/project-import/reportImportRepairs';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { MODEL_GENERATORS, recordDiagramUpdate } from '../../shared/traceability/traceStore';
import { type BesserProject, type ProjectDiagram, type SupportedDiagramType, isUMLModel } from '../../shared/types/project';
import { bumlFileBaseName } from '../../shared/utils/bumlFileName';

/** Diagram types whose layout the backend keeps on a B-UML import (`LAYOUT_ADOPTION_DIAGRAM_TYPES` in BESSER). */
const LAYOUT_KEEPING_TYPES: ReadonlySet<SupportedDiagramType> = new Set(['ClassDiagram', 'AgentDiagram', 'StateMachineDiagram']);

/** What a browser adds to the name of a file downloaded twice: `shop (1).py`, `shop(1).py`. */
const DOWNLOAD_COPY_SUFFIX = /_?\(\d+\)$/;

/** Names per line of the report; the rest is counted. */
const MAX_NAMES_SHOWN = 8;
const REPORT_AUTO_CLOSE_MS = 15_000;

type ImportWarnings = components['schemas']['DiagramExportResponse']['warnings'];

/**
 * The diagram an imported B-UML file updates: the only non-empty one of the file's type whose export has the file's
 * name (`importedTitle`, the backend's title for the file). None or several: undefined, the file is a new diagram.
 */
export function findDiagramToUpdate(
  project: BesserProject,
  diagramType: SupportedDiagramType,
  importedTitle: string,
): ProjectDiagram | undefined {
  if (!LAYOUT_KEEPING_TYPES.has(diagramType)) return undefined;
  // File systems may store an accented name decomposed; the title has it composed.
  const fileName = (title: string) => bumlFileBaseName(title).normalize('NFC');
  const named = (name: string) =>
    (project.diagrams[diagramType] ?? []).filter(
      ({ title, model }) => fileName(title) === name && isUMLModel(model) && model.nodes.length > 0,
    );

  const name = fileName(importedTitle);
  const exact = named(name);
  const matches = exact.length > 0 ? exact : named(name.replace(DOWNLOAD_COPY_SUFFIX, ''));
  return matches.length === 1 ? matches[0] : undefined;
}

/**
 * Ask whether the file updates `diagram` (true) or is added next to it as a new diagram (false, also on Escape).
 * The dialog names the type: diagrams of two types can share a title, and the backend decides which type a file is.
 */
export const confirmDiagramUpdate = (
  diagram: ProjectDiagram,
  diagramType: SupportedDiagramType,
  fileName: string,
): Promise<boolean> =>
  globalConfirm({
    title: i18n.t('import.update.confirmTitle', { title: diagram.title, type: i18n.t(`diagramTypes.${diagramType}`) }),
    description: i18n.t('import.update.confirmDescription', { title: diagram.title, file: fileName }),
    confirmLabel: i18n.t('import.update.confirm'),
    cancelLabel: i18n.t('import.update.addNew'),
  });

/** A diagram of a stored project and its place, or undefined when it is not there (any more). */
export function findStoredDiagram(projectId: string, diagramType: SupportedDiagramType, diagramId: string) {
  const project = ProjectStorageRepository.loadProject(projectId);
  const index = project?.diagrams[diagramType].findIndex(({ id }) => id === diagramId) ?? -1;
  return project && index >= 0 ? { project, index, diagram: project.diagrams[diagramType][index] } : undefined;
}

/**
 * Store `model`, read from a B-UML file, as the content of an existing diagram and make it the active one of its type.
 * The diagram keeps its id, title, references and settings. Undefined (nothing stored) when it is no longer there.
 */
export function replaceDiagramContent(
  projectId: string,
  diagramType: SupportedDiagramType,
  diagramId: string,
  model: UMLModel,
): ProjectDiagram | undefined {
  const stored = findStoredDiagram(projectId, diagramType, diagramId);
  if (!stored) return undefined;
  const { project, index, diagram } = stored;
  // The file names the agent's default LLM in `model.config`, but the diagram's own config wins over it when read.
  const fileConfig = (model as { config?: Record<string, unknown> }).config;
  const updated: ProjectDiagram = {
    ...diagram,
    ...(diagramType === 'AgentDiagram' && fileConfig ? { config: { ...diagram.config, ...fileConfig } } : {}),
    model,
    lastUpdate: new Date().toISOString(),
  };
  const updatedProject: BesserProject = {
    ...project,
    diagrams: {
      ...project.diagrams,
      [diagramType]: project.diagrams[diagramType].map((other, i) => (i === index ? updated : other)),
    },
    currentDiagramIndices: { ...project.currentDiagramIndices, [diagramType]: index },
  };
  ProjectStorageRepository.saveProject(updatedProject);
  recordDiagramUpdate(updatedProject, diagramType, updated, diagram.model, model, { generator: MODEL_GENERATORS.fileImport });
  return updated;
}

/**
 * One toast with what updating the diagram `title` kept, renamed, added and removed, from the backend's layout
 * warnings. When the backend could not keep the layout, its reason is shown instead.
 */
export function reportLayoutAdoption(warnings: ImportWarnings | undefined, title: string): void {
  const withCode = (code: string) => (warnings ?? []).filter((warning) => warning.code === code);
  const [adopted] = withCode('layout-adopted');
  if (!adopted) {
    reportImportRepairs(withCode('layout-not-adopted'));
    return;
  }

  const nameOf = (value: unknown) => (typeof value === 'string' && value) || i18n.t('import.warnings.unnamedElement');
  const line = (key: string, names: string[]) => {
    if (names.length === 0) return [];
    const more = names.length - MAX_NAMES_SHOWN;
    const shown = names.slice(0, MAX_NAMES_SHOWN).join(', ') + (more > 0 ? ` ${i18n.t('import.bpmn.moreWarnings', { count: more })}` : '');
    return [`• ${i18n.t(key, { total: names.length, names: shown })}`];
  };
  const missing = withCode('element-not-in-import').map((warning) => nameOf(warning.name));
  const newConnections = Number(adopted.edgesAdded) || 0;

  const report = [
    i18n.t('import.update.kept', { title, total: Number(adopted.matched) || 0 }),
    ...line('import.update.renamed', withCode('element-renamed').map((w) => `${nameOf(w.from)} → ${nameOf(w.name)}`)),
    ...line('import.update.added', withCode('element-added').map((warning) => nameOf(warning.name))),
    ...(newConnections > 0 ? [`• ${i18n.t('import.update.newConnections', { total: newConnections })}`] : []),
    ...line('import.update.notInFile', missing),
  ].join('\n');
  const show = missing.length > 0 ? toast.warn : toast.info;
  show(report, { style: { whiteSpace: 'pre-line' }, autoClose: REPORT_AUTO_CLOSE_MS });
}
