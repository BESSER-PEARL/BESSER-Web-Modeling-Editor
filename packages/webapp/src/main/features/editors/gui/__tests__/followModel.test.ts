import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from 'grapesjs';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import type { GrapesJSProjectData } from '../../../../shared/types/project';
import { BASE_SNAPSHOT_FIELD, VARIANT_FIELD } from '../../../../shared/utils/buildWebAppVersions';
import { followModel, followModelInData, modelNamesOf } from '../followModel';
import { checkGuiModel } from '../utils/checkGuiModel';
import { setProjectWithClasses, type AssociationSpec, type ClassSpec } from './projectWithClasses';
import { headlessEditor } from './screens';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

let editor: Editor | undefined;
afterEach(() => {
  editor?.destroy();
  editor = undefined;
});

/** Two associations lead from an order to a customer: the class alone does not say which one a column follows. */
const CUSTOMER: ClassSpec = { attributes: [['name', 'str']] };
const ORDER: ClassSpec = { attributes: [['total', 'float'], ['status', 'Status']], methods: ['pay'] };
const twoEnds = (first: string, second = 'payer'): AssociationSpec[] => [
  [['Customer', first, '1'], ['Order', 'orders', '0..*']], [['Customer', second, '1'], ['Order', 'paid', '0..*']]];
const shop = (first = 'buyer', status = ['OPEN', 'PAID']) => setProjectWithClasses({ Customer: CUSTOMER, Order: ORDER }, twoEnds(first), { Status: status });

const lookup = (field: string, label = field) => ({ field, label, columnType: 'lookup', lookupEntity: 'Customer', lookupField: 'name', lookupFieldId: 'Customer.name' });
const gui = (...components: object[]): GrapesJSProjectData => ({
  pages: [{ id: 'p', name: 'Orders', frames: [{ component: { type: 'wrapper', components } }] }], styles: [], assets: [], symbols: [], version: '0' });
const table = (attributes: object) => ({ type: 'table', attributes: { 'data-source': 'Order', ...attributes } });
const attributesOf = (model: GrapesJSProjectData, index = 0) => model.pages[0].frames[0].component.components[index].attributes;

/** The class diagram of the current project, where a rename keeps the ids. */
function changeModel(change: (find: (id: string) => any, model: any) => void): void {
  const project = ProjectStorageRepository.getCurrentProject()!;
  const model = project.diagrams.ClassDiagram[0].model as any;
  const rows = [...model.nodes, ...model.edges, ...model.nodes.flatMap(({ data }: any) => [...(data.attributes ?? []), ...(data.methods ?? [])])];
  change((id) => rows.find((row) => row.id === id), model);
  ProjectStorageRepository.saveProject(project);
}

