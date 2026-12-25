import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from 'grapesjs';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import type { GrapesJSProjectData } from '../../../../shared/types/project';
import { BASE_SNAPSHOT_FIELD, VARIANT_FIELD } from '../../../../shared/utils/buildWebAppVersions';
import { followModel, followModelInData, followModelInReply, modelNamesOf } from '../followModel';
import { storeSetting } from '../utils/componentSettings';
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

describe('a second one of a name', () => {
  /** Gives `owner` another entry with the name, then renames the first one. */
  const addAndRename = (model: GrapesJSProjectData, owner: string, name: string, first: string, newName: string) => {
    changeModel((find) => { find(owner).data.attributes.push({ id: 'second', name, attributeType: 'str' }); });
    const doubled = followModelInData(model);
    changeModel((find) => { find(first).name = newName; });
    return followModelInData(doubled);
  };

  it('leaves the pages with the field they had, and is told as new', () => {
    setProjectWithClasses({ Order: { attributes: [['email', 'str']] } });
    const start = followModelInData(gui(table({ 'sort-field': 'email', filter: "email = 'a'" })));
    const after = addAndRename(start, 'Order', 'email', 'Order.email', 'workEmail');
    expect(attributesOf(after)).toMatchObject({ 'sort-field': 'workEmail', filter: "workEmail = 'a'" });
    expect(after.modelNames!.news).toEqual(['second']);
    changeModel((find) => { find('second').name = 'privateEmail'; });
    expect(attributesOf(followModelInData(after)).filter).toBe("workEmail = 'a'");
  });

  it('does so for a value of an enumeration, and for a field that a class inherits', () => {
    shop();
    const values = followModelInData(gui(table({ filter: "status = 'PAID'" })));
    expect(attributesOf(addAndRename(values, 'Status', 'PAID', 'Status.PAID', 'SETTLED')).filter).toBe("status = 'SETTLED'");

    setProjectWithClasses({ Person: { attributes: [['name', 'str']] }, Employee: { attributes: [], extends: 'Person' } });
    const inherited = followModelInData(gui({ type: 'table', attributes: { 'data-source': 'Employee', filter: "name = 'Ada'" } }));
    expect(attributesOf(addAndRename(inherited, 'Employee', 'name', 'Person.name', 'fullName')).filter).toBe("fullName = 'Ada'");
  });

  it('is told while the first one has no name', () => {
    setProjectWithClasses({ Order: { attributes: [['email', 'str']] } });
    const start = followModelInData(gui(table({ filter: "email = 'a'" })));
    expect(checkGuiModel(addAndRename(start, 'Order', 'email', 'Order.email', ''))).toMatchObject([{ missing: 'field', name: 'email' }]);
  });

  it('is known at once when only another class has the name', () => {
    setProjectWithClasses({ Customer: { attributes: [['name', 'str']] }, Order: { attributes: [] } });
    const start = followModelInData(gui(table({})));
    changeModel((find) => { find('Order').data.attributes.push({ id: 'second', name: 'name', attributeType: 'str' }); });
    expect(followModelInData(start).modelNames).toMatchObject({ names: { second: 'Order.name' }, news: ['second'] });
  });
});

it('follows a value that a filter writes in other letters, also when only the letters change', () => {
  shop();
  const start = followModelInData(gui(table({ filter: "status = 'paid'" })));
  const renamed = (name: string) => {
    changeModel((find) => { find('Status.PAID').name = name; });
    return followModelInData(start);
  };
  expect(attributesOf(renamed('paid')).filter).toBe("status = 'paid'");
  expect(checkGuiModel(renamed('paid'))).toEqual([]);
  expect(attributesOf(renamed('SETTLED')).filter).toBe("status = 'SETTLED'");
});

