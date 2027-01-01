import React from 'react';
import { useTranslation } from 'react-i18next';
import { SampleColumn, SampleValue } from './SampleValue';
import { SideScroll } from './SideScroll';

interface TableColumn extends SampleColumn {
  /** Where `data` has the value of the column. */
  field?: string;
}

interface TableComponentProps {
  /** Colour of the header; without one it is the design's. */
  color?: string;
  title?: string;
  /** Shown instead of sample rows. */
  data?: Array<Record<string, any>>;
  showHeader?: boolean;
  striped?: boolean;
  showPagination?: boolean;
  rowsPerPage?: number;
  columns?: TableColumn[];
  actionButtons?: boolean;
  /** Whether it can add a record. */
  canCreate?: boolean;
  /** It shows the one record another one is related to, which the canvas takes as given: there is none to add. */
  single?: boolean;
  searchable?: boolean;
  /** A first column to select a row in. */
  selectRows?: boolean;
  /** The class whose records it shows, as its readers call it; undefined when none is chosen. */
  entity?: string;
  currency?: string;
}

const SAMPLE_ROWS = 5;

/**
 * White or dark text, whichever can be read on a colour: #rrggbb, or rgb() and rgba() on a white page.
 * The same rule as in the generated app (tableData.ts in BESSER).
 */
const textColorOn = (color: string): string => {
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(color)?.slice(1).map((part) => Number.parseInt(part, 16));
  const [red, green, blue, opacity = 1] = hex ?? color.match(/[\d.]+/g)?.map(Number) ?? [];
  const brightness = (red * 0.299 + green * 0.587 + blue * 0.114) * opacity + 255 * (1 - opacity);
  return brightness > 160 ? '#0f172a' : '#ffffff';
};

const buttonStyle: React.CSSProperties = {
  padding: '6px 14px',
  border: '1px solid var(--ds-border, #cbd5e1)',
  borderRadius: '4px',
  background: 'var(--ds-surface, #ffffff)',
  color: 'inherit',
  fontSize: '13px',
  fontWeight: 600,
};

/** Rows are cards on a phone. The rules of TableComponent.css.j2 in BESSER. */
const TABLE_CSS = `
.table-container table { width: 100%; border-collapse: collapse; font-size: 14px; }
.table-container th { padding: 12px; text-align: left; font-weight: 600; }
.table-cell { min-width: 72px; max-width: 320px; padding: 10px 12px; overflow-wrap: break-word; }
.table-cell-short { white-space: nowrap; }
.table-select { width: 1%; padding: 4px 4px 4px 12px; }
.table-row { border-bottom: 1px solid var(--ds-border, #e2e8f0); }
.table-container .table-actions { width: 1%; padding: 4px 8px; }
.table-container td.table-actions { position: sticky; right: 0; background: inherit; }
.table-container td.table-actions::before { content: ""; position: absolute; inset: 0 100% 0 auto; width: 16px; background: inherit; mask-image: linear-gradient(to right, transparent, #000); pointer-events: none; }
.table-actions > div { display: flex; justify-content: center; gap: 2px; }
@media (max-width: 640px) {
  .table-container { padding: 14px !important; }
  .table-container :is(table, thead, tbody, tr, td, th) { display: block; width: auto; }
  .table-container .table-header { display: flex; flex-wrap: wrap; gap: 4px 20px; margin-bottom: 12px; padding: 10px 12px; border-radius: 6px; }
  .table-container th { padding: 0; }
  .table-container th:empty { display: none; }
  .table-row { margin-bottom: 10px; padding: 6px 0; border: 1px solid var(--ds-border, #e2e8f0); border-radius: 8px; }
  .table-container .table-cell {
    display: grid; grid-template-columns: minmax(80px, 28%) minmax(0, 1fr); column-gap: 12px; align-items: baseline;
    max-width: none; padding: 6px 14px; overflow-wrap: anywhere; white-space: normal;
  }
  .table-cell::before { content: attr(data-label); color: var(--ds-muted, #64748b); font-size: 0.93em; }
  .table-select { padding: 8px 14px; }
  .table-container .table-actions { width: auto; padding: 0 8px; }
  .table-container td.table-actions { position: static; }
  .table-container td.table-actions::before { content: none; }
  .table-actions > div { justify-content: flex-end; }
  .table-actions button { min-width: 40px; min-height: 40px; }
}`;

/** Values that stay on one line. */
const ONE_LINE_TYPES = ['int', 'float', 'date', 'datetime', 'time', 'bool'];

const iconButtonStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2px', border: 'none', background: 'none',
};

