/** The "only show records where" rows of tables, charts and metric cards, and the filter text they write. */
import grapesjs, { type Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultProject } from '../../../../shared/types/project';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { conditionTrait, createConditionEditor, registerConditionTrait } from '../traits/conditionTrait';
import { type Condition, formatConditions, parseConditions } from '../utils/conditions';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

const attribute = (name: string, attributeType: string) => ({ id: `attr-${name}`, name, attributeType });
const node = (id: string, name: string, attributes: unknown[], stereotype?: string) =>
  ({ id, type: 'class', data: { name, stereotype, methods: [], attributes } });

const SHOP = {
  version: '4.0.0', type: 'ClassDiagram',
  nodes: [
    node('cls-Record', 'Record', [attribute('created', 'date'), attribute('opens', 'time')]),
    node('cls-Order', 'Order', [attribute('status', 'OrderStatus'), attribute('total', 'float'), attribute('paid', 'bool'), attribute('note', 'str')]),
    node('cls-Customer', 'Customer', [attribute('full_name', 'str')]),
    node('enum-Status', 'OrderStatus', [{ id: 'l1', name: 'Open' }, { id: 'l2', name: 'InProgress' }], 'Enumeration'),
  ],
  edges: [
    { id: 'e1', type: 'ClassInheritance', source: 'cls-Order', target: 'cls-Record', data: {} },
    { id: 'e2', type: 'ClassBidirectional', source: 'cls-Order', target: 'cls-Customer', data: { sourceRole: 'orders' } },
  ],
};

beforeEach(() => {
  const project = createDefaultProject('Test', '', 'user');
  project.diagrams.ClassDiagram = [{ id: 'cd', title: 'Classes', lastUpdate: '', model: SHOP as never }];
  vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockReturnValue(project);
});

afterEach(() => vi.restoreAllMocks());

describe('the filter text', () => {
  const texts: [Condition[], string][] = [
    [[], ''],
    [[{ field: 'status', op: '=', value: 'Open' }], "status = 'Open'"],
    [[{ field: 'total', op: '>', value: '10.5' }, { field: 'paid', op: '!=', value: 'true' }], 'total > 10.5 and paid != true'],
    [[{ field: 'customer.full_name', op: 'contains', value: 'Smith, John and co' }], "customer.full_name contains 'Smith, John and co'"],
    [[{ field: 'note', op: '=', value: "O'Brien" }], 'note = "O\'Brien"'],
    [[{ field: 'note', op: '=', value: '007' }], "note = '007'"],
    [[{ field: 'note', op: '=', value: '12\' 3"' }], '[{"field":"note","op":"=","value":"12\' 3\\""}]'],
  ];

  it.each(texts)('writes and reads %j', (conditions, text) => {
    expect(formatConditions(conditions)).toBe(text);
    expect(parseConditions(text)).toEqual(conditions);
  });

  it('reads what was typed by hand or written by the assistant', () => {
    const open = { field: 'status', op: '=', value: 'Open' };
    expect(parseConditions('status==Open')).toEqual([open]);
    expect(parseConditions('status = Open, total>3; note ~ in stock')).toEqual([
      open, { field: 'total', op: '>', value: '3' }, { field: 'note', op: 'contains', value: 'in stock' },
    ]);
    expect(parseConditions('{"field": "status", "op": "==", "value": "Open"}')).toEqual([open]);
  });

  it.each(['status in (Open, Closed)', 'status not in (Open)', "status = Open or status = 'Done'", 'note = null', 'open orders', '[1'])(
    'does not pretend to show %s as rows', (text) => {
      expect(parseConditions(text)).toBeNull();
    });
});

