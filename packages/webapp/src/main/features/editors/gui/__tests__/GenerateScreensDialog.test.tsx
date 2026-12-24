import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Editor } from 'grapesjs';
import { GenerateScreensDialog } from '../GenerateScreensDialog';
import { GuiProblems } from '../GuiProblems';
import * as diagramHelpers from '../diagram-helpers';
import { setProjectWithClasses } from './projectWithClasses';
import { contentOf, headlessEditor, ofType, pageNamed, pageNames, setShop, shopEditor, SHOP_ASSOCIATIONS, SHOP_CLASSES, SHOP_ENUMS, withClass } from './screens';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

let editor: Editor;
beforeEach(async () => {
  editor = await shopEditor();
});
afterEach(() => {
  cleanup();
  editor.destroy();
});

const open = (props: Partial<React.ComponentProps<typeof GenerateScreensDialog>> = {}) => {
  const onRequest = vi.fn();
  render(<GenerateScreensDialog editor={editor} fillOpenPage={false} canRestore={false} onClose={vi.fn()} onRequest={onRequest} {...props} />);
  return onRequest;
};
const box = (name: RegExp) => screen.getByRole('checkbox', { name });
const click = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('the dialog that makes pages from the class diagram', () => {
  it('adds the pages of new classes as its main choice', () => {
    setShop({ Supplier: { attributes: [['name', 'str']] } });
    const onRequest = open();
    expect(box(/Supplier/)).toBeChecked();
    expect(box(/Order item/)).not.toBeChecked();
    click(/add/i);
    expect(onRequest).toHaveBeenCalledWith({ kind: 'add', additions: [expect.objectContaining({ id: 'screens:Supplier' })] });
  });

  it('replaces everything only on a separate click that says how many pages go', () => {
    const onRequest = open();
    click(/replace all 8 pages/i);
    expect(onRequest).toHaveBeenCalledWith({ kind: 'create', classIds: ['PurchaseOrder', 'Customer', 'Product'] });
  });

  it('fills only the empty page that is open', () => {
    editor.Pages.select(editor.Pages.add({ id: 'extra', name: 'Extra' })!);
    const onRequest = open({ fillOpenPage: true });
    click(/^fill|add|create/i);
    expect(onRequest).toHaveBeenCalledWith({ kind: 'fill', page: editor.Pages.get('extra'), classId: 'PurchaseOrder' });
  });

  it('lets the user choose the classes of the first pages', () => {
    editor.destroy();
    editor = headlessEditor();
    const onRequest = open();
    fireEvent.click(box(/Review/));
    fireEvent.click(box(/Product/));
    click(/create/i);
    expect(onRequest).toHaveBeenCalledWith({ kind: 'create', classIds: ['PurchaseOrder', 'Customer', 'Review'] });
  });
});