/** What the canvas shows for a table. It looks like the table of the generated app (TableComponent.tsx.j2 in BESSER). */
export const TableComponent: React.FC<TableComponentProps> = ({
  color,
  title = 'Table Title',
  data = [],
  showHeader = true,
  striped = false,
  showPagination = true,
  rowsPerPage = 5,
  columns = [],
  actionButtons = true,
  canCreate = true,
  single = false,
  searchable = true,
  selectRows = false,
  entity,
  currency,
}) => {
  const { t } = useTranslation();
  const pageSize = Math.max(1, Number(rowsPerPage) || 1);
  const shownColumns: TableColumn[] = columns.length > 0
    ? columns
    : [{ label: t('editors.table.columnLabel') }, { label: t('editors.table.columnValue'), type: 'int' }];
  const rows: (Record<string, any> | null)[] = data.length > 0 ? data : Array(single ? 1 : SAMPLE_ROWS).fill(null);
  const visibleRows = showPagination ? rows.slice(0, pageSize) : rows;

  return (
    <div
      className="table-container"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        alignSelf: 'stretch',
        width: '100%',
        maxWidth: '100%',
        minWidth: 0,
        minHeight: '240px',
        padding: '20px',
        overflowX: 'hidden',
        boxSizing: 'border-box',
        borderRadius: 'var(--ds-radius, 8px)',
        boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
        background: 'var(--ds-surface, #ffffff)',
        color: 'var(--ds-text, #1f2937)',
      }}
    >
      <style>{TABLE_CSS}</style>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 400, fontFamily: 'var(--ds-font-heading, inherit)' }}>{title}</h3>
        <p style={{ margin: 0, color: 'var(--ds-muted, #64748b)', fontSize: '12px' }}>
          {entity ? t('editors.table.previewOf', { entity }) : t('editors.table.previewUnbound', { setting: t('editors.gui.traits.dataSource') })}
        </p>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '8px' }}>
        {searchable && (
          <span
            style={{
              ...buttonStyle, flex: '1 1 180px', maxWidth: '320px', marginRight: 'auto', color: 'var(--ds-muted, #64748b)', fontWeight: 400,
            }}
          >
            {t('editors.table.search')}
          </span>
        )}
        <button type="button" style={{ ...buttonStyle, color: 'var(--ds-muted, #475569)' }}>{t('editors.table.downloadCsv')}</button>
        {actionButtons && canCreate && !single && (
          <button
            type="button"
            style={{
              ...buttonStyle, border: 'none', background: 'var(--ds-primary, linear-gradient(90deg, #2563eb 0%, #1e40af 100%))',
              color: 'var(--ds-on-primary, #ffffff)',
            }}
          >
            {`+ ${entity ? t('editors.table.addEntity', { entity }) : t('editors.table.addRegister')}`}
          </button>
        )}
      </div>

      <SideScroll hint={t('editors.table.scrollSideways')}>
        <table>
          {showHeader && (
            <thead>
              <tr
                className="table-header"
                style={{
                  background: color ? `linear-gradient(${color}, ${color}) #ffffff` : 'var(--ds-table-head, var(--ds-text, #1e293b))',
                  color: color ? textColorOn(color) : 'var(--ds-on-table-head, var(--ds-surface, #ffffff))',
                }}
              >
                {selectRows && <th className="table-select" />}
                {shownColumns.map((column, index) => (
                  <th key={index}>{column.label}</th>
                ))}
                {actionButtons && <th className="table-actions" />}
              </tr>
            </thead>
          )}
          <tbody>
            {visibleRows.map((row, index) => (
              <tr
                key={index}
                className="table-row"
                style={{ background: striped && index % 2 === 1 ? 'var(--ds-background, #f8fafc)' : 'var(--ds-surface, #ffffff)' }}
              >
                {selectRows && (
                  <td className="table-select">
                    <input type="radio" readOnly checked={false} aria-hidden tabIndex={-1} style={{ display: 'block', width: '16px', height: '16px', margin: 0 }} />
                  </td>
                )}
                {shownColumns.map((column, columnIndex) => (
                  <td
                    key={columnIndex}
                    className={ONE_LINE_TYPES.includes(column.type ?? '') ? 'table-cell table-cell-short' : 'table-cell'}
                    data-label={column.label}
                  >
                    {row ? row[column.field ?? ''] ?? '' : <SampleValue column={column} index={index} currency={currency} />}
                  </td>
                ))}
                {actionButtons && (
                  <td className="table-actions">
                    <div>
                      <button type="button" style={iconButtonStyle} title={t('editors.table.edit')} aria-label={t('editors.table.editRow')}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f59e42" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>
                      </button>
                      <button type="button" style={iconButtonStyle} title={t('editors.table.remove')} aria-label={t('editors.table.removeRow')}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m5 0V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </SideScroll>

      {showPagination && (
        <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--ds-muted, #64748b)', fontSize: '13px' }}>
          <span>{t('editors.table.showingRows', { visible: visibleRows.length, total: rows.length })}</span>
          <span>{t('editors.table.rowsPerPage', { count: pageSize })}</span>
        </div>
      )}
    </div>
  );
};
