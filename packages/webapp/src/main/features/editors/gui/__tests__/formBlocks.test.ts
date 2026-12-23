import grapesjs, { type Component, type Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultProject } from '../../../../shared/types/project';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { getFormFields } from '../diagram-helpers';
import { nameFormParts } from '../setup/formTypes';
import { setupInputBlocks } from '../setup/setupInputBlocks';

vi.mock('react-toastify', () => ({ toast: { info: vi.fn(), warning: vi.fn() } }));

const attribute = (name: string, attributeType: string, more = {}) => ({ id: `attr-${name}`, name, attributeType, ...more });
const edge = (id: string, source: string, target: string, data: object, type = 'ClassBidirectional') => ({ id, source, target, type, data });

const MODEL = {
  version: '4.0.0', type: 'ClassDiagram',
  nodes: [
    {
      id: 'cls-Book', type: 'class', data: {
        name: 'Book', methods: [], attributes: [
          attribute('id', 'int'), attribute('unit_title', 'str'), attribute('price', 'float', { isOptional: true }),
          attribute('genre', 'Genre', { isOptional: true }), attribute('in_stock', 'bool'), attribute('contact_email', 'str', { isOptional: true }),
          attribute('created_at', 'datetime'), attribute('total', 'float', { isDerived: true }),
        ],
      },
    },
    { id: 'cls-Author', type: 'class', data: { name: 'Author', methods: [], attributes: [attribute('name', 'str')] } },
    { id: 'cls-Library', type: 'class', data: { name: 'Library', methods: [], attributes: [attribute('name', 'str')] } },
    {
      id: 'enum-Genre', type: 'class', data: {
        name: 'Genre', stereotype: 'enumeration', methods: [], attributes: [{ id: 'l1', name: 'NOVEL' }, { id: 'l2', name: 'POETRY' }],
      },
    },
  ],
  edges: [
    edge('e1', 'cls-Book', 'cls-Author', { sourceRole: 'books', sourceMultiplicity: '*', targetRole: 'authors', targetMultiplicity: '1..*' }),
    edge('e2', 'cls-Book', 'cls-Library', { sourceRole: 'books', sourceMultiplicity: '*', targetRole: 'library', targetMultiplicity: '1' }),
  ],
};

let editor: Editor;

beforeEach(() => {
  const project = createDefaultProject('Test', '', 'user');
  project.diagrams.ClassDiagram = [{ id: 'cd', title: 'Classes', lastUpdate: '', model: MODEL as never }];
  vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockReturnValue(project);
  editor = grapesjs.init({ container: document.createElement('div'), headless: true, storageManager: false });
  setupInputBlocks(editor);
});

afterEach(() => {
  editor.destroy();
  vi.restoreAllMocks();
});

const add = (component: object): Component => editor.addComponents(component as never)[0];
const parts = (component: Component, tagName: string): Component[] => {
  const found: Component[] = [];
  component.onAll((part) => { if (part !== component && part.get('tagName') === tagName) found.push(part); });
  return found;
};
const text = (component: Component): string => component.toHTML().replace(/<[^>]*>/g, '').trim();
const fieldNames = (form: Component) => form.components().models.map((child) => child.getAttributes()['data-field-name'] ?? child.get('tagName'));
/** Save the project and open it again. */
const reopen = (): Component => {
  editor.loadProjectData(JSON.parse(JSON.stringify(editor.getProjectData())));
  return editor.getWrapper()!.components().at(0);
};