describe('a rename whose new name the pages use for something else', () => {
  const field = (name: string, owner = 'Order') => ({ field: name, fieldId: `${owner}.${name}`, label: name, columnType: 'field' });
  const lost = (model: GrapesJSProjectData) => checkGuiModel(model).map(({ missing, name }) => [missing, name]);
  /** Renames one after the other, as the pause while typing saves them. */
  const typed = (model: GrapesJSProjectData, id: string, ...names: string[]) => names.reduce((pages, name) => {
    changeModel((find) => { const one = find(id); (one.data ?? one).name = name; });
    return followModelInData(pages);
  }, model);
  const deleteAttribute = (model: GrapesJSProjectData, id: string) => {
    changeModel((_, { nodes }) => nodes.forEach(({ data }: any) => { data.attributes = data.attributes.filter((one: any) => one.id !== id); }));
    return followModelInData(model);
  };
  const mails = () => setProjectWithClasses({ Order: { attributes: [['email', 'str'], ['mail', 'str']] } });

  it('waits while a class inherits the name', () => {
    setProjectWithClasses({ Person: { attributes: [['name', 'str']] }, Employee: { attributes: [['label', 'str']], extends: 'Person' } });
    const start = followModelInData(gui({ type: 'table', attributes: { 'data-source': 'Employee', filter: "name = 'Ada' and label = 'x'", 'sort-field': 'name' } }));
    const half = typed(start, 'Employee.label', 'name');
    expect(attributesOf(half).filter).toBe("name = 'Ada' and label = 'x'");
    expect(lost(half)).toEqual([['field', 'label']]);
    expect(attributesOf(typed(half, 'Employee.label', 'nametag'))).toMatchObject({ filter: "name = 'Ada' and nametag = 'x'", 'sort-field': 'name' });
  });

  it('waits for the repair of a deleted field that had the name, and is all undone', () => {
    mails();
    const start = followModelInData(gui(table({ columns: [field('email'), field('mail')], filter: "email = 'a' and mail = 'b'" })));
    const deleted = deleteAttribute(start, 'Order.email');
    const renamed = typed(deleted, 'Order.mail', 'email');
    expect(attributesOf(renamed)).toEqual(attributesOf(start));
    // Not "mail" as well, which follows once "email" is repaired
    expect(lost(renamed)).toEqual([['field', 'email'], ['field', 'email']]);

    const repaired = structuredClone(renamed);
    Object.assign(attributesOf(repaired), { columns: [field('mail')], filter: "mail = 'b'" });
    expect(attributesOf(followModelInData(repaired))).toMatchObject({ columns: [{ field: 'email', fieldId: 'Order.mail' }], filter: "email = 'b'" });

    const back = typed(renamed, 'Order.mail', 'mail');
    changeModel((find) => { find('Order').data.attributes.unshift({ id: 'Order.email', name: 'email', attributeType: 'str' }); });
    expect(followModelInData(back)).toEqual(start);
  });

  it('follows at once when no page names the deleted field', () => {
    mails();
    const start = followModelInData(gui(table({ filter: "mail = 'b'" })));
    expect(attributesOf(typed(deleteAttribute(start, 'Order.email'), 'Order.mail', 'email')).filter).toBe("email = 'b'");
  });

  it('does not take the place of a deleted class', () => {
    const attributes: ClassSpec['attributes'] = [['email', 'str']];
    setProjectWithClasses({ Client: { attributes }, Buyer: { attributes } });
    const start = followModelInData(gui(...['Client', 'Buyer'].map((source) => ({ type: 'table', attributes: { 'data-source': source } }))));
    changeModel((_, model) => { model.nodes.shift(); });
    const sources = (model: GrapesJSProjectData) => [0, 1].map((index) => attributesOf(model, index)['data-source']);
    const half = typed(start, 'Buyer', 'Client');
    expect(sources(half)).toEqual(['Client', 'Buyer']);
    expect(lost(half)).toEqual([['class', 'Client']]);
    expect(sources(typed(half, 'Buyer', 'ClientAccount'))).toEqual(['Client', 'Buyer']);
  });

  it('does not take the place of a deleted value of an enumeration, nor of a deleted relation', () => {
    shop();
    const start = followModelInData(gui(table({ filter: "status = 'OPEN' or status = 'PAID' or buyer.name = 'a' or payer.name = 'b'" })));
    changeModel((find, model) => {
      find('Status').data.attributes.shift();
      model.edges.shift();
    });
    const deleted = followModelInData(start);
    changeModel((find) => { find('Status.PAID').name = 'OPEN'; find('edge-1').data.sourceRole = 'buyer'; });
    const renamed = followModelInData(deleted);
    expect(attributesOf(renamed)).toEqual(attributesOf(start));
    expect(lost(renamed)).toEqual([['value', 'OPEN'], ['field', 'buyer.name']]);
  });

  it('keeps two names apart when both change, in one step or in two', () => {
    mails();
    const start = followModelInData(gui(table({ filter: "email = 'a' and mail = 'b'" })));
    const half = typed(start, 'Order.email', 'mail');
    expect(attributesOf(half)).toEqual(attributesOf(start));
    expect(attributesOf(typed(half, 'Order.mail', 'email')).filter).toBe("mail = 'a' and email = 'b'");
    expect(attributesOf(followModelInData(start)).filter).toBe("mail = 'a' and email = 'b'");
  });

  it('does not wait for a method, which is named elsewhere', () => {
    shop();
    const start = followModelInData(gui(table({ filter: 'total > 1' })));
    expect(attributesOf(typed(start, 'Order.total', 'pay')).filter).toBe('pay > 1');
  });
});

