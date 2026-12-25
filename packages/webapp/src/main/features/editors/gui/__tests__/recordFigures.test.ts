/** "Which records" of a key figure and a chart: on the page of a record, the figures of that record. */
import grapesjs, { type Component, type Editor } from 'grapesjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeToGrapesJSProjectData } from '../../../../shared/types/project';
import { getChartConfigs } from '../configs/chartConfigs';
import { getMetricCardConfig } from '../configs/metricCardConfigs';
import { registerChartComponent } from '../component-registrars/registerChartComponent';
import { buildMetricCardProps, registerMetricCardComponent } from '../component-registrars/registerMetricCardComponent';
import { nameSettingFields } from '../setup/setupPanels';
import { registerConditionTrait } from '../traits/conditionTrait';
import { previewSeries } from '../utils/chartBinding';
import { keptRelation } from '../utils/recordSettings';
import { checkGuiModel } from '../utils/checkGuiModel';
import { descendants } from '../defaultScreens';
import { findAdditions } from '../screenAdditions';
import { setProjectWithClasses } from './projectWithClasses';
import { ofType, shopEditor } from './screens';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

const TASK_SERIES = JSON.stringify([{ name: 'Series 1', 'data-source': 'Task', 'label-field': 'Task.status' }]);
const page = (id: string, components: unknown[], keys: Record<string, unknown> = {}) => ({
  id, name: id, route_path: `/${id}`, ...keys, frames: [{ component: { type: 'wrapper', components } }],
});
/** A project page and a start page, each with a key figure and a pie chart of tasks, as an older project stores them. */
const PROJECT = {
  pages: [
    page('project', [
      { type: 'metric-card', attributes: { id: 'count', 'data-source': 'Task', 'metric-title': 'Tasks' } },
      { type: 'pie-chart', attributes: { id: 'pie', series: TASK_SERIES } },
    ], { record_class: 'Project' }),
    page('home', [
      { type: 'metric-card', attributes: { id: 'all', 'data-source': 'Task' } },
      { type: 'pie-chart', attributes: { id: 'all-pie', series: TASK_SERIES } },
    ]),
  ],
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
/** What the settings offer once the component is selected. */
const choices = (component: Component) => {
  editor.select(component);
  return (component.getTrait('context-end')!.get('options') as { id: string; label: string }[]).map(({ id }) => id);
};
const saved = () => normalizeToGrapesJSProjectData(JSON.parse(JSON.stringify(editor.getProjectData())));

beforeEach(() => {
  setProjectWithClasses(
    { Project: { attributes: [['name', 'str']] }, Task: { attributes: [['status', 'str'], ['hours', 'float']] },
      Person: { attributes: [['name', 'str']] } },
    [[['Project', 'project', '1'], ['Task', 'tasks', '0..*']]],
  );
  editor = grapesjs.init({ container: document.createElement('div'), headless: true, storageManager: false });
  registerConditionTrait(editor);
  registerMetricCardComponent(editor, getMetricCardConfig());
  getChartConfigs().forEach((config) => registerChartComponent(editor, config));
  editor.loadProjectData(JSON.parse(JSON.stringify(PROJECT)));
});

afterEach(() => {
  editor.destroy();
  vi.restoreAllMocks();
});

describe('Which records, on a key figure and a chart', () => {
  it('offers the relations from the record of the page to the class that is counted', () => {
    expect(choices(part('count'))).toEqual(['', 'tasks']);
    expect(choices(part('pie'))).toEqual(['', 'tasks']);
    // A page that shows no record has no open record
    expect(choices(part('all'))).toEqual(['']);
    expect(choices(part('all-pie'))).toEqual(['']);
  });

  it('comes after the conditions of a key figure and after the series of a chart', () => {
    const names = (component: Component) => component.get('traits')!.models.map((trait) => trait.get('name'));
    expect(names(part('count')).indexOf('context-end')).toBe(names(part('count')).indexOf('filter') + 1);
    expect(names(part('pie')).indexOf('context-end')).toBe(names(part('pie')).indexOf('series') + 1);
  });

  it('is stored as the setting a table has, and only once it is chosen', () => {
    const before = saved().pages[0].frames[0].component.components;
    expect(before.every((component: any) => !('context-end' in component.attributes))).toBe(true);
    // Not as a property of the component either: an older project is saved as it was
    expect(JSON.stringify(saved())).not.toContain('context-end');

    part('count').set('context-end', 'tasks');
    part('pie').set('context-end', 'tasks');
    const [count, pie] = saved().pages[0].frames[0].component.components;
    expect([count.attributes['context-end'], pie.attributes['context-end']]).toEqual(['tasks', 'tasks']);

    part('count').set('context-end', '');
    expect('context-end' in saved().pages[0].frames[0].component.components[0].attributes).toBe(false);
  });

  it('shows what a stored project chose', () => {
    const stored = JSON.parse(JSON.stringify(PROJECT));
    stored.pages[0].frames[0].component.components[0].attributes['context-end'] = 'tasks';
    editor.loadProjectData(stored);
    expect(part('count').get('context-end')).toBe('tasks');
  });

  it('forgets a relation that does not lead to the class chosen instead', () => {
    part('count').set('context-end', 'tasks');
    part('count').set('data-source', 'Person');
    expect(part('count').getAttributes()['context-end']).toBeUndefined();
    expect(choices(part('count'))).toEqual(['']);

    part('pie').set('context-end', 'tasks');
    part('pie').set('series', JSON.stringify([{ name: 'Series 1', 'data-source': 'Person' }]));
    expect(part('pie').getAttributes()['context-end']).toBeUndefined();
  });

  it('is said under the sample on the canvas', () => {
    const config = getMetricCardConfig();
    expect(buildMetricCardProps({ 'data-source': 'Task' }, config, 'USD', 'tasks').caption)
      .toMatch(/only the tasks of the open record$/);
    expect(buildMetricCardProps({ 'data-source': 'Task', 'context-end': 'tasks' }, config, 'USD').caption).not.toMatch(/open record/);
    expect(previewSeries(JSON.parse(TASK_SERIES), undefined, 'tasks').caption).toMatch(/only the tasks of the open record$/);
    expect(previewSeries(JSON.parse(TASK_SERIES)).caption).not.toMatch(/open record/);
  });

  it('is promised on the canvas only where the page shows a record the relation leads from', () => {
    // The app counts all records on a page without a record: the canvas said "only the tasks of the open record"
    ['count', 'pie', 'all', 'all-pie'].forEach((id) => part(id).set('context-end', 'tasks'));
    expect(keptRelation(editor, part('count'), ['Task'])).toBe('tasks');
    expect(keptRelation(editor, part('pie'), ['Task'])).toBe('tasks');
    expect(keptRelation(editor, part('all'), ['Task'])).toBeUndefined();
    expect(keptRelation(editor, part('all-pie'), ['Task'])).toBeUndefined();
    expect(keptRelation(editor, part('count'), ['Person'])).toBeUndefined();
  });

  it('is reported when the relation is gone from the class diagram', () => {
    part('count').set('context-end', 'chores');
    const lost = checkGuiModel(saved()).filter(({ setting }: { setting?: string }) => setting === 'context-end');
    expect(lost).toHaveLength(1);
  });
});

describe('the related lists a record page can still get', () => {
  it('do not count a key figure about the related records as their list', async () => {
    const shop = await shopEditor();
    const related = () => findAdditions(shop).filter(({ kind }) => kind === 'related').length;
    const table = shop.Pages.getAll().flatMap((page) => ofType(descendants(page.getMainComponent()), 'table'))
      .find((one) => one.getAttributes()['context-end'])!;
    const { 'context-end': end, 'data-source': source } = table.getAttributes();
    const offered = related();
    // The figure stays, its table goes: the table is what the page lacks again
    table.parent()!.append({ type: 'metric-card', attributes: { 'data-source': source, 'context-end': end } });
    expect(related()).toBe(offered);
    table.remove();
    expect(related()).toBe(offered + 1);
    shop.destroy();
  });
});

describe('the fields of the settings panel', () => {
  it('are named after their labels, without the soft hyphens, unless they have a name', () => {
    const panel = document.createElement('div');
    panel.innerHTML = `
      <div class="gjs-trt-trait"><div class="gjs-label">Aggre\u00adgation</div><select><option>None</option></select></div>
      <div class="gjs-trt-trait"><div class="gjs-label">Title</div><input aria-label="Own name"></div>
      <div class="gjs-trt-trait"><div class="gjs-label">Conditions</div><select></select><input></div>`;
    nameSettingFields(panel);
    const names = [...panel.querySelectorAll('select, input')].map((field) => field.getAttribute('aria-label'));
    expect(names).toEqual(['Aggregation', 'Own name', null, null]);
  });
});
