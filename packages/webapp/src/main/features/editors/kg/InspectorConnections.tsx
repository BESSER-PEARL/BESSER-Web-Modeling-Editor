import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ArrowRight, Plus, Search, Trash2, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { KnowledgeGraphData, KGNodeData, KGEdgeData, KGNodeType } from './types';
import { KG_CONSTRAINT_TARGET_CLASS, KG_CONSTRAINT_TARGET_PROPERTY, KG_NODE_TYPES, KG_SH_PROPERTY } from './types';
import { edgeRuleReason, nodeTypeLabel } from './i18n-keys';
import { KgShapeIcon } from './KgShapeIcon';
import { KG_EDGE_RULES, isMetaVocab, sourceTypesAllowedToTarget } from './edge-rules';
import { defaultPredicateFor } from './edge-defaults';
import type { NodeDraft } from './inspectorDraft';
import { DATALIST_ID, newEdgeId, derivePredicateSuggestions } from './inspectorDraft';

export const ConnectionsEditor: React.FC<{
  draft: NodeDraft;
  model: KnowledgeGraphData;
  onDraftChange: (next: NodeDraft) => void;
}> = ({ draft, model, onDraftChange }) => {
  const { t } = useTranslation();
  const [adderOpen, setAdderOpen] = useState(false);

  // Union of model edges touching this node + staged additions.
  const rows = useMemo(() => {
    const existing = model.edges.filter((e) => e.source === draft.originalId || e.target === draft.originalId);
    return [
      ...existing.map((e) => ({ edge: e, isNew: false })),
      ...draft.addedEdges.map((e) => ({ edge: e, isNew: true })),
    ];
  }, [model.edges, draft.originalId, draft.addedEdges]);

  const toggleDeleteExisting = (edgeId: string) => {
    const set = new Set(draft.deletedEdgeIds);
    if (set.has(edgeId)) set.delete(edgeId);
    else set.add(edgeId);
    onDraftChange({ ...draft, deletedEdgeIds: set });
  };

  const removeAddedEdge = (edgeId: string) => {
    onDraftChange({
      ...draft,
      addedEdges: draft.addedEdges.filter((e) => e.id !== edgeId),
    });
  };

  return (
    <div className="space-y-2 border-t border-border pt-3">
      <div className="flex items-center justify-between">
        <Label className="text-xs font-semibold text-muted-foreground">
          {t('editors.kg.inspector.connections.heading', { count: rows.length })}
        </Label>
        {!adderOpen && (
          <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => setAdderOpen(true)}>
            <Plus className="size-3.5" />
            {t('editors.kg.inspector.connections.add')}
          </Button>
        )}
      </div>

      {adderOpen && (
        <AddConnectionForm
          draft={draft}
          model={model}
          onCancel={() => setAdderOpen(false)}
          onStage={(edge) => {
            onDraftChange({ ...draft, addedEdges: [...draft.addedEdges, edge] });
            setAdderOpen(false);
          }}
        />
      )}

      {rows.length === 0 && !adderOpen && (
        <p className="text-xs text-muted-foreground">{t('editors.kg.inspector.connections.none')}</p>
      )}

      <ul className="space-y-1">
        {rows.map(({ edge, isNew }) => (
          <ConnectionRow
            key={edge.id}
            edge={edge}
            nodeId={draft.originalId}
            model={model}
            isNew={isNew}
            isMarkedForDelete={draft.deletedEdgeIds.has(edge.id)}
            onToggleDeleteExisting={() => toggleDeleteExisting(edge.id)}
            onRemoveAdded={() => removeAddedEdge(edge.id)}
          />
        ))}
      </ul>
    </div>
  );
};

