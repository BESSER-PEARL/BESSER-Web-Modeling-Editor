/** What the class diagram got since the pages were made: told once, and shown only with a yes. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followModel, modelNamesOf, setModelNames } from '../followModel';
import { GuiProblems, liveModel } from '../GuiProblems';
import { findNews } from '../modelNews';
import { newsText } from '../utils/problemText';
import { contentOf, ofType, pageNames, setShop, shopEditor, SHOP_ASSOCIATIONS, SHOP_CLASSES, SHOP_ENUMS } from './screens';
import { setProjectWithClasses } from './projectWithClasses';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

let editor: Editor;
beforeEach(async () => {
  editor = await shopEditor();
  vi.spyOn(editor, 'store').mockResolvedValue({} as never);
  followModel(editor);
});
afterEach(() => {
  cleanup();
  editor.destroy();
});

const withPhone = () => {
  setProjectWithClasses({ ...SHOP_CLASSES, Customer: { attributes: [...SHOP_CLASSES.Customer.attributes!, ['phone', 'str']] } }, SHOP_ASSOCIATIONS, SHOP_ENUMS);
  followModel(editor);
};
const columnsOf = (page: string) => ofType(contentOf(editor, page), 'table')[0].getAttributes().columns.map(({ field }: any) => field);
const fieldsOf = (page: string) => contentOf(editor, page).map((one) => one.getAttributes()['data-field-name']).filter(Boolean);
const review = async () => {
  render(<GuiProblems editor={editor} />);
  await act(async () => fireEvent.click(screen.getByText('Review')));
};

it('tells nothing of pages that were just made', () => {
  expect(findNews(liveModel(editor))).toEqual([]);
});

describe('a new attribute', () => {
  it('changes no page by itself, and is told with the pages that can show it', () => {
    withPhone();
    expect(columnsOf('Customers')).toEqual(['name', 'email']);
    const news = findNews(liveModel(editor));
    expect(news.map(newsText)).toEqual(['Customer has a new attribute, "phone".']);
    expect(new Set(news[0].places.map(({ page }) => page))).toEqual(new Set(['Customers', 'Customer']));
  });

  it('is shown in the tables and forms with one click', async () => {
    withPhone();
    await review();
    await act(async () => fireEvent.click(screen.getByText(/^Show it on/)));
    expect(columnsOf('Customers')).toEqual(['name', 'email', 'phone']);
    expect(fieldsOf('Customer')).toContain('phone');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('is not told again after "Not now", also once the pages are saved and opened again', async () => {
    withPhone();
    await review();
    await act(async () => fireEvent.click(screen.getByText('Not now')));
    expect(columnsOf('Customers')).toEqual(['name', 'email']);
    editor.loadProjectData(JSON.parse(JSON.stringify(editor.getProjectData())));
    followModel(editor);
    expect(findNews(liveModel(editor))).toEqual([]);
  });
});

it('a new class is offered its pages', async () => {
  setShop({ Supplier: { attributes: [['name', 'str']] } });
  followModel(editor);
  await review();
  expect(screen.getByText('The class Supplier has no page yet.')).toBeInTheDocument();
  await act(async () => fireEvent.click(screen.getByText('Add its pages')));
  expect(pageNames(editor)).toContain('Suppliers');
  expect(findNews(liveModel(editor))).toEqual([]);
});

describe('an attribute that was deleted', () => {
  const fieldsUsed = () => JSON.stringify(liveModel(editor)).match(/"(?:field|data-field-name|sort-field)":"(?:email|Customer\.email)"/g) ?? [];
  const lose = async () => {
    setProjectWithClasses({ ...SHOP_CLASSES, Customer: { attributes: [['name', 'str'], ['alias', 'str']] } }, SHOP_ASSOCIATIONS, SHOP_ENUMS);
    const known = modelNamesOf(editor)!;
    setModelNames(editor, { ...known, names: { ...known.names, 'Customer.alias': 'Customer.alias' } });
    followModel(editor);
    await review();
  };

  it('is one entry for all the pages that name it, and one click takes it out of them', async () => {
    await lose();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('The field "Email" no longer exists. It is used on: Purchase orders, Customers, Customer, Product.')).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByText(/^Remove it everywhere/)));
    expect(columnsOf('Customers')).toEqual(['name']);
    expect(fieldsUsed()).toEqual([]);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('is replaced on all of them with one choice', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    await lose();
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    await act(async () => fireEvent.click(screen.getByRole('option', { name: 'Alias' })));
    expect(columnsOf('Customers')).toEqual(['name', 'alias']);
    expect(fieldsOf('Customer')).toContain('alias');
    expect(fieldsUsed()).toEqual([]);
  });
});
