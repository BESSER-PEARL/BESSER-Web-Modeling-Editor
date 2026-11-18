import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EyeOff, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { KnowledgeGraphData } from './types';
import { KG_CONSTRAINT_TARGET_CLASS, KG_CONSTRAINT_TARGET_PROPERTY, KG_NODE_TYPES } from './types';
import type { KgSelection } from './types';
import { nodeTypeLabel } from './i18n-keys';
import { deleteSelectionFromModel } from './delete-selection';
import { KgDeleteConfirmDialog } from './KgDeleteConfirmDialog';
import type { Draft } from './inspectorDraft';
import {
  newEdgeId,
  makeNodeDraft,
  makeEdgeDraft,
  isDirtyDraft,
  applyDraft,
  selectionFromDraft,
  selectionSig,
  makeRandomId,
} from './inspectorDraft';
import { MultiSelectionSummary, NodeFields, EdgeFields } from './InspectorFields';

interface Props {
  model: KnowledgeGraphData;
  selection: KgSelection;
  onChange: (next: KnowledgeGraphData) => void;
  onHideNode: (id: string) => void;
  onBulkHideNodes: (ids: string[]) => void;
  /** Ask the parent to set selection to a specific value — used to roll back
   *  the parent's selection state when the user cancels a dirty-switch. */
  onRequestSelection: (sel: KgSelection) => void;
  onClearSelection: () => void;
}

/** Width of the open panel, published like the React Flow properties panel
 *  publishes its own so the assistant button moves out from under it. */
const PANEL_WIDTH = 320;
const PANEL_WIDTH_VAR = '--besser-properties-panel-width';

/** Right-hand inspector panel. Always mounted; shows "no selection" when
 *  nothing is picked. Edits are buffered in a local draft and only commit
 *  to the model on Apply. */