const ConnectionRow: React.FC<{
  edge: KGEdgeData;
  nodeId: string;
  model: KnowledgeGraphData;
  isNew: boolean;
  isMarkedForDelete: boolean;
  onToggleDeleteExisting: () => void;
  onRemoveAdded: () => void;
}> = ({ edge, nodeId, model, isNew, isMarkedForDelete, onToggleDeleteExisting, onRemoveAdded }) => {
  const { t } = useTranslation();
  const outgoing = edge.source === nodeId;
  const otherId = outgoing ? edge.target : edge.source;
  const other = model.nodes.find((n) => n.id === otherId);
  const otherLabel = other?.label ?? otherId;
  const predicate = edge.label ?? edge.iri ?? t('editors.kg.inspector.connections.noPredicate');

  return (
    <li
      className={
        'flex items-center gap-2 rounded-md border border-border bg-muted/20 px-2 py-1 text-xs ' +
        (isMarkedForDelete ? 'opacity-60' : '')
      }
    >
      {outgoing ? (
        <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
      ) : (
        <ArrowLeft className="size-3.5 shrink-0 text-muted-foreground" />
      )}
      <div className={'min-w-0 flex-1 ' + (isMarkedForDelete ? 'line-through' : '')}>
        <div className="truncate font-medium" title={predicate}>
          {predicate}
        </div>
        <div className="truncate text-2xs text-muted-foreground" title={otherLabel}>
          {otherLabel}
        </div>
      </div>
      {isNew && (
        <span className="rounded-full bg-success/10 px-1.5 py-0.5 text-3xs font-medium text-success">
          {t('editors.kg.inspector.connections.new')}
        </span>
      )}
      {isMarkedForDelete && (
        <span className="text-3xs italic text-muted-foreground">{t('editors.kg.inspector.connections.removing')}</span>
      )}
      <Button
        variant="ghost"
        size="sm"
        className="h-6 w-6 p-0"
        onClick={isNew ? onRemoveAdded : onToggleDeleteExisting}
        title={
          isNew
            ? t('editors.kg.inspector.connections.discardStaged')
            : isMarkedForDelete
              ? t('editors.kg.inspector.connections.undoDelete')
              : t('editors.kg.inspector.connections.removeConnection')
        }
      >
        {isMarkedForDelete ? <Undo2 className="size-3.5" /> : <Trash2 className="size-3.5" />}
      </Button>
    </li>
  );
};

/** Catalog of fixed predicates for constraint-node connections. The
 *  inspector restricts the predicate picker to entries from this table
 *  whenever the source (or, for incoming edges, the target) of the edge is
 *  a constraint node — this stops the user from inventing predicates that
 *  the exporter wouldn't recognise. Entries are keyed by the source side
 *  of the directed edge; each carries the canonical IRI plus the allowed
 *  target node types.
 *
 *  Pre-existing free-text predicates remain available for non-constraint
 *  source nodes (Class / Property / Individual / Literal / Blank) so the
 *  generic KG authoring flow is untouched.
 */
interface ConstraintPredicateOption {
  iri: string;
  /** RDF predicate name. NEVER translated: it is written onto the edge as
   *  `label` when the connection is staged, and the exporter and preflight
   *  match on it. */
  label: string;
  targetTypes: KGNodeType[];
  description: string;
  /** i18n key for `description`. Explicit rather than derived from `label`,
   *  so the translation is not coupled to a value that is persisted data. */
  descriptionKey: string;
}

const CONSTRAINT_PREDICATES_BY_SOURCE: Partial<Record<KGNodeType, ConstraintPredicateOption[]>> = {
  nodeConstraint: [
    {
      iri: KG_CONSTRAINT_TARGET_CLASS,
      label: 'constraintTargetClass',
      targetTypes: ['class'],
      description: 'Apply this NodeConstraint to a class.',
      descriptionKey: 'editors.kg.inspector.constraintPredicates.targetClass',
    },
    {
      iri: KG_SH_PROPERTY,
      label: 'property',
      targetTypes: ['propertyConstraint'],
      description: 'Group a PropertyConstraint under this NodeConstraint (sh:property).',
      descriptionKey: 'editors.kg.inspector.constraintPredicates.shProperty',
    },
  ],
  propertyConstraint: [
    {
      iri: KG_CONSTRAINT_TARGET_PROPERTY,
      label: 'constraintTargetProperty',
      targetTypes: ['property'],
      description: 'Apply this PropertyConstraint to a property.',
      descriptionKey: 'editors.kg.inspector.constraintPredicates.targetProperty',
    },
  ],
};

