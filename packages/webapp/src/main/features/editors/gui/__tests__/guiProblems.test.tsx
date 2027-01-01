/** The list of what the pages lost, with its offers to repair. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Editor } from 'grapesjs';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VARIANT_FIELD } from '../../../../shared/utils/buildWebAppVersions';
import { followModel } from '../followModel';
import { GuiProblems } from '../GuiProblems';
import { setProjectWithClasses } from './projectWithClasses';
import { headlessEditor, setShop } from './screens';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

let editor: Editor;
afterEach(() => {
  cleanup();
  editor.destroy();
});

/** The table of a page with this filter, or another part, with the list of problems open. */
async function review(filter: string, part?: object) {
  setShop();
  editor = headlessEditor();
  editor.loadProjectData({ pages: [{ id: 'p', name: 'Home', component: { type: 'wrapper', components: [
    part ?? { type: 'table', attributes: { 'data-source': 'Customer', 'chart-title': 'All', filter, columns: [{ field: 'name', label: 'Name', columnType: 'field' }] } },
  ] } }] } as never);
  vi.spyOn(editor, 'store').mockResolvedValue({} as never);
  render(<GuiProblems editor={editor} />);
  await act(async () => fireEvent.click(screen.getByText('Review')));
  return editor.Pages.getAll()[0].getMainComponent().components().at(0);
}

describe('a condition on a field that is gone', () => {
  it('can be removed, and the other conditions stay', async () => {
    const table = await review("name = 'x' and gone = 1");
    await act(async () => fireEvent.click(screen.getByText('Remove it')));
    expect(table.getAttributes().filter).toBe("name = 'x'");
  });

  it('can be removed from a series, whose chart has no filter of its own', async () => {
    const chart = await review('', { type: 'bar-chart', attributes: { series: JSON.stringify([
      { name: 'S', 'data-source': 'Customer', 'label-field': 'name', 'data-field': 'name', filter: "name = 'x' and gone = 1" }]) } });
    await act(async () => fireEvent.click(screen.getByText('Remove it')));
    expect(JSON.parse(chart.getAttributes().series)[0].filter).toBe("name = 'x'");
  });

  // "Remove it" deleted the whole filter, and the app then listed every record
  it.each(["(name = 'x') and (gone = 1)", "name = 'x' or gone = 1"])('is only shown when rows cannot show the filter: %s', async (filter) => {
    const table = await review(filter);
    expect(screen.getByRole('listitem')).toHaveTextContent('gone');
    expect(screen.getByText('Show it')).toBeInTheDocument();
    expect(screen.queryByText('Remove it')).not.toBeInTheDocument();
    expect(table.getAttributes().filter).toBe(filter);
  });
});

/** Opens a page with these parts and the list of its problems, after `change` of the class diagram. */
async function reviewAfter(change: () => void, components: object[], versions?: object[]) {
  editor = headlessEditor();
  editor.loadProjectData({ pages: [{ id: 'p', name: 'Home', component: { type: 'wrapper', components }, ...(versions && { [VARIANT_FIELD]: JSON.stringify(versions) }) }] } as never);
  followModel(editor);
  change();
  followModel(editor);
  vi.spyOn(editor, 'store').mockResolvedValue({} as never);
  render(<GuiProblems editor={editor} />);
  await act(async () => fireEvent.click(screen.getByText('Review')));
  return () => editor.Pages.getAll()[0].getMainComponent().components().models;
}

async function chooseOption(name: RegExp) {
  Element.prototype.scrollIntoView = vi.fn();
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
  await act(async () => fireEvent.click(screen.getByRole('option', { name })));
}

