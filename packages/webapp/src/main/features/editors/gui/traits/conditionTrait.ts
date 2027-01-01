import './conditionTrait.css';
import type { Component, Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { getEnumerationValues } from '../diagram-helpers';
import { Condition, formatConditions, OPERATORS, Operator, parseConditions } from '../utils/conditions';
import { readableLabel } from '../../../../shared/utils/displayNames';
import { FieldOption, getFieldOptions } from '../utils/fieldOptions';
import { daysFromToday, relativeDay } from '../utils/relativeDay';

const t = (key: string) => i18n.t(`editors.gui.conditions.${key}`);

const isBoolean = (type = '') => /^bool(ean)?$/i.test(type);
const isTemporal = (type = '') => /^(date|datetime|time)$/i.test(type);
/** Has a day that "today" can be compared with. */
const hasDay = (type = '') => /^(date|datetime)$/i.test(type);

/** The values to pick from, for an attribute that has a fixed set of them. */
const valueChoices = (type = ''): { value: string; label: string }[] | undefined =>
  isBoolean(type)
    ? [{ value: 'true', label: i18n.t('common.yes') }, { value: 'false', label: i18n.t('common.no') }]
    : getEnumerationValues(type)?.map((value) => ({ value, label: readableLabel(value) }));

const operatorsFor = (field?: FieldOption): Operator[] => {
  if (!field) return [...OPERATORS];
  if (valueChoices(field.type)) return ['=', '!='];
  if (field.isNumeric || isTemporal(field.type)) return OPERATORS.filter((op) => op !== 'contains');
  return ['=', '!=', 'contains'];
};

const OPERATOR_KEYS: Record<Operator, string> = {
  '=': 'is', '!=': 'isNot', '>': 'more', '>=': 'atLeast', '<': 'less', '<=': 'atMost', contains: 'contains',
};

const INPUT_TYPES: Record<string, string> = { date: 'date', datetime: 'datetime-local', time: 'time' };

function select(options: { value: string; label: string }[], value: string, name: string): HTMLSelectElement {
  const el = document.createElement('select');
  el.setAttribute('aria-label', name);
  // A value that is no longer offered stays visible: opening the settings must not change the filter.
  const shown = options.some((option) => option.value === value) ? options : [...options, { value, label: value }];
  shown.forEach((option) => el.add(new Option(option.label, option.value, false, option.value === value)));
  return el;
}

function button(className: string, text: string, title: string, onClick: () => void): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = className;
  el.textContent = text;
  el.title = title;
  el.addEventListener('click', onClick);
  return el;
}

interface ConditionEditorOptions {
  classId?: string;
  /** The filter text, as `DataBinding.filter_expression` keeps it. */
  value?: string;
  onChange: (filter: string) => void;
}

/**
 * "Only show records where [attribute] [is] [value]", in rows joined with "and". Writes the existing filter text.
 * A text the rows cannot show (typed by hand in an older project) stays editable as text.
 */
