import { isTraceableType } from './diagramModelDiff';
import type {
  CodeArtifact,
  ModelArtifact,
  RequirementArtifact,
  TraceActor,
  TraceArtifact,
  TraceChangeEvent,
  TraceFile,
  TraceLink,
  TraceLogRecord,
  TraceOperation,
  TraceTool,
} from '../types/traceability';
import { changesOf, isCodeArtifact, isModelArtifact, isRequirementArtifact, toolIdsOf } from '../types/traceability';

/** Read-only views over a trace, for the traceability page. Pure functions of the trace. */

/**
 * A project's model artifacts form one tree per diagram: a diagram (of any type; its `elementType`
 * is the B-UML model class, `DomainModel` for a class diagram) has no parent, its elements are its
 * fragments, and their members (attributes, literals) are theirs.
 */

export interface LocatedChange {
  change: TraceChangeEvent;
  operation: TraceOperation;
  artifact: TraceArtifact;
}

export interface TraceIndex {
  trace: TraceFile;
  artifacts: Map<string, TraceArtifact>;
  operations: Map<string, TraceOperation>;
  children: Map<string, TraceArtifact[]>;
  /** Every change on an artifact, oldest first. */
  changesByArtifact: Map<string, LocatedChange[]>;
  linksBySource: Map<string, TraceLink[]>;
  linksByTarget: Map<string, TraceLink[]>;
  /** The latest change on each artifact or any of its fragments (ISO time), for out-of-date checks. */
  latestChangeBelow: Map<string, string>;
  /** Every log record by id: an evidence may rest on the records of another operation (the edits
   *  an assistant made rest on the messages of its conversation). */
  logs: Map<string, TraceLogRecord>;
  actorsById: Map<string, TraceActor>;
  toolsById: Map<string, TraceTool>;
  /** The links each operation made, in recording order. */
  linksByOperation: Map<string, TraceLink[]>;
  /** The model artifact of each editor element id (the recorder keeps one per element). */
  artifactsByElementId: Map<string, ModelArtifact>;
  /** The first operation that wrote each artifact (a generation run for a generated file). */
  writerOf: Map<string, TraceOperation>;
}

const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};

const indexes = new WeakMap<TraceFile, TraceIndex>();

/**
 * The index of `trace`, built once per trace object and kept with it. The trace store publishes a new trace object
 * with every update, so a trace object stands for one revision; do not use this on a trace being changed in place.
 */
export function traceIndexOf(trace: TraceFile): TraceIndex {
  let index = indexes.get(trace);
  if (!index) {
    index = indexTrace(trace);
    indexes.set(trace, index);
  }
  return index;
}

export function indexTrace(trace: TraceFile): TraceIndex {
  const artifacts = new Map(trace.artifacts.map((a) => [a.id, a]));
  const operations = new Map(trace.operations.map((o) => [o.id, o]));
  const children = new Map<string, TraceArtifact[]>();
  for (const artifact of trace.artifacts) if (artifact.parentId) push(children, artifact.parentId, artifact);
  const changesByArtifact = new Map<string, LocatedChange[]>();
  for (const operation of trace.operations) {
    for (const change of changesOf(operation)) {
      const artifact = artifacts.get(change.artifactId);
      if (artifact) push(changesByArtifact, change.artifactId, { change, operation, artifact });
    }
  }
  for (const list of changesByArtifact.values()) list.sort((a, b) => a.change.timestamp.localeCompare(b.change.timestamp));
  const linksBySource = new Map<string, TraceLink[]>();
  const linksByTarget = new Map<string, TraceLink[]>();
  const linksByOperation = new Map<string, TraceLink[]>();
  for (const link of trace.traceLinks) {
    push(linksBySource, link.sourceId, link);
    push(linksByTarget, link.targetId, link);
    push(linksByOperation, link.operationId, link);
  }
  const logs = new Map(trace.operations.flatMap((o) => o.toolCalls.flatMap((call) => call.logs.map((log) => [log.id, log] as const))));
  const artifactsByElementId = new Map<string, ModelArtifact>();
  for (const artifact of trace.artifacts) {
    if (isModelArtifact(artifact) && !artifactsByElementId.has(artifact.elementId)) artifactsByElementId.set(artifact.elementId, artifact);
  }
  const writerOf = new Map<string, TraceOperation>();
  for (const operation of trace.operations) {
    for (const id of operation.writes) if (!writerOf.has(id)) writerOf.set(id, operation);
  }
  return {
    trace, artifacts, operations, children, changesByArtifact, linksBySource, linksByTarget,
    latestChangeBelow: latestChangeBelow(artifacts, changesByArtifact), logs,
    actorsById: new Map(trace.actors.map((a) => [a.id, a])),
    toolsById: new Map(trace.tools.map((tool) => [tool.id, tool])),
    linksByOperation, artifactsByElementId, writerOf,
  };
}

