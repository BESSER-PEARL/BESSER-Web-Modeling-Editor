import grapesjs, { type Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultProject } from '../../../../shared/types/project';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { registerButtonComponent } from '../component-registrars/registerButtonComponent';
import { registerEmbedComponent } from '../component-registrars/registerEmbedComponent';
import { setupInputBlocks } from '../setup/setupInputBlocks';
import { embedAddress } from '../utils/embedAddress';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

// A project imported from Python stores the settings of a component in its attributes only
// (gui_diagram_converter.py): opening it must fill the settings, not reset the attributes.

let editor: Editor;

function open(...components: object[]): any[] {
  editor.loadProjectData({ pages: [{ id: 'p', frames: [{ component: { type: 'wrapper', components } }] }] } as never);
  return editor.getWrapper()!.components().models as any[];
}

/** What the editor saves, opened again. */
const reopen = () => open(...JSON.parse(JSON.stringify(editor.getWrapper()!.components())));

const canvasText = (component: any): string =>
  component.is('textnode') ? component.get('content') : component.components().models.map(canvasText).join('').trim();

beforeEach(() => {
  const project = createDefaultProject('Test', '', 'user');
  project.diagrams.ClassDiagram = [{
    id: 'cd', title: 'Classes', lastUpdate: '',
    model: {
      version: '4.0.0', type: 'ClassDiagram', edges: [],
      nodes: [{
        id: 'cls-Book', type: 'class',
        data: { name: 'Book', attributes: [], methods: [
          { id: 'm-sell', name: 'sell', parameters: [{ name: 'self' }] }, { id: 'm-stock', name: 'decrease_stock', parameters: [{ name: 'self' }] },
        ] },
      }],
    } as never,
  }];
  vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockReturnValue(project);
  editor = grapesjs.init({ container: document.createElement('div'), headless: true, storageManager: false });
  setupInputBlocks(editor);
  registerButtonComponent(editor);
  registerEmbedComponent(editor);
});

afterEach(() => {
  editor.destroy();
  vi.restoreAllMocks();
});

describe('an imported button', () => {
  const RUN = {
    type: 'action-button',
    attributes: {
      id: 'b', 'button-label': 'Sell', 'data-action-type': 'run-method', 'data-method-class': 'cls-Book', 'data-method-name': 'm-sell',
      'data-instance-source': 'tbl', 'data-confirmation': 'true', 'data-confirmation-message': 'Sell it?', 'data-button-style': 'danger',
    },
  };

  it('has its settings', () => {
    const [button] = open(RUN);
    expect(Object.fromEntries(['button-label', 'action-type', 'method-class', 'method', 'instance-source', 'confirmation-required',
      'confirmation-message', 'button-style'].map((name) => [name, button.get(name)]))).toEqual({
      'button-label': 'Sell', 'action-type': 'run-method', 'method-class': 'cls-Book', method: 'm-sell', 'instance-source': 'tbl',
      'confirmation-required': true, 'confirmation-message': 'Sell it?', 'button-style': 'danger',
    });
    expect(canvasText(button)).toBe('Sell');
  });

  it('keeps the rest when one setting changes', () => {
    const [button] = open(RUN);
    button.set('button-label', 'Sell now');
    expect(button.getAttributes()).toMatchObject({
      ...RUN.attributes, 'button-label': 'Sell now', 'instance-method': 'true',
    });
  });

  it('is named after its method in words, unless it was given a label', () => {
    const stock = (label: string) => ({ type: 'action-button', 'button-label': label, 'action-type': 'run-method', 'method-class': 'cls-Book', method: 'm-stock' });
    const buttons = open(stock('+ decrease_stock'), stock('decrease_stock'), stock('+ Restock'), { ...stock('Button'), method: '' });
    expect(buttons.slice(0, 3).map((button) => button.get('button-label'))).toEqual(['Decrease stock', 'Decrease stock', '+ Restock']);
    expect(buttons[0].getAttributes()['button-label']).toBe('Decrease stock');

    buttons.forEach((button) => button.set('method', 'm-sell'));
    buttons[3].set('method', 'm-stock');
    expect(buttons.map((button) => button.get('button-label'))).toEqual(['Sell', 'Sell', '+ Restock', 'Decrease stock']);
  });

  it('opens its page, and none once the page is cleared', () => {
    const [button] = open({ type: 'action-button', attributes: { 'button-label': 'Books', 'data-target-screen': 'books', 'target-screen': 'page:books' } });
    expect(button.get('target-screen')).toBe('page:books');
    button.set('target-screen', '');
    expect(button.getAttributes()).not.toHaveProperty('data-target-screen');
    expect(reopen()[0].get('target-screen')).toBe('');
  });
});