export function createConditionEditor({ classId, value = '', onChange }: ConditionEditorOptions): HTMLElement {
  const el = document.createElement('div');
  el.className = 'condition-editor';
  // The settings panel reads its own inputs from these events.
  ['input', 'change'].forEach((type) => el.addEventListener(type, (event) => event.stopPropagation()));

  const parsed = parseConditions(value);
  if (!parsed) {
    const input = document.createElement('input');
    input.type = 'text';
    input.value = value;
    input.setAttribute('aria-label', t('title'));
    input.addEventListener('input', () => onChange(input.value));
    const hint = document.createElement('div');
    hint.className = 'condition-hint';
    hint.textContent = t('textHint');
    el.append(input, hint);
    return el;
  }

  const fields = getFieldOptions(classId);
  const rows: Condition[] = parsed;
  // The stored `name = ''` asks for the records without a value, until its row is edited.
  const storedEmpty = new Set(rows.filter((row) => row.value === ''));
  // Any other row without a value is still being filled in, and limits nothing yet.
  const changed = (edited?: Condition) => {
    if (edited) storedEmpty.delete(edited);
    onChange(formatConditions(rows.filter((row) => row.field && (row.value !== '' || storedEmpty.has(row)))));
  };

  const valueInput = (row: Condition, field?: FieldOption): HTMLElement => {
    const choices = valueChoices(field?.type);
    if (choices) {
      const list = select([{ value: '', label: t('chooseValue') }, ...choices], row.value, t('value'));
      list.addEventListener('change', () => { row.value = list.value; changed(row); });
      return list;
    }
    const input = document.createElement('input');
    input.type = field?.isNumeric ? 'number' : INPUT_TYPES[field?.type.toLowerCase() ?? ''] ?? 'text';
    if (field?.isNumeric) input.step = 'any';
    // "today-7" is no value of a date field: the browser would warn about it
    input.value = hasDay(field?.type) && daysFromToday(row.value) !== undefined ? '' : row.value;
    input.placeholder = t('value');
    input.setAttribute('aria-label', t('value'));
    input.addEventListener('input', () => { row.value = input.value; changed(row); });
    return hasDay(field?.type) ? dayInput(row, input) : input;
  };

  /** A date to compare with: one of the calendar (`date`), or today and a number of days before or after it. */
  const dayInput = (row: Condition, date: HTMLInputElement): HTMLElement => {
    const days = daysFromToday(row.value);
    const kind = days === undefined ? 'date' : days === 0 ? 'today' : days < 0 ? 'before' : 'after';
    const kinds = select(
      ['date', 'today', 'before', 'after'].map((value) => ({ value, label: t(`day.${value}`) })), kind, t('comparedWith'));
    const count = document.createElement('input');
    count.type = 'number';
    count.min = '0';
    count.step = '1';
    count.value = String(Math.abs(days || 7));
    count.setAttribute('aria-label', t('days'));
    const write = () => {
      // No days before today is today
      const many = Math.max(0, Math.trunc(Number(count.value)) || 0);
      row.value = kinds.value === 'today' ? relativeDay(0) : relativeDay(kinds.value === 'before' ? -many : many);
      changed(row);
    };
    count.addEventListener('input', write);
    const box = document.createElement('div');
    box.className = 'condition-day';
    // "7" above "days before today" reads as a sentence; a date stands under its choice
    const show = () => box.replaceChildren(
      ...(kinds.value === 'date' ? [kinds, date] : kinds.value === 'today' ? [kinds] : [count, kinds]));
    kinds.addEventListener('change', () => {
      if (kinds.value === 'date') {
        // Until a date is chosen the row limits nothing
        row.value = date.value;
        changed(row);
      } else write();
      show();
    });
    show();
    return box;
  };

  const render = () => {
    el.replaceChildren(...rows.map((row, index) => {
      const field = fields.find(({ path }) => path === row.field);
      const line = document.createElement('div');
      line.className = 'condition-row';
      const attribute = select(
        [
          { value: '', label: t('chooseAttribute') },
          ...fields.map(({ path, label }) => ({ value: path, label })),
          ...(row.field && !field ? [{ value: row.field, label: i18n.t('editors.gui.conditions.unknown', { name: row.field }) }] : []),
        ],
        row.field,
        t('attribute'),
      );
      attribute.addEventListener('change', () => {
        Object.assign(row, { field: attribute.value, op: '=', value: '' });
        changed(row);
        render();
      });
      const isTime = /^time$/i.test(field?.type ?? '');
      const wording = isTime ? 'timeOperators' : isTemporal(field?.type) ? 'dateOperators' : 'operators';
      const operator = select(
        operatorsFor(field).map((op) => ({ value: op, label: t(`${wording}.${OPERATOR_KEYS[op]}`) })),
        row.op,
        t('comparison'),
      );
      operator.addEventListener('change', () => { row.op = operator.value as Operator; changed(); });
      line.append(
        attribute,
        button('condition-remove', '×', t('remove'), () => { rows.splice(index, 1); changed(); render(); }),
        operator,
        valueInput(row, field),
      );
      return line;
    }));
    if (classId) {
      el.append(button('condition-add', `+ ${t('add')}`, t('add'), () => {
        rows.push({ field: '', op: '=', value: '' });
        render();
      }));
    } else {
      const hint = document.createElement('div');
      hint.className = 'condition-hint';
      hint.textContent = t('needsClass');
      el.append(hint);
    }
  };
  render();
  return el;
}

/**
 * The trait type `condition`: the filter of a component whose class is its `data-source`.
 * Use it as `conditionTrait()` with a component that copies its trait properties to its attributes.
 */
export function registerConditionTrait(editor: Editor): void {
  editor.TraitManager.addType('condition', {
    // The rows write the value themselves; without this GrapesJS would store the first input's text.
    eventCapture: [],
    createInput({ component, trait }: { component: Component; trait: any }) {
      const name: string = trait.get('name');
      const el = document.createElement('div');
      const show = () => el.replaceChildren(createConditionEditor({
        classId: component.getAttributes()['data-source'] || undefined,
        value: component.getAttributes()[name],
        onChange: (filter) => component.set(name, filter),
      }));
      // `change:attributes` comes after the attribute is written; other changes must not close an open row.
      let shownClass = component.getAttributes()['data-source'];
      component.on('change:attributes', () => {
        const classId = component.getAttributes()['data-source'];
        if (classId === shownClass || !el.isConnected) return;
        shownClass = classId;
        show();
      });
      show();
      return el;
    },
  } as never);
}

/** The trait to add to a component's trait list. */
export const conditionTrait = () => ({
  type: 'condition', name: 'filter', label: t('title'), value: '', changeProp: 1,
});
