import { describe, expect, it, vi } from 'vitest';

import { buildMenuTemplate, type MenuHandlers } from '../src/menu/appMenu';

const handlers = (): MenuHandlers => ({
  sendCommand: vi.fn(),
  openProject: vi.fn(),
  openRecent: vi.fn(),
  clearRecent: vi.fn(),
  openSettings: vi.fn(),
  showAbout: vi.fn(),
  openLogsFolder: vi.fn(),
  openExternal: vi.fn(),
  checkForUpdates: vi.fn(),
  restartBackend: vi.fn(),
});
const links = { docs: 'https://d', editorDocs: 'https://e', issues: 'https://i', repo: 'https://r' };
type Item = { label?: string; role?: string; submenu?: Item[]; click?: () => void };
const labels = (items: Item[]) => items.map((i) => i.label ?? i.role);
const find = (items: Item[], label: string) => items.find((i) => i.label === label || i.role === label)!;

describe('buildMenuTemplate', () => {
  it('has File/Edit/View/Window/Help on Windows and Linux', () => {
    const t = buildMenuTemplate(
      { appName: 'BESSER', platform: 'linux', isDev: false, recentFiles: [] },
      handlers(),
      links,
    ) as Item[];
    expect(labels(t)).toEqual(['File', 'Edit', 'View', 'Window', 'help']);
    expect(labels(find(t, 'File').submenu!)).toEqual(
      expect.arrayContaining([
        'New Project…',
        'Open Project…',
        'Open Recent',
        'Save Project',
        'Save Project As…',
        'Settings…',
        'quit',
      ]),
    );
    expect(labels(find(t, 'help').submenu!)).toEqual(
      expect.arrayContaining(['Open Logs Folder', 'About BESSER', 'Report an Issue…']),
    );
  });

  it('adds the app menu on macOS', () => {
    const t = buildMenuTemplate(
      { appName: 'BESSER', platform: 'darwin', isDev: false, recentFiles: [] },
      handlers(),
      links,
    ) as Item[];
    expect(t[0].label).toBe('BESSER');
    expect(labels(t[0].submenu!)).toContain('About BESSER');
  });

  it('shows devtools only in development', () => {
    const prod = buildMenuTemplate(
      { appName: 'B', platform: 'linux', isDev: false, recentFiles: [] },
      handlers(),
      links,
    ) as Item[];
    const dev = buildMenuTemplate(
      { appName: 'B', platform: 'linux', isDev: true, recentFiles: [] },
      handlers(),
      links,
    ) as Item[];
    expect(labels(find(prod, 'View').submenu!)).not.toContain('toggleDevTools');
    expect(labels(find(dev, 'View').submenu!)).toContain('toggleDevTools');
  });

  it('wires menu items to handlers and lists recent files', () => {
    const h = handlers();
    const t = buildMenuTemplate(
      { appName: 'B', platform: 'linux', isDev: false, recentFiles: ['/p/a.besser'] },
      h,
      links,
    ) as Item[];
    const file = find(t, 'File').submenu!;
    find(file, 'Save Project').click!();
    expect(h.sendCommand).toHaveBeenCalledWith('save-project');
    const recent = find(file, 'Open Recent').submenu!;
    find(recent, 'a.besser').click!();
    expect(h.openRecent).toHaveBeenCalledWith('/p/a.besser');
  });
});
