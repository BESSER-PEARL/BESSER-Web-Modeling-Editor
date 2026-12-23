import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Editor } from 'grapesjs';
import { GenerateScreensDialog } from '../GenerateScreensDialog';
import { GuiProblems } from '../GuiProblems';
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

  it('removes the page of a deleted class', async () => {
    deleteCustomer();
    render(<GuiProblems editor={editor} />);
    click(/review/i);
    fireEvent.click(screen.getAllByText('Remove page Customers')[0]);
    await vi.waitFor(() => expect(screen.queryByText('Remove page Customers')).toBeNull());
    expect(pageNames(editor)).not.toContain('Customers');
  });
});