/**
 * Each artifact's latest change, its own or a fragment's, computed once so that checking whether a
 * link is out of date is a lookup rather than a walk of its source's history (a diagram is the source
 * of every whole-file link, and has every change of the diagram below it).
 */
function latestChangeBelow(
  artifacts: Map<string, TraceArtifact>,
  changesByArtifact: Map<string, LocatedChange[]>,
): Map<string, string> {
  const latest = new Map<string, string>();
  for (const [artifactId, changes] of changesByArtifact) {
    const time = changes[changes.length - 1].change.timestamp; // the list is oldest first
    // Up the parent chain; an ancestor already as recent passed it further up itself. The step cap
    // guards against a parent cycle in a hand-edited trace.
    let artifact = artifacts.get(artifactId);
    for (let steps = 0; artifact && steps <= artifacts.size; steps += 1) {
      const known = latest.get(artifact.id);
      if (known !== undefined && known >= time) break;
      latest.set(artifact.id, time);
      artifact = artifact.parentId ? artifacts.get(artifact.parentId) : undefined;
    }
  }
  return latest;
}

/**
 * The trace artifact an id names: a trace artifact id as it is, or the editor element id of a model element
 * (a diagram id, a class id) mapped to its artifact. Null when the trace has neither, so a stale link degrades
 * to the page's default.
 */
export function resolveArtifactId(index: TraceIndex, id: string | null | undefined): string | null {
  if (!id) return null;
  if (index.artifacts.has(id)) return id;
  return index.artifactsByElementId.get(id)?.id ?? null;
}

/** The artifact and all its fragments, recursively. */
export function withDescendants(index: TraceIndex, artifactId: string): TraceArtifact[] {
  const result: TraceArtifact[] = [];
  const pending = [artifactId];
  while (pending.length) {
    const artifact = index.artifacts.get(pending.pop()!);
    if (!artifact) continue;
    result.push(artifact);
    for (const child of index.children.get(artifact.id) ?? []) pending.push(child.id);
  }
  return result;
}

/** Every change on the artifact and its fragments, oldest first. */
export function historyOf(index: TraceIndex, artifactId: string): LocatedChange[] {
  return withDescendants(index, artifactId)
    .flatMap((a) => index.changesByArtifact.get(a.id) ?? [])
    .sort((a, b) => a.change.timestamp.localeCompare(b.change.timestamp));
}

/**
 * The most parents a walk up an artifact's parents takes. Loaded traces have no parent cycle (`sanitizeTraceFile`);
 * the cap keeps a walk finite on a trace that never went through it, and is far above any real nesting (a diagram,
 * an element, a member, a line range of a file).
 */
export const MAX_PARENT_DEPTH = 64;

/** Whether the artifact was deleted, itself or with what holds it (an element of a deleted diagram). */
export function isDeleted(index: TraceIndex, artifactId: string): boolean {
  let steps = 0;
  for (let id: string | undefined = artifactId; id && steps <= MAX_PARENT_DEPTH; id = index.artifacts.get(id)?.parentId, steps += 1) {
    const lifecycle = (index.changesByArtifact.get(id) ?? []).filter((c) => c.change.kind !== 'UPDATED');
    if (lifecycle.length > 0 && lifecycle[lifecycle.length - 1].change.kind === 'DELETED') return true;
  }
  return false;
}

/** Why a link may no longer hold: the values of `TraceLink./outOfDate`, derived and never stored
 *  (`OutOfDateReason` in the metamodel).
 *  - `SOURCE_CHANGED`: the source changed after the link was made, so the target may no longer match it.
 *  - `TARGET_CHANGED`: the target was edited after the link was made, so it may no longer be what was derived.
 *  - `UPSTREAM_CHANGED`: neither end changed, but something the source was derived from did. */