describe('a value that other fields have too', () => {
  const orders = (status: string[]) => setProjectWithClasses(
    { Order: { attributes: [['note', 'str'], ['status', 'Status'], ['ticket', 'Ticket']] } }, [], { Status: status, Ticket: ['PAID', 'NEW'] });
  const table = { type: 'table', attributes: { 'data-source': 'Order', filter: "status = 'PAID' and note = 'PAID' and ticket = 'PAID'" } };

  it('is removed from the field that lost it only', async () => {
    orders(['OPEN', 'PAID']);
    const parts = await reviewAfter(() => orders(['OPEN']), [table]);
    await act(async () => fireEvent.click(screen.getByText('Remove it')));
    expect(parts()[0].getAttributes().filter).toBe("note = 'PAID' and ticket = 'PAID'");
  });

  it('is replaced for the field that lost it only', async () => {
    orders(['OPEN', 'PAID']);
    const parts = await reviewAfter(() => orders(['OPEN']), [table]);
    await chooseOption(/open/i);
    expect(parts()[0].getAttributes().filter).toBe("status = 'OPEN' and note = 'PAID' and ticket = 'PAID'");
  });
});

describe('a deleted field whose name another one got', () => {
  const change = () => {
    setProjectWithClasses({ Order: { attributes: [['mail', 'str']] } });
    const project = ProjectStorageRepository.getCurrentProject()!;
    (project.diagrams.ClassDiagram[0].model as any).nodes[0].data.attributes[0].name = 'email';
    ProjectStorageRepository.saveProject(project);
  };
  const table = { type: 'table', attributes: { 'data-source': 'Order', filter: "email = 'a' and mail = 'b'" } };
  const open = () => {
    setProjectWithClasses({ Order: { attributes: [['email', 'str'], ['mail', 'str']] } });
    return reviewAfter(change, [table]);
  };

  it('is one problem, and the other field gets its name once it is removed', async () => {
    const parts = await open();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    await act(async () => fireEvent.click(screen.getByText('Remove it')));
    expect(parts()[0].getAttributes().filter).toBe("email = 'b'");
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('can be replaced by that other field', async () => {
    const parts = await open();
    await chooseOption(/^email$/i);
    expect(parts()[0].getAttributes().filter).toBe("email = 'a' and email = 'b'");
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });
});

it('says how many components go with a deleted field, and tells of the versions that still name it', async () => {
  const customers = (...attributes: [string, string][]) => setProjectWithClasses({ Customer: { attributes } });
  customers(['name', 'str'], ['email', 'str']);
  const table = { type: 'table', attributes: { 'data-source': 'Customer', filter: "email = 'a' and name = 'b'" } };
  const parts = await reviewAfter(() => customers(['name', 'str']), [
    table, { type: 'metric-card', attributes: { 'data-source': 'Customer', 'data-field': 'Customer.email', 'metric-title': 'Mails' } },
  ], [{ id: 'v', profileId: 'u', profileName: 'Ana', snapshot: { components: [table], css: [] } }]);
  await act(async () => fireEvent.click(screen.getByText('Remove it everywhere (1 component goes)')));
  expect(parts().map((part) => part.get('type'))).toEqual(['table']);
  expect(screen.getByRole('listitem')).toHaveTextContent('Home (Ana)');
  expect(screen.queryByText(/^Remove it/)).not.toBeInTheDocument();
  await act(async () => fireEvent.click(screen.getByText('Show it')));
  await act(async () => fireEvent.click(screen.getByText('Review')));
  await act(async () => fireEvent.click(screen.getByText('Remove it')));
  expect(parts()[0].getAttributes().filter).toBe("name = 'b'");
  expect(screen.queryAllByRole('listitem')).toHaveLength(0);
});

describe('a layer of a map that lost its class', () => {
  it('can be removed, and the map keeps the others', async () => {
    const layers = [{ name: 'Gone', type: 'points', dataSource: 'Town' }, { name: 'All', type: 'points', dataSource: 'Customer' }];
    const map = await review('', { type: 'map', attributes: { 'map-layers': JSON.stringify(layers) } });
    await act(async () => fireEvent.click(screen.getByText('Remove it')));
    expect(JSON.parse(map.getAttributes()['map-layers'])).toEqual([layers[1]]);
    expect(editor.getWrapper()!.components()).toHaveLength(1);
  });
});
