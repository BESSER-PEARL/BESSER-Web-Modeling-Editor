/** The search box of a card list: a setting that is stored once it is ticked, and drawn on the canvas. */
import React from 'react';
import grapesjs, { type Component, type Editor } from 'grapesjs';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeToGrapesJSProjectData } from '../../../../shared/types/project';
import { registerCardListComponent } from '../component-registrars/registerCardListComponent';
import { registerConditionTrait } from '../traits/conditionTrait';
import { CardListPreview } from '../widgets/CardListPreview';
import { setProjectWithClasses } from './projectWithClasses';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

const cards = (id: string, settings: Record<string, unknown> = {}) =>
  ({ type: 'card-list', attributes: { id, 'data-source': 'Product', 'title-field': 'Product.name', ...settings } });
const PROJECT = {
  pages: [{
    id: 'shop', name: 'Shop', route_path: '/shop',
    frames: [{ component: { type: 'wrapper', components: [cards('plain'), cards('searched', { searchable: true }), cards('text', { searchable: 'true' })] } }],
  }],
  styles: [], assets: [], symbols: [],
};

let editor: Editor;
const part = (id: string): Component => {
  const found: Component[] = [];
  editor.Pages.getAll().forEach((one) => one.getMainComponent().onAll((component) => {
    if (component.getAttributes().id === id) found.push(component);
  }));
  return found[0];
};
const stored = (id: string) => normalizeToGrapesJSProjectData(JSON.parse(JSON.stringify(editor.getProjectData())))
  .pages[0].frames[0].component.components.find((component: any) => component.attributes.id === id).attributes;

beforeEach(() => {
  setProjectWithClasses({ Product: { attributes: [['name', 'str'], ['price', 'float']] } });
  editor = grapesjs.init({ container: document.createElement('div'), headless: true, storageManager: false });
  registerConditionTrait(editor);
  registerCardListComponent(editor);
  editor.loadProjectData(JSON.parse(JSON.stringify(PROJECT)));
});

afterEach(() => {
  cleanup();
  editor.destroy();
  vi.restoreAllMocks();
});

describe('the search box of a card list', () => {
  it('is a setting of the card list, after those it shares with a table', () => {
    const names = part('plain').get('traits')!.models.map((trait) => trait.get('name'));
    expect(names[names.length - 1]).toBe('searchable');
    expect(part('plain').getTrait('searchable')!.get('type')).toBe('checkbox');
  });

  it('is not stored for a card list that never had one', () => {
    expect('searchable' in stored('plain')).toBe(false);
    expect(part('plain').get('searchable')).toBeFalsy();
  });

  it('is stored once it is ticked, and shown ticked when the project is opened', () => {
    part('plain').set('searchable', true);
    expect(stored('plain').searchable).toBe(true);
    expect(part('searched').get('searchable')).toBe(true);
    // Imported code can hold the text
    expect(part('text').get('searchable')).toBe(true);
  });

  it('is drawn above the sample cards, where the app has it', () => {
    const column = { label: 'Name', type: 'str' };
    const drawn = render(<CardListPreview entity="Product" title={column} searchable />);
    expect(drawn.getByTestId('card-list-search').textContent).toBe('Search');
    drawn.unmount();
    expect(render(<CardListPreview entity="Product" title={column} />).queryByTestId('card-list-search')).toBeNull();
  });
});
