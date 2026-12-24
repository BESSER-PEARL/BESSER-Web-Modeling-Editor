import './columnsManagerPanel.css';
import type { Component, Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { getClassMetadata, getEndsByClassId, getElementNameById } from '../diagram-helpers';
import {
  columnAttribute, columnEnd, formatsFor, formulaProblem, newColumnLabel, readColumns, shownAttribute, type TableColumn,
  withField, withLookupField, withPath, withType,
} from '../utils/columnEdits';
import { readableLabel } from '../../../../shared/utils/displayNames';
import { currencyChoice } from './currencyTrait';

const t = (key: string, values?: Record<string, unknown>) => i18n.t(`editors.gui.columnsManager.${key}`, values);

interface Choice {
  value: string;
  label: string;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

function button(className: string, text: string, title: string, onClick: () => void): HTMLButtonElement {
  const el = element('button', className, text);
  el.type = 'button';
  el.title = title;
  el.setAttribute('aria-label', title);
  el.addEventListener('click', onClick);
  return el;
}

function labelled(label: string, input: HTMLElement): HTMLLabelElement {
  const el = element('label', 'column-setting', label);
  el.append(input);
  return el;
}

function select(choices: Choice[], value: string, onChange: (value: string) => void): HTMLSelectElement {
  const el = document.createElement('select');
  choices.forEach((choice) => el.add(new Option(choice.label, choice.value, false, choice.value === value)));
  el.addEventListener('change', () => onChange(el.value));
  return el;
}

/** The settings of the columns of a table: a row for each, one of them open. */
class ColumnsPanel {
  readonly el = element('div', 'columns-manager-panel');
  private open: number | null = null;
  private typing = false;

  constructor(private editor: Editor, private component: Component) {
    this.render();
  }

  private get classId(): string {
    return this.component.get('data-source') || '';
  }

  private get columns(): TableColumn[] {
    return readColumns(this.component.get('columns') ?? this.component.getAttributes().columns);
  }

  /** Store a new list, and never a changed one: the undo history keeps the list that was there before. */
  private store(columns: TableColumn[]): void {
    this.component.set('columns', columns);
  }

  private edited(index: number, edit: (column: TableColumn) => TableColumn): TableColumn[] {
    return this.columns.map((column, i) => (i === index ? edit(column) : column));
  }

  private change(index: number, edit: (column: TableColumn) => TableColumn): void {
    this.store(this.edited(index, edit));
  }

  /**
   * Text is stored with every letter, without drawing the panel again (the box would lose its focus), and becomes one
   * undo step when the box is left. `__p` is how GrapesJS itself marks a value that is still being typed.
   */
  private textInput(index: number, value: string, edit: (column: TableColumn, text: string) => TableColumn, onInput: () => void) {
    const input = element('input', '');
    input.type = 'text';
    input.value = value;
    const store = (final: boolean) => {
      const columns = this.edited(index, (column) => edit(column, input.value));
      this.typing = true;
      this.component.set({ columns, __p: final ? undefined : null }, final ? {} : { avoidStore: true });
      this.typing = false;
      onInput();
    };
    input.addEventListener('input', () => store(false));
    input.addEventListener('change', () => store(true));
    return input;
  }

  private move(from: number, to: number): void {
    const columns = [...this.columns];
    columns.splice(to, 0, ...columns.splice(from, 1));
    if (this.open === from) this.open = to;
    else this.open = null;
    this.store(columns);
  }

  private name(column: TableColumn, index: number): string {
    return column.label || readableLabel(column.field ?? '') || newColumnLabel(index);
  }

  /** Draw the panel, unless the change is the text that is being typed in it. */
  render = (): void => {
    if (this.typing) return;
    const columns = this.columns;
    const list = columns.map((column, index) => this.row(column, index, columns.length));
    this.el.replaceChildren(
      element('div', 'columns-title', t('title')),
      ...list,
      button('add-btn', `+ ${t('addColumn')}`, t('addColumn'), () => {
        this.open = this.columns.length;
        this.store([...this.columns, { field: '', label: newColumnLabel(this.open), columnType: 'field' }]);
      }),
    );
  };

  private row(column: TableColumn, index: number, count: number): HTMLElement {
    const expanded = this.open === index;
    const row = element('div', expanded ? 'column-row' : 'column-row collapsed');
    const name = element('span', 'column-row-name', this.name(column, index));

    const handle = element('span', 'drag-handle', '⋮⋮');
    handle.draggable = true;
    handle.setAttribute('aria-hidden', 'true');
    handle.addEventListener('dragstart', (event) => {
      event.dataTransfer?.setData('text/plain', String(index));
      row.classList.add('dragging');
    });
    handle.addEventListener('dragend', () => row.classList.remove('dragging'));
    row.addEventListener('dragover', (event) => event.preventDefault());
    row.addEventListener('drop', (event) => {
      event.preventDefault();
      const from = Number.parseInt(event.dataTransfer?.getData('text/plain') ?? '', 10);
      if (Number.isInteger(from) && from !== index) this.move(from, index);
    });

    const toggle = element('button', 'column-row-toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', String(expanded));
    const chevron = element('span', 'chevron-indicator', '▾');
    chevron.setAttribute('aria-hidden', 'true');
    toggle.append(name, chevron);
    toggle.addEventListener('click', () => {
      this.open = expanded ? null : index;
      this.render();
    });

    const header = element('div', 'column-row-header');
    header.append(handle, toggle, button('remove-btn', '×', t('removeColumn', { name: this.name(column, index) }), () => {
      this.open = null;
      this.store(this.columns.filter((_, i) => i !== index));
    }));
    row.append(header);
    if (expanded) row.append(this.details(column, index, count, name));
    return row;
  }

  private details(column: TableColumn, index: number, count: number, name: HTMLElement): HTMLElement {
    const type = column.columnType ?? 'field';
    const details = element('div', 'column-row-details');
    const heading = this.textInput(index, column.label, (old, label) => ({ ...old, label }), () => {
      name.textContent = heading.value || newColumnLabel(index);
    });
    const types = (['field', 'lookup', 'expression'] as const).map((value) => ({ value, label: t(`columnTypeOptions.${value}`) }));

    details.append(
      labelled(t('columnType'), select(types, type, (value) => {
        this.change(index, (old) => withType(old, value as TableColumn['columnType'], this.classId, index));
        // Nothing gives a formula a name: let the user type one
        if (value === 'expression') this.el.querySelector<HTMLInputElement>('.column-heading input')?.select();
      })),
      ...(type === 'field' ? this.fieldSettings(column, index)
        : type === 'lookup' ? this.lookupSettings(column, index) : this.formulaSettings(column, index)),
    );
    const label = labelled(t('heading'), heading);
    label.classList.add('column-heading');
    details.append(label);

    const formats = formatsFor(column, this.classId);
    if (formats.length > 1) {
      details.append(labelled(t('format'), select(
        formats.map((value) => ({ value, label: t(`formatOptions.${value}`) })),
        column.format ?? 'auto',
        (value) => this.change(index, ({ format: _old, ...rest }) =>
          (value === 'auto' ? rest : { ...rest, format: value as TableColumn['format'] })),
      )));
      if (column.format === 'currency') {
        details.append(labelled(i18n.t('editors.gui.traits.currency'), currencyChoice(this.editor)));
      }
    }

    const moves = element('div', 'column-moves');
    const up = button('move-btn', `↑ ${t('moveUp')}`, t('moveUp'), () => this.move(index, index - 1));
    const down = button('move-btn', `↓ ${t('moveDown')}`, t('moveDown'), () => this.move(index, index + 1));
    up.disabled = index === 0;
    down.disabled = index === count - 1;
    moves.append(up, down);
    details.append(moves);
    return details;
  }

  private attributeSelect(classId: string, chosen: string, none: string, onChange: (id: string) => void): HTMLSelectElement {
    const attributes = getClassMetadata(classId)?.attributes ?? [];
    return select(
      [{ value: '', label: none }, ...attributes.map(({ id, name }) => ({ value: id, label: readableLabel(name) }))],
      chosen,
      onChange,
    );
  }

  /** Said while a column has nothing to show: the app leaves it out. */
  private incomplete(column: TableColumn): HTMLElement[] {
    return shownAttribute(column, this.classId) ? [] : [element('div', 'column-hint', t('incomplete'))];
  }

  private fieldSettings(column: TableColumn, index: number): HTMLElement[] {
    const { classId } = this;
    const attributes = getClassMetadata(classId)?.attributes ?? [];
    const chosen = columnAttribute(column, classId);
    return [
      labelled(t('field'), this.attributeSelect(classId, chosen?.id ?? '', t(classId ? 'selectField' : 'noDataSource'), (id) =>
        this.change(index, (old) => withField(old, attributes.find((attribute) => attribute.id === id), classId)))),
      ...this.incomplete(column),
    ];
  }

  private lookupSettings(column: TableColumn, index: number): HTMLElement[] {
    const { classId } = this;
    const ends = getEndsByClassId(classId);
    const end = columnEnd(column, classId);
    const paths = ends.map(({ role, value }) => {
      const className = getElementNameById(value) ?? '';
      const label = readableLabel(role);
      return { value: role, label: label === readableLabel(className) ? label : `${label} (${readableLabel(className)})` };
    });
    const settings: HTMLElement[] = [
      labelled(t('lookupPath'), select(
        [{ value: '', label: t(ends.length > 0 ? 'selectPath' : 'noRelationships') }, ...paths],
        end?.role ?? '',
        (role) => this.change(index, (old) => withPath(old, ends.find((candidate) => candidate.role === role), classId)),
      )),
    ];
    if (end) {
      const attributes = getClassMetadata(end.value)?.attributes ?? [];
      settings.push(labelled(t('lookupField'), this.attributeSelect(
        end.value,
        shownAttribute(column, classId)?.id ?? '',
        t(attributes.length > 0 ? 'selectField' : 'noAttributes'),
        (id) => this.change(index, (old) => withLookupField(old, attributes.find((attribute) => attribute.id === id), classId)),
      )));
    }
    return [...settings, ...this.incomplete(column)];
  }

  private formulaSettings(column: TableColumn, index: number): HTMLElement[] {
    const { classId } = this;
    const problem = element('div', 'column-hint');
    problem.setAttribute('role', 'status');
    const check = () => {
      const found = formulaProblem(input.value, classId);
      problem.textContent = !found ? '' : found === 'syntax' ? t('formulaSyntax') : t('formulaUnknown', { name: found.unknown });
    };
    const input = this.textInput(index, column.expression ?? '', (old, expression) => ({ ...old, expression }), check);
    input.placeholder = t('formulaExample');
    check();

    const names = element('div', 'column-formula-names');
    getClassMetadata(classId)?.attributes.filter(({ isNumeric }) => isNumeric).forEach(({ name }) => {
      names.append(button('column-formula-name', name, t('insertName', { name }), () => {
        const before = input.value.slice(0, input.selectionStart ?? input.value.length);
        const after = input.value.slice(input.selectionEnd ?? input.value.length);
        input.value = `${before}${name}${after}`;
        input.focus();
        input.setSelectionRange(before.length + name.length, before.length + name.length);
        input.dispatchEvent(new Event('input'));
      }));
    });
    return [labelled(t('expression'), input), names, problem];
  }
}

export default function registerColumnsManagerTrait(editor: Editor): void {
  // GrapesJS keeps the element of a trait, not its view, when the component is selected again
  const panels = new WeakMap<HTMLElement, ColumnsPanel>();
  editor.TraitManager.addType('columns-manager', {
    noLabel: true,
    // The panel stores the columns itself; without this GrapesJS would store the text of the box that changed.
    eventCapture: [],
    createInput({ component }: { component: Component }) {
      const panel = new ColumnsPanel(editor, component);
      panels.set(panel.el, panel);
      component.on('change:data-source', panel.render);
      return panel.el;
    },
    // Also when it is selected again, after an undo, and when another class brings other columns
    onUpdate({ elInput }: { elInput: HTMLElement }) {
      panels.get(elInput)?.render();
    },
  } as never);
}
