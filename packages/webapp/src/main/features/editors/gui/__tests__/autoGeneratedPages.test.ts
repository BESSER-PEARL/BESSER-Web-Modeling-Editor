/** The pages "Generate from class diagram" creates, as they are saved in the project. */
import grapesjs, { type Editor } from 'grapesjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import libraryProject from '../../../../templates/pattern/project/library_full_stack.json';
import { createDefaultProject } from '../../../../shared/types/project';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { autoGenerateGUIFromClassDiagram } from '../GraphicalUIEditor';
import { registerAllComponents } from '../registerAllComponents';

vi.mock('../../../../shared/services/validation/validateDiagram', () => ({
  validateDiagram: vi.fn().mockResolvedValue({ isValid: true, errors: [], warnings: [] }),
}));

let editor: Editor | null = null;

afterEach(() => {
  editor?.destroy();
  editor = null;
});

async function generate({ projectName = 'My_cake_shop', classDiagramTitle = 'Class Diagram' } = {}) {
  const project = createDefaultProject(projectName, '', 'Ada');
  project.diagrams.ClassDiagram[0].title = classDiagramTitle;
  project.diagrams.ClassDiagram[0].model = {
    version: '4.0.0', id: 'cd', title: classDiagramTitle, type: 'ClassDiagram', edges: [], assessments: {},
    nodes: ['Customer', 'Cakeorder'].map((name) => ({
      id: name, type: 'class', position: { x: 0, y: 0 }, width: 160, height: 100,
      data: { name, attributes: [{ id: `${name}-a`, name: 'title', attributeType: 'str' }], methods: [{ id: `${name}-m`, name: 'archive' }] },
    })),
  } as never;
  ProjectStorageRepository.saveProject(project);

  editor = grapesjs.init({ headless: true, storageManager: false });
  editor.refresh = () => undefined; // measures the canvas, which a headless editor does not have
  registerAllComponents(editor);
  await autoGenerateGUIFromClassDiagram(editor);
  return editor.getProjectData() as any;
}

const find = (node: any, tagName: string): any =>
  node?.tagName === tagName ? node : (node?.components ?? []).map((child: any) => find(child, tagName)).find(Boolean);
const rootOf = (page: any) => page.frames[0].component;
const classNames = (component: any) => (component.classes ?? []).map((c: any) => (typeof c === 'string' ? c : c.name));

function expectPhoneLayout(data: any) {
  const phoneRules = Object.fromEntries(
    data.styles
      .filter((rule: any) => rule.atRuleType === 'media' && rule.mediaText === '(max-width: 640px)')
      .map((rule: any) => [classNames({ classes: rule.selectors })[0], rule.style]),
  );
  for (const page of data.pages) {
    const layout = rootOf(page).components[0];
    expect(phoneRules[classNames(layout)[0]]).toMatchObject({ 'flex-direction': 'column !important', height: 'auto !important' });
    expect(phoneRules[classNames(find(layout, 'nav'))[0]]).toMatchObject({ width: 'auto !important' });
    expect(phoneRules[classNames(find(layout, 'main'))[0]]).toMatchObject({ padding: '16px !important' });
  }
}

describe('pages generated from the class diagram', () => {
  // The 250px sidebar stayed next to the content at 390px, so 140px were left for the table and its buttons.
  it('stack the sidebar above the content on a phone', async () => {
    const data = await generate();
    expect(data.pages).toHaveLength(2);
    expectPhoneLayout(data);
  });

  it('do so in the bundled library project, whose pages were generated the same way', () => {
    expectPhoneLayout(libraryProject.project.diagrams.GUINoCodeDiagram[0].model);
  });

  it('keep the layout classes out of the Style Manager, which still styles each element itself', async () => {
    await generate();
    const nav = editor!.getWrapper()!.components().at(0).components().at(0);
    expect(nav.tagName).toBe('nav');
    expect(nav.getClasses()).toHaveLength(1);
    expect(nav.classes.getStyleable()).toEqual([]);
  });

  // Every page was headed "BESSER" and claimed "© 2026 BESSER. All rights reserved." for the user's own app.
  it.each([
    ['the project name', { projectName: 'My_cake_shop' }, 'My cake shop'],
    ['the class diagram title for a project with the default name', { projectName: 'New_Project', classDiagramTitle: 'Bakery' }, 'Bakery'],
    ['a neutral name when nothing was named', { projectName: 'New_Project', classDiagramTitle: 'Class Diagram 2' }, 'Generated app'],
  ])('are headed with %s, not with BESSER', async (_case, names, heading) => {
    const data = await generate(names);
    for (const page of data.pages) {
      expect(find(rootOf(page), 'h2').components[0].content).toBe(heading);
      expect(JSON.stringify(page)).not.toContain('BESSER');
    }
  });

  it('carry no BESSER heading or copyright line in the bundled library project', () => {
    for (const page of libraryProject.project.diagrams.GUINoCodeDiagram[0].model.pages) {
      expect(find(rootOf(page), 'h2').components[0].content).toBe('Library');
      expect(JSON.stringify(page)).not.toContain('All rights reserved');
    }
  });
});
