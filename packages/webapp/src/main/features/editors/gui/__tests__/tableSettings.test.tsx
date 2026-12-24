/** The settings of a table and a card list: what they offer, store, forget and undo. */
import grapesjs, { type Component, type Editor } from 'grapesjs';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultProject } from '../../../../shared/types/project';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { registerButtonComponent } from '../component-registrars/registerButtonComponent';
import { registerCardListComponent } from '../component-registrars/registerCardListComponent';
import { registerChartComponent } from '../component-registrars/registerChartComponent';
import { registerMetricCardComponent } from '../component-registrars/registerMetricCardComponent';
import { dropFormerTableHeight, needsRowSelection, registerTableComponent } from '../component-registrars/registerTableComponent';
import { getChartConfigs } from '../configs/chartConfigs';
import { getMetricCardConfig } from '../configs/metricCardConfigs';
import { getTableConfig } from '../configs/tableConfig';
import { getMethodsByClassId } from '../diagram-helpers';
import { getGuiCurrency } from '../setup/setupGuiCurrency';
import registerColumnsManagerTrait from '../traits/registerColumnsManagerTrait';
import { formatsFor, formulaProblem, type TableColumn } from '../utils/columnEdits';
import { showsOneRecord } from '../utils/recordSettings';
import { CardListPreview } from '../widgets/CardListPreview';
import { TableComponent } from '../widgets/TableComponent';
// The generators' tests have a copy: tests/generators/react/formula_cases.json
import formulaCases from './formula_cases.json';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

const attribute = (name: string, attributeType = 'str') => ({ id: `a-${name}`, name, attributeType });
const node = (id: string, name: string, attributes: object[], more: object = {}) =>
  ({ id, type: 'class', data: { name, methods: [], attributes, ...more } });
const edge = (id: string, type: string, source: string, target: string, data: object = {}) => ({ id, type, source, target, data });

const CLINIC = {
  version: '4.0.0', type: 'ClassDiagram',
  nodes: [
    node('c-visit', 'Visit', [attribute('minutes', 'int'), attribute('cost', 'float'), attribute('note'), attribute('state', 'State')], {
      methods: [
        { id: 'm-close', name: 'close', attributeType: 'any', parameters: [] },
        { id: 'm-total', name: 'total', attributeType: 'float', parameters: [] },
        { id: 'm-all', name: 'close_all', implementationType: 'code', code: 'def close_all(database):\n    pass', parameters: [] },
      ],
    }),
    node('c-check', 'Check_up', [attribute('depth', 'int')]),
    node('c-room', 'Room', [attribute('floor', 'int'), attribute('name')]),
    node('c-patient', 'Patient', [attribute('name')]),
    node('e-state', 'State', [{ id: 'l1', name: 'planned' }, { id: 'l2', name: 'done' }], { stereotype: 'Enumeration' }),
  ],
  edges: [
    edge('e1', 'ClassInheritance', 'c-check', 'c-visit'),
    edge('e2', 'ClassBidirectional', 'c-visit', 'c-room', { sourceRole: 'main_visits', targetRole: 'main_room', sourceMultiplicity: '0..*', targetMultiplicity: '1' }),
    edge('e3', 'ClassBidirectional', 'c-visit', 'c-room', { sourceRole: 'backup_visits', targetRole: 'backup_room', sourceMultiplicity: '0..*', targetMultiplicity: '1' }),
    edge('e4', 'ClassBidirectional', 'c-visit', 'c-patient', { sourceRole: 'visits', targetRole: 'patient', sourceMultiplicity: '0..*', targetMultiplicity: '1' }),
  ],
};

let editor: Editor;

beforeEach(() => {
  const project = createDefaultProject('Test', '', 'user');
  project.diagrams.ClassDiagram = [{ id: 'cd', title: 'Classes', lastUpdate: '', model: CLINIC as never }];
  vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockReturnValue(project);
  editor = grapesjs.init({ headless: true, storageManager: false });
  registerTableComponent(editor, getTableConfig());
  registerCardListComponent(editor);
  registerButtonComponent(editor);
  getChartConfigs().forEach((config) => registerChartComponent(editor, config));
  registerMetricCardComponent(editor, getMetricCardConfig());
});

afterEach(() => {
  editor.destroy();
  vi.restoreAllMocks();
});

