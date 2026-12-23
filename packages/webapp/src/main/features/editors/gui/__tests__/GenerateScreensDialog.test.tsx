import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Editor } from 'grapesjs';
import { GenerateScreensDialog } from '../GenerateScreensDialog';
import { GuiProblems } from '../GuiProblems';
import { setProjectWithClasses } from './projectWithClasses';
import { headlessEditor, pageNames, setShop, shopEditor, SHOP_ASSOCIATIONS, SHOP_CLASSES, SHOP_ENUMS } from './screens';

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
    click(/replace all 7 pages/i);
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

  it('removes the page of a deleted class', async () => {
    const { Customer: _, ...rest } = SHOP_CLASSES;
    setProjectWithClasses(rest, [SHOP_ASSOCIATIONS[0]], SHOP_ENUMS);
    render(<GuiProblems editor={editor} />);
    click(/review/i);
    fireEvent.click(screen.getAllByText('Remove page Customers')[0]);
    await vi.waitFor(() => expect(screen.queryByText('Remove page Customers')).toBeNull());
    expect(pageNames(editor)).not.toContain('Customers');
  });
});