describe('a form and its class', () => {
  it('gets an input for each value a record needs when its class is chosen', () => {
    const form = add({ type: 'gui-form' });

    form.set('data-source', 'cls-Book');

    expect(fieldNames(form)).toEqual(['unit_title', 'price', 'genre', 'in_stock', 'contact_email', 'authors', 'library', 'button']);
    expect(form.components().models.slice(0, 7).map((child) => String(child.get('type')).replace('gui-input-', ''))).toEqual(
      ['text', 'number', 'dropdown', 'checkbox', 'email', 'multi-select', 'dropdown']);
    expect(form.components().at(0).getAttributes()).toMatchObject(
      { 'data-label': 'Unit title', 'data-required': 'true', 'data-field-id': 'attr-unit_title' });
    expect(form.components().at(1).getAttributes()['data-required']).toBe('false');
  });

  it('adds only the fields that are missing, above the button, and never removes one', () => {
    const form = add({ type: 'gui-form', attributes: { 'data-source': 'cls-Library' }, components: [
      { tagName: 'h2', components: [{ type: 'textnode', content: 'New book' }] },
      { type: 'gui-input-text', 'field-name': 'unit_title', 'input-label': 'Name of the book' },
    ] });

    form.set('data-source', 'cls-Book');
    expect(fieldNames(form)).toEqual(['h2', 'unit_title', 'button']);

    const addFields = form.getTrait('add-fields') as never as { runCommand: () => void };
    addFields.runCommand();
    expect(fieldNames(form)).toEqual(['h2', 'unit_title', 'price', 'genre', 'in_stock', 'contact_email', 'authors', 'library', 'button']);
    expect(form.components().at(1).getAttributes()['data-label']).toBe('Name of the book');
  });

  it('is one step to undo', async () => {
    const form = add({ type: 'gui-form' });
    await new Promise((resolve) => { setTimeout(resolve); });
    form.set('data-source', 'cls-Book');

    editor.UndoManager.undo();

    expect(fieldNames(form)).toEqual(['button']);
    expect(form.getAttributes()['data-source'] || '').toBe('');
  });

  it('keeps its settings and its fields after a save', () => {
    const form = add({ type: 'gui-form' });
    form.set('data-source', 'cls-Book');
    form.set({ 'form-mode': 'edit', 'success-screen': 'page:home', 'success-message': 'Saved!' });
    form.getTrait('submit-text').setValue('Add book');
    const fields = fieldNames(form);

    const opened = reopen();

    expect(opened.getAttributes()).toMatchObject(
      { 'data-source': 'cls-Book', 'data-mode': 'edit', 'data-success-screen': 'page:home', 'data-success-message': 'Saved!' });
    expect(fieldNames(opened)).toEqual(fields);
    expect(opened.getTrait('submit-text').getValue()).toBe('Add book');
    expect(text(parts(opened, 'button')[0])).toBe('Add book');
  });

  it('has a button that saves, and no hint among its content', () => {
    const form = add({ type: 'gui-form', components: [{ tagName: 'p', components: [{ type: 'textnode', content: 'Drag input fields here' }] }] });

    expect(form.components().models.map((child) => [child.get('tagName'), child.getAttributes().type])).toEqual([['button', 'submit']]);
  });

  it('does not take a Cancel button for the one that saves', () => {
    const cancel = { tagName: 'button', attributes: { type: 'button', 'data-action-type': 'navigate', 'data-target-screen': 'page:home' },
      components: [{ type: 'textnode', content: 'Cancel' }] };
    const form = add({ type: 'gui-form', components: [cancel] });

    expect(parts(form, 'button').map(text)).toEqual(['Cancel', 'Save']);
    form.getTrait('submit-text').setValue('Add book');
    expect(parts(form, 'button').map(text)).toEqual(['Cancel', 'Add book']);
  });

  it('puts a field dropped below the button above it', async () => {
    const form = add({ type: 'gui-form' });
    form.append({ type: 'gui-input-text' });
    await Promise.resolve();
    expect(form.components().models.map((child) => child.get('type'))[0]).toBe('gui-input-text');
  });

  it('offers what the backend takes for a record', () => {
    expect(getFormFields('cls-Library').map(({ name, isUsual }) => [name, isUsual])).toEqual([['name', true], ['books', false]]);
  });
});

