import React from 'react';
import ReactDOM from 'react-dom/client';
import i18n from '@/main/shared/i18n';
import type { Component, Editor } from 'grapesjs';
import { TableConfig } from '../configs/tableConfig';
import { descendants } from '../defaultScreens';
import { getClassMetadata, getEnumerationValues, isAbstractClass } from '../diagram-helpers';
import { CURRENCY_CHANGED, getGuiCurrency } from '../setup/setupGuiCurrency';
import { columnsFit, readColumns, shownAttribute, type TableColumn } from '../utils/columnEdits';
import { readableLabel } from '../../../../shared/utils/displayNames';
import { bindTraits, offerRecordChoices, showsOneRecord } from '../utils/recordSettings';
import { defaultTableColumns, recordColumns } from '../utils/tableColumns';
import { isOn } from '../utils/traitValues';
import { unmountReactRootLater } from './unmountReactRootLater';

/** The header colour older versions stored on every table: not a choice, so it gives the colour of the design. */
const OLD_DEFAULT_COLOR = '#2c3e50';

const ATTRIBUTE_TRAITS = ['sort-field'];

/** Whether a click on a row opens a page while a button beside the table works on the row that is selected. */
export const needsRowSelection = (table: Component): boolean => {
  const { id = table.getId(), 'row-screen': rowScreen } = table.getAttributes();
  return Boolean(rowScreen) && descendants(table.closestType('wrapper') ?? table).some((component) => {
    const { 'data-instance-source': source, 'data-action-type': action } = component.getAttributes();
    return source === id && action !== 'create';
  });
};

/**
 * Build table props from attributes
 */
const buildTableProps = (attrs: Record<string, any>, config: TableConfig, currency: string) => {
  const classId = attrs['data-source'] || '';
  const classMetadata = classId ? getClassMetadata(classId) : undefined;
  const stored = readColumns(attrs['columns']);
  // Without chosen columns the app shows everything a record has
  const columns: TableColumn[] = stored.length > 0 || !classMetadata ? stored : recordColumns(classId);
  const rowsPerPage = Number(attrs['rows-per-page']);

  return {
    // An emptied title is no title
    title: attrs['chart-title'] ?? config.defaultTitle,
    color: attrs['chart-color'] === OLD_DEFAULT_COLOR ? undefined : attrs['chart-color'] || undefined,
    showHeader: isOn(attrs['show-header'], true),
    striped: isOn(attrs['striped-rows']),
    showPagination: isOn(attrs['show-pagination'], true),
    actionButtons: isOn(attrs['action-buttons'], true),
    // The records of an abstract class are made as one of its subclasses
    canCreate: !isAbstractClass(classId),
    searchable: isOn(attrs['searchable'], true),
    rowsPerPage: rowsPerPage > 0 ? rowsPerPage : 5,
    columns: columns.map((column) => {
      const type = shownAttribute(column, classId)?.type ?? (column.columnType === 'expression' ? 'float' : 'str');
      return {
        label: column.label || readableLabel(column.field ?? ''),
        type,
        format: column.format,
        options: getEnumerationValues(type),
      };
    }),
    // Not the stored id of a class that was deleted
    entity: classMetadata && readableLabel(classMetadata.name),
    currency,
  };
};

/** Tables were 400px high at least by default: empty space below a few rows. The generated app leaves it out too. */
export function dropFormerTableHeight(editor: Editor): void {
  const tables = editor.Pages.getAll().flatMap((page) => page.getMainComponent()?.findType('table') ?? []);
  editor.UndoManager.skip(() => tables.filter((table) => table.getStyle()['min-height'] === '400px')
    .forEach((table) => table.removeStyle('min-height')));
}

/**
 * Register a table component in the GrapesJS editor
 * @param editor - GrapesJS editor instance
 * @param config - Table configuration
 */
export const registerTableComponent = (editor: Editor, config: TableConfig) => {
  editor.Components.addType(config.id, {
    model: {
      defaults: {
        name: i18n.t(`editors.gui.blocks.${config.id}`),
        tagName: 'div',
        draggable: true,
        droppable: false,
        attributes: { class: `${config.id}-component` },
        style: {
          width: '100%',
        },
        searchable: true,
      },
      init(this: any) {
        this.get('traits').reset(config.traits);
        bindTraits(this, config.traits, (classId) => {
          offerRecordChoices(editor, this, ATTRIBUTE_TRAITS, true);
          // An undo brings the class and its columns back together, and those fit
          if (!columnsFit(readColumns(this.get('columns')), classId)) this.set('columns', defaultTableColumns(classId));
        });
        offerRecordChoices(editor, this, ATTRIBUTE_TRAITS);

        this.on('change:attributes', () => this.renderReactTable());
      },
      renderReactTable(this: any) {
        this.getView()?.renderTable();
      },
    },
    view: {
      renderTable(this: any) {
        this.__reactRoot ??= ReactDOM.createRoot(this.el);
        const props = {
          ...buildTableProps(this.model.get('attributes') || {}, config, getGuiCurrency(editor)),
          selectRows: needsRowSelection(this.model),
          single: showsOneRecord(this.model, editor),
        };
        this.__reactRoot.render(React.createElement(config.component, props));
      },
      onRender(this: any) {
        this.renderTable();
      },
      removed() {
        unmountReactRootLater(this as any);
      },
    } as any,
    isComponent: (el: any) => {
      if (el.classList && el.classList.contains(`${config.id}-component`)) {
        return { type: config.id };
      }
    },
  });

  editor.on(CURRENCY_CHANGED, () => editor.Pages.getAll().forEach((page) =>
    page.getMainComponent().findType(config.id).forEach((table: any) => table.renderReactTable())));

  editor.on('component:selected', (component: Component) => {
    if (component?.get('type') !== config.id) return;
    offerRecordChoices(editor, component, ATTRIBUTE_TRAITS);
    (component as any).renderReactTable();
  });

  // Add block to Block Manager
  editor.BlockManager.add(config.id, {
    label: config.label,
    category: `Basic`,
    // A table saved without the setting keeps the 5 rows the app shows for it
    content: { type: config.id, attributes: { 'rows-per-page': 10 } },
    media: config.icon,
  });
};