describe('imported form fields', () => {
  it('keep every setting', () => {
    const attributes = {
      'data-gui-type': 'Slider', 'data-label': 'Stock', 'data-field-name': 'stock', 'data-required': 'true',
      'data-min': '5', 'data-max': '50', 'data-step': '5',
    };
    const [slider] = open({ type: 'gui-input-slider', attributes });
    expect(slider.getAttributes()).toMatchObject(attributes);
    expect(slider.get('input-label')).toBe('Stock');
    expect(slider.get('required')).toBe(true);
    slider.set('input-max', 60);
    expect(reopen()[0].getAttributes()).toMatchObject({ ...attributes, 'data-max': '60' });
  });

  it.each([
    ['gui-input-text', { 'data-label': 'Title', 'data-placeholder': 'e.g. Dune', 'data-field-name': 'title', 'data-required': 'true' }],
    ['gui-input-dropdown', { 'data-label': 'Genre', 'data-options': 'Poetry,Horror' }],
    ['gui-input-toggle', { 'data-label': 'On', 'data-default-checked': 'true' }],
    ['gui-input-textarea', { 'data-label': 'Notes', 'data-rows': '9', 'data-max-length': '140' }],
    ['gui-input-rating', { 'data-label': 'Stars', 'data-max-stars': '7' }],
    ['gui-input-file', { 'data-label': 'Cover', 'data-accept': '.png', 'data-multiple': 'true' }],
  ])('%s', (type, attributes) => {
    const [field] = open({ type, attributes });
    expect(field.getAttributes()).toMatchObject(attributes);
    expect(canvasText(field)).toContain(attributes['data-label']);
    if ('data-placeholder' in attributes) {
      expect(field.components().at(1).getAttributes().placeholder).toBe(attributes['data-placeholder']);
    }
  });

  it('a field without a label is called what the generated app calls it', () => {
    const [field, stored] = open({ type: 'gui-input-slider' }, {
      type: 'gui-input-radio', components: [{ tagName: 'label', components: 'Radio Group' }, { tagName: 'div' }],
    });
    expect(canvasText(field)).toContain('Number');
    expect(canvasText(stored)).toContain('Choice');
    expect(stored.getAttributes()['data-label']).toBe('');
    expect(field.getAttributes()).toMatchObject({ 'data-label': '', 'data-max': '100', 'data-step': '1' });
  });

  it('a form keeps its class, mode and what happens after saving', () => {
    const attributes = { 'data-source': 'cls-Book', 'data-mode': 'edit', 'data-success-screen': 'page:books', 'data-success-message': 'Saved' };
    const [form] = open({ type: 'gui-form', attributes });
    expect([form.get('data-source'), form.get('form-mode'), form.get('success-screen'), form.get('success-message')])
      .toEqual(['cls-Book', 'edit', 'page:books', 'Saved']);
    expect(form.getAttributes()).toMatchObject(attributes);
  });

  it('an alert shows its own text', () => {
    const [alert, placed] = open(
      { type: 'gui-alert', attributes: { 'data-severity': 'Warning', 'data-title': 'Careful', 'data-content': 'Mind the gap', 'data-dismissible': 'true' } },
      { type: 'gui-alert' },
    );
    expect(alert.get('alert-dismissible')).toBe(true);
    expect(canvasText(alert)).toContain('Mind the gap');
    // Without the attribute the backend reads the text of the canvas, with its icon
    expect(placed.getAttributes()['data-content']).toBe('This is an informational message.');
  });

  /** An alert as the editor saves it, with these texts on the canvas. */
  const drawnAlert = (attributes: object, ...texts: object[]) => ({
    type: 'gui-alert', attributes: { 'data-gui-type': 'Alert', 'data-severity': 'Info', ...attributes }, components: [{ components: [
      { tagName: 'span', type: 'text', components: [{ type: 'textnode', content: 'ℹ️' }] },
      { components: texts },
    ] }],
  });
  const line = (...components: unknown[]) => ({ type: 'text', components });
  const words = (content: string) => ({ type: 'textnode', content });

  it.each([
    ['saved without the settings', drawnAlert({}, line(words('We are closed on '), { tagName: 'b', type: 'text', components: [words('Monday')] })), ''],
    ['typed after the settings were chosen', drawnAlert({ 'data-title': 'Old', 'data-content': 'Old' }, line(words('Hours')), line(words('We are closed on Monday'))), 'Hours'],
  ])('an alert keeps the text typed on the canvas: %s', (_name, saved, title) => {
    const [alert] = open(saved);
    expect(canvasText(alert)).toBe(`ℹ️${title}We are closed on Monday`);
    expect([alert.get('alert-title'), alert.get('alert-content')]).toEqual([title, 'We are closed on Monday']);
    expect(alert.getAttributes()).toMatchObject({ 'data-title': title, 'data-content': 'We are closed on Monday' });
    expect(canvasText(reopen()[0])).toBe(`ℹ️${title}We are closed on Monday`);
  });

  it('an alert of another shape keeps its text', () => {
    const [alert] = open({ type: 'gui-alert', components: [words('Closed today')] });
    expect([canvasText(alert), alert.getAttributes()['data-content']]).toEqual(['Closed today', 'Closed today']);
    const [icon] = open({ type: 'gui-alert', attributes: { 'data-title': 'Hours', 'data-content': 'Closed today' }, components: [words('! Hours: Closed today')] });
    expect(canvasText(icon)).toBe('! Hours: Closed today');
    expect(icon.getAttributes()).toMatchObject({ 'data-title': 'Hours', 'data-content': 'Closed today' });
  });

  it('a text typed into an alert is its message', () => {
    vi.useFakeTimers();
    const [alert] = open({ type: 'gui-alert' });
    const message = alert.components().at(0).components().at(1).components().at(0);
    editor.trigger('rte:disable', { model: message });
    message.components([words('Closed'), { tagName: 'br' }, words('on <Monday>')]);
    vi.runAllTimers();
    vi.useRealTimers();
    expect(alert.getAttributes()['data-content']).toBe('Closed on <Monday>');
    alert.set('alert-severity', 'Error');
    expect(canvasText(alert)).toBe('❌Closed on <Monday>');
  });
});

