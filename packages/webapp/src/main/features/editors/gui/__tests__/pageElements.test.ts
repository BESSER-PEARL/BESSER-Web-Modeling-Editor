import fs from 'fs';
import path from 'path';
import grapesjs, { type Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerButtonComponent } from '../component-registrars/registerButtonComponent';
import { CANVAS_STYLES } from '../registerAllComponents';
import { isDataBindable, removeUnusedBinding } from '../utils/dataBinding';

let editor: Editor;

beforeEach(() => {
  editor = grapesjs.init({ container: document.createElement('div'), headless: true, storageManager: false });
  registerButtonComponent(editor);
});

afterEach(() => editor.destroy());

const add = (component: object) => editor.addComponents(component)[0];

describe('the target "Custom URL" of a button', () => {
  const traits = (button: any) => button.get('traits').map((trait: any) => trait.get('name'));

  it('has a field for the address, which is stored for the generator', () => {
    const button = add({ type: 'action-button' });
    expect(traits(button)).not.toContain('target-url');

    button.set('target-screen', 'custom');
    expect(traits(button)).toContain('target-url');
    button.set('target-url', ' https://example.org/a ');
    expect(button.getAttributes()['target-url']).toBe('https://example.org/a');
    button.set('target-url', 'www.example.org');
    expect([button.get('target-url'), button.getAttributes()['target-url']]).toEqual(['https://www.example.org', 'https://www.example.org']);

    button.set('target-screen', 'page:home');
    expect(traits(button)).not.toContain('target-url');
    expect(button.getAttributes()).not.toHaveProperty('target-url');
  });

  it('survives an edit of a button that has the address only as an attribute, as from a B-UML model', () => {
    const attributes = { 'target-screen': 'custom', 'target-url': 'https://example.org/a' };
    const button = add({ type: 'action-button', attributes });
    expect(traits(button)).toContain('target-url');

    button.set('button-label', 'Shop');
    expect(button.getAttributes()).toMatchObject(attributes);
  });
});

describe('the target page of a button', () => {
  it('is a page that shows one record only on a page of the same class', async () => {
    const page = (id: string, recordClass?: string, target = '') => ({
      id, name: id, ...(recordClass && { record_class: recordClass }),
      frames: [{ component: { type: 'wrapper', components: [{ type: 'action-button', 'target-screen': target }] } }],
    });
    editor.loadProjectData({ pages: [page('home'), page('book', 'Book'), page('edit', 'Book'), page('author', 'Author'), page('old', undefined, 'page:author')] } as any);
    await new Promise((resolve) => setTimeout(resolve, 150)); // the buttons refresh their pages once a project is open
    const choices = (id: string) => {
      const [button] = editor.Pages.get(id)!.getMainComponent().components().models as any[];
      return button.getTrait('target-screen').getOptions().map(({ value }: any) => value).filter((value: string) => value.startsWith('page:'));
    };

    expect(choices('home')).toEqual(['page:home', 'page:old']);
    expect(choices('book')).toEqual(['page:home', 'page:book', 'page:edit', 'page:old']);
    // One that was chosen before still says where it goes
    expect(choices('old')).toEqual(['page:home', 'page:author', 'page:old']);
  });
});

describe('data settings', () => {
  it('are offered only for elements whose binding the app reads', () => {
    expect(isDataBindable(add({ type: 'text', tagName: 'p', content: 'Hello' }))).toBe(false);
    expect(isDataBindable(add({ tagName: 'div' }))).toBe(false);
    expect(isDataBindable(add({ tagName: 'input' }))).toBe(false);
    expect(isDataBindable(add({ tagName: 'ul' }))).toBe(true);
  });

  it('are removed from a text that got them before', () => {
    const attributes = { id: 'intro', 'data-source': 'cls-Book', 'label-field': 'title', 'value-field': 'title' };
    const text = add({ type: 'text', attributes, classes: ['ds-lead', 'has-data-binding'] });
    const list = add({ tagName: 'ul', attributes: { 'data-source': 'cls-Book' } });
    const input = add({ type: 'input', attributes: { 'data-source': 'cls-Book' } });
    [text, list, input].forEach(removeUnusedBinding);

    expect(text.getAttributes()).toEqual({ id: 'intro', class: 'ds-lead' });
    expect(list.getAttributes()['data-source']).toBe('cls-Book');
    expect(input.getAttributes()['data-source']).toBe('cls-Book');
  });
});

describe('the canvas', () => {
  it('loads stylesheets that exist', () => {
    CANVAS_STYLES.forEach((url) => expect(fs.existsSync(path.join('assets', url)), url).toBe(true));
  });
});
