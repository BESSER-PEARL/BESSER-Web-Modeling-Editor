import React from 'react';
import { useTranslation } from 'react-i18next';
import { SampleColumn, SampleValue } from './SampleValue';

interface CardListPreviewProps {
  /** Name of the class whose records it shows; undefined when none is chosen. */
  entity?: string;
  layout?: 'cards' | 'list';
  title?: SampleColumn;
  subtitle?: SampleColumn;
  badge?: SampleColumn;
  image?: SampleColumn;
  /** Whether the app has a search box above the records. */
  searchable?: boolean;
}

const BORDER = '1px solid var(--ds-border, #e2e8f0)';

/** What the canvas shows for a card list. It looks like the one of the generated app (CardListBlock.css in BESSER). */
export const CardListPreview: React.FC<CardListPreviewProps> = ({ entity, layout, title, subtitle, badge, image, searchable }) => {
  const { t } = useTranslation();
  const asRows = layout === 'list';
  return (
    <div style={{ color: 'var(--ds-text, #1f2937)' }}>
      <p style={{ margin: '0 0 8px', color: 'var(--ds-muted, #64748b)', fontSize: '12px' }}>
        {entity ? t('editors.table.previewOf', { entity }) : t('editors.table.previewUnbound', { setting: t('editors.gui.traits.dataSource') })}
      </p>
      {searchable && (
        // The look of .card-list-search of the generated app; nothing can be typed on the canvas
        <div
          data-testid="card-list-search"
          style={{
            maxWidth: 320, minHeight: 40, margin: '0 0 16px', padding: '6px 12px', boxSizing: 'border-box',
            display: 'flex', alignItems: 'center', border: BORDER, borderRadius: 6,
            background: 'var(--ds-surface, #ffffff)', color: 'var(--ds-muted, #64748b)',
          }}
        >
          {t('editors.table.search')}
        </div>
      )}
      <div
        style={asRows
          ? { border: BORDER, borderRadius: 'var(--ds-radius, 8px)', overflow: 'hidden' }
          : { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(240px, 100%), 1fr))', gap: 'var(--ds-space-md, 16px)' }}
      >
        {[0, 1, 2].map((index) => (
          <div
            key={index}
            style={{
              display: 'flex',
              flexDirection: asRows ? 'row' : 'column',
              alignItems: asRows ? 'center' : 'flex-start',
              gap: '12px',
              padding: '14px 16px',
              overflow: 'hidden',
              background: 'var(--ds-surface, #ffffff)',
              ...(asRows ? { borderTop: index > 0 ? BORDER : 'none' } : { border: BORDER, borderRadius: 'var(--ds-radius, 8px)' }),
            }}
          >
            {image && (
              <div
                role="img"
                aria-label={image.label}
                style={{
                  flex: 'none',
                  background: '#cbd5e1',
                  ...(asRows
                    ? { width: 48, height: 48, borderRadius: 6 }
                    : { width: 'calc(100% + 32px)', height: 140, margin: '-14px -16px 0' }),
                }}
              />
            )}
            <div style={{ flex: '1 1 auto', minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>
                {title ? <SampleValue column={title} index={index} /> : `${entity ?? t('editors.table.record')} ${index + 1}`}
              </div>
              {subtitle && (
                <div style={{ color: 'var(--ds-muted, #64748b)', fontSize: '0.9em' }}><SampleValue column={subtitle} index={index} /></div>
              )}
            </div>
            {badge && <SampleValue column={{ ...badge, format: 'badge' }} index={index} />}
          </div>
        ))}
      </div>
    </div>
  );
};
