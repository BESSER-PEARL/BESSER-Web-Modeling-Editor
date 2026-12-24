import React from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { KG_DRAG_MIME, KG_NODE_TYPES, type ConnectMode } from './types';
import { nodeTypeDescription, nodeTypeLabel } from './i18n-keys';
import { KgShapeIcon } from './KgShapeIcon';

interface Props {
  connectMode: ConnectMode;
  onConnectModeChange: (mode: ConnectMode) => void;
}

/** Left-side palette of draggable KG node kinds. Users drag an item onto the
 *  Cytoscape canvas; the canvas reads the MIME payload on `drop` and creates
 *  the corresponding node at the cursor's graph position. Below them, a
 *  labelled Add relation toggle, the same mode as the controls bar's link icon. */
export const KnowledgeGraphPalette: React.FC<Props> = ({ connectMode, onConnectModeChange }) => {
  const { t } = useTranslation();
  const isConnecting = connectMode === 'connect';
  return (
    <aside className="flex shrink-0 flex-col gap-2 p-3">
      <div className="bp-section-title besser-sidebar__section-title">
        {t('editors.kg.palette.heading')}
      </div>
      {KG_NODE_TYPES.map((item) => (
        <div
          key={item.type}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(KG_DRAG_MIME, item.type);
            e.dataTransfer.effectAllowed = 'copy';
          }}
          className="besser-palette-item flex items-center gap-2 border border-border/50 bg-background px-2 py-1.5 text-sm active:cursor-grabbing"
          title={nodeTypeDescription(t, item)}
        >
          <span className="inline-flex h-5 w-6 shrink-0 items-center justify-center">
            <KgShapeIcon type={item.type} size={20} />
          </span>
          <span className="font-medium">{nodeTypeLabel(t, item)}</span>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-pressed={isConnecting}
        onClick={() => onConnectModeChange(isConnecting ? 'off' : 'connect')}
        title={t('editors.kg.toolbar.addRelationTooltip')}
        className={`mt-1 h-8 justify-start px-2 ${isConnecting ? 'border-brand bg-brand/10 text-brand hover:bg-brand/15 hover:text-brand' : ''}`}
      >
        <span className="inline-flex h-5 w-6 shrink-0 items-center justify-center">
          <Link2 className="size-4" strokeWidth={2.25} />
        </span>
        {t('editors.kg.toolbar.addRelation')}
      </Button>
      <div className="mt-2 text-[11px] leading-snug text-muted-foreground">
        <Trans
          i18nKey="editors.kg.palette.hint"
          values={{ addRelation: t('editors.kg.toolbar.addRelation') }}
          components={{ action: <span className="font-medium" /> }}
        />{' '}
        {t('editors.kg.palette.canvasHint')}
      </div>
    </aside>
  );
};