export type OutOfDateReason = 'SOURCE_CHANGED' | 'TARGET_CHANGED' | 'UPSTREAM_CHANGED';

/** The changes to an artifact (or its fragments) made after the link by another operation than the
 *  link's: that operation's own changes (an assistant's later edits in the same turn) are part of making it. */
export function changedSince(index: TraceIndex, artifactId: string, link: TraceLink): LocatedChange[] {
  return historyOf(index, artifactId).filter((c) => c.change.timestamp > link.timestamp && c.operation.id !== link.operationId);
}

/** Whether `changedSince` has anything, without walking the history when it can be avoided (a diagram
 *  is the source of every whole-file link, and has every change of the diagram below it). */
function hasChangedSince(index: TraceIndex, artifactId: string, link: TraceLink): boolean {
  if ((index.latestChangeBelow.get(artifactId) ?? '') <= link.timestamp) return false;
  const operation = index.operations.get(link.operationId);
  // An operation that changes nothing (a generation run) leaves no changes of its own to set aside.
  if (!operation || changesOf(operation).length === 0) return true;
  return changedSince(index, artifactId, link).length > 0;
}

/** Per index: whether something each artifact was derived from changed (computed once per artifact). */
const upstreamCache = new WeakMap<TraceIndex, Map<string, boolean>>();

/** True when a link into the artifact (or a fragment of it) has a changed source, or is itself upstream
 *  changed. Only a changed source travels: an edited target is the source of the next link, which sees it. */
function upstreamChanged(index: TraceIndex, artifactId: string): boolean {
  let cache = upstreamCache.get(index);
  if (!cache) upstreamCache.set(index, (cache = new Map()));
  const known = cache.get(artifactId);
  if (known !== undefined) return known;
  cache.set(artifactId, false); // a cycle back to this artifact adds nothing
  const changed = withDescendants(index, artifactId).some((part) =>
    (index.linksByTarget.get(part.id) ?? []).some(
      (link) => hasChangedSince(index, link.sourceId, link) || upstreamChanged(index, link.sourceId),
    ),
  );
  cache.set(artifactId, changed);
  return changed;
}

/**
 * Whether the edits to the target of a recovery link (source -> the model recovered from it) have since been
 * generated into code. Editing a recovered model is expected; the link stays out of date only until a generation
 * has read the model after its last edit.
 */
function carriedIntoCode(index: TraceIndex, link: TraceLink): boolean {
  if (index.operations.get(link.operationId)?.type !== 'ModelExtraction') return false;
  const lastEdit = index.latestChangeBelow.get(link.targetId) ?? '';
  let top = index.artifacts.get(link.targetId);
  for (let steps = 0; top?.parentId && steps <= MAX_PARENT_DEPTH; steps += 1) top = index.artifacts.get(top.parentId);
  if (!top) return false;
  return withDescendants(index, top.id).some((part) =>
    (index.linksBySource.get(part.id) ?? []).some(
      (generated) => index.operations.get(generated.operationId)?.type === 'CodeGeneration' && generated.timestamp > lastEdit,
    ),
  );
}

/** `TraceLink./outOfDate`: why the link may no longer hold, empty while it holds
 *  (`TraceModel.out_of_date` in the metamodel). */
export function outOfDate(index: TraceIndex, link: TraceLink): OutOfDateReason[] {
  const reasons: OutOfDateReason[] = [];
  if (hasChangedSince(index, link.sourceId, link)) reasons.push('SOURCE_CHANGED');
  if (hasChangedSince(index, link.targetId, link) && !carriedIntoCode(index, link)) reasons.push('TARGET_CHANGED');
  if (upstreamChanged(index, link.sourceId)) reasons.push('UPSTREAM_CHANGED');
  return reasons;
}

/** A diagram: a model artifact that is not a fragment of another one. */
export const isDiagram = (artifact: TraceArtifact | undefined): boolean => isModelArtifact(artifact) && !artifact.parentId;

/** The display path of a model artifact: `Book.title` for an attribute of Book. */
export function qualifiedName(index: TraceIndex, artifact: TraceArtifact): string {
  const parent = artifact.parentId ? index.artifacts.get(artifact.parentId) : undefined;
  return isModelArtifact(parent) && !isDiagram(parent) ? `${parent.name}.${artifact.name}` : artifact.name;
}