it('follows the names in every form of a filter that the app reads', () => {
  shop();
  const filters = {
    'status = OPEN || total > 1': 'status = WAITING || amount > 1',
    'total>1||total<0': 'amount>1||amount<0',
    'status=OPEN&total=1': 'status=WAITING&amount=1',
    'status in [OPEN, PAID] and total > 1': 'status in [WAITING, SETTLED] and amount > 1',
  };
  const before = followModelInData(gui(...Object.keys(filters).map((filter) => table({ filter }))));
  expect(checkGuiModel(before)).toEqual([]);
  changeModel((find) => { find('Order.total').name = 'amount'; find('Status.OPEN').name = 'WAITING'; find('Status.PAID').name = 'SETTLED'; });
  const after = followModelInData(before);
  expect(Object.keys(filters).map((_, index) => attributesOf(after, index).filter)).toEqual(Object.values(filters));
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

it('an undo in the open editor of a step from before a rename keeps the new name', () => {
  shop();
  editor = headlessEditor();
  editor.loadProjectData(gui(table({ filter: 'total > 1' })) as never);
  followModel(editor);
  editor.UndoManager.clear();
  const shown = () => editor!.getWrapper()!.components().at(0);
  storeSetting(shown(), 'filter', 'total > 2');
  changeModel((find) => { find('Order.total').name = 'amount'; });
  followModel(editor);
  editor.UndoManager.undo();
  expect(shown().getAttributes().filter).toBe('amount > 1');
  editor.UndoManager.redo();
  expect(shown().getAttributes().filter).toBe('amount > 2');
});

it('an undo in the open editor does not bring back a name that means something else by now', () => {
  setProjectWithClasses({ Order: { attributes: [['email', 'str'], ['mail', 'str']] } });
  editor = headlessEditor();
  editor.loadProjectData(gui(table({ filter: "email = 'a'" })) as never);
  followModel(editor);
  storeSetting(editor.getWrapper()!.components().at(0), 'filter', "email = 'b'");
  changeModel((find) => { find('Order.email').name = 'mail'; find('Order.mail').name = 'email'; });
  followModel(editor);
  editor.UndoManager.undo();
  expect(editor.getWrapper()!.components().at(0).getAttributes().filter).toBe("mail = 'b'");
});

it('does not wait for the former content of the version that is open', () => {
  setProjectWithClasses({ Order: { attributes: [['email', 'str'], ['mail', 'str']] } });
  const start = gui(table({ filter: "mail = 'b'" }));
  const snapshot = (filter: string) => ({ components: [table({ filter })], css: [] });
  start.pages[0][VARIANT_FIELD] = JSON.stringify([{ id: 'v', profileId: 'u', profileName: 'U', snapshot: snapshot("mail = 'c'") }]);
  start.pages[0][BASE_SNAPSHOT_FIELD] = JSON.stringify(snapshot("email = 'a'"));
  const before = followModelInData(start);
  changeModel((find) => {
    find('Order').data.attributes.shift();
    find('Order.mail').name = 'email';
  });
  const after = followModelInData(before);
  expect(attributesOf(after).filter).toBe("email = 'b'");
  expect(checkGuiModel(after)).toEqual([]);
});

it('takes the old and the new name in pages of the assistant, which renamed the field in the same answer', () => {
  shop();
  const { modelNames } = followModelInData(gui(table({ filter: 'total > 1' })));
  changeModel((find) => { find('Order.total').name = 'amount'; });
  const reply = followModelInReply({ ...gui(table({ filter: 'total > 1' }), table({ filter: 'amount > 2' })), modelNames });
  expect([0, 1].map((index) => attributesOf(reply, index).filter)).toEqual(['amount > 1', 'amount > 2']);
  expect(checkGuiModel(reply)).toEqual([]);
});
