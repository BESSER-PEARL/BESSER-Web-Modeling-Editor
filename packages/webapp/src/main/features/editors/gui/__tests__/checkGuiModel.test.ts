import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from 'grapesjs';
import { checkGuiModel } from '../utils/checkGuiModel';
import { problemText } from '../utils/problemText';
import { setProjectWithClasses } from './projectWithClasses';
import { setShop, shopEditor, SHOP_ASSOCIATIONS, SHOP_CLASSES, SHOP_ENUMS } from './screens';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

let editor: Editor | undefined;
afterEach(() => {
  editor?.destroy();
  editor = undefined;
});

const page = (...components: object[]) => ({ pages: [{ id: 'p', name: 'Orders', frames: [{ component: { type: 'wrapper', components } }] }] });
const check = (...components: object[]) => checkGuiModel(page(...components)).map(({ widget, missing, name }) => [widget, missing, name]);

describe('the check for lost classes and fields', () => {
  it('finds nothing in the pages made from the classes', async () => {
    editor = await shopEditor();
    expect(checkGuiModel(editor.getProjectData())).toEqual([]);
  });

  it('finds every part that showed a deleted class', async () => {
    editor = await shopEditor();
    const { Customer: _, ...rest } = SHOP_CLASSES;
    setProjectWithClasses(rest, [SHOP_ASSOCIATIONS[0]], SHOP_ENUMS);
    const problems = checkGuiModel(editor.getProjectData());
    expect(new Set(problems.map((problem) => `${problem.page}: ${problem.missing}`))).toEqual(new Set([
      'Overview: class', 'Purchase orders: field', 'Purchase order: field', 'Customers: class', 'Customer: class', 'Product: class',
    ]));
    // The details, the edit form and the page itself show the same lost class
    expect(problems.filter((problem) => problem.page === 'Customer')).toHaveLength(1);
    expect(problems.map(problemText)).toContain('Page Overview: "Customers" shows a class that was deleted.');
    expect(problems.map(problemText)).toContain('Page Customer opens a record of a class that was deleted.');
  });

  it('finds lost columns, fields of charts and forms, and methods', () => {
    setShop();
    expect(check(
      { type: 'table', attributes: { 'chart-title': 'All', 'data-source': 'Customer', columns: [
        { field: 'name', label: 'Name', columnType: 'field' }, { field: 'age', label: 'Age', columnType: 'field' },
        { field: 'spouse', label: 'Spouse', columnType: 'lookup', lookupEntity: 'Person', lookupField: 'name' },
        { label: 'Sum', columnType: 'expression', expression: 'a + b' }] } },
      { type: 'bar-chart', attributes: { 'chart-title': 'Ages', series: JSON.stringify([{ 'data-source': 'Customer', 'label-field': 'Customer.age' }]) } },
      { type: 'gui-form', tagName: 'form', attributes: { 'data-gui-type': 'Form', 'data-source': 'Customer' }, components: [
        { attributes: { 'data-field-name': 'email', 'data-label': 'Email' } }, { attributes: { 'data-field-name': 'age', 'data-label': 'Age' } }] },
      { type: 'action-button', attributes: { 'data-button-label': 'Ship', 'data-action-type': 'run-method', 'data-method-class': 'PurchaseOrder', 'data-method': 'gone' } },
    )).toEqual([['All', 'field', 'Age'], ['All', 'field', 'Spouse'], ['Ages', 'field', ''], ['Age', 'field', 'Age'], ['Ship', 'method', '']]);
  });

  it('accepts names instead of ids, association ends, fields of related records and settings that are still empty', () => {
    setShop();
    expect(check(
      { type: 'table', attributes: { 'data-source': 'PurchaseOrder', columns: [
        { field: 'customer', label: 'Customer', columnType: 'lookup', lookupEntity: 'Customer', lookupField: 'name' },
        { field: 'items', label: 'Items', columnType: 'lookup' }] } },
      { type: 'pie-chart', attributes: { series: JSON.stringify([
        { 'data-source': 'PurchaseOrder', 'label-field': 'customer.Customer.name', 'data-field': '' }, { name: 'New' }]) } },
      { type: 'gui-form', tagName: 'form', attributes: { 'data-gui-type': 'Form', 'data-source': 'PurchaseOrder' }, components: [
        { attributes: { 'data-field-name': 'customer_id' } }] },
      { type: 'action-button', attributes: { 'data-action-type': 'run-method', 'data-method-class': 'PurchaseOrder', 'data-method': 'PurchaseOrder.markAsPaid' } },
      { type: 'metric-card', attributes: {} },
    )).toEqual([]);
  });
});