const byName = (a: ModelArtifact, b: ModelArtifact) => a.name.localeCompare(b.name);

/** The project's diagrams, by name. */
export function diagramsOf(index: TraceIndex): ModelArtifact[] {
  return index.trace.artifacts.filter((a): a is ModelArtifact => isModelArtifact(a) && isDiagram(a)).sort(byName);
}

/** The model fragments of a model artifact (a diagram's elements, a class's members), by name. */
export function modelChildren(index: TraceIndex, artifactId: string): ModelArtifact[] {
  return (index.children.get(artifactId) ?? []).filter(isModelArtifact).sort(byName);
}

/** The top-level element an artifact belongs to: itself, or the element directly under its diagram. */
export function topLevelOf(index: TraceIndex, artifact: TraceArtifact): TraceArtifact {
  let current = artifact;
  for (let steps = 0; current.parentId && steps < MAX_PARENT_DEPTH; steps += 1) {
    const parent = index.artifacts.get(current.parentId);
    if (!isModelArtifact(parent) || isDiagram(parent)) break;
    current = parent;
  }
  return current;
}

/** The diagram a model artifact belongs to (itself for a diagram); undefined for code. */
export function diagramOf(index: TraceIndex, artifact: TraceArtifact): ModelArtifact | undefined {
  let current: TraceArtifact | undefined = artifact;
  for (let steps = 0; current?.parentId && steps < MAX_PARENT_DEPTH; steps += 1) current = index.artifacts.get(current.parentId);
  return isModelArtifact(current) && !current.parentId ? current : undefined;
}

/** The diagrams an operation worked on: those it changed and those it read (a generator can read several). */
export function diagramsOfOperation(index: TraceIndex, operation: TraceOperation): ModelArtifact[] {
  const diagrams = new Map<string, ModelArtifact>();
  for (const id of [...changesOf(operation).map((c) => c.artifactId), ...operation.reads]) {
    const artifact = index.artifacts.get(id);
    const diagram = artifact ? diagramOf(index, artifact) : undefined;
    if (diagram) diagrams.set(diagram.id, diagram);
  }
  return [...diagrams.values()].sort(byName);
}

export interface GeneratedFragment {
  link: TraceLink;
  fragment: CodeArtifact;
  /** The generated file the fragment belongs to (its content may have been dropped). */
  file: CodeArtifact | undefined;
  operation: TraceOperation | undefined;
  outOfDate: OutOfDateReason[];
}

/** The code generated from an element, newest generation first. */
export function generatedFrom(index: TraceIndex, artifactId: string): GeneratedFragment[] {
  return (index.linksBySource.get(artifactId) ?? [])
    .map((link) => {
      const fragment = index.artifacts.get(link.targetId);
      if (!isCodeArtifact(fragment)) return null;
      const file = fragment.parentId ? index.artifacts.get(fragment.parentId) : undefined;
      return {
        link,
        fragment,
        file: isCodeArtifact(file) ? file : undefined,
        operation: index.operations.get(link.operationId),
        outOfDate: outOfDate(index, link),
      };
    })
    .filter((entry): entry is GeneratedFragment => entry !== null)
    .sort((a, b) => b.link.timestamp.localeCompare(a.link.timestamp) || (a.fragment.startLine ?? 0) - (b.fragment.startLine ?? 0));
}

/** The lines of a fragment, or of a whole file for a link to the file itself, when the file's content was kept. */
export function fragmentLines(entry: Pick<GeneratedFragment, 'fragment' | 'file'>): string[] | null {
  const { fragment, file } = entry;
  const content = file?.content ?? fragment.content;
  if (content === undefined) return null;
  const lines = content.split('\n').map((line) => line.replace(/\r$/, ''));
  if (fragment.startLine === undefined || fragment.endLine === undefined) return lines;
  return lines.slice(fragment.startLine - 1, fragment.endLine);
}

export type CoverageCell = 'generated' | 'outOfDate' | 'none';

export interface CoverageRow {
  element: ModelArtifact;
  deleted: boolean;
  cells: CoverageCell[];
}

export interface CoverageMatrix {
  generations: TraceOperation[];
  /** One group per diagram: the diagram's own row (the whole files read from it), then its elements. */
  groups: Array<{ diagram: CoverageRow; elements: CoverageRow[] }>;
}

