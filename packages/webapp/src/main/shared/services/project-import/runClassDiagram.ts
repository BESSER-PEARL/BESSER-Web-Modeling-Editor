/**
 * The model a Spec-Driven edit run's model sync changed, merged into the editor's project.
 * Its export is the generation request's project, which leaves out fields the editor keeps
 * (lineage, diagram descriptions, agent config forms), so only its class diagram is taken:
 * by the run card's offer and by a push that takes the run's model alike.
 */
import { isV3Format, liftV3ToV4 } from '@besser/wme';
import i18n from '../../i18n';
import { type BesserProject, type ProjectDiagram } from '../../types/project';

/** The class diagram the run changed is not in the project any more. */
export class RunDiagramGoneError extends Error {}

/** The run's exported model is malformed. A kind of "gone": callers that cannot take the run's diagram handle both alike. */
export class RunDiagramInvalidError extends RunDiagramGoneError {}

type V4Item = Record<string, unknown> & { id?: string; data?: Record<string, unknown> };
type ClassModel = Record<string, unknown> & { nodes?: V4Item[]; edges?: V4Item[]; assessments?: Record<string, unknown> };

/** A diagram model as v4 (a v3 export, or a project not migrated yet, is migrated first). */
const asV4 = (model: unknown): ClassModel => {
  if (!model || typeof model !== 'object') return {};
  if (!isV3Format(model, { projectModel: true })) return model as ClassModel;
  try {
    return liftV3ToV4(model, { expectedType: 'ClassDiagram' }) as unknown as ClassModel;
  } catch {
    throw new RunDiagramInvalidError(i18n.t('assistant.runCard.modelOffer.invalidModel', {
      defaultValue: "The run's model could not be read.",
    }));
  }
};

/**
 * `run`'s nodes or edges, each keeping what the server's round trip leaves out of it
 * (its colours): the editor's own fields underneath, the run's on top.
 */
const withLocalExtras = (local: V4Item[] | undefined, run: V4Item[] | undefined): V4Item[] => {
  const mine = new Map((local ?? []).map((item) => [item.id, item]));
  return (run ?? []).map((item) => {
    const before = mine.get(item.id);
    if (!before) return item;
    return { ...before, ...item, data: { ...before.data, ...item.data } };
  });
};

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
    const mine = asV4(diagram.model);
    const theirs = asV4(runDiagram.model);
    // Never carry v3 tables over into a v4 model.
    const { elements: _e, relationships: _r, interactive: _i, ...rest } = { ...mine, ...theirs } as Record<string, unknown>;
    const model = {
      ...rest,
      nodes: withLocalExtras(mine.nodes, theirs.nodes),
      edges: withLocalExtras(mine.edges, theirs.edges),
      // The server's round trip empties them.
      assessments: { ...mine.assessments, ...theirs.assessments },
    };
    return { ...diagram, model } as unknown as ProjectDiagram;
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