describe('stored pages follow the class diagram', () => {
  it('keeps the column of the same relation when its end gets another name', () => {
    shop();
    const before = followModelInData(gui(table({ columns: [lookup('buyer', 'Buyer'), lookup('payer', 'Payer')], filter: "buyer.name = 'Ada'" })));
    changeModel((find) => { find('edge-0').data.sourceRole = 'client'; });
    const after = followModelInData(before);
    expect(attributesOf(after).columns).toMatchObject([{ field: 'client', label: 'Client' }, { field: 'payer', label: 'Payer' }]);
    expect(attributesOf(after).filter).toBe("client.name = 'Ada'");
    expect(checkGuiModel(after)).toEqual([]);
  });

  it('keeps an unnamed end when its class is renamed, and when a second association leads there', () => {
    const flight: AssociationSpec = [['Airport', '', '1'], ['Flight', '', '0..*']];
    const classes = { Airport: { attributes: [['name', 'str']] }, Flight: { attributes: [['number', 'str']] } } as Record<string, ClassSpec>;
    setProjectWithClasses(classes, [flight]);
    const before = followModelInData(gui({ type: 'table', attributes: { 'data-source': 'Flight', filter: "airport.name = 'LUX'",
      columns: [{ field: 'Airport', label: 'Airport', columnType: 'lookup', lookupEntity: 'Airport', lookupField: 'name' }] } }));
    changeModel((find) => { find('Airport').data.name = 'Station'; });
    const after = followModelInData(before);
    expect(attributesOf(after)).toMatchObject({ filter: "station.name = 'LUX'", columns: [{ field: 'Station', label: 'Station' }] });
  });

  it('gives conditions and choices the new name of an enumeration value, also in a filter with "or"', () => {
    shop();
    const before = followModelInData(gui(
      table({ filter: "status = 'OPEN' and total > 3" }), table({ filter: "(status = OPEN) or status in ('PAID', 'OPEN') or total = 1" }),
      { type: 'gui-form', tagName: 'form', attributes: { 'data-gui-type': 'Form', 'data-source': 'Order' }, components: [
        { attributes: { 'data-field-name': 'status', 'data-options': 'OPEN, PAID', 'data-default-value': 'OPEN' } }] }));
    changeModel((find) => { find('Status.OPEN').name = 'WAITING'; });
    const after = followModelInData(before);
    expect(attributesOf(after).filter).toBe("status = 'WAITING' and total > 3");
    expect(attributesOf(after, 1).filter).toBe("(status = WAITING) or status in ('PAID', 'WAITING') or total = 1");
    expect(after.pages[0].frames[0].component.components[2].components[0].attributes)
      .toMatchObject({ 'data-options': 'WAITING,PAID', 'data-default-value': 'WAITING' });
  });

  it('follows the layers of a map, the button of a method and the versions of a page', () => {
    shop();
    const map = { type: 'map', attributes: { 'map-layers': JSON.stringify([{ name: 'All', dataSource: 'Customer', labelField: 'name' }]) } };
    const button = { type: 'action-button', attributes: { 'data-action-type': 'run-method', 'data-method-class': 'Order', 'data-method-name': 'pay' } };
    const start = gui(map, button);
    const snapshot = { components: [table({ 'sort-field': 'total' })], css: [] };
    start.pages[0][VARIANT_FIELD] = JSON.stringify([{ id: 'v', profileId: 'u', profileName: 'U', snapshot }]);
    start.pages[0][BASE_SNAPSHOT_FIELD] = JSON.stringify(snapshot);
    const before = followModelInData(start);
    changeModel((find) => { find('Customer.name').name = 'fullName'; find('Order.pay').name = 'settle'; find('Order.total').name = 'amount'; });
    const after = followModelInData(before);
    expect(JSON.parse(attributesOf(after)['map-layers'])[0].labelField).toBe('fullName');
    expect(attributesOf(after, 1)['data-method-name']).toBe('settle');
    expect(JSON.parse(after.pages[0][VARIANT_FIELD])[0].snapshot.components[0].attributes['sort-field']).toBe('amount');
    expect(JSON.parse(after.pages[0][BASE_SNAPSHOT_FIELD]).components[0].attributes['sort-field']).toBe('amount');
  });

  it('keeps "Which records" of a table, a key figure and a chart when the relation gets another name', () => {
    shop();
    const series = JSON.stringify([{ name: 'Series 1', 'data-source': 'Customer' }, { name: 'Series 2', 'data-source': 'Order' }]);
    const page = gui(table({ 'context-end': 'paid' }), { type: 'metric-card', attributes: { 'data-source': 'Order', 'context-end': 'paid' } },
      { type: 'pie-chart', attributes: { series, 'context-end': 'paid' } });
    page.pages[0].record_class = 'Customer';
    const before = followModelInData(page);
    changeModel((find) => { find('edge-1').data.targetRole = 'settled'; });
    const after = followModelInData(before);
    expect([0, 1, 2].map((index) => attributesOf(after, index)['context-end'])).toEqual(['settled', 'settled', 'settled']);
    expect(checkGuiModel(after)).toEqual([]);

    changeModel((_find, model) => { model.edges = model.edges.filter(({ id }: any) => id !== 'edge-1'); });
    expect(checkGuiModel(after).filter(({ setting }) => setting === 'context-end')).toHaveLength(3);
  });

  it('finds a class that was deleted and drawn again by its name, with its fields', () => {
    shop();
    const before = followModelInData(gui(table({ 'sort-field': 'Order.total', columns: [{ field: 'total', fieldId: 'Order.total', label: 'Total', columnType: 'field' }] })));
    changeModel((find, model) => {
      find('Order.total').id = 'new-total';
      find('Order').id = 'new-order';
      model.edges.forEach((edge: any) => { if (edge.target === 'Order') edge.target = 'new-order'; });
    });
    const after = followModelInData(before);
    expect(attributesOf(after)).toMatchObject({ 'data-source': 'new-order', 'sort-field': 'new-total', columns: [{ field: 'total', fieldId: 'new-total' }] });
    expect(after.modelNames!.news).toEqual([]);
  });

  it('waits while a name is empty or that of another attribute, and follows once it is its own', () => {
    shop();
    const before = followModelInData(gui(table({ filter: 'total > 1' })));
    const renameTo = (model: GrapesJSProjectData, name: string) => {
      changeModel((find) => { find('Order.total').name = name; });
      return followModelInData(model);
    };
    let model = before;
    for (const name of ['', 'status']) {
      model = renameTo(model, name);
      expect(attributesOf(model).filter).toBe('total > 1');
    }
    expect(attributesOf(renameTo(model, 'statusCount')).filter).toBe('statusCount > 1');
  });

  it('brings everything back when a rename or a deletion is undone', () => {
    shop();
    const before = followModelInData(gui(table({ filter: 'total > 1', columns: [lookup('buyer', 'Buyer')] })));
    changeModel((find) => { find('Order.total').name = 'sum'; find('edge-0').data.sourceRole = 'client'; });
    const renamed = followModelInData(before);
    shop();
    expect(followModelInData(renamed)).toEqual(before);
  });

  it('leaves pages alone that follow already, and tells later what the class diagram got since', () => {
    shop();
    const before = followModelInData(gui(table({ filter: 'total > 1' })));
    expect(before.modelNames!.news).toEqual([]);
    expect(followModelInData(before)).toBe(before);
    changeModel((find) => { find('Order').data.attributes.push({ id: 'note', name: 'note', attributeType: 'str' }); });
    expect(followModelInData(before).modelNames!.news).toEqual(['note']);
  });
});