export const KnowledgeGraphInspector: React.FC<Props> = ({
  model,
  selection,
  onChange,
  onHideNode,
  onBulkHideNodes,
  onRequestSelection,
  onClearSelection,
}) => {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Draft>(null);
  const syncedSigRef = useRef<string | null>(null);
  // `undefined` — no pending switch; `null` — pending switch is "clear"; otherwise pending selection.
  const [pendingSelection, setPendingSelection] = useState<KgSelection | undefined>(undefined);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Delete is confirmed in a modal — for a single element as much as for a
  // multi-selection, and identically to the canvas's Delete/Backspace key.
  const [deleteOpen, setDeleteOpen] = useState(false);

  const dirty = useMemo(() => isDirtyDraft(draft, model), [draft, model]);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const isMulti = selection?.kind === 'multi';

  // Sync the local draft with the parent's selection. When the parent's
  // selection changes to something other than what we have synced, either
  // rebuild the draft (if clean) or ask the user to confirm discarding
  // their current edits.
  useEffect(() => {
    const nextSig = selectionSig(selection);
    if (nextSig === syncedSigRef.current) return;

    if (!dirtyRef.current) {
      syncedSigRef.current = nextSig;
      if (!selection || selection.kind === 'multi') {
        setDraft(null);
      } else if (selection.kind === 'node') {
        const node = model.nodes.find((n) => n.id === selection.id);
        setDraft(node ? makeNodeDraft(node) : null);
      } else {
        const edge = model.edges.find((e) => e.id === selection.id);
        setDraft(edge ? makeEdgeDraft(edge) : null);
      }
      return;
    }

    // Dirty — stash the requested selection, roll the parent back so the
    // inspector still reflects what the user is editing, and open confirm.
    setPendingSelection(selection);
    setConfirmOpen(true);
    onRequestSelection(selectionFromDraft(draftRef.current));
  }, [selection, model, onRequestSelection]);

  // If the element the draft is based on has disappeared from the model
  // (deleted externally), drop the draft and clear selection.
  useEffect(() => {
    if (!draft) return;
    const stillExists =
      draft.kind === 'node'
        ? model.nodes.some((n) => n.id === draft.originalId)
        : model.edges.some((e) => e.id === draft.originalId);
    if (!stillExists) {
      setDraft(null);
      syncedSigRef.current = null;
      onClearSelection();
    }
  }, [model, draft, onClearSelection]);

  const apply = () => {
    if (!draft || !dirty) return;
    const next = applyDraft(model, draft);
    onChange(next);
    setDraft(null);
    syncedSigRef.current = null;
    onClearSelection();
  };

  const discard = () => {
    if (!draft) return;
    if (draft.kind === 'node') {
      const node = model.nodes.find((n) => n.id === draft.originalId);
      if (node) setDraft(makeNodeDraft(node));
    } else {
      const edge = model.edges.find((e) => e.id === draft.originalId);
      if (edge) setDraft(makeEdgeDraft(edge));
    }
  };

  const requestClose = () => {
    if (dirty) {
      setPendingSelection(null);
      setConfirmOpen(true);
      return;
    }
    setDraft(null);
    syncedSigRef.current = null;
    onClearSelection();
  };

  const acceptSwitch = () => {
    setConfirmOpen(false);
    const target = pendingSelection;
    setPendingSelection(undefined);
    if (target === null) {
      setDraft(null);
      syncedSigRef.current = null;
      onClearSelection();
      return;
    }
    if (target === undefined) return;
    // target is a real selection — rebuild draft against the current model,
    // then ask the parent to set selection to it so the canvas aligns.
    if (target.kind === 'node') {
      const node = model.nodes.find((n) => n.id === target.id);
      setDraft(node ? makeNodeDraft(node) : null);
    } else if (target.kind === 'edge') {
      const edge = model.edges.find((e) => e.id === target.id);
      setDraft(edge ? makeEdgeDraft(edge) : null);
    } else {
      setDraft(null);
    }
    syncedSigRef.current = selectionSig(target);
    onRequestSelection(target);
  };

  const cancelSwitch = () => {
    setConfirmOpen(false);
    setPendingSelection(undefined);
  };

  const applyIsDestructive = draft?.kind === 'node' && draft.deletedEdgeIds.size > 0;

  const multi = selection?.kind === 'multi' ? selection : null;
  const multiNodes = multi?.nodeIds ?? [];
  const multiEdges = multi?.edgeIds ?? [];

  // What the delete prompt is about to remove: the whole multi-selection, or
  // the single element the draft is editing.
  const deleteTarget = useMemo<{ nodeIds: string[]; edgeIds: string[] }>(() => {
    if (multi) return { nodeIds: multi.nodeIds, edgeIds: multi.edgeIds };
    if (draft?.kind === 'node') return { nodeIds: [draft.originalId], edgeIds: [] };
    if (draft?.kind === 'edge') return { nodeIds: [], edgeIds: [draft.originalId] };
    return { nodeIds: [], edgeIds: [] };
  }, [multi, draft]);

  const confirmDelete = () => {
    // Pending field edits on the element are irrelevant once it's gone, so the
    // draft is dropped rather than applied.
    onChange(deleteSelectionFromModel(model, deleteTarget.nodeIds, deleteTarget.edgeIds));
    setDeleteOpen(false);
    setDraft(null);
    syncedSigRef.current = null;
    onClearSelection();
  };

  // Header like the React Flow properties panel: the element kind above its name.
  const header = ((): { kind?: string; title: string } => {
    if (multi) {
      return { title: t('editors.kg.inspector.selectedCount', { count: multiNodes.length + multiEdges.length }) };
    }
    const entry = draft?.kind === 'node' ? KG_NODE_TYPES.find((n) => n.type === draft.fields.nodeType) : undefined;
    const kind = entry
      ? nodeTypeLabel(t, entry)
      : t(draft?.kind === 'node' ? 'editors.kg.inspector.titleNode' : 'editors.kg.inspector.titleRelation');
    const name = (draft?.fields.label ?? '').trim();
    return name ? { kind, title: name } : { title: kind };
  })();

  // Like the React Flow properties panel, the inspector shows only while
  // something is selected. Hidden rather than unmounted: its dialogs stay up.
  const open = !!draft || isMulti;
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement.style;
    root.setProperty(PANEL_WIDTH_VAR, `${PANEL_WIDTH}px`);
    return () => root.setProperty(PANEL_WIDTH_VAR, '0px');
  }, [open]);

  return (
    <aside
      className={`besser-properties-panel ${open ? 'flex' : 'hidden'} h-full shrink-0 flex-col overflow-hidden`}
      style={{
        width: PANEL_WIDTH,
        borderLeft: '1px solid var(--bp-border)',
        background: 'var(--bp-surface)',
        color: 'var(--bp-fg)',
      }}
    >
      <div className="bp-header">
        <div className="bp-header__text">
          {header.kind && (
            <span className="bp-header__kind" title={header.kind}>
              {header.kind}
            </span>
          )}
          <span className="bp-header__title flex items-center gap-2" title={header.title}>
            <span className="truncate">{header.title}</span>
            {dirty && (
              <span
                className="inline-block size-2 shrink-0 rounded-full bg-amber-500"
                title={t('editors.kg.inspector.unsavedChanges')}
              />
            )}
          </span>
        </div>
        <button
          type="button"
          className="bp-icon-btn"
          onClick={requestClose}
          aria-label={t('editors.kg.inspector.close')}
          title={t('editors.kg.inspector.close')}
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain px-3 pb-6 pt-3 text-sm">
        {isMulti && <MultiSelectionSummary model={model} nodeIds={multiNodes} edgeIds={multiEdges} />}
        {draft?.kind === 'node' && (
          <NodeFields
            draft={draft}
            model={model}
            onDraftChange={(d) => setDraft(d)}
            onCreateConstraintFor={(nodeType, propertyTargetId) => {
              // First commit any pending edits to the current class/property,
              // then add the new constraint node + linking edge, then select
              // the new node so the user lands in its inspector.
              const afterDraft = applyDraft(model, draft);
              const targetId = propertyTargetId ?? draft.originalId;
              const newNodeId = `${nodeType}:${makeRandomId()}`;
              const newEdgeIdValue = newEdgeId();
              const edgeIri =
                nodeType === 'nodeConstraint' ? KG_CONSTRAINT_TARGET_CLASS : KG_CONSTRAINT_TARGET_PROPERTY;
              const next: KnowledgeGraphData = {
                ...afterDraft,
                nodes: [
                  ...afterDraft.nodes,
                  {
                    id: newNodeId,
                    nodeType,
                    // Stored in the model: written in the user's language.
                    label: t(`editors.kg.inspector.newConstraint.${nodeType}`),
                    metadata: { constraintSpecs: [], isAnonymous: true },
                  },
                ],
                edges: [
                  ...afterDraft.edges,
                  {
                    id: newEdgeIdValue,
                    source: newNodeId,
                    target: targetId,
                    label: nodeType === 'nodeConstraint' ? 'targetClass' : 'path',
                    iri: edgeIri,
                  },
                ],
              };
              onChange(next);
              setDraft(null);
              syncedSigRef.current = null;
              onRequestSelection({ kind: 'node', id: newNodeId });
            }}
          />
        )}
        {draft?.kind === 'edge' && <EdgeFields draft={draft} model={model} onDraftChange={(d) => setDraft(d)} />}
      </div>

      {isMulti && (
        <footer className="space-y-2 border-t border-border p-3">
          {multiNodes.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="w-full gap-2"
              onClick={() => {
                onBulkHideNodes(multiNodes);
                onClearSelection();
              }}
              title={t('editors.kg.inspector.footer.hideTooltipMulti')}
            >
              <EyeOff className="size-4" />
              {t('editors.kg.inspector.footer.bulkHide', { count: multiNodes.length })}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            className="w-full gap-2 text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 className="size-4" />
            {t('editors.kg.inspector.footer.deleteSelection')}
          </Button>
        </footer>
      )}

      {draft && (
        <footer className="space-y-2 border-t border-border p-3">
          <div className="flex gap-2">
            {draft.kind === 'node' && (
              <Button
                variant="outline"
                size="sm"
                className="flex-1 gap-2"
                onClick={() => {
                  onHideNode(draft.originalId);
                  if (!dirty) {
                    setDraft(null);
                    syncedSigRef.current = null;
                    onClearSelection();
                  }
                }}
                title={t('editors.kg.inspector.footer.hideTooltip')}
              >
                <EyeOff className="size-4" />
                {t('editors.kg.inspector.footer.hide')}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              className="flex-1 gap-2 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="size-4" />
              {t('editors.kg.inspector.footer.delete')}
            </Button>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="flex-1" disabled={!dirty} onClick={discard}>
              {t('editors.kg.inspector.footer.discard')}
            </Button>
            <Button
              variant={applyIsDestructive ? 'destructive' : 'default'}
              size="sm"
              className="flex-1"
              disabled={!dirty}
              onClick={apply}
            >
              {t('editors.kg.inspector.footer.apply')}
            </Button>
          </div>
        </footer>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={t('editors.kg.inspector.confirm.discardTitle')}
        description={t('editors.kg.inspector.confirm.discardDescription')}
        confirmLabel={t('editors.kg.inspector.confirm.discardConfirm')}
        cancelLabel={t('editors.kg.inspector.confirm.discardCancel')}
        variant="danger"
        onConfirm={acceptSwitch}
        onCancel={cancelSwitch}
      />
      <KgDeleteConfirmDialog
        open={deleteOpen}
        nodeCount={deleteTarget.nodeIds.length}
        relationCount={deleteTarget.edgeIds.length}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteOpen(false)}
      />
    </aside>
  );
};