/**
 * Diagrams and their elements × the newest run of each generator (newest first, at most `maxGenerations`):
 * an older run of the same generator is superseded and says nothing about the code as it is now.
 * Members (attributes, literals) get no row: their code is part of their element's, and
 * changing a member makes its element's code out of date.
 */
/**
 * The rows of a diagram in the coverage: its top-level elements code can be generated from. An element the backend
 * builds no element for (`isTraceableType`: a qubit, an LLM wrapper, a fork node) is no row, as it could never be
 * generated; the traceable elements it holds are rows in its place (a circuit's gates, held by their qubit).
 */
function traceableRowsUnder(index: TraceIndex, artifactId: string, depth = 0): ModelArtifact[] {
  return modelChildren(index, artifactId).flatMap((child) => {
    if (isTraceableType(child.elementType)) return [child];
    return depth < MAX_PARENT_DEPTH ? traceableRowsUnder(index, child.id, depth + 1) : [];
  });
}

/** Which generator ran `operation`: runs with the same key are runs of the same generator. */
export const generatorKey = (operation: TraceOperation): string => toolIdsOf(operation).join(',');

export function coverageMatrix(index: TraceIndex, maxGenerations: number): CoverageMatrix {
  // Runs compacted by retention have no links left: they say nothing about coverage.
  const generations = index.trace.operations
    .filter((o) => o.type === 'CodeGeneration' && index.linksByOperation.has(o.id))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .filter((run, position, runs) => runs.findIndex((other) => generatorKey(other) === generatorKey(run)) === position)
    .slice(0, maxGenerations);
  const row = (element: ModelArtifact): CoverageRow => {
    const links = index.linksBySource.get(element.id) ?? [];
    const cells = generations.map((generation): CoverageCell => {
      const own = links.filter((l) => l.operationId === generation.id);
      if (own.length === 0) return 'none';
      return own.some((l) => outOfDate(index, l).length > 0) ? 'outOfDate' : 'generated';
    });
    return { element, deleted: isDeleted(index, element.id), cells };
  };
  const groups = diagramsOf(index).map((diagram) => ({
    diagram: row(diagram),
    elements: traceableRowsUnder(index, diagram.id).map(row),
  }));
  return { generations, groups };
}

/** The id of the prompt artifact of an assistant turn (the conversation's tool call `callId`). */
export const turnPromptId = (callId: string): string => `${callId}:prompt`;
/** The id of the requirement extraction the assistant made in a turn. */
export const turnExtractionId = (callId: string): string => `${callId}:extraction`;

/**
 * The requirements of the newest extraction whose model still stands, in order; none when there is no such
 * extraction. Its model is the elements linked from its requirements, from the prompt it read (the request
 * the model was built from) or from the prompt of its turn; it stands while one of them is not deleted.
 * Whether a requirement is realized does not matter: a list of screens and technologies describes the
 * application as much as one of entities. A newer application request supersedes an earlier one's
 * requirements, and a model rebuilt since without an extraction (from a short request, from a file, by hand)
 * deleted those elements: a generation run must not be judged against requirements of another application.
 */
export function latestRequirements(trace: TraceFile, index: TraceIndex = indexTrace(trace)): RequirementArtifact[] {
  const turnPrompts = new Map<string, string>();
  for (const operation of trace.operations) {
    if (operation.type !== 'Conversation') continue;
    for (const call of operation.toolCalls) turnPrompts.set(turnExtractionId(call.id), turnPromptId(call.id));
  }
  const buildsLiveElement = (sourceId: string) =>
    (index.linksBySource.get(sourceId) ?? []).some(
      (link) => isModelArtifact(index.artifacts.get(link.targetId)) && !isDeleted(index, link.targetId),
    );
  for (let i = trace.operations.length - 1; i >= 0; i -= 1) {
    const operation = trace.operations[i];
    if (operation.type !== 'RequirementExtraction') continue;
    const sources = [...operation.writes, ...operation.reads, turnPrompts.get(operation.id) ?? ''];
    if (!sources.some(buildsLiveElement)) continue;
    return operation.writes.map((id) => index.artifacts.get(id)).filter(isRequirementArtifact);
  }
  return [];
}