describe('the notice for lost classes', () => {
  it('is absent while everything is connected', () => {
    render(<GuiProblems editor={editor} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  const deleteCustomer = () => {
    const { Customer: _, ...rest } = SHOP_CLASSES;
    setProjectWithClasses(rest, [SHOP_ASSOCIATIONS[0]], SHOP_ENUMS);
  };

  it('survives a page that was deleted elsewhere before it checked again', () => {
    deleteCustomer();
    const { rerender } = render(<GuiProblems editor={editor} />);
    click(/review/i);
    editor.Pages.remove(editor.Pages.getAll().find((page) => page.getName() === 'Customers')!);
    rerender(<GuiProblems editor={editor} />);
    expect(screen.getAllByText('Remove page Customers')).toHaveLength(1);
  });

  it('shows another class in place of a deleted one, everywhere on the page', async () => {
    Element.prototype.scrollIntoView = vi.fn(); // jsdom has none, the select calls it
    deleteCustomer();
    render(<GuiProblems editor={editor} />);
    click(/review/i);
    const row = screen.getByText('Page Customer opens a record of a class that was deleted.').closest('li')!;
    fireEvent.keyDown(within(row).getByRole('combobox'), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: 'Product' }));
    await vi.waitFor(() => expect(screen.queryByText('Page Customer opens a record of a class that was deleted.')).toBeNull());
    expect(pageNamed(editor, 'Customer').get('record_class' as any)).toBe('Product');
    expect(ofType(contentOf(editor, 'Customer'), 'record-details')[0].getAttributes()['data-source']).toBe('Product');
  }, 20000);

  it('does not show a choice at the next problem', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    deleteCustomer();
    render(<GuiProblems editor={editor} />);
    click(/review/i);
    const row = screen.getByText(/^Page Customers: /).closest('li')!;
    fireEvent.keyDown(within(row).getByRole('combobox'), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: 'Product' }));
    await vi.waitFor(() => expect(screen.queryByText(/^Page Customers: /)).toBeNull());
    screen.getAllByRole('combobox', { hidden: true }).forEach((select) => expect(select.textContent).toBe('Choose another class'));
  }, 20000);

  it('names and links a card after the class it now counts', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    deleteCustomer();
    render(<GuiProblems editor={editor} />);
    click(/review/i);
    const row = screen.getByText(/^Page Overview: /).closest('li')!;
    fireEvent.keyDown(within(row).getByRole('combobox'), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: 'Product' }));
    await vi.waitFor(() => expect(screen.queryByText(/^Page Overview: /)).toBeNull());
    const cards = ofType(contentOf(editor, 'Overview'), 'metric-card').filter((card) => card.getAttributes()['data-source'] === 'Product');
    expect(cards.map((card) => [card.getAttributes()['metric-title'], card.parent()!.getAttributes().href]))
      .toEqual([['Products', '/products'], ['Products', '/products']]);
  }, 20000);

  it('lets a table follow a renamed relation, and its rows open another page or none', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    setProjectWithClasses(SHOP_CLASSES, [
      SHOP_ASSOCIATIONS[0], [['Customer', 'customer', '1'], ['PurchaseOrder', 'purchases', '0..*']], SHOP_ASSOCIATIONS[2]], SHOP_ENUMS);
    editor.Pages.remove('page-product');
    render(<GuiProblems editor={editor} />);
    click(/review/i);
    const row = screen.getByText(/a relation that no longer exists/).closest('li')!;
    fireEvent.keyDown(within(row).getByRole('combobox', { name: 'Choose another relation' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: 'Purchases' }));
    await vi.waitFor(() => expect(screen.queryByText(/a relation that no longer exists/)).toBeNull());
    expect(ofType(contentOf(editor, 'Customer'), 'table')[0].getAttributes()['context-end']).toBe('purchases');

    fireEvent.click(screen.getByText('Open no page'));
    await vi.waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(ofType(contentOf(editor, 'Products'), 'table')[0].getAttributes()).not.toHaveProperty('row-screen');
  }, 20000);

  it.each([
    ['a link', { type: 'link', attributes: { 'data-navigate-to': 'page:gone' }, components: 'Go' }, { 'data-navigate-to': 'page:page-customers', href: '/customers' }],
    ['a button', { type: 'action-button', 'action-type': 'navigate', 'target-screen': 'page:gone', 'button-label': 'Go',
      attributes: { 'data-action-type': 'navigate', 'target-screen': 'page:gone', 'data-target-screen': 'gone' } }, { 'data-target-screen': 'page-customers' }],
    ['a form', { type: 'gui-form', attributes: { 'data-source': 'Customer', 'data-success-screen': 'page:gone' } }, { 'data-success-screen': 'page:page-customers' }],
  ])('lets %s open another page than the deleted one', async (_, component, repaired) => {
    Element.prototype.scrollIntoView = vi.fn();
    const [added] = pageNamed(editor, 'Overview').getMainComponent().append(component as any);
    render(<GuiProblems editor={editor} />);
    click(/review/i);
    const row = screen.getByText(/opens a page that was deleted/).closest('li')!;
    fireEvent.keyDown(within(row).getByRole('combobox', { name: 'Choose another page' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: 'Customers' }));
    await vi.waitFor(() => expect(screen.queryByText(/opens a page that was deleted/)).toBeNull());
    expect(added.getAttributes()).toMatchObject(repaired);
  }, 20000);

  it('removes the lost parts of a page that shows more than the deleted class', async () => {
    deleteCustomer();
    render(<GuiProblems editor={editor} />);
    click(/review/i);
    expect(screen.queryByText('Remove page Overview')).toBeNull();
    for (const [page, text] of [['Overview', /^Page Overview: /], ['Purchase orders', /^Page Purchase orders: /]] as const) {
      fireEvent.click(within(screen.getByText(text).closest('li')!).getByText('Remove it'));
      await vi.waitFor(() => expect(screen.queryByText(text), page).toBeNull());
    }
    expect(withClass(contentOf(editor, 'Overview'), 'screen-card')).toHaveLength(2);
    const [table] = ofType(contentOf(editor, 'Purchase orders'), 'table');
    expect(table.getAttributes().columns.map((column: any) => column.label)).toEqual(['Order date', 'Total price', 'Status']);
  });

  const lostOf = async (component: object) => {
    const [added] = pageNamed(editor, 'Customer').getMainComponent().append(component as any);
    render(<GuiProblems editor={editor} />);
    click(/review/i);
    return added;
  };
  const removeEach = async () => {
    while (screen.queryAllByText('Remove it').length > 0) {
      const left = screen.getAllByText('Remove it').length;
      fireEvent.click(screen.getAllByText('Remove it')[0]);
      await vi.waitFor(() => expect(screen.queryAllByText('Remove it')).toHaveLength(left - 1));
    }
  };
  const Customer = { 'data-source': 'Customer' };
  const [name, age] = ['name', 'age'].map((field) => ({ field, label: field, columnType: 'field' }));

  it.each([
    ['a column the assistant wrote as text', { type: 'table', attributes: { ...Customer, columns: JSON.stringify([name, age]) } }, { columns: [name] }],
    ['a field of a record written as text', { type: 'record-details', attributes: { ...Customer, fields: JSON.stringify([name, age]) } }, { fields: [name] }],
    ['a formula', { type: 'table', attributes: { ...Customer, columns: [name, { label: 'Sum', columnType: 'expression', expression: 'age * 2' }] } }, { columns: [name] }],
    ['one condition', { type: 'table', attributes: { ...Customer, filter: "name = 'Ada' and age > 3", columns: [name] } }, { filter: "name = 'Ada'", columns: [name] }],
    ['the only condition', { type: 'metric-card', attributes: { ...Customer, filter: 'age > 3' } }, { filter: '' }],
    ['a filter that rows cannot show', { type: 'metric-card', attributes: { ...Customer, filter: "(name = 'Ada') or (age > 3)" } }, { filter: '' }],
    ['the sort field', { type: 'table', attributes: { ...Customer, 'sort-field': 'Customer.age', columns: [name] } }, { 'sort-field': undefined, columns: [name] }],
    ['the badge of cards', { type: 'card-list', attributes: { ...Customer, 'title-field': 'Customer.name', 'badge-field': 'Customer.age' } }, { 'badge-field': undefined, 'title-field': 'Customer.name' }],
  ])('takes only what is lost out of the component: %s', async (_, component, kept) => {
    const added = await lostOf(component);
    await removeEach();
    expect(added.parent()).toBeTruthy();
    const attributes = added.getAttributes();
    Object.entries(kept).forEach(([setting, value]) => expect(attributes[setting], setting).toEqual(
      Array.isArray(value) ? value.map((item) => expect.objectContaining(item)) : value));
  }, 20000);

  it('takes a lost condition out of the series that has it', async () => {
    const chart = await lostOf({ type: 'bar-chart', attributes: { series: JSON.stringify([
      { name: 'A', ...Customer, filter: 'age > 3' }, { name: 'B', ...Customer, filter: 'name = Ada' }]) } });
    await removeEach();
    expect(JSON.parse(chart.getAttributes().series as string)).toMatchObject([{ name: 'A', filter: '' }, { name: 'B', filter: 'name = Ada' }]);
  }, 20000);

  const choose = async (row: HTMLElement, option: string) => {
    Element.prototype.scrollIntoView = vi.fn();
    fireEvent.keyDown(within(row).getByRole('combobox'), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: option }));
  };

  it.each(['metric-card', 'bar-chart'])('lets a %s follow another relation', async (type) => {
    const added = await lostOf({ type, attributes: { 'data-source': 'PurchaseOrder', 'context-end': 'gone' } });
    await choose(screen.getByText(/a relation that no longer exists/).closest('li')!, 'Orders');
    await vi.waitFor(() => expect(screen.queryByText(/a relation that no longer exists/)).toBeNull());
    expect(added.getAttributes()['context-end']).toBe('orders');
  }, 20000);

  it('lets a chat widget talk to another agent', async () => {
    vi.spyOn(diagramHelpers, 'getAgentOptions').mockReturnValue(['Sales', 'Helpdesk'].map((agent) => ({ value: agent, label: agent })));
    const chat = await lostOf({ type: 'agent-component', attributes: { 'agent-name': 'Support' } });
    await choose(screen.getByText(/talks to the agent "Support"/).closest('li')!, 'Helpdesk');
    await vi.waitFor(() => expect(screen.queryByText(/talks to the agent/)).toBeNull());
    expect(chat.getAttributes()['agent-name']).toBe('Helpdesk');
    vi.restoreAllMocks();
  }, 20000);

  it('changes the class of a series, not the same letters in its name', async () => {
    const chart = await lostOf({ type: 'bar-chart', attributes: { series: JSON.stringify([
      { name: 'Order per month', 'data-source': 'Order' }, { name: 'Order lines', ...Customer }]) } });
    await choose(screen.getByText(/shows a class that was deleted/).closest('li')!, 'Purchase order');
    await vi.waitFor(() => expect(screen.queryByText(/shows a class that was deleted/)).toBeNull());
    expect(JSON.parse(chart.getAttributes().series as string)).toMatchObject([
      { name: 'Order per month', 'data-source': 'PurchaseOrder' }, { name: 'Order lines', 'data-source': 'Customer' }]);
  }, 20000);

  it('does not offer to remove the only page', () => {
    editor.Pages.getAll().filter((page) => page.getName() !== 'Customers').forEach((page) => editor.Pages.remove(page));
    deleteCustomer();
    render(<GuiProblems editor={editor} />);
    click(/review/i);
    expect(screen.getAllByText('Show it').length).toBeGreaterThan(0);
    expect(screen.queryByText('Remove page Customers')).toBeNull();
  });

  it('removes the page of a deleted class', async () => {
    deleteCustomer();
    render(<GuiProblems editor={editor} />);
    click(/review/i);
    fireEvent.click(screen.getAllByText('Remove page Customers')[0]);
    await vi.waitFor(() => expect(screen.queryByText('Remove page Customers')).toBeNull());
    expect(pageNames(editor)).not.toContain('Customers');
  });
});
