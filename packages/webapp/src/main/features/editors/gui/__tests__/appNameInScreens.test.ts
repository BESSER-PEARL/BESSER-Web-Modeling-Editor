import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from 'grapesjs';
import { buildDefaultScreens, descendants, followAppName } from '../defaultScreens';
import { renameAppInScreens } from '../appNameInProject';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { createDefaultProject, type BesserProject } from '../../../../shared/types/project';
import { setProjectWithClasses } from './projectWithClasses';
import { headlessEditor, texts, withClass } from './screens';

// react-toastify is pulled in transitively via localStorageQuota; stub it.
vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

let editor: Editor;

beforeEach(() => {
  setProjectWithClasses({ PurchaseOrder: { attributes: [['orderDate', 'date']] } });
  const project = ProjectStorageRepository.loadProject(ProjectStorageRepository.getLatestProjectId()!)!;
  ProjectStorageRepository.saveProject({ ...project, name: 'Online_Shop' });
  editor = headlessEditor();
});

afterEach(() => {
  editor.destroy();
  // GrapesJS ends an undo step with a timer, for all its editors: a lost one would join all later steps.
  if (vi.isFakeTimers()) vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

/** The default screens, cut down to two pages. */
const build = async (appName = 'Online Shop') => {
  vi.useFakeTimers();
  await buildDefaultScreens(editor, appName);
  editor.Pages.getAll().slice(2).forEach((page) => editor.Pages.remove(page));
  editor.UndoManager.clear();
};

describe('renaming the project', () => {
  const projectId = () => ProjectStorageRepository.getLatestProjectId()!;
  const stored = () => ProjectStorageRepository.loadProject(projectId())!;
  /** Save what the editor holds, as the GUI editor does. */
  const save = (change: (gui: any) => void = () => undefined) => {
    const project = stored();
    const gui = project.diagrams.GUINoCodeDiagram[0];
    gui.model = JSON.parse(JSON.stringify(editor.getProjectData()));
    change(gui.model);
    ProjectStorageRepository.saveProject(project);
  };
  /** Change the project, and have its screens follow as `useAppNameInScreens` does. */
  const change = (edit: (project: BesserProject) => void) => {
    const before = stored();
    const after = structuredClone(before);
    edit(after);
    ProjectStorageRepository.saveProject(after);
    renameAppInScreens(before, after);
  };
  const rename = (name: string) => change((project) => { project.name = name; });
  /** Header texts of the stored GUI, which is what the code generator gets. */
  const storedHeaders = () => {
    const reader = headlessEditor();
    reader.loadProjectData(stored().diagrams.GUINoCodeDiagram[0].model as any);
    const headers = reader.Pages.getAll().flatMap((page) => texts(withClass(descendants(page.getMainComponent()), 'screen-app-name')));
    reader.destroy();
    return headers;
  };
  const liveHeaders = () => editor.Pages.getAll().flatMap((page) => texts(withClass(descendants(page.getMainComponent()), 'screen-app-name')));
  const headerOf = (page: any): any => {
    const find = (node: any): any => (node.classes?.includes('screen-app-name') ? node : (node.components ?? []).map(find).find(Boolean));
    return find(page.frames[0].component);
  };

  it('puts the new name in the header of every stored page, each time', async () => {
    await build();
    save();
    rename('Corner_Bakery');
    expect(storedHeaders()).toEqual(['Corner Bakery', 'Corner Bakery']);
    rename('Bakery_&_Co');
    expect(storedHeaders()).toEqual(['Bakery & Co', 'Bakery & Co']);
  });

  it('replaces the neutral name of a project that had none, even if the class diagram was named since', async () => {
    ProjectStorageRepository.saveProject({ ...stored(), name: 'New_Project' });
    await build('Generated app');
    save();
    const project = stored();
    project.diagrams.ClassDiagram[0].title = 'Orders';
    ProjectStorageRepository.saveProject(project);
    rename('Corner_Bakery');
    expect(storedHeaders()).toEqual(['Corner Bakery', 'Corner Bakery']);
  });

  it('shows the new title of the class diagram while the project has no name of its own', async () => {
    ProjectStorageRepository.saveProject({ ...stored(), name: 'New_Project' });
    await build('Generated app');
    save();
    const retitle = (title: string) => change((project) => { project.diagrams.ClassDiagram[0].title = title; });
    retitle('Library');
    expect(storedHeaders()).toEqual(['Library', 'Library']);
    retitle('Corner Bakery');
    expect(storedHeaders()).toEqual(['Corner Bakery', 'Corner Bakery']);
    rename('Online_Shop');
    retitle('Orders');
    expect(storedHeaders()).toEqual(['Online Shop', 'Online Shop']);
  });

  it('leaves a header the user edited as it is, and only that one', async () => {
    await build();
    save((gui) => { headerOf(gui.pages[0]).components = [{ type: 'textnode', content: 'My little shop' }]; });
    rename('Corner_Bakery');
    rename('Corner_Shop');
    expect(storedHeaders()).toEqual(['My little shop', 'Corner Shop']);
  });

  /** Screens built before the header kept the name it was given; a B-UML file does not keep it either. */
  const saveUnmarked = (secondHeader: string) => save((gui) => {
    gui.pages.forEach((page: any) => { delete headerOf(page).appName; });
    headerOf(gui.pages[1]).components[0].content = secondHeader;
  });

  it('follows in screens built before the header kept the name it was given', async () => {
    await build();
    saveUnmarked('My little shop');
    rename('Corner_Bakery');
    expect(storedHeaders()).toEqual(['Corner Bakery', 'My little shop']);
  });

  it('never takes a header the user wrote for its own when a later name matches it', async () => {
    await build();
    saveUnmarked('Shop');
    for (const typed of ['S', 'Sh', 'Sho', 'Shop', 'Shopl', 'Shoply']) rename(typed);
    expect(storedHeaders()).toEqual(['Shoply', 'Shop']);
  });

  it('follows in a B-UML file imported next to its original, whose name got a number', async () => {
    await build();
    saveUnmarked('My little shop');
    ProjectStorageRepository.saveProject({ ...stored(), name: 'Online_Shop (2)' });
    rename('Corner_Bakery');
    expect(storedHeaders()).toEqual(['Corner Bakery', 'My little shop']);
  });

  it('follows in a B-UML file of such a numbered project, imported next to it', async () => {
    await build('Online Shop (2)');
    saveUnmarked('My little shop');
    ProjectStorageRepository.saveProject({ ...stored(), name: 'Online_Shop (3)' });
    rename('Corner_Bakery');
    expect(storedHeaders()).toEqual(['Corner Bakery', 'My little shop']);
  });

  it('follows in the personalized versions of a page', async () => {
    await build();
    save((gui) => {
      const snapshot = { components: gui.pages[0].frames[0].component.components, css: [] };
      gui.pages[0].besserBaseSnapshot = JSON.stringify(snapshot);
      gui.pages[0].besserPageVariants = JSON.stringify([{ id: 'v1', snapshot }]);
    });
    rename('Corner_Bakery');
    const [page] = (stored().diagrams.GUINoCodeDiagram[0].model as any).pages;
    for (const versions of [page.besserBaseSnapshot, page.besserPageVariants]) {
      expect(versions).toContain('"content":"Corner Bakery"');
      expect(versions).not.toContain('Online Shop');
    }
  });

  it('changes the open editor too, which would otherwise save the old name back', async () => {
    await build();
    save();
    const stop = followAppName(editor, stored().diagrams.GUINoCodeDiagram[0].id);
    withClass(descendants(editor.Pages.getAll()[1].getMainComponent()), 'screen-app-name')[0].components('My little shop');
    rename('Corner_Bakery');
    expect(liveHeaders()).toEqual(['Corner Bakery', 'My little shop']);
    editor.UndoManager.undo();
    expect(liveHeaders()[0]).toBe('Corner Bakery');

    // The undo took back the user's text: that header follows again.
    expect(liveHeaders()[1]).toBe('Corner Bakery');
    rename('Bakery');
    expect(liveHeaders()).toEqual(['Bakery', 'Bakery']);

    stop();
    rename('Corner_Shop');
    expect(liveHeaders()[0]).toBe('Bakery');
  });

  describe('and undoing older steps', () => {
    let stop: () => void;
    beforeEach(async () => {
      await build();
      save();
      stop = followAppName(editor, stored().diagrams.GUINoCodeDiagram[0].id);
    });
    afterEach(() => stop());
    const header = () => withClass(descendants(editor.Pages.getAll()[0].getMainComponent()), 'screen-app-name')[0];
    /** One undo step, as the text editor of the canvas makes it. */
    const type = async (text: string) => {
      header().components().resetFromString(text);
      await vi.advanceTimersByTimeAsync(50);
    };
    const undo = () => { editor.UndoManager.undo(); return liveHeaders()[0]; };
    const redo = () => { editor.UndoManager.redo(); return liveHeaders()[0]; };

    it('brings back the header with the current name, not the one it had', async () => {
      rename('First_Name');
      await type('Typed by hand');
      rename('Second_Name');
      expect(liveHeaders()).toEqual(['Typed by hand', 'Second Name']);
      expect(undo()).toBe('Second Name');
      expect(redo()).toBe('Typed by hand');
      rename('Third_Name');
      expect(liveHeaders()).toEqual(['Typed by hand', 'Third Name']);
      expect(undo()).toBe('Third Name');
      rename('Fourth_Name'); // the header is the editor's again
      expect(liveHeaders()).toEqual(['Fourth Name', 'Fourth Name']);
      save();
      expect(storedHeaders()).toEqual(['Fourth Name', 'Fourth Name']);
    });

    it('does so through several texts, one of them the old name typed again', async () => {
      await type('Typed by hand');
      await type('Online Shop');
      rename('Corner_Bakery');
      expect(undo()).toBe('Typed by hand');
      expect(undo()).toBe('Corner Bakery');
    });

    it('does so for a header that nothing says who wrote', async () => {
      header().unset('appName');
      editor.UndoManager.clear();
      await type('Typed by hand');
      rename('Corner_Bakery');
      rename('Corner_Shop');
      expect(undo()).toBe('Corner Shop');
    });

    it('keeps following when the step was another change of the header', async () => {
      header().addAttributes({ title: 'Home' });
      await vi.advanceTimersByTimeAsync(50);
      rename('Corner_Bakery');
      expect(undo()).toBe('Corner Bakery');
      expect(header().getAttributes().title).toBeUndefined();
      rename('Corner_Shop');
      expect(liveHeaders()[0]).toBe('Corner Shop');
    });

    it('does so for a header that was deleted', async () => {
      header().remove();
      await vi.advanceTimersByTimeAsync(50);
      rename('Corner_Bakery');
      expect(liveHeaders()).toEqual(['Corner Bakery']); // the other page's
      expect(undo()).toBe('Corner Bakery');
    });

    it('leaves an old name the user chose for the header', async () => {
      rename('Corner_Bakery');
      await type('Online Shop');
      header().addAttributes({ title: 'Home' });
      await vi.advanceTimersByTimeAsync(50);
      expect(undo()).toBe('Online Shop');
      rename('Corner_Shop');
      expect(liveHeaders()[0]).toBe('Online Shop');
    });
  });

  it('keeps the user\'s text in an open editor too, also where nothing says who wrote it', async () => {
    await build();
    saveUnmarked('Shop');
    editor.loadProjectData(stored().diagrams.GUINoCodeDiagram[0].model as any);
    const stop = followAppName(editor, stored().diagrams.GUINoCodeDiagram[0].id);
    for (const typed of ['Sho', 'Shop', 'Shoply']) rename(typed);
    expect(liveHeaders()).toEqual(['Shoply', 'Shop']);
    save();
    rename('Corner_Bakery');
    expect(storedHeaders()).toEqual(['Corner Bakery', 'Shop']);
    stop();
  });

  it('does not touch another project, or an editor open on another diagram', async () => {
    await build();
    save();
    const stop = followAppName(editor, 'another-diagram');
    const bakery = stored();
    ProjectStorageRepository.saveProject(createDefaultProject('Online_Shop', '', 'user')); // now the latest one
    rename('Corner_Bakery');
    expect(ProjectStorageRepository.loadProject(bakery.id)!.diagrams.GUINoCodeDiagram).toEqual(bakery.diagrams.GUINoCodeDiagram);
    expect(liveHeaders()).toEqual(['Online Shop', 'Online Shop']);
    stop();
  });
});
