import grapesjs, { type Component, type Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultProject } from '../../../../shared/types/project';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { getFormFields } from '../diagram-helpers';
import { followRenames } from '../followRenames';
import { nameFormParts } from '../setup/formTypes';
import { setupInputBlocks } from '../setup/setupInputBlocks';
import { setProjectWithClasses } from './projectWithClasses';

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
          attribute('genre', 'Genre', { isOptional: true }), attribute('in_stock', 'bool'), attribute('contact_email', 'str', { isOptional: true, defaultValue: 'me@shop.lu' }),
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

  it('offers no message while it opens a page after saving, where the app does not show it', () => {
    const form = add({ type: 'gui-form' });
    const settings = () => form.getTraits().map((trait) => trait.getName());
    expect(settings()).toContain('success-message');

    form.set('success-screen', 'page:home');
    expect(settings()).not.toContain('success-message');
    expect(reopen().getTrait('success-message')).toBeFalsy();

    form.set('success-screen', '');
    expect(settings()).toContain('success-message');
  });

  it('can open the page of the record it saves, and of the record that is open', () => {
    const record = (name: string) => editor.Pages.add({ id: name, name, record_class: `cls-${name}` } as never)!;
    const pages = (form: Component) => form.getTrait('success-screen').getOptions().map(({ id }) => id).filter(Boolean).slice(1);
    const [, library] = [record('Book'), record('Library')];
    const form = add({ type: 'gui-form' });
    editor.select(form);
    expect(pages(form)).toEqual([]);

    form.set('data-source', 'cls-Book');
    expect(pages(form)).toEqual(['page:Book']);

    editor.Pages.select(library);
    const onLibrary = add({ type: 'gui-form', attributes: { 'data-source': 'cls-Book' } });
    editor.select(onLibrary);
    expect(pages(onLibrary)).toEqual(['page:Book', 'page:Library']);
    onLibrary.set('form-mode', 'edit');
    expect(pages(onLibrary)).toEqual(['page:Library']);
  });

  it('asks for the two records that a record of an association class links', () => {
    vi.restoreAllMocks();
    setProjectWithClasses(
      { Student: { attributes: [['name', 'str']] }, Course: { attributes: [['title', 'str']] }, Teacher: { attributes: [['name', 'str']] },
        Enrollment: { attributes: [['grade', 'int']] } },
      [[['Student', 'students', '*'], ['Course', 'courses', '*'], { linkClass: 'Enrollment' }],
        [['Enrollment', 'enrollments', '*'], ['Teacher', 'teacher', '1']]]);

    expect(getFormFields('Enrollment').filter(({ isEnd }) => isEnd)).toMatchObject([
      { name: 'students', label: 'Student', type: 'Student', isMany: false, isRequired: true, isUsual: true },
      { name: 'courses', label: 'Course', type: 'Course', isMany: false, isRequired: true, isUsual: true },
      { name: 'teacher', type: 'Teacher', isMany: false, isRequired: true, isUsual: true },
    ]);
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

  it('shows what it starts from in the app', () => {
    const form = add({ type: 'gui-form', attributes: { 'data-source': 'cls-Book' }, components: [
      { type: 'gui-input-text', 'default-value': 'Hello' }, { type: 'gui-input-textarea', 'default-value': 'Dear' },
      { type: 'gui-input-spinner' }, { type: 'gui-input-slider', 'input-min': '5', 'input-max': '50' },
      { type: 'gui-input-checkbox', 'default-checked': true }, { type: 'gui-input-toggle' },
      { type: 'gui-input-radio', 'select-options': 'Red, Blue', 'default-value': 'Blue' },
      { type: 'gui-input-checkbox-group', 'select-options': 'A, B, C', 'default-value': 'A, C' },
      { type: 'gui-input-rating', 'default-value': '2' }, { type: 'gui-input-text', 'field-name': 'contact_email' },
    ] });
    const shown = () => {
      const [text, area, spinner, slider, checkbox, toggle, radio, group, rating, email] = form.components().models;
      const start = (input: Component, name = 'value') => parts(input, 'input').map((control) => control.getAttributes()[name]);
      return [
        start(text), parts(area, 'textarea')[0].components().at(0).get('content'), start(spinner),
        [parts(slider, 'input')[0].getAttributes()].map(({ min, max, value }) => [min, max, value]).flat(),
        start(checkbox, 'checked'), toggle.getAttributes()['data-default-checked'], start(radio, 'checked'), start(group, 'checked'),
        parts(rating, 'span').map((star) => star.getAttributes()['data-empty'] ?? 'full'),
        start(email),
      ];
    };
    const expected = [
      ['Hello'], 'Dear', [undefined], ['5', '50', '5'], ['true'], 'false', [undefined, true], [true, undefined, true],
      ['full', 'full', 'true', 'true', 'true'], ['me@shop.lu'],
    ];
    expect(shown()).toEqual(expected);

    form.components().at(0).set('default-value', '');
    expect(shown()[0]).toEqual([undefined]);
  });

  it('stays connected to an attribute that got another name', () => {
    const form = add({ type: 'gui-form' });
    form.set('data-source', 'cls-Book');
    form.components().at(1).set('input-label', 'What it costs');
    const attributes = MODEL.nodes[0].data.attributes as { name: string }[];
    const names = attributes.map(({ name }) => name);
    try {
      // The old name goes to another attribute: the name alone would lead to the wrong one
      ['unit_title', 'price', 'contact_email'].forEach((name, index) => {
        attributes[names.indexOf(name)].name = ['heading', 'cost', 'unit_title'][index];
      });
      reopen();
      followRenames(editor);
    } finally {
      attributes.forEach((row, index) => { row.name = names[index]; });
    }

    const inputs = editor.getWrapper()!.components().at(0).components().models;
    expect([0, 1, 4].map((index) => inputs[index].getAttributes())).toMatchObject([
      { 'data-field-id': 'attr-unit_title', 'data-field-name': 'heading', 'data-label': 'Heading' },
      { 'data-field-id': 'attr-price', 'data-field-name': 'cost', 'data-label': 'What it costs' },
      { 'data-field-id': 'attr-contact_email', 'data-field-name': 'unit_title' },
    ]);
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
