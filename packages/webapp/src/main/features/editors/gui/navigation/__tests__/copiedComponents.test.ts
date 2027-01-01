import { afterEach, describe, expect, it } from 'vitest';
import grapesjs, { type Component, type Editor } from 'grapesjs';
import { keepCopiesTogether, pointAtCopy } from '../pageOperations';

/**
 * A section with a table and two buttons that work on it was copied: the buttons of the copy still named the table
 * of the original. In the app, a click on the second "Delete" deleted the record selected in the first table.
 */
const section = {
  tagName: 'section', attributes: { id: 'books' }, components: [
    { tagName: 'div', attributes: { id: 'table-1' } },
    { tagName: 'button', attributes: { id: 'delete-1', 'data-instance-source': 'table-1' }, 'instance-source': 'table-1' },
    { tagName: 'label', attributes: { for: 'title-1' } },
    { tagName: 'input', attributes: { id: 'title-1' } },
  ],
};
/** A button outside the section that works on its table. */
const loneButton = { tagName: 'button', attributes: { id: 'discount', 'data-instance-source': 'table-1' }, 'instance-source': 'table-1' };

let editor: Editor;
const open = () => {
  editor = grapesjs.init({ headless: true, storageManager: false });
  editor.loadProjectData({ pages: [{ id: 'home', name: 'Home', component: [section, loneButton] }] } as any);
  keepCopiesTogether(editor);
  return editor.Pages.getSelected()!.getMainComponent().components().models;
};
afterEach(() => editor.destroy());

const top = () => editor.Pages.getSelected()!.getMainComponent().components().models;
/** The table a button names, as attribute and as setting, and the ids of the table and the field beside it. */
const wiring = (copy: Component) => {
  const [table, button, label, field] = copy.components().models;
  return {
    table: table.getId(), attribute: button.getAttributes()['data-instance-source'], setting: button.get('instance-source'),
    field: field.getId(), labelFor: label.getAttributes().for,
  };
};
const together = (copy: Component) => {
  const { table, attribute, setting, field, labelFor } = wiring(copy);
  expect(table).not.toBe('table-1');
  expect([attribute, setting, labelFor]).toEqual([table, table, field]);
};

describe('a copy made inside a page', () => {
  it('pasted: its buttons work on its own table, its label names its own field', () => {
    const [original] = open();
    editor.select(original);
    editor.runCommand('core:copy');
    editor.runCommand('core:paste');
    expect(top()).toHaveLength(3);
    together(top()[1]);
    // The original is as it was
    expect(wiring(original)).toEqual({ table: 'table-1', attribute: 'table-1', setting: 'table-1', field: 'title-1', labelFor: 'title-1' });
  });

  it('made with the Duplicate icon: the same', () => {
    const [original] = open();
    editor.select(original);
    editor.runCommand('tlb-clone');
    together(top()[1]);
  });

  it('pasted twice: each copy is on its own', () => {
    const [original] = open();
    editor.select(original);
    editor.runCommand('core:copy');
    editor.runCommand('core:paste');
    editor.runCommand('core:paste');
    const [first, second] = [top()[1], top()[2]];
    together(first);
    together(second);
    expect(wiring(first).table).not.toBe(wiring(second).table);
  });

  it('made with Ctrl+D: the same', () => {
    const [original] = open();
    const [copy] = original.parent()!.append(original.clone());
    pointAtCopy(editor, [original], [copy]);
    together(copy);
  });

  it('of a table and its button, selected as two elements: the copied button works on the copied table', () => {
    const [original] = open();
    const [table, button] = original.components().models;
    editor.select([table, button]);
    editor.runCommand('core:copy');
    editor.runCommand('core:paste');
    const [, tableCopy, , buttonCopy] = original.components().models;
    expect(tableCopy.getId()).not.toBe('table-1');
    expect([buttonCopy.getAttributes()['data-instance-source'], buttonCopy.get('instance-source')]).toEqual([tableCopy.getId(), tableCopy.getId()]);
    expect(button.getAttributes()['data-instance-source']).toBe('table-1');
  });

  it('of a button alone keeps the table of the button', () => {
    const [, button] = open();
    editor.select(button);
    editor.runCommand('core:copy');
    editor.runCommand('core:paste');
    const copy = top()[2];
    expect(copy.getId()).not.toBe('discount');
    expect([copy.getAttributes()['data-instance-source'], copy.get('instance-source')]).toEqual(['table-1', 'table-1']);
  });
});