describe('an input', () => {
  it('shows its label on the canvas, and takes the name of its field when it has none', () => {
    const form = add({ type: 'gui-form', attributes: { 'data-source': 'cls-Book' }, components: [{ type: 'gui-input-text' }] });
    const input = form.components().at(0);

    input.set('field-name', 'unit_title');
    expect(input.getAttributes()['data-label']).toBe('Unit title');
    expect(text(parts(input, 'label')[0])).toBe('Unit title');

    input.set('field-name', 'contact_email');
    expect(input.getAttributes()['data-label']).toBe('Contact email');

    input.set('input-label', 'Write <us>');
    input.set('field-name', 'unit_title');
    expect(input.getAttributes()['data-label']).toBe('Write <us>');
    expect(parts(input, 'label')[0].components().at(0).get('content')).toBe('Write <us>');
  });

  it('takes a label that was once typed on the canvas', () => {
    const input = add({ type: 'gui-input-text', components: [
      { tagName: 'label', type: 'label', components: [{ type: 'textnode', content: 'Your e-mail' }] }, { tagName: 'input' },
    ] });
    expect(input.getAttributes()['data-label']).toBe('Your e-mail');
    expect(add({ type: 'gui-input-text' }).getAttributes()['data-label']).toBe('');
  });

  it('is selected as a whole: its parts are not, in saved projects either', () => {
    add({ type: 'gui-input-dropdown', 'select-options': 'Red, Blue' });
    parts(reopen(), 'select').concat(parts(editor.getWrapper()!, 'option'), parts(editor.getWrapper()!, 'label')).forEach((part) => {
      expect([part.get('selectable'), part.get('hoverable')]).toEqual([false, false]);
    });
  });

  it('shows its choices: those typed, else those of the enumeration', () => {
    const form = add({ type: 'gui-form', attributes: { 'data-source': 'cls-Book' }, components: [
      { type: 'gui-input-dropdown', 'field-name': 'genre' }, { type: 'gui-input-radio' },
    ] });
    const [dropdown, radio] = form.components().models;
    expect(parts(dropdown, 'option').map(text).slice(1)).toEqual(['NOVEL', 'POETRY']);
    expect(dropdown.getAttributes()['data-options']).toBe('');

    radio.set('select-options', 'Red, Blue, Green');
    expect(parts(radio, 'label').slice(1).map(text)).toEqual(['Red', 'Blue', 'Green']);
  });

  it('offers attributes and related records of the class of its form', () => {
    const form = add({ type: 'gui-form', attributes: { 'data-source': 'cls-Book' }, components: [{ type: 'gui-input-text' }] });
    editor.select(form.components().at(0));
    const options = form.components().at(0).getTrait('field-name').getOptions().map(({ label }) => label);
    expect(options).toEqual(expect.arrayContaining(['unit_title', 'authors (Author)', 'library (Library)']));
    expect(options).not.toContain('created_at');
  });

  it('keeps the settings a Python import has only in the attributes', () => {
    const input = add({ type: 'gui-input-number', attributes: { 'data-required': 'true', 'data-default-value': '3', 'data-min': '1' } });
    expect(input.getAttributes()).toMatchObject({ 'data-required': 'true', 'data-default-value': '3', 'data-min': '1' });
    expect([input.get('required'), input.get('default-value')]).toEqual([true, '3']);
  });

  it('has no step of its own, so a spinner takes decimals', () => {
    expect(add({ type: 'gui-input-spinner' }).getAttributes()['data-step']).toBe('');
  });
});

describe('a plain form of the assistant', () => {
  const page = () => ({ pages: [{ id: 'p', frames: [{ component: { type: 'wrapper', components: [
    { tagName: 'form', attributes: { 'data-source': 'cls-Book' }, components: [
      { tagName: 'label', type: 'text', classes: ['pretty'], components: [{ type: 'textnode', content: 'Title' }] },
      { tagName: 'input', attributes: { name: 'unit_title', class: 'fancy' } },
      { tagName: 'button', attributes: { type: 'submit' }, components: [{ type: 'textnode', content: 'Add' }] },
    ] },
    { tagName: 'form', attributes: { role: 'search' }, components: [{ tagName: 'input', attributes: { name: 'q' } }] },
  ] } }] }] });

  it('gets the settings of a form, and its inputs keep their look', () => {
    editor.loadProjectData(nameFormParts(page()) as never);
    const [form, search] = editor.getWrapper()!.components().models;
    expect([form.get('type'), search.get('type')]).toEqual(['gui-form', '']);

    const input = parts(form, 'input')[0];
    editor.select(input);
    expect(input.getTrait('label-text').getValue()).toBe('Title');
    input.getTrait('label-text').setValue('Name');
    input.getTrait('name').setValue('contact_email');
    expect(text(parts(form, 'label')[0])).toBe('Name');
    expect(input.getAttributes()).toMatchObject({ name: 'contact_email' });
    expect(input.getClasses()).toEqual(['fancy']);
    expect(parts(form, 'button')).toHaveLength(1);
    // The backend reads the tag of a plain input, which GrapesJS only saves when it is not the type's default
    expect(JSON.parse(JSON.stringify(input))).toMatchObject({ type: 'input', tagName: 'input' });
  });

  it('is changed once: a second load finds nothing to do', () => {
    const once = nameFormParts(page());
    expect(nameFormParts(JSON.parse(JSON.stringify(once)))).toEqual(once);
  });
});
