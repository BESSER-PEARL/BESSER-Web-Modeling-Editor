import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { KnowledgeGraphData, KGNodeData, KGEdgeData, KGNodeType, KGConstraintSpec } from './types';
import { KG_CONSTRAINT_TARGET_CLASS, KG_CONSTRAINT_TARGET_PROPERTY, KG_NODE_TYPES } from './types';
import { nodeTypeLabel } from './i18n-keys';
import { KG_NODE_COLORS } from './stylesheet';
import { KgShapeIcon } from './KgShapeIcon';
import { ConstraintSpecsEditor } from './ConstraintSpecsEditor';
import type { NodeDraft, EdgeDraft } from './inspectorDraft';
import { ConnectionsEditor } from './InspectorConnections';

export const MultiSelectionSummary: React.FC<{
  model: KnowledgeGraphData;
  nodeIds: string[];
  edgeIds: string[];
}> = ({ model, nodeIds, edgeIds }) => {
  const { t } = useTranslation();
  const nodeRows = useMemo(() => {
    const byId = new Map(model.nodes.map((n) => [n.id, n]));
    return nodeIds.map((id) => byId.get(id)).filter((n): n is KGNodeData => !!n);
  }, [model.nodes, nodeIds]);
  const edgeRows = useMemo(() => {
    const byId = new Map(model.edges.map((e) => [e.id, e]));
    return edgeIds.map((id) => byId.get(id)).filter((e): e is KGEdgeData => !!e);
  }, [model.edges, edgeIds]);

  return (
    <div className="space-y-3 text-xs">
      <p className="text-muted-foreground">{t('editors.kg.inspector.multi.hint')}</p>
      {nodeRows.length > 0 && (
        <div className="space-y-1">
          <Label className="text-xs font-semibold text-muted-foreground">
            {t('editors.kg.inspector.multi.nodesHeading', { count: nodeRows.length })}
          </Label>
          <ul className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-border bg-background">
            {nodeRows.map((n) => (
              <li
                key={n.id}
                className="flex items-center gap-2 border-b border-border px-2 py-1 last:border-b-0"
                title={n.iri ?? n.id}
              >
                <span className="inline-flex size-4 shrink-0 items-center justify-center">
                  <KgShapeIcon type={n.nodeType} size={14} />
                </span>
                <span className="truncate">{(n.label ?? '').trim() || n.id}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {edgeRows.length > 0 && (
        <div className="space-y-1">
          <Label className="text-xs font-semibold text-muted-foreground">
            {t('editors.kg.inspector.multi.relationsHeading', { count: edgeRows.length })}
          </Label>
          <ul className="max-h-32 space-y-1 overflow-y-auto rounded-md border border-border bg-background">
            {edgeRows.map((e) => (
              <li
                key={e.id}
                className="truncate border-b border-border px-2 py-1 last:border-b-0"
                title={e.iri ?? e.label ?? e.id}
              >
                {e.label ?? e.iri ?? e.id}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export const NodeFields: React.FC<{
  draft: NodeDraft;
  model: KnowledgeGraphData;
  onDraftChange: (next: NodeDraft) => void;
  /** Called when the user clicks "+ Add constraint" on a Class or Property
   *  inspector. Parent applies the current draft, materialises the new
   *  constraint node + linking edge, and selects the new node. */
  onCreateConstraintFor: (nodeType: 'nodeConstraint' | 'propertyConstraint', propertyTargetId?: string) => void;
}> = ({ draft, model, onDraftChange, onCreateConstraintFor }) => {
  const { t } = useTranslation();
  const swatch = KG_NODE_COLORS[draft.fields.nodeType];
  const setFields = (patch: Partial<KGNodeData>) => onDraftChange({ ...draft, fields: { ...draft.fields, ...patch } });

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-xs font-medium">
        <span
          className="inline-block h-4 w-4 rounded-sm"
          style={{
            background: swatch.fill,
            borderWidth: 2,
            borderColor: swatch.border,
            borderStyle: draft.fields.nodeType === 'blank' ? 'dashed' : 'solid',
          }}
        />
        <div className="flex-1">
          <Label className="text-xs">{t('editors.kg.inspector.fields.type')}</Label>
          <Select value={draft.fields.nodeType} onValueChange={(v) => setFields({ nodeType: v as KGNodeType })}>
            <SelectTrigger className="h-8 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {KG_NODE_TYPES.map((nodeType) => (
                <SelectItem key={nodeType.type} value={nodeType.type}>
                  {nodeTypeLabel(t, nodeType)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-1">
        <Label className="text-xs">{t('editors.kg.inspector.fields.label')}</Label>
        <Input
          value={draft.fields.label}
          onChange={(e) => {
            const v = e.target.value;
            setFields(draft.fields.nodeType === 'literal' ? { label: v, value: v } : { label: v });
          }}
          className="h-8"
        />
      </div>

      {draft.fields.nodeType === 'literal' ? (
        <>
          <div className="space-y-1">
            <Label className="text-xs">{t('editors.kg.inspector.fields.value')}</Label>
            <Input
              value={draft.fields.value ?? ''}
              onChange={(e) => setFields({ value: e.target.value })}
              className="h-8"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t('editors.kg.inspector.fields.datatypeIri')}</Label>
            <Input
              value={draft.fields.datatype ?? ''}
              placeholder="http://www.w3.org/2001/XMLSchema#integer"
              onChange={(e) => setFields({ datatype: e.target.value || undefined })}
              className="h-8"
            />
          </div>
        </>
      ) : (
        <div className="space-y-1">
          <Label className="text-xs">{t('editors.kg.inspector.fields.iri')}</Label>
          <Input
            value={draft.fields.iri ?? ''}
            placeholder="http://example.org/Person"
            onChange={(e) => setFields({ iri: e.target.value || undefined })}
            className="h-8"
          />
        </div>
      )}

      <div className="pt-1 text-xs text-muted-foreground">
        {t('editors.kg.inspector.fields.idLabel')}{' '}
        <code className="break-all rounded bg-muted px-1 py-0.5 font-mono text-2xs">{draft.originalId}</code>
      </div>

      {(draft.fields.nodeType === 'nodeConstraint' || draft.fields.nodeType === 'propertyConstraint') && (
        <ConstraintSpecsEditor
          node={draft.fields}
          model={model}
          onSpecsChange={(specs: KGConstraintSpec[]) => {
            const meta = { ...(draft.fields.metadata ?? {}), constraintSpecs: specs };
            setFields({ metadata: meta });
          }}
        />
      )}

      {(draft.fields.nodeType === 'class' || draft.fields.nodeType === 'property') && (
        <AttachedConstraints
          ownerNode={draft.fields}
          model={model}
          onAddConstraint={(nodeType, propertyTargetId) => onCreateConstraintFor(nodeType, propertyTargetId)}
        />
      )}

      <ConnectionsEditor draft={draft} model={model} onDraftChange={onDraftChange} />
    </div>
  );
};

/** "Constraints" section rendered inside the Class / Property inspector.
 *  Lists existing constraints attached to this node as chips (with one-line
 *  natural-language summaries) and exposes an "+ Add constraint" button that
 *  creates a fresh NodeConstraint / PropertyConstraint and wires it. */
const AttachedConstraints: React.FC<{
  ownerNode: KGNodeData;
  model: KnowledgeGraphData;
  onAddConstraint: (nodeType: 'nodeConstraint' | 'propertyConstraint', propertyTargetId?: string) => void;
}> = ({ ownerNode, model, onAddConstraint }) => {
  const { t } = useTranslation();
  // For a class: collect NodeConstraints pointing at this class; for a
  // property: collect PropertyConstraints pointing at this property. Used to
  // render chips so the user knows what's already attached.
  const attached = useMemo(() => {
    const isClass = ownerNode.nodeType === 'class';
    const targetIri = isClass ? KG_CONSTRAINT_TARGET_CLASS : KG_CONSTRAINT_TARGET_PROPERTY;
    return model.edges
      .filter((e) => e.iri === targetIri && e.target === ownerNode.id)
      .map((e) => model.nodes.find((n) => n.id === e.source))
      .filter(Boolean) as KGNodeData[];
  }, [model.edges, model.nodes, ownerNode.id, ownerNode.nodeType]);

  // For a class: list properties whose rdfs:domain is this class — used by
  // the "Constrain a property of this class…" sub-menu.
  const propertiesOfClass = useMemo(() => {
    if (ownerNode.nodeType !== 'class') return [];
    const domainPred = 'http://www.w3.org/2000/01/rdf-schema#domain';
    const ids = new Set<string>();
    for (const e of model.edges) {
      if (e.iri === domainPred && e.target === ownerNode.id) ids.add(e.source);
    }
    return Array.from(ids)
      .map((id) => model.nodes.find((n) => n.id === id))
      .filter((n): n is KGNodeData => !!n && n.nodeType === 'property');
  }, [model.edges, model.nodes, ownerNode.id, ownerNode.nodeType]);

  return (
    <div className="space-y-2 border-t border-border pt-3">
      <div className="flex items-center justify-between">
        <Label className="text-xs font-semibold text-muted-foreground">
          {t('editors.kg.inspector.attachedConstraints.heading', { count: attached.length })}
        </Label>
        {ownerNode.nodeType === 'property' ? (
          // A property has only one thing to constrain, so there is no menu.
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            onClick={() => onAddConstraint('propertyConstraint')}
          >
            <Plus className="size-3.5" />
            {t('editors.kg.inspector.attachedConstraints.add')}
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs">
                <Plus className="size-3.5" />
                {t('editors.kg.inspector.attachedConstraints.add')}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuItem
                className="flex-col items-start gap-0 text-xs"
                onSelect={() => onAddConstraint('nodeConstraint')}
              >
                <span className="font-medium">{t('editors.kg.inspector.attachedConstraints.constrainThisClass')}</span>
                <span className="text-muted-foreground">
                  {t('editors.kg.inspector.attachedConstraints.constrainThisClassHint')}
                </span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-3xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t('editors.kg.inspector.attachedConstraints.constrainAProperty')}
              </DropdownMenuLabel>
              {propertiesOfClass.length === 0 && (
                <div className="px-2 py-1.5 text-xs italic text-muted-foreground">
                  {t('editors.kg.inspector.attachedConstraints.noPropertiesInDomain')}
                </div>
              )}
              {propertiesOfClass.map((prop) => (
                <DropdownMenuItem
                  key={prop.id}
                  className="text-xs"
                  onSelect={() => onAddConstraint('propertyConstraint', prop.id)}
                >
                  {prop.label || prop.id}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {attached.length > 0 ? (
        <ul className="flex flex-wrap gap-1">
          {attached.map((c) => (
            <li
              key={c.id}
              className="rounded-full border border-border bg-muted px-2 py-0.5 text-2xs text-foreground"
              title={c.id}
            >
              {/* Display-only fallback for an empty persisted label -- safe to
               *  translate, unlike the seeded label written into the model. */}
              {c.label ||
                (c.nodeType === 'nodeConstraint'
                  ? t('editors.kg.inspector.attachedConstraints.fallbackNodeConstraint')
                  : t('editors.kg.inspector.attachedConstraints.fallbackPropertyConstraint'))}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs italic text-muted-foreground">{t('editors.kg.inspector.attachedConstraints.none')}</p>
      )}
    </div>
  );
};

export const EdgeFields: React.FC<{
  draft: EdgeDraft;
  model: KnowledgeGraphData;
  onDraftChange: (next: EdgeDraft) => void;
}> = ({ draft, model, onDraftChange }) => {
  const { t } = useTranslation();
  const source = model.nodes.find((n) => n.id === draft.fields.source);
  const target = model.nodes.find((n) => n.id === draft.fields.target);
  const setFields = (patch: Partial<KGEdgeData>) => onDraftChange({ ...draft, fields: { ...draft.fields, ...patch } });

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label className="text-xs">{t('editors.kg.inspector.fields.label')}</Label>
        <Input
          value={draft.fields.label ?? ''}
          placeholder={t('editors.kg.inspector.placeholders.predicate')}
          onChange={(e) => setFields({ label: e.target.value || undefined })}
          className="h-8"
        />
      </div>
      <div className="space-y-1">
        <Label className="text-xs">{t('editors.kg.inspector.fields.predicateIri')}</Label>
        <Input
          value={draft.fields.iri ?? ''}
          placeholder="http://xmlns.com/foaf/0.1/knows"
          onChange={(e) => setFields({ iri: e.target.value || undefined })}
          className="h-8"
        />
      </div>
      <div className="space-y-1">
        <Label className="text-xs">{t('editors.kg.inspector.fields.source')}</Label>
        <ReadOnlyBadge label={source?.label ?? draft.fields.source} iri={source?.iri ?? source?.id} />
      </div>
      <div className="space-y-1">
        <Label className="text-xs">{t('editors.kg.inspector.fields.target')}</Label>
        <ReadOnlyBadge label={target?.label ?? draft.fields.target} iri={target?.iri ?? target?.id} />
      </div>
      <div className="pt-1 text-xs text-muted-foreground">
        {t('editors.kg.inspector.fields.idLabel')}{' '}
        <code className="break-all rounded bg-muted px-1 py-0.5 font-mono text-2xs">{draft.originalId}</code>
      </div>
    </div>
  );
};

const ReadOnlyBadge: React.FC<{ label: string; iri?: string }> = ({ label, iri }) => (
  <div className="rounded-md border border-border bg-muted/30 px-2 py-1 text-sm">
    <div className="font-medium">{label}</div>
    {iri && iri !== label && (
      <div className="truncate text-2xs text-muted-foreground" title={iri}>
        {iri}
      </div>
    )}
  </div>
);
