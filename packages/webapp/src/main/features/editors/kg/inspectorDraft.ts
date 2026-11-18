/* Draft state of the Knowledge Graph inspector: what Apply commits, and how it is compared. */
import type { KnowledgeGraphData, KGNodeData, KGEdgeData } from './types';
import type { KgSelection } from './types';
import { uuid } from '../../../shared/utils/uuid';

export type NodeDraft = {
  kind: 'node';
  originalId: string;
  fields: KGNodeData;
  addedEdges: KGEdgeData[];
  deletedEdgeIds: Set<string>;
};

export type EdgeDraft = {
  kind: 'edge';
  originalId: string;
  fields: KGEdgeData;
};

export type Draft = NodeDraft | EdgeDraft | null;

export const DATALIST_ID = 'kg-inspector-predicates';

export const makeRandomId = uuid;

export function newEdgeId(): string {
  return `edge:${makeRandomId()}`;
}

export function derivePredicateSuggestions(model: KnowledgeGraphData): string[] {
  const out = new Set<string>();
  for (const e of model.edges) {
    const v = e.label ?? e.iri;
    if (v && v.length > 0) out.add(v);
  }
  return Array.from(out).sort();
}

export function makeNodeDraft(node: KGNodeData): NodeDraft {
  return {
    kind: 'node',
    originalId: node.id,
    fields: { ...node },
    addedEdges: [],
    deletedEdgeIds: new Set<string>(),
  };
}

export function makeEdgeDraft(edge: KGEdgeData): EdgeDraft {
  return {
    kind: 'edge',
    originalId: edge.id,
    fields: { ...edge },
  };
}

function nodeFieldsEqual(a: KGNodeData, b: KGNodeData): boolean {
  return (
    a.id === b.id &&
    a.nodeType === b.nodeType &&
    a.label === b.label &&
    (a.iri ?? '') === (b.iri ?? '') &&
    (a.value ?? '') === (b.value ?? '') &&
    (a.datatype ?? '') === (b.datatype ?? '') &&
    // For constraint nodes, the spec list lives in metadata and must
    // participate in dirty detection so Apply triggers correctly.
    JSON.stringify(a.metadata ?? null) === JSON.stringify(b.metadata ?? null)
  );
}

function edgeFieldsEqual(a: KGEdgeData, b: KGEdgeData): boolean {
  return (
    a.id === b.id &&
    a.source === b.source &&
    a.target === b.target &&
    (a.label ?? '') === (b.label ?? '') &&
    (a.iri ?? '') === (b.iri ?? '')
  );
}

/** Whether the draft holds edits that Apply would commit.
 *
 *  A draft whose element has disappeared from the model — deleted from the
 *  canvas, or through the delete prompt — is *stale*, not dirty: there is
 *  nothing left to write back (`applyDraft` would only re-add its staged
 *  relations as dangling edges), and reporting it as dirty makes the selection
 *  guard ask the user to "discard unsaved changes" for an element that no
 *  longer exists. So the existence check comes first, before staged relations. */
export function isDirtyDraft(draft: Draft, model: KnowledgeGraphData): boolean {
  if (!draft) return false;
  if (draft.kind === 'node') {
    const original = model.nodes.find((n) => n.id === draft.originalId);
    if (!original) return false;
    if (draft.addedEdges.length > 0) return true;
    if (draft.deletedEdgeIds.size > 0) return true;
    return !nodeFieldsEqual(draft.fields, original);
  }
  const original = model.edges.find((e) => e.id === draft.originalId);
  if (!original) return false;
  return !edgeFieldsEqual(draft.fields, original);
}

export function applyDraft(model: KnowledgeGraphData, draft: Draft): KnowledgeGraphData {
  if (!draft) return model;
  if (draft.kind === 'node') {
    const nodes = model.nodes.map((n) => (n.id === draft.originalId ? { ...draft.fields, id: n.id } : n));
    const edges = [...model.edges.filter((e) => !draft.deletedEdgeIds.has(e.id)), ...draft.addedEdges];
    return { ...model, nodes, edges };
  }
  const edges = model.edges.map((e) => (e.id === draft.originalId ? { ...draft.fields, id: e.id } : e));
  return { ...model, edges };
}

export function selectionFromDraft(draft: Draft): KgSelection {
  if (!draft) return null;
  return { kind: draft.kind, id: draft.originalId };
}

export function selectionSig(sel: KgSelection): string | null {
  if (!sel) return null;
  if (sel.kind === 'node') return 'n:' + sel.id;
  if (sel.kind === 'edge') return 'e:' + sel.id;
  const ns = [...sel.nodeIds].sort().join(',');
  const es = [...sel.edgeIds].sort().join(',');
  return 'm:' + ns + '|' + es;
}
