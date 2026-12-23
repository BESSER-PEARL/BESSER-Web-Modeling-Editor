import grapesjs, { type Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultProject, normalizeToGrapesJSProjectData } from '../../../../shared/types/project';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { registerCardListComponent } from '../component-registrars/registerCardListComponent';
import { registerRecordDetailsComponent } from '../component-registrars/registerRecordDetailsComponent';
import { getGuiCurrency, setGuiCurrency, setupGuiCurrency } from '../setup/setupGuiCurrency';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

/** What the backend writes: the settings of `gui_diagram_converter.py`, with page and project keys. */
const PROJECT = {
  pages: [{
    id: 'book', name: 'Book', route_path: '/book', record_class: 'cls-Book', is_main_page: true,
    frames: [{
      component: {
        type: 'wrapper',
        components: [
          {
            type: 'record-details',
            attributes: { id: 'details', 'data-source': 'cls-Book', fields: [{ field: 'title', fieldId: 'attr-title' }] },
          },
          {
            type: 'card-list',
            attributes: {
              id: 'cards', 'data-source': 'cls-Book', layout: 'list', 'title-field': 'attr-title', 'row-screen': 'page:book',
              'sort-field': 'attr-title', 'sort-direction': 'desc', filter: 'price > 3', 'context-end': 'books',
            },
          },
        ],
      },
    }],
  }],
  styles: [], assets: [], symbols: [], version: '0.21.13', currency: 'EUR',
};

let editor: Editor;

const saved = () => normalizeToGrapesJSProjectData(JSON.parse(JSON.stringify(editor.getProjectData())));
const savedComponents = () => saved().pages[0].frames[0].component.components;

beforeEach(() => {
  const project = createDefaultProject('Test', '', 'user');
  project.diagrams.ClassDiagram = [{
    id: 'cd', title: 'Classes', lastUpdate: '',
    model: {
      version: '4.0.0', type: 'ClassDiagram', edges: [],
      nodes: [{ id: 'cls-Book', type: 'class', data: { name: 'Book', methods: [], attributes: [{ id: 'attr-title', name: 'unit_title', attributeType: 'str' }] } }],
    } as never,
  }];
  vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockReturnValue(project);
  editor = grapesjs.init({ container: document.createElement('div'), headless: true, storageManager: false });
  setupGuiCurrency(editor);
  registerRecordDetailsComponent(editor);
  registerCardListComponent(editor);
});

afterEach(() => {
  editor.destroy();
  vi.restoreAllMocks();
});

describe('the parts that show records', () => {
  it('keep every setting, and the page and project keys, from load to save', () => {
    editor.loadProjectData(JSON.parse(JSON.stringify(PROJECT)));

    const data = saved();
    expect(data.currency).toBe('EUR');
    expect(data.pages[0]).toMatchObject({ route_path: '/book', record_class: 'cls-Book', is_main_page: true });
    const [details, cards] = savedComponents();
    expect(details).toMatchObject(PROJECT.pages[0].frames[0].component.components[0]);
    expect(cards).toMatchObject(PROJECT.pages[0].frames[0].component.components[1]);
  });

  it('take a class that is stored by its name, as in imported code', () => {
    const details = editor.addComponents({ type: 'record-details', attributes: { 'data-source': 'Book' } })[0];
    expect(details.getAttributes()['data-source']).toBe('cls-Book');
  });

  it('offer the classes of the project and store the chosen one', () => {
    for (const type of ['record-details', 'card-list']) {
      const component = editor.addComponents({ type })[0];
      const trait = component.getTrait('data-source');
      expect(trait.getOptions()).toContainEqual({ id: 'cls-Book', label: 'Book' });
      trait.setValue('cls-Book');
      expect(component.getAttributes()['data-source']).toBe('cls-Book');
    }
    expect(savedComponents().map((component: { type: string }) => component.type)).toEqual(['record-details', 'card-list']);
  });
});

describe('the currency of the GUI', () => {
  it('is USD, and not written, until another one is chosen', () => {
    expect(getGuiCurrency(editor)).toBe('USD');
    expect(saved()).not.toHaveProperty('currency');

    setGuiCurrency(editor, 'CHF');

    expect(saved().currency).toBe('CHF');
  });

  it('does not stay when a project without one is loaded', () => {
    editor.loadProjectData(JSON.parse(JSON.stringify(PROJECT)));
    editor.loadProjectData({ pages: [{ id: 'p' }] });

    expect(getGuiCurrency(editor)).toBe('USD');
  });
});