const nextTask = () => new Promise((resolve) => { setTimeout(resolve, 0); });
const add = (type: string, attributes: Record<string, unknown> = {}): Component =>
  editor.addComponents({ type, attributes } as never)[0];
const optionsOf = (component: Component, name: string): string[] =>
  component.getTrait(name).getOptions().map((option: any) => option.id ?? option.value);
const columnsOf = (component: Component): TableColumn[] => component.get('columns' as never) as TableColumn[];

it('a table is as high as its rows, also one that still has the former default height', () => {
  const table = (style?: object) => editor.addComponents({ type: 'table', ...(style && { style }) } as never)[0];
  const [added, former, chosen] = [table(), table({ width: '100%', 'min-height': '400px' }), table({ 'min-height': '500px' })];
  editor.UndoManager.clear();
  dropFormerTableHeight(editor);
  expect([added, former, chosen].map((one) => one.getStyle()['min-height'])).toEqual([undefined, undefined, '500px']);
  expect(editor.UndoManager.hasUndo()).toBe(false);
});

/** The columns panel of a table, as the settings panel shows it. */
function openPanel(table: Component) {
  let trait: any;
  vi.spyOn(editor.TraitManager, 'addType').mockImplementation(((_name: string, definition: unknown) => { trait = definition; }) as never);
  registerColumnsManagerTrait(editor);
  const el: HTMLElement = trait.createInput({ component: table });
  document.body.replaceChildren(el);
  table.on('change:columns', () => trait.onUpdate({ elInput: el }));
  const control = <T extends HTMLElement>(label: string) =>
    [...el.querySelectorAll('label')].find((item) => item.firstChild?.textContent === label)?.querySelector<T>('input, select') as T;
  return {
    el,
    control,
    labels: () => [...el.querySelectorAll('.column-row-name')].map((name) => name.textContent),
    press: (name: string) => el.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!.click(),
    open: (index: number) => el.querySelectorAll<HTMLButtonElement>('.column-row-toggle')[index].click(),
    choose: (label: string, value: string) => {
      const select = control<HTMLSelectElement>(label);
      select.value = value;
      expect(select.value).toBe(value);
      select.dispatchEvent(new Event('change', { bubbles: true }));
    },
    type: (label: string, text: string) => {
      const input = control<HTMLInputElement>(label);
      input.focus();
      [...text].forEach((_, i) => {
        input.value = text.slice(0, i + 1);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      return input;
    },
  };
}

describe('the columns of a table', () => {
  const NAME = { field: 'note', label: 'Note', columnType: 'field' };

  it('store the end a relation column follows, and an attribute that names the record', () => {
    const table = add('table', { 'data-source': 'c-visit', columns: [NAME] });
    const panel = openPanel(table);

    panel.press('Add Column');
    panel.choose('What it shows', 'lookup');
    expect(panel.el.querySelector('.column-hint')?.textContent).toContain('leaves this column out');
    // Both lead to a room: the class alone does not tell them apart
    panel.choose('Relation', 'backup_room');

    expect(columnsOf(table)[1]).toEqual({
      label: 'Backup room', columnType: 'lookup', field: 'backup_room', lookupEntity: 'c-room', lookupField: 'name', lookupFieldId: 'a-name',
    });
    expect(panel.control<HTMLSelectElement>('Relation').value).toBe('backup_room');
    panel.choose('Relation', 'patient');
    expect(columnsOf(table)[1]).toMatchObject({ label: 'Patient', field: 'patient', lookupEntity: 'c-patient' });
    expect(table.getAttributes().columns).toEqual(columnsOf(table));
  });

  it('read a relation column of an older project, which names only the class', () => {
    const table = add('table', { 'data-source': 'c-visit', columns: [{ label: 'P', columnType: 'lookup', field: '', lookupEntity: 'c-patient', lookupField: 'name' }] });
    const panel = openPanel(table);
    panel.open(0);
    expect(panel.control<HTMLSelectElement>('Relation').value).toBe('patient');
    expect(panel.el.querySelector('.column-hint')).toBeNull();
  });

  it('keep a heading that was typed, and replace an automatic one', () => {
    const table = add('table', { 'data-source': 'c-visit', columns: [{ field: 'minutes', label: 'Minutes', columnType: 'field' }] });
    const panel = openPanel(table);
    panel.open(0);
    panel.choose('What it shows', 'lookup');
    panel.choose('Relation', 'patient');
    expect(columnsOf(table)[0].label).toBe('Patient');

    panel.type('Heading', 'Who').dispatchEvent(new Event('change'));
    expect(panel.labels()).toEqual(['Who']);
    panel.choose('Relation', 'main_room');
    panel.choose('What it shows', 'field');
    panel.choose('Attribute', 'a-cost');
    expect(columnsOf(table)[0]).toEqual({ label: 'Who', columnType: 'field', field: 'cost', fieldId: 'a-cost' });
  });

  it('let a formula be typed without losing the box, as one undo step', async () => {
    const table = add('table', { 'data-source': 'c-visit', columns: [NAME] });
    const panel = openPanel(table);
    panel.press('Add Column');
    panel.choose('What it shows', 'expression');
    await nextTask();

    const input = panel.type('Calcu\u00adlation', 'cost * 2');
    expect(document.activeElement).toBe(input);
    expect((table.getAttributes().columns as unknown as TableColumn[])[1].expression).toBe('cost * 2');
    await nextTask();
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await nextTask();

    editor.UndoManager.undo();
    expect(columnsOf(table)[1].expression).toBe('');
  });

  it('say what is wrong with a formula', () => {
    const problems = { 'cost * 2': undefined, '-(cost + minutes) / 2.5': undefined, '': undefined, 'price * 2': { unknown: 'price' },
      'note + 1': { unknown: 'note' }, 'cost *': 'syntax', 'cost minutes': 'syntax', '(cost': 'syntax', 'cost; 1': 'syntax' };
    expect(Object.fromEntries(Object.keys(problems).map((formula) => [formula, formulaProblem(formula, 'c-visit')]))).toEqual(problems);
  });

  it.each(formulaCases)('take the formula "$formula" when the app calculates it: $ok', ({ formula, ok }) => {
    expect(formulaProblem(formula, 'c-visit') === undefined).toBe(ok);
  });

  it('come back with one undo after one is removed', async () => {
    const columns = [NAME, { field: 'cost', label: 'Cost', columnType: 'field' }];
    const table = add('table', { 'data-source': 'c-visit', columns });
    const panel = openPanel(table);
    await nextTask();

    panel.press('Remove the column Note');
    expect(panel.labels()).toEqual(['Cost']);
    await nextTask();
    editor.UndoManager.undo();

    expect(columnsOf(table)).toEqual(columns);
    expect(table.getAttributes().columns).toEqual(columns);
    expect(panel.labels()).toEqual(['Note', 'Cost']);
    // The next change starts from the restored list
    panel.open(1);
    panel.press('Move up');
    expect(columnsOf(table).map(({ label }) => label)).toEqual(['Cost', 'Note']);
    // Which row is open is no part of the project
    expect(JSON.stringify(editor.getProjectData())).not.toContain('_expanded');
  });

  it('offer the formats that suit their attribute, and drop one that no longer does', () => {
    const formats = (column: object) => formatsFor({ label: '', ...column }, 'c-visit');
    expect(formats({ field: 'cost' })).toEqual(['auto', 'number', 'currency', 'percent']);
    expect(formats({ field: 'note' })).toEqual(['auto', 'badge', 'link', 'image']);
    expect(formats({ field: 'state' })).toEqual(['auto', 'badge']);
    expect(formats({ columnType: 'lookup', field: 'main_room', lookupField: 'floor' })).toContain('currency');

    const table = add('table', { 'data-source': 'c-visit', columns: [{ field: 'cost', label: 'Cost', columnType: 'field' }] });
    const panel = openPanel(table);
    panel.open(0);
    panel.choose('Shown as', 'currency');
    expect(columnsOf(table)[0].format).toBe('currency');
    // The currency is the one of the app, and is chosen where the amount is
    const redrawn = vi.spyOn(table as any, 'renderReactTable');
    panel.choose('Currency', 'EUR');
    expect(redrawn).toHaveBeenCalled();
    expect(getGuiCurrency(editor)).toBe('EUR');
    expect(columnsOf(table)[0]).not.toHaveProperty('currency');
    panel.choose('Attribute', 'a-state');
    expect(columnsOf(table)[0]).toEqual({ label: 'State', columnType: 'field', field: 'state', fieldId: 'a-state' });
  });
});

describe('the settings of a table', () => {
  it('start with what it shows', () => {
    const names = add('table').getTraits().map((trait) => trait.getName());
    expect(names.slice(0, 4)).toEqual(['data-source', 'chart-title', 'columns', 'filter']);
    expect(names).not.toContain('label-field');
  });

  it('store only what was chosen, and 10 rows a page', () => {
    const attributes = editor.addComponents(editor.Blocks.get('table')!.getContent() as never)[0].getAttributes();
    for (const name of ['chart-color', 'sort-field', 'sort-direction', 'row-screen', 'context-end', 'searchable', 'filter']) {
      expect(attributes).not.toHaveProperty(name);
    }
    expect(attributes['rows-per-page']).toBe(10);
    // What the app shows for a table saved without the setting
    expect(add('table', { 'data-source': 'c-visit' }).getAttributes()['rows-per-page']).toBe(5);
  });

  it('store a start order, and forget it when it is cleared', () => {
    const table = add('table', { 'data-source': 'c-visit' });
    table.getTrait('sort-field').setValue('a-cost');
    table.getTrait('sort-direction').setValue('desc');
    expect(table.getAttributes()).toMatchObject({ 'sort-field': 'a-cost', 'sort-direction': 'desc' });
    table.getTrait('sort-field').setValue('');
    expect(table.getAttributes()).not.toHaveProperty('sort-field');
  });

  it('show an attribute the assistant stored by its name', () => {
    const table = add('table', { 'data-source': 'c-visit', 'sort-field': 'cost' });
    expect(optionsOf(table, 'sort-field')).toEqual(['', 'a-minutes', 'cost', 'a-note', 'a-state']);
    expect(table.getAttributes()['sort-field']).toBe('cost');
  });

  it('show text "false" as a box that is not ticked', () => {
    const table = add('table', { 'striped-rows': 'false', 'show-pagination': 'true', searchable: 'false' });
    expect([table.get('striped-rows' as never), table.get('show-pagination' as never), table.get('searchable' as never)]).toEqual([false, true, false]);
    expect(add('bar-chart', { stacked: 'false' }).get('stacked' as never)).toBe(false);
    table.getTrait('striped-rows').setValue(true);
    expect(table.getAttributes()['striped-rows']).toBe(true);
  });

  it('are kept when a project is loaded, also when they name something unknown', () => {
    const attributes = { 'data-source': 'c-visit', columns: [{ field: 'gone', label: 'Gone', columnType: 'field' }],
      'sort-field': 'a-gone', 'row-screen': 'page:gone', filter: 'gone = 1' };
    expect(add('table', attributes).getAttributes()).toMatchObject(attributes);
  });

  it('forget what another class does not have, and come back with one undo', async () => {
    const own = { 'data-source': 'c-visit', 'sort-field': 'a-cost', filter: 'cost > 5',
      columns: [{ field: 'cost', label: 'Price', columnType: 'field' }] };
    const table = add('table', own);
    await nextTask();
    table.set('data-source' as never, 'c-room' as never);

    expect(table.getAttributes()).not.toHaveProperty('sort-field');
    expect(table.getAttributes()).not.toHaveProperty('filter');
    expect(columnsOf(table).map(({ field }) => field)).toEqual(expect.arrayContaining(['floor', 'name']));
    await nextTask();
    editor.UndoManager.undo();
    expect(table.getAttributes()).toMatchObject(own);
    await nextTask();

    // A subclass has the same attributes: nothing to forget
    table.set('data-source' as never, 'c-check' as never);
    expect(table.getAttributes()).toMatchObject({ ...own, 'data-source': 'c-check' });
  });

  it('offer the record pages of the class, and on one of them the related records', () => {
    editor.Pages.add({ id: 'patient', name: 'Patient', record_class: 'c-patient' } as never);
    const visit = editor.Pages.add({ id: 'visit', name: 'Visit', record_class: 'Visit' } as never)!;
    const table = add('table', { 'data-source': 'c-visit' });
    expect(optionsOf(table, 'row-screen')).toEqual(['', 'page:visit']);
    expect(optionsOf(table, 'context-end')).toEqual(['']);

    const rooms = visit.getMainComponent().append({ type: 'table', attributes: { 'data-source': 'c-room' } } as never)[0];
    expect(optionsOf(rooms, 'context-end')).toEqual(['', 'main_room', 'backup_room']);
    rooms.getTrait('context-end').setValue('backup_room');
    expect(rooms.getAttributes()['context-end']).toBe('backup_room');
  });

  it('know that a relation of a record page leads to one record', () => {
    const visit = editor.Pages.add({ id: 'visit', name: 'Visit', record_class: 'Visit' } as never)!;
    const rooms = visit.getMainComponent().append({ type: 'table', attributes: { 'data-source': 'c-room' } } as never)[0];
    expect(showsOneRecord(rooms, editor)).toBe(false);
    rooms.addAttributes({ 'context-end': 'main_room' });
    expect(showsOneRecord(rooms, editor)).toBe(true);
  });
});

describe('a class that is stored by its name, as in imported code', () => {
  it('gives a table the same preview, columns and choices as its id', () => {
    const table = add('table', { 'data-source': 'Visit', columns: [{ field: 'cost', label: 'Cost', columnType: 'field' }] });
    expect(table.getAttributes()['data-source']).toBe('c-visit');
    expect(optionsOf(table, 'sort-field')).toContain('a-cost');
    const panel = openPanel(table);
    panel.open(0);
    expect(panel.control<HTMLSelectElement>('Attribute').value).toBe('a-cost');
    expect(panel.el.querySelector('.column-hint')).toBeNull();
  });

  it('gives a card list its choices, and a button its table', () => {
    expect(optionsOf(add('card-list', { 'data-source': 'Room' }), 'title-field')).toEqual(['', 'a-floor', 'a-name']);
    add('table', { id: 'visits', 'data-source': 'Visit' });
    const button = add('action-button');
    button.set('action-type' as never, 'run-method' as never);
    button.set('method-class' as never, 'c-visit' as never);
    button.set('method' as never, 'm-close' as never);
    expect(optionsOf(button, 'instance-source')).toEqual(['', 'visits']);
  });

  it('stays as it is when the diagram has no such class', () => {
    expect(add('table', { 'data-source': 'Gone' }).getAttributes()['data-source']).toBe('Gone');
    expect(add('table').getAttributes()).not.toHaveProperty('data-source');
  });
});

describe('the settings of a card list', () => {
  it('name attributes of its class', () => {
    const cards = add('card-list');
    cards.getTrait('data-source').setValue('c-room');
    expect(optionsOf(cards, 'title-field')).toEqual(['', 'a-floor', 'a-name']);
    cards.getTrait('title-field').setValue('a-name');
    cards.set('filter' as never, 'floor > 2' as never);
    expect(cards.getAttributes()).toMatchObject({ layout: 'cards', 'title-field': 'a-name', filter: 'floor > 2' });
    cards.getTrait('data-source').setValue('c-visit');
    expect(cards.getAttributes()).not.toHaveProperty('title-field');
  });
});

describe('a method button', () => {
  it('takes its record from a table of the class of its method', () => {
    add('table', { id: 'rooms', 'data-source': 'c-room', 'chart-title': 'Rooms' });
    add('table', { id: 'checks', 'data-source': 'c-check', 'chart-title': 'Check-ups' });
    const button = add('action-button');
    button.set('action-type' as never, 'run-method' as never);
    button.set('method-class' as never, 'c-visit' as never);
    button.set('method' as never, 'm-close' as never);

    expect(optionsOf(button, 'instance-source')).toEqual(['', 'checks']);
    expect(button.getAttributes()).toMatchObject({ 'data-instance-source': 'checks', 'data-method-name': 'm-close' });

    // Runs on the class, not on a record
    button.set('method' as never, 'm-all' as never);
    expect(button.getTrait('instance-source')).toBeFalsy();
    expect(button.get('instance-source' as never)).toBe('');
  });

  it('makes its table show a column to select a row in, once a click on a row opens a page', () => {
    const table = add('table', { id: 'visits', 'data-source': 'c-visit' });
    const button = add('action-button');
    for (const [name, value] of [['action-type', 'run-method'], ['method-class', 'c-visit'], ['method', 'm-close']]) {
      button.set(name as never, value as never);
    }
    expect(needsRowSelection(table)).toBe(false);
    table.addAttributes({ 'row-screen': 'page:visit' });
    expect(needsRowSelection(table)).toBe(true);
    expect(needsRowSelection(add('table', { id: 'others', 'data-source': 'c-visit', 'row-screen': 'page:visit' }))).toBe(false);
  });

  it('knows which methods give something back', () => {
    expect(getMethodsByClassId('c-visit').map(({ name, returnsValue, isClassLevel }) => [name, returnsValue, isClassLevel])).toEqual([
      ['close', false, false], ['total', true, false], ['close_all', false, true],
    ]);
  });
});

describe('the previews', () => {
  const COLUMNS = [
    { label: 'Cost', type: 'float', format: 'currency' }, { label: 'State', type: 'State', options: ['planned', 'done'], format: 'badge' },
    { label: 'Paid', type: 'bool' }, { label: 'Note' },
  ];

  it('show values as the app does', () => {
    render(<TableComponent title="Visits" entity="Visit" columns={COLUMNS} currency="EUR" />);
    const cells = screen.getAllByRole('cell').slice(0, 4).map((cell) => cell.textContent);
    expect(cells).toEqual(['€12.50', 'Planned', 'Yes', 'Note 1']);
    expect(screen.getByText(/The app shows your records: Visit/)).toBeTruthy();
    expect(screen.getByText('Search')).toBeTruthy();
  });

  it('ask for a class only while none is chosen', () => {
    render(<TableComponent searchable={false} />);
    expect(screen.getByText(/Choose a class under/)).toBeTruthy();
    expect(screen.queryByText('Search')).toBeNull();
  });

  it('keep the text of a light header readable', () => {
    render(<TableComponent color="#fde68a" columns={COLUMNS} />);
    expect(screen.getByRole('columnheader', { name: 'Cost' }).parentElement!.style.color).toBe('rgb(15, 23, 42)');
  });

  it.each([
    ['rgba(246,243,229,0.5)', 'rgb(15, 23, 42)'], ['rgba(0, 0, 0, 0.1)', 'rgb(15, 23, 42)'],
    ['rgba(30,41,59,0.9)', 'rgb(255, 255, 255)'], ['#1e293b', 'rgb(255, 255, 255)'],
  ])('keep the text readable on the header colour %s', (color, text) => {
    render(<TableComponent color={color} columns={COLUMNS} />);
    expect(screen.getByRole('columnheader', { name: 'Cost' }).parentElement!.style.color).toBe(text);
  });

  it('show the column to select a row in, which the app adds beside rows that open a page', () => {
    const { container } = render(<TableComponent columns={COLUMNS} selectRows />);
    expect(container.querySelectorAll('input[type="radio"]')).toHaveLength(5);
  });

  it('keep numbers on one line and the row buttons in view, and name each value for the cards on a phone', () => {
    const { container } = render(<TableComponent columns={COLUMNS} actionButtons />);
    const cells = [...container.querySelectorAll<HTMLElement>('tbody tr:first-child td')];
    expect(getComputedStyle(cells[0]).whiteSpace).toBe('nowrap');
    expect(getComputedStyle(cells[cells.length - 1]).position).toBe('sticky');
    expect(cells.slice(0, 4).map((cell) => cell.dataset.label)).toEqual(['Cost', 'State', 'Paid', 'Note']);
  });

  it('offer Add only where the app does', () => {
    const { container, rerender } = render(<TableComponent entity="Library" columns={COLUMNS} />);
    expect(screen.getByRole('button', { name: '+ Add Library' })).toBeTruthy();
    rerender(<TableComponent entity="Library" columns={COLUMNS} canCreate={false} />);
    expect(screen.queryByRole('button', { name: /Add Library/ })).toBeNull();
    // A book has one library
    rerender(<TableComponent entity="Library" columns={COLUMNS} single />);
    expect(screen.queryByRole('button', { name: /Add Library/ })).toBeNull();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
  });

  it('show a card list with the chosen attributes', () => {
    render(<CardListPreview entity="Room" layout="list" title={{ label: 'Name' }} badge={{ label: 'Floor', type: 'int' }} />);
    expect(screen.getByText('Name 2')).toBeTruthy();
    expect(screen.getByText('20')).toBeTruthy();
  });
});