const AddConnectionForm: React.FC<{
  draft: NodeDraft;
  model: KnowledgeGraphData;
  onCancel: () => void;
  onStage: (edge: KGEdgeData) => void;
}> = ({ draft, model, onCancel, onStage }) => {
  const { t } = useTranslation();
  const [direction, setDirection] = useState<'outgoing' | 'incoming'>('outgoing');
  const [predicate, setPredicate] = useState('');
  // For constraint sources we use a dropdown (selectedOption stores the
  // catalog entry); for everything else the free-text `predicate` is used.
  const [selectedOption, setSelectedOption] = useState<ConstraintPredicateOption | null>(null);
  const [targetId, setTargetId] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<'all' | KGNodeType>('all');
  const [query, setQuery] = useState('');

  // Which "side" of the to-be-built edge is the constraint node? That's the
  // side we restrict to fixed predicates. For an outgoing edge, the draft
  // node is the source; for an incoming edge, the draft node is the target,
  // so the constrained "source side" is the OTHER node — which means the
  // valid predicate set depends on what the other node is. For simplicity
  // we restrict predicates only when the draft node is the source side of
  // the resulting edge (outgoing from the inspector's POV).
  const constraintOptions = useMemo<ConstraintPredicateOption[] | null>(() => {
    if (direction !== 'outgoing') return null;
    return CONSTRAINT_PREDICATES_BY_SOURCE[draft.fields.nodeType] ?? null;
  }, [direction, draft.fields.nodeType]);

  // Whenever the predicate set changes, default the selection to the first
  // option (or clear it if none).
  useEffect(() => {
    if (constraintOptions && constraintOptions.length > 0) {
      setSelectedOption((prev) => prev ?? constraintOptions[0]);
    } else {
      setSelectedOption(null);
    }
  }, [constraintOptions]);

  // Allowed target node types in the current context. The constraint-source
  // path (NodeConstraint / PropertyConstraint with a fixed predicate set)
  // takes precedence; otherwise we fall back to the OWL2 DL edge-rule matrix.
  // For an incoming edge, "target" of the form means the OTHER node — we
  // need the inverse rule (which source types may point at the draft node).
  const allowedTargetTypes = useMemo<KGNodeType[]>(() => {
    if (constraintOptions && selectedOption) return selectedOption.targetTypes;
    const draftType = draft.fields.nodeType;
    if (direction === 'outgoing') {
      return KG_EDGE_RULES[draftType]?.allowed ?? [];
    }
    return sourceTypesAllowedToTarget(draftType);
  }, [constraintOptions, selectedOption, direction, draft.fields.nodeType]);

  // Whether the draft node is itself a vocabulary IRI. If so, every other
  // node is permitted as the other end of the edge (OWL "punning" carve-out
  // — see edge-rules.ts).
  const draftIsMetaVocab = isMetaVocab(draft.fields.iri);

  // Force the type-filter chips to a valid choice when allowedTargetTypes
  // narrows below the current selection.
  useEffect(() => {
    if (draftIsMetaVocab) return;
    if (typeFilter !== 'all' && !allowedTargetTypes.includes(typeFilter as KGNodeType)) {
      setTypeFilter('all');
    }
  }, [allowedTargetTypes, typeFilter, draftIsMetaVocab]);

  const suggestions = useMemo(() => derivePredicateSuggestions(model), [model]);
  const candidateNodes = useMemo(() => {
    return model.nodes
      .filter((n) => n.id !== draft.originalId)
      .filter((n) => {
        // Either endpoint in the owl/rdf/rdfs/xsd vocabulary bypasses the
        // strict OWL2 DL gate.
        if (draftIsMetaVocab || isMetaVocab(n.iri)) return true;
        return allowedTargetTypes.includes(n.nodeType);
      });
  }, [model.nodes, draft.originalId, allowedTargetTypes, draftIsMetaVocab]);
  const filteredNodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return candidateNodes.filter((n) => {
      if (typeFilter !== 'all' && n.nodeType !== typeFilter) return false;
      if (!q) return true;
      const label = (n.label ?? '').toLowerCase();
      const iri = (n.iri ?? '').toLowerCase();
      const id = (n.id ?? '').toLowerCase();
      return label.includes(q) || iri.includes(q) || id.includes(q);
    });
  }, [candidateNodes, typeFilter, query]);

  // Visible type-filter chips: the strict-rule allowed set plus any types
  // that actually appear in candidateNodes via the meta-vocab carve-out.
  const visibleTypeChips = useMemo(() => {
    const present = new Set<KGNodeType>(allowedTargetTypes);
    for (const n of candidateNodes) present.add(n.nodeType);
    return KG_NODE_TYPES.filter((entry) => present.has(entry.type));
  }, [allowedTargetTypes, candidateNodes]);

  // If the rule produces no permitted targets AND no meta-vocab nodes are
  // available (e.g. an outgoing edge from a literal with no vocab nodes in
  // the model), surface a short explanation in place of the picker.
  // Resolved through `edgeRuleReason` (not `explainEdgeRejection`, which reads
  // the singleton for the canvas gesture): this is render-time output, so it
  // must stay subscribed to `useTranslation` -- hence `t` in the deps below.
  const noTargetsReason = useMemo<string | null>(() => {
    if (candidateNodes.length > 0) return null;
    if (allowedTargetTypes.length > 0) return null;
    const draftType = draft.fields.nodeType;
    return edgeRuleReason(t, draftType) || t('editors.kg.edgeRules.noValidTargets');
  }, [allowedTargetTypes, candidateNodes, draft.fields.nodeType, t]);

  const stage = () => {
    if (!targetId) return;
    const source = direction === 'outgoing' ? draft.originalId : targetId;
    const target = direction === 'outgoing' ? targetId : draft.originalId;
    let edge: KGEdgeData;
    if (constraintOptions && selectedOption) {
      // Constraint-source path: emit the canonical IRI + a matching label so
      // the preflight / exporter recognise it.
      edge = {
        id: newEdgeId(),
        source,
        target,
        label: selectedOption.label,
        iri: selectedOption.iri,
      };
    } else {
      const trimmed = predicate.trim();
      // Infer a sensible default predicate IRI for common node-type pairs
      // when the user didn't type one — keeps the resulting edge structurally
      // meaningful (rdf:type for individual→class, rdfs:subClassOf for
      // class→class) so the preflight + consistency check recognise it.
      const sourceNode = model.nodes.find((n) => n.id === source);
      const targetNode = model.nodes.find((n) => n.id === target);
      let defaultIri: string | undefined;
      let defaultLabel: string | undefined;
      if (!trimmed) {
        // Same table the canvas drag-to-connect gesture uses, so both entry
        // points produce identical edges.
        const fallback = defaultPredicateFor(sourceNode?.nodeType, targetNode?.nodeType);
        if (fallback.label) {
          defaultLabel = fallback.label;
          defaultIri = fallback.iri;
        }
      }
      edge = {
        id: newEdgeId(),
        source,
        target,
        ...(trimmed ? { label: trimmed } : defaultLabel ? { label: defaultLabel } : {}),
        ...(defaultIri ? { iri: defaultIri } : {}),
      };
    }
    onStage(edge);
  };

  return (
    <div className="space-y-2 rounded-md border border-border bg-background p-2">
      <div className="text-xs font-semibold">{t('editors.kg.inspector.addConnection.title')}</div>
      <div className="grid grid-cols-2 gap-1">
        <Button
          variant={direction === 'outgoing' ? 'default' : 'outline'}
          size="sm"
          className="h-7 gap-1 text-xs"
          onClick={() => setDirection('outgoing')}
        >
          <ArrowRight className="size-3.5" />
          {t('editors.kg.inspector.addConnection.outgoing')}
        </Button>
        <Button
          variant={direction === 'incoming' ? 'default' : 'outline'}
          size="sm"
          className="h-7 gap-1 text-xs"
          onClick={() => setDirection('incoming')}
        >
          <ArrowLeft className="size-3.5" />
          {t('editors.kg.inspector.addConnection.incoming')}
        </Button>
      </div>

      {constraintOptions ? (
        // For NodeConstraint / PropertyConstraint sources we only expose the
        // catalog of internal predicates — typing a free-text predicate here
        // would produce an edge the exporter can't recognise.
        <div className="space-y-1">
          <Label className="text-xs">{t('editors.kg.inspector.addConnection.predicate')}</Label>
          <Select
            value={selectedOption?.iri ?? ''}
            onValueChange={(v) => {
              const next = constraintOptions.find((o) => o.iri === v) ?? null;
              setSelectedOption(next);
            }}
          >
            <SelectTrigger className="h-8 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {constraintOptions.map((opt) => (
                <SelectItem key={opt.iri} value={opt.iri}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {selectedOption && (
            <p className="text-2xs italic text-muted-foreground">
              {t(selectedOption.descriptionKey, { defaultValue: selectedOption.description })}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-1">
          <Label className="text-xs">{t('editors.kg.inspector.addConnection.predicateFree')}</Label>
          <Input
            value={predicate}
            onChange={(e) => setPredicate(e.target.value)}
            placeholder={t('editors.kg.inspector.placeholders.predicate')}
            list={DATALIST_ID}
            className="h-8"
          />
          <datalist id={DATALIST_ID}>
            {suggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
      )}

      <div className="space-y-1">
        {/* Two complete keys, not a switched word glued to a fixed noun --
         * the two halves don't stay adjacent in every language. */}
        <Label className="text-xs">
          {direction === 'outgoing'
            ? t('editors.kg.inspector.addConnection.targetNode')
            : t('editors.kg.inspector.addConnection.sourceNode')}
        </Label>
        {noTargetsReason ? (
          <div className="rounded-md border border-amber-300/60 bg-amber-50/70 p-2 text-2xs italic text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
            {noTargetsReason}
          </div>
        ) : (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('editors.kg.nodeList.filterPlaceholder')}
                className="h-7 pl-7 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              <NodePickerChip
                active={typeFilter === 'all'}
                onClick={() => setTypeFilter('all')}
                label={t('editors.kg.nodeList.allFilter')}
              />
              {visibleTypeChips.map((entry) => (
                <NodePickerChip
                  key={entry.type}
                  active={typeFilter === entry.type}
                  onClick={() => setTypeFilter(entry.type)}
                  label={nodeTypeLabel(t, entry)}
                  icon={<KgShapeIcon type={entry.type} size={12} />}
                />
              ))}
            </div>
            <div className="max-h-40 overflow-y-auto rounded-md border border-border bg-background">
              {candidateNodes.length === 0 && (
                <div className="p-2 text-2xs text-muted-foreground">
                  {t('editors.kg.inspector.addConnection.noOtherNodes')}
                </div>
              )}
              {candidateNodes.length > 0 && filteredNodes.length === 0 && (
                <div className="p-2 text-2xs text-muted-foreground">{t('editors.kg.nodeList.noNodesMatch')}</div>
              )}
              {filteredNodes.map((n) => {
                const selected = n.id === targetId;
                return (
                  <label
                    key={n.id}
                    className={
                      'flex cursor-pointer items-center gap-2 border-b border-border px-2 py-1.5 text-xs last:border-b-0 hover:bg-muted/50 ' +
                      (selected ? 'bg-brand/10' : '')
                    }
                    title={n.iri ?? n.id}
                  >
                    <input
                      type="radio"
                      name="kg-add-connection-target"
                      checked={selected}
                      onChange={() => setTargetId(n.id)}
                      className="size-3.5"
                    />
                    <span className="inline-flex size-4 shrink-0 items-center justify-center">
                      <KgShapeIcon type={n.nodeType} size={14} />
                    </span>
                    <span className="truncate">{pickerRowLabel(n)}</span>
                  </label>
                );
              })}
            </div>
          </>
        )}
      </div>

      <div className="flex gap-2 pt-1">
        <Button variant="outline" size="sm" className="flex-1" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button size="sm" className="flex-1" disabled={!targetId || noTargetsReason !== null} onClick={stage}>
          {t('editors.kg.inspector.addConnection.stage')}
        </Button>
      </div>
    </div>
  );
};

function pickerRowLabel(n: KGNodeData): string {
  const raw = (n.label ?? '').trim();
  if (raw) return raw;
  if (n.nodeType === 'literal') return n.value?.toString() || '""';
  return n.id;
}

const NodePickerChip: React.FC<{
  active: boolean;
  onClick: () => void;
  label: string;
  icon?: React.ReactNode;
}> = ({ active, onClick, label, icon }) => (
  <button
    type="button"
    onClick={onClick}
    className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-3xs transition-colors ${
      active
        ? 'border-brand bg-brand/15 text-brand-dark dark:text-brand'
        : 'border-border text-muted-foreground hover:bg-muted'
    }`}
  >
    {icon && <span className="inline-flex size-3 items-center justify-center">{icon}</span>}
    {label}
  </button>
);