describe('the rows', () => {
  const setUp = (value = '') => {
    const onChange = vi.fn();
    const el = createConditionEditor({ classId: 'cls-Order', value, onChange });
    const fields = () => Array.from(el.querySelectorAll<HTMLInputElement | HTMLSelectElement>('select, input'));
    const change = (index: number, text: string) => {
      fields()[index].value = text;
      fields()[index].dispatchEvent(new Event(fields()[index].tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    };
    const options = (index: number) => Array.from((fields()[index] as HTMLSelectElement).options).map((option) => option.text);
    return { el, onChange, fields, change, options };
  };

  it('build a condition from the attributes of the class, with the values of an enumeration as a list', () => {
    const { el, onChange, change, options } = setUp();
    el.querySelector<HTMLButtonElement>('.condition-add')!.click();
    expect(options(0)).toEqual(['Choose an attribute', 'Status', 'Total', 'Paid', 'Note', 'Created', 'Opens', 'Customer › Full name']);
    change(0, 'status');
    expect(options(1)).toEqual(['is', 'is not']);
    expect(options(2)).toEqual(['Choose a value', 'Open', 'In progress']);
    expect(onChange).toHaveBeenLastCalledWith('');
    change(2, 'InProgress');
    expect(onChange).toHaveBeenLastCalledWith("status = 'InProgress'");
    change(0, 'customer.full_name');
    change(1, 'contains');
    change(2, 'Ana');
    expect(onChange).toHaveBeenLastCalledWith("customer.full_name contains 'Ana'");
  });

  it('ask for a date or a number with the matching input', () => {
    const { fields, options } = setUp("created >= '2026-01-02' and total < 5");
    // A date has the choice of what it is compared with before it (relativeDay.test.ts)
    expect(fields()[3]).toMatchObject({ type: 'date', value: '2026-01-02' });
    expect(options(1)).toContain('is on or after');
    expect(fields()[6]).toMatchObject({ type: 'number', value: '5' });
  });

  it('name the comparisons of a time by the clock, not by the day', () => {
    const { fields, options } = setUp("opens >= '09:00'");
    expect(fields()[2]).toMatchObject({ type: 'time', value: '09:00' });
    expect(options(1)).toEqual(['is', 'is not', 'is after', 'is at or after', 'is before', 'is at or before']);
  });

  it('show an attribute the class does not have, and can remove it', () => {
    const { el, onChange, options } = setUp("gone = 'x' and paid = true");
    expect(options(0)).toContain('gone (not found)');
    expect(onChange).not.toHaveBeenCalled();
    el.querySelector<HTMLButtonElement>('.condition-remove')!.click();
    expect(onChange).toHaveBeenLastCalledWith('paid = true');
  });

  it('keep a stored "has no value" while another row is edited, until its own row is', () => {
    const { onChange, change } = setUp("note = '' and status = 'Open'");
    change(5, 'InProgress');
    expect(onChange).toHaveBeenLastCalledWith("note = '' and status = 'InProgress'");
    change(1, '!=');
    expect(onChange).toHaveBeenLastCalledWith("note != '' and status = 'InProgress'");
    change(2, 'x');
    change(2, '');
    expect(onChange).toHaveBeenLastCalledWith("status = 'InProgress'");
  });

  it('leave a text they cannot show as it is', () => {
    const { onChange, fields, change } = setUp('status in (Open, InProgress)');
    expect(fields()).toHaveLength(1);
    expect(fields()[0].value).toBe('status in (Open, InProgress)');
    expect(onChange).not.toHaveBeenCalled();
    change(0, '');
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('ask for a data source first', () => {
    expect(createConditionEditor({ onChange: vi.fn() }).textContent).toBe('Choose a data source first.');
  });
});

describe('the trait', () => {
  let editor: Editor;
  let traits: HTMLElement;

  beforeEach(() => {
    traits = document.body.appendChild(document.createElement('div'));
    editor = grapesjs.init({ container: document.createElement('div'), headless: true, storageManager: false });
    registerConditionTrait(editor);
  });

  afterEach(() => {
    editor.destroy();
    traits.remove();
  });

  it('writes the filter property of its component and follows the class of the component', () => {
    const component = editor.addComponents({
      attributes: { 'data-source': 'cls-Order', filter: "status = 'Open'" }, traits: [conditionTrait()],
    } as never)[0];
    const View = editor.TraitManager.getType('condition');
    const view = new View({ model: component.getTraits()[0], config: { em: editor.getModel() } });
    traits.append(view.render().el);
    expect(traits.querySelectorAll('.condition-row')).toHaveLength(1);
    const value = traits.querySelectorAll('select')[2];
    value.value = 'InProgress';
    value.dispatchEvent(new Event('change', { bubbles: true }));
    expect(component.get('filter')).toBe("status = 'InProgress'");
    component.addAttributes({ filter: "status = 'InProgress'", 'data-source': 'cls-Customer' });
    expect(traits.querySelector('select')!.selectedOptions[0].text).toBe('status (not found)');
  });
});