describe('what the pages lost', () => {
  const lost = (model: GrapesJSProjectData) => checkGuiModel(model).map(({ missing, name, setting, item }) => [missing, name, setting, item]);

  it('is told of a deleted relation, though another one leads to the same class', () => {
    shop();
    const before = followModelInData(gui(table({ columns: [lookup('buyer', 'Buyer')] })));
    changeModel((_, model) => { model.edges = model.edges.filter(({ id }: any) => id !== 'edge-0'); });
    const [problem] = checkGuiModel(followModelInData(before));
    expect(problem).toMatchObject({ missing: 'field', name: 'Buyer', setting: 'columns', item: 0, choices: [{ value: 'payer', label: 'Payer' }] });
  });

  it('is told of a deleted value of an enumeration, with the values there are', () => {
    shop();
    const before = followModelInData(gui(table({ filter: "status = 'PAID' or total > 1" })));
    changeModel((find) => { find('Status').data.attributes.pop(); });
    expect(checkGuiModel(followModelInData(before))).toMatchObject([{ missing: 'value', name: 'PAID', setting: 'filter', choices: [{ value: 'OPEN' }] }]);
  });

  it('is told by its name, also where a setting has the id only, and for each layer of a map', () => {
    shop();
    const before = followModelInData(gui(table({ 'sort-field': 'Order.total' }),
      { type: 'map', attributes: { 'map-layers': JSON.stringify([{ dataSource: 'Customer' }, { dataSource: 'Order', labelField: 'Order.total' }]) } }));
    changeModel((find) => { find('Order').data.attributes.shift(); });
    expect(lost(followModelInData(before))).toEqual([['field', 'total', 'sort-field', undefined], ['field', 'total', 'map-layers', 1]]);
  });
});

it('the open editor follows too, and keeps the names from load to save', () => {
  shop();
  editor = headlessEditor();
  editor.loadProjectData(gui(table({ columns: [lookup('buyer', 'Buyer')] })) as never);
  followModel(editor);
  const saved = JSON.parse(JSON.stringify(editor.getProjectData()));
  expect(saved.modelNames.names['edge-0:source']).toBe('Order.buyer');
  changeModel((find) => { find('edge-0').data.sourceRole = 'client'; });
  editor.loadProjectData(saved);
  editor.UndoManager.clear();
  expect(followModel(editor)).toBe(true);
  expect(editor.getWrapper()!.components().at(0).getAttributes().columns).toMatchObject([{ field: 'client' }]);
  expect(modelNamesOf(editor)!.names['edge-0:source']).toBe('Order.client');
  expect(editor.UndoManager.hasUndo()).toBe(false);
});