describe('the block for a video or web page', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s', 'https://www.youtube.com/embed/dQw4w9WgXcQ?start=42'],
    ['youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ'],
    ['https://youtube.com/shorts/abc', 'https://www.youtube.com/embed/abc'],
    ['https://www.youtube.com/embed/abc', 'https://www.youtube.com/embed/abc'],
    ['https://vimeo.com/76979871', 'https://player.vimeo.com/video/76979871'],
    ['https://vimeo.com/76979871/a1b2', 'https://player.vimeo.com/video/76979871?h=a1b2'],
    ['calendar.example.org/book?room=1', 'https://calendar.example.org/book?room=1'],
    ['http://example.org', ''],
    ['javascript:alert(1)', ''],
    ['not an address', ''],
    ['', ''],
  ])('shows %s as %s', (pasted, address) => {
    expect(embedAddress(pasted)).toBe(address);
  });

  it('saves the address and the title, and has them after an import', () => {
    const [embed] = open({ type: 'embedded-content' });
    embed.set('embed-address', 'https://vimeo.com/76979871');
    embed.addAttributes({ title: 'Tour' });
    expect(reopen()[0].getAttributes()).toMatchObject({ src: 'https://player.vimeo.com/video/76979871', title: 'Tour' });
    const [imported] = open({ type: 'embedded-content', tagName: 'iframe', attributes: { src: 'https://example.org/', title: 'Tour' } });
    expect(imported.get('embed-address')).toBe('https://example.org/');
    imported.set('embed-address', '');
    expect(imported.getAttributes().src).toBeFalsy();
  });
});
