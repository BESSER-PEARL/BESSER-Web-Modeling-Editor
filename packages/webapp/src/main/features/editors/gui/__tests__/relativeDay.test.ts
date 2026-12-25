/** Date conditions that follow the calendar: "is before today", "is on or after 7 days before today". */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultProject } from '../../../../shared/types/project';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { createConditionEditor } from '../traits/conditionTrait';
import { parseConditions } from '../utils/conditions';
import { daysFromToday, relativeDay } from '../utils/relativeDay';

vi.mock('react-toastify', () => ({ toast: { warning: vi.fn() } }));

const attribute = (name: string, attributeType: string) => ({ id: `attr-${name}`, name, attributeType });
const TASKS = {
  version: '4.0.0', type: 'ClassDiagram', edges: [],
  nodes: [{
    id: 'cls-Task', type: 'class',
    data: { name: 'Task', methods: [], attributes: [
      attribute('due', 'date'), attribute('done_at', 'datetime'), attribute('opens', 'time'), attribute('title', 'str')] },
  }],
};

beforeEach(() => {
  const project = createDefaultProject('Test', '', 'user');
  project.diagrams.ClassDiagram = [{ id: 'cd', title: 'Classes', lastUpdate: '', model: TASKS as never }];
  vi.spyOn(ProjectStorageRepository, 'getCurrentProject').mockReturnValue(project);
});
afterEach(() => vi.restoreAllMocks());

const editorOf = (value: string) => {
  const written: string[] = [];
  const el = createConditionEditor({ classId: 'cls-Task', value, onChange: (filter) => written.push(filter) });
  const field = <T extends HTMLElement>(name: string) => el.querySelector<T>(`[aria-label="${name}"]`);
  const choose = (name: string, chosen: string) => {
    const list = field<HTMLSelectElement>(name)!;
    list.value = chosen;
    list.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const type = (name: string, text: string) => {
    const input = field<HTMLInputElement>(name)!;
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  return { el, written, field, choose, type, last: () => written[written.length - 1] };
};

describe('the value of a relative day', () => {
  it.each([[0, 'today'], [-7, 'today-7'], [30, 'today+30']])('%i days from today is written %s and read back', (days, text) => {
    expect(relativeDay(days)).toBe(text);
    expect(daysFromToday(text)).toBe(days);
  });

  it('is nothing else', () => {
    ['2026-12-25', 'yesterday', 'today+', 'today+x', ''].forEach((text) => expect(daysFromToday(text), text).toBeUndefined());
    expect(daysFromToday(' Today - 3 ')).toBe(-3);
  });
});

describe('a condition on a date', () => {
  it('is compared with a date of the calendar unless something else is chosen', () => {
    const { field, type, last } = editorOf("due < '2026-12-25'");
    expect(field<HTMLSelectElement>('Compared with')!.value).toBe('date');
    expect(field<HTMLInputElement>('Value')!.value).toBe('2026-12-25');
    type('Value', '2027-01-31');
    expect(last()).toBe("due < '2027-01-31'");
  });

  it('can be compared with today, and with a number of days before or after it', () => {
    const { field, choose, type, last } = editorOf("due < '2026-12-25'");
    choose('Compared with', 'today');
    expect(last()).toBe("due < 'today'");
    expect(field('Value')).toBeNull();
    expect(field('Number of days')).toBeNull();

    choose('Compared with', 'before');
    expect(last()).toBe("due < 'today-7'");
    type('Number of days', '30');
    expect(last()).toBe("due < 'today-30'");

    choose('Compared with', 'after');
    expect(last()).toBe("due < 'today+30'");
    // Whole days from 1 on: today itself has its own choice
    type('Number of days', '2.9');
    expect(last()).toBe("due < 'today+2'");
    type('Number of days', '-4');
    expect(last()).toBe("due < 'today+1'");
    type('Number of days', '');
    expect(last()).toBe("due < 'today+1'");
  });

  it('shows what a stored filter compares with', () => {
    const before = editorOf("due >= 'today-14' and done_at < today");
    const kinds = [...before.el.querySelectorAll<HTMLSelectElement>('[aria-label="Compared with"]')].map(({ value }) => value);
    expect(kinds).toEqual(['before', 'today']);
    expect(before.field<HTMLInputElement>('Number of days')!.value).toBe('14');
    expect(parseConditions("due >= 'today-14' and done_at < today")).toEqual([
      { field: 'due', op: '>=', value: 'today-14' }, { field: 'done_at', op: '<', value: 'today' }]);
  });

  it('goes back to a date, which limits nothing until it is chosen', () => {
    const { choose, type, field, last } = editorOf("due = 'today'");
    choose('Compared with', 'date');
    expect(last()).toBe('');
    expect(field<HTMLInputElement>('Value')!.type).toBe('date');
    type('Value', '2026-12-31');
    expect(last()).toBe("due = '2026-12-31'");
  });

  it('is offered for dates only: a time and a text are compared as before', () => {
    expect(editorOf("opens > '09:00'").field('Compared with')).toBeNull();
    expect(editorOf("title = 'today'").field('Compared with')).toBeNull();
    expect(editorOf("title = 'today'").field<HTMLInputElement>('Value')!.value).toBe('today');
  });
});
