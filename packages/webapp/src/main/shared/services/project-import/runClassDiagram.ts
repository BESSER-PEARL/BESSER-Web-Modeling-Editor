/**
 * The model a Spec-Driven edit run's model sync changed, merged into the editor's project.
 * Its export is the generation request's project, which leaves out fields the editor keeps
 * (lineage, diagram descriptions, agent config forms), so only its class diagram is taken:
 * by the run card's offer and by a push that takes the run's model alike.
 */
import i18n from '../../i18n';
import type { BesserProject, ProjectDiagram } from '../../types/project';

/** The class diagram the run changed is not in the project any more. */
export class RunDiagramGoneError extends Error {}

type ModelElements = Record<string, Record<string, unknown>>;
type ClassModel = Record<string, unknown> & { elements?: ModelElements; relationships?: ModelElements };

/** `run`'s elements, each keeping what the server's round trip leaves out of it (its colours). */
const withLocalExtras = (local: ModelElements | undefined, run: ModelElements | undefined): ModelElements =>
  Object.fromEntries(Object.entries(run ?? {}).map(([id, element]) => [id, { ...local?.[id], ...element }]));

/**
 * `project` with the class diagram the run's model sync changed replaced by the run's,
 * matched by diagram id, and with the run's `attribution` when it has one (a push records
 * who added what). Every other diagram and project field stays the editor's.
 */
export function withRunClassDiagram(project: BesserProject, runExport: Record<string, unknown>): BesserProject {
  const run = (runExport.project ?? runExport) as Partial<BesserProject>;
  const runDiagrams = run.diagrams?.ClassDiagram ?? [];
  const index = Math.min(Math.max(run.currentDiagramIndices?.ClassDiagram ?? 0, 0), runDiagrams.length - 1);
  const runDiagram = runDiagrams[index];
  const local = project.diagrams?.ClassDiagram ?? [];
  if (!runDiagram?.id || !local.some((diagram) => diagram.id === runDiagram.id)) {
    throw new RunDiagramGoneError(i18n.t('assistant.runCard.modelOffer.diagramGone', {
      defaultValue: 'The class diagram this run changed is no longer in the project.',
    }));
  }
  const merge = (diagram: ProjectDiagram): ProjectDiagram => {
    const mine = (diagram.model ?? {}) as ClassModel;
    const theirs = runDiagram.model as ClassModel;
    const model = {
      ...mine,
      ...theirs,
      elements: withLocalExtras(mine.elements, theirs.elements),
      relationships: withLocalExtras(mine.relationships, theirs.relationships),
    };
    return { ...diagram, model } as ProjectDiagram;
  };
  return {
    ...project,
    ...(run.attribution ? { attribution: run.attribution } : {}),
    diagrams: {
      ...project.diagrams,
      ClassDiagram: local.map((diagram) => (diagram.id === runDiagram.id ? merge(diagram) : diagram)),
    },
  };
}
