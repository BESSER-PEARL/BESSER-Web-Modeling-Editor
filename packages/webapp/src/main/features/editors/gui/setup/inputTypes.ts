import type { Component, Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { type FormField, getEnumerationValues, getFormFields } from '../diagram-helpers';
import { readSettings } from '../utils/componentSettings';
import { readableLabel } from '../../../../shared/utils/displayNames';

/** The input blocks of a form: a box with a label and a picture of the control the generated app shows. */

const t = (key: string, values?: Record<string, unknown>): string => i18n.t(`editors.gui.forms.${key}`, values);

interface Setting {
  /** The attribute the generator reads. */
  attribute: string;
  label: string;
  type?: 'text' | 'number' | 'checkbox' | 'select';
  /** The value while nothing is set. */
  initial?: string;
}

const SETTINGS: Record<string, Setting> = {
  'input-label': { attribute: 'data-label', label: 'label' },
  'field-name': { attribute: 'data-field-name', label: 'field', type: 'select' },
  placeholder: { attribute: 'data-placeholder', label: 'placeholder' },
  required: { attribute: 'data-required', label: 'required', type: 'checkbox' },
  'default-value': { attribute: 'data-default-value', label: 'defaultValue' },
  'default-checked': { attribute: 'data-default-checked', label: 'defaultOn', type: 'checkbox' },
  'select-options': { attribute: 'data-options', label: 'choices' },
  'input-min': { attribute: 'data-min', label: 'min', type: 'number' },
  'input-max': { attribute: 'data-max', label: 'max', type: 'number' },
  'input-step': { attribute: 'data-step', label: 'step', type: 'number' },
  'textarea-rows': { attribute: 'data-rows', label: 'rows', type: 'number', initial: '4' },
  'max-length': { attribute: 'data-max-length', label: 'maxLength', type: 'number' },
  'max-stars': { attribute: 'data-max-stars', label: 'stars', type: 'number', initial: '5' },
  'accept-types': { attribute: 'data-accept', label: 'fileTypes' },
  'multiple-files': { attribute: 'data-multiple', label: 'severalFiles', type: 'checkbox' },
};
const ATTRIBUTES = Object.fromEntries(Object.entries(SETTINGS).map(([name, { attribute }]) => [name, attribute]));

interface InputBlock {
  type: string;
  /** The input type of the model (`data-gui-type`). */
  guiType: string;
  /** The text of its label when it is added; the converter does not take this text for a label. */
  name: string;
  /** What it is called without a label where `name` is no plain word, as in the generated app (`_READABLE_TYPES`). */
  readableName?: string;
  className?: string;
  settings: string[];
  /** Initial values that differ from those of `SETTINGS`. */
  initial?: Record<string, string>;
  /** The picture of the control; `{label}` is the place of a label that is not above it. */
  control: string;
}

const LABEL = 'input-label';
const TEXT_SETTINGS = [LABEL, 'field-name', 'placeholder', 'required', 'default-value'];
const NUMBER_SETTINGS = [...TEXT_SETTINGS, 'input-min', 'input-max', 'input-step'];
const CHOICE_SETTINGS = [LABEL, 'field-name', 'select-options', 'required', 'default-value'];

const textInput = (type: string, htmlType: string, name: string, settings = TEXT_SETTINGS): InputBlock => ({
  type: `gui-input-${type}`, guiType: htmlType, name, settings,
  control: `<input class="ds-input" type="${htmlType}" placeholder="Enter ${name.toLowerCase()}">`,
});

const SIDE_LABEL = '<label style="font-size:13px;font-weight:600;color:var(--ds-text, #0f172a);cursor:pointer;">{label}</label>';

export const INPUT_BLOCKS: InputBlock[] = [
  textInput('text', 'text', 'Text', [...TEXT_SETTINGS, 'max-length']),
  textInput('number', 'number', 'Number', NUMBER_SETTINGS),
  textInput('password', 'password', 'Password', [LABEL, 'field-name', 'placeholder', 'required']),
  textInput('email', 'email', 'Email'),
  textInput('search', 'search', 'Search'),
  { ...textInput('url', 'url', 'URL'), readableName: 'Web address' },
  textInput('tel', 'tel', 'Phone'),
  textInput('date', 'date', 'Date', [LABEL, 'field-name', 'required', 'default-value']),
  textInput('time', 'time', 'Time', [LABEL, 'field-name', 'required', 'default-value']),
  {
    ...textInput('datetime', 'datetime-local', 'Date & Time', [LABEL, 'field-name', 'required', 'default-value']),
    readableName: 'Date and time',
  },
  {
    type: 'gui-input-slider', guiType: 'Slider', name: 'Slider', readableName: 'Number', className: 'gui-slider',
    settings: [LABEL, 'field-name', 'required', 'default-value', 'input-min', 'input-max', 'input-step'],
    initial: { 'input-min': '0', 'input-max': '100', 'input-step': '1' },
    control: `
      <input type="range" min="0" max="100" value="50"
             style="width:100%;accent-color:var(--ds-primary, #2563eb);cursor:pointer;">
      <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--ds-muted, #64748b);">
        <span>0</span><span>100</span>
      </div>`,
  },
  {
    type: 'gui-input-spinner', guiType: 'Spinner', name: 'Spinner', readableName: 'Number', className: 'gui-spinner', settings: NUMBER_SETTINGS,
    control: '<input type="number" value="0" class="ds-input">',
  },
  {
    type: 'gui-input-dropdown', guiType: 'Dropdown', name: 'Dropdown', readableName: 'Choice', className: 'gui-dropdown', settings: CHOICE_SETTINGS,
    control: '<select class="ds-input" style="cursor:pointer;"></select>',
  },
  {
    type: 'gui-input-toggle', guiType: 'Toggle', name: 'Toggle', readableName: 'Yes or no', className: 'gui-toggle',
    settings: [LABEL, 'field-name', 'default-checked'],
    control: `
      <div style="display:flex;align-items:center;gap:12px;">
        <div style="position:relative;width:44px;height:24px;flex-shrink:0;">
          <div style="position:absolute;inset:0;background:var(--ds-primary, #2563eb);border-radius:12px;"></div>
          <div style="position:absolute;top:2px;right:2px;width:20px;height:20px;background:#fff;border-radius:50%;box-shadow:0 1px 3px rgba(0,0,0,0.2);"></div>
        </div>
        ${SIDE_LABEL}
      </div>`,
  },
  {
    type: 'gui-input-checkbox', guiType: 'Checkbox', name: 'Checkbox', readableName: 'Yes or no', className: 'gui-checkbox',
    settings: [LABEL, 'field-name', 'required', 'default-checked'],
    control: `
      <div style="display:flex;align-items:center;gap:8px;">
        <input type="checkbox" style="width:16px;height:16px;accent-color:var(--ds-primary, #2563eb);cursor:pointer;">
        ${SIDE_LABEL}
      </div>`,
  },
  {
    type: 'gui-input-radio', guiType: 'RadioGroup', name: 'Radio Group', readableName: 'Choice', className: 'gui-radio-group', settings: CHOICE_SETTINGS,
    control: '<div style="display:flex;flex-direction:column;gap:6px;"></div>',
  },
  {
    type: 'gui-input-checkbox-group', guiType: 'CheckboxGroup', name: 'Checkbox Group', readableName: 'Choices', className: 'gui-checkbox-group',
    settings: CHOICE_SETTINGS,
    control: '<div style="display:flex;flex-direction:column;gap:6px;"></div>',
  },
  {
    type: 'gui-input-multi-select', guiType: 'MultiSelect', name: 'Multi-Select', readableName: 'Choices', className: 'gui-multi-select',
    settings: CHOICE_SETTINGS,
    control: '<select multiple class="ds-input" style="min-height:80px;"></select>',
  },
  {
    type: 'gui-input-textarea', guiType: 'TextArea', name: 'Text Area', readableName: 'Text', className: 'gui-textarea',
    settings: [...TEXT_SETTINGS, 'textarea-rows', 'max-length'],
    control: '<textarea rows="4" placeholder="Enter text here..." class="ds-input" style="resize:vertical;"></textarea>',
  },
  {
    type: 'gui-input-rating', guiType: 'Rating', name: 'Rating', className: 'gui-rating',
    settings: [LABEL, 'field-name', 'required', 'default-value', 'max-stars'],
    control: '<div style="display:flex;gap:4px;font-size:24px;color:#f59e0b;cursor:pointer;"></div>',
  },
  {
    type: 'gui-input-color', guiType: 'Color', name: 'Color Picker', readableName: 'Color', className: 'gui-color-picker',
    settings: [LABEL, 'field-name', 'required', 'default-value'],
    control: `
      <div style="display:flex;align-items:center;gap:10px;">
        <input type="color" value="#6b47dc"
               style="width:44px;height:36px;border:1px solid var(--ds-border, #e2e8f0);border-radius:6px;cursor:pointer;padding:2px;">
        <span style="font-size:13px;color:var(--ds-muted, #64748b);">#6b47dc</span>
      </div>`,
  },
  {
    type: 'gui-input-file', guiType: 'File', name: 'File Upload', readableName: 'File', className: 'gui-file-upload',
    settings: [LABEL, 'field-name', 'required', 'accept-types', 'multiple-files'],
    control: '<input type="file" class="ds-input">',
  },
];

// ─── The form around an input ────────────────────────────────────────────────

/** The class of the form an element is in; undefined outside a form, '' in one without a class. */
function classOfForm(component: Component): string | undefined {
  for (let parent = component.parent(); parent; parent = parent.parent()) {
    if (parent.get('tagName') === 'form') return parent.getAttributes()['data-source'] || '';
  }
  return undefined;
}

/** The attribute or end an input saves: the attribute with the stored id, also when it has another name by now. */
function fieldOf(component: Component): FormField | undefined {
  const classId = classOfForm(component);
  const fields = classId ? getFormFields(classId) : [];
  const { 'data-field-id': id, 'data-field-name': stored } = component.getAttributes();
  const chosen = component.get('field-name');
  return (id && chosen === stored && fields.find((field) => field.id === id)) || fields.find(({ name }) => name === chosen);
}

const fieldLabel = ({ name, type, isEnd }: FormField): string => (isEnd ? `${name} (${type})` : name);

/** The choices of a "Field" setting: what a record of the form's class holds, and the current value. */
export function fieldOptions(component: Component, current: string): { id: string; label: string }[] {
  const classId = classOfForm(component);
  const fields = classId ? getFormFields(classId) : [];
  const options = fields.map((field) => ({ id: field.name, label: fieldLabel(field) }));
  if (current && !fields.some(({ name }) => name === current)) options.push({ id: current, label: current });
  return [{ id: '', label: t(classId ? 'noField' : 'noClass') }, ...options];
}

// ─── What the canvas shows ───────────────────────────────────────────────────

/** The elements inside a component with one of these tags. Unlike `find`, it needs no canvas. */
export function partsOf(component: Component, ...tags: string[]): Component[] {
  const parts: Component[] = [];
  component.onAll((part) => {
    if (part !== component && tags.includes(part.get('tagName') ?? '')) parts.push(part);
  });
  return parts;
}

export const textOf = (component?: Component): string => {
  let text = component?.is('textnode') ? '' : component?.get('content') ?? '';
  component?.onAll((part) => { if (part.is('textnode')) text += part.get('content') ?? ''; });
  return text.trim();
};

export const setText = (component: Component | undefined, text: string): void => {
  // As a text node: components() reads a string as HTML
  component?.components([{ type: 'textnode', content: text }]);
};

function showLabel(component: Component, { name, readableName = name }: InputBlock): void {
  const field = fieldOf(component)?.label ?? (component.get('field-name') as string);
  setText(partsOf(component, 'label')[0], component.get(LABEL) || (field ? readableLabel(field) : readableName));
}

/** What a user can choose from: the choices typed, else the values of the enumeration or related records. */
function choicesOf(component: Component): string[] {
  const typed = String(component.get('select-options') || '').split(',').map((choice) => choice.trim()).filter(Boolean);
  if (typed.length) return typed;
  const field = fieldOf(component);
  if (field?.isEnd) return [1, 2].map((number) => `${readableLabel(field.type)} ${number}`);
  return (field && getEnumerationValues(field.type)) || ['Option 1', 'Option 2'];
}

function showChoices(component: Component, { guiType }: InputBlock, start: string): void {
  const choices = choicesOf(component);
  const chosen = ['Dropdown', 'RadioGroup'].includes(guiType) ? [start] : start.split(',').map((choice) => choice.trim());
  const text = (content: string) => [{ type: 'textnode', content }];
  if (guiType === 'Dropdown' || guiType === 'MultiSelect') {
    const options = guiType === 'Dropdown' ? ['— Select —', ...choices] : choices;
    partsOf(component, 'select')[0]?.components(options.map((choice) => (
      { tagName: 'option', ...(chosen.includes(choice) && { attributes: { selected: true } }), components: text(choice) })));
    return;
  }
  const type = guiType === 'RadioGroup' ? 'radio' : 'checkbox';
  component.components().at(1)?.components(choices.map((choice) => ({
    tagName: 'label',
    components: [
      { tagName: 'input', attributes: { type, name: `${type}-${component.getId()}`, ...(chosen.includes(choice) && { checked: true }) } },
      ...text(` ${choice}`),
    ],
  })));
}

function setAttribute(part: Component | undefined, name: string, value: string): void {
  if (!part || String(part.getAttributes()[name] ?? '') === value) return;
  if (value) part.addAttributes({ [name]: value });
  else part.removeAttributes(name);
}

function showControl(component: Component, block: InputBlock): void {
  const value = (setting: string): string => component.getAttributes()[SETTINGS[setting].attribute] ?? '';
  const control = partsOf(component, 'input', 'textarea')[0];
  // What the control starts from in the app
  const start = value('default-value') || String(fieldOf(component)?.defaultValue ?? '');
  switch (block.guiType) {
    case 'Dropdown': case 'MultiSelect': case 'RadioGroup': case 'CheckboxGroup':
      showChoices(component, block, start);
      break;
    case 'Rating': {
      const stars = Math.min(Math.max(Number(value('max-stars')) || 5, 1), 10);
      component.components().at(1)?.components(
        Array.from({ length: stars }, (_, index) => ({
          tagName: 'span', ...(index >= Number(start) && { attributes: { 'data-empty': 'true' } }),
          components: [{ type: 'textnode', content: '★' }],
        })));
      break;
    }
    case 'Slider':
      partsOf(component, 'span').forEach((end, index) => setText(end, value(index ? 'input-max' : 'input-min')));
      setAttribute(control, 'min', value('input-min'));
      setAttribute(control, 'max', value('input-max'));
      setAttribute(control, 'value', start || value('input-min'));
      break;
    case 'TextArea':
      control?.addAttributes({ rows: value('textarea-rows') });
      if (textOf(control) !== start) setText(control, start);
      break;
    case 'Checkbox':
      setAttribute(control, 'checked', value('default-checked') === 'true' ? 'true' : '');
      break;
    case 'Color':
      setAttribute(control, 'value', start || '#000000');
      setText(partsOf(component, 'span')[0], start || (value('required') === 'true' ? '' : 'No colour chosen'));
      break;
    case 'Toggle': // CANVAS_STYLE reads its attribute
    case 'File':
      break;
    default:
      setAttribute(control, 'value', start);
  }
  if (block.settings.includes('placeholder') && component.get('placeholder') !== undefined) {
    control?.addAttributes({ placeholder: value('placeholder') });
  }
}

/** The parts of a picture that depend on a setting, as a style of the canvas only. */
export const CANVAS_STYLE = `
  .gui-toggle:not([data-default-checked="true"]) > div > div > :first-child { background: #cbd5e1 !important; }
  .gui-toggle:not([data-default-checked="true"]) > div > div > :last-child { right: 22px !important; }
  .gui-rating [data-empty] { color: #d1d5db; }`;

/** A click anywhere in the block selects the block: its parts are a picture, of which only the label can be typed over. */
function lockParts(component: Component): void {
  const [label] = partsOf(component, 'label');
  component.onAll((part) => {
    if (part === component || part.is('textnode')) return;
    part.set({ selectable: false, hoverable: false, draggable: false, droppable: false, layerable: false, editable: part === label });
  });
}

/** A label typed on the canvas is the label setting. */
export function setupTypedLabels(editor: Editor): void {
  editor.on('rte:disable', ({ model, el }: { model: Component; el: HTMLElement }) => {
    const block = model.parents().find((parent) => String(parent.get('type')).startsWith('gui-input-'));
    if (!block || model !== partsOf(block, 'label')[0]) return;
    const typed = el.textContent?.trim() ?? '';
    // After the text editor has written what was typed into the label
    if (typed !== textOf(model)) setTimeout(() => { block.set(LABEL, ''); block.set(LABEL, typed); });
  });
}

// ─── Registration ────────────────────────────────────────────────────────────

export function registerInputType(editor: Editor, block: InputBlock): void {
  const { type, guiType, name, readableName, className = '', settings, initial = {}, control } = block;
  const show = (component: Component) => {
    showLabel(component, block);
    showControl(component, block);
    lockParts(component);
  };
  editor.Components.addType(type, {
    isComponent: (el: HTMLElement) => el?.getAttribute?.('data-gui-component') === type,
    model: {
      defaults: {
        name: i18n.t(`editors.gui.blocks.${type}`, { defaultValue: name }),
        tagName: 'div',
        draggable: true,
        droppable: false,
        attributes: {
          class: `gui-input-field ds-field ${className}`.trim(),
          'data-gui-type': guiType,
          'data-gui-component': type,
        },
        traits: settings.map((setting) => ({
          type: SETTINGS[setting].type ?? 'text', name: setting, label: t(SETTINGS[setting].label), changeProp: true,
          ...(setting === 'field-name' ? { options: [] } : {}),
          ...(setting === 'select-options' ? { placeholder: t('choicesExample') } : {}),
        })),
        components: control.includes('{label}') ? control.replace('{label}', name) : `<label class="ds-label">${name}</label>${control}`,
      },
      init(this: Component) {
        readSettings(this, ATTRIBUTES);
        if (!this.get(LABEL)) {
          // A label once typed on the canvas is the label
          const typed = textOf(partsOf(this, 'label')[0]);
          const field = this.get('field-name') as string | undefined;
          if (typed && typed !== name && typed !== readableName && !(field && typed === readableLabel(field))) this.set(LABEL, typed, { silent: true });
        }
        const store = () => {
          const values = settings.map((setting) => {
            const value = this.get(setting);
            const isSwitch = SETTINGS[setting].type === 'checkbox';
            return [
              SETTINGS[setting].attribute,
              isSwitch ? String(value === true || value === 'true')
                : String(value ?? '') || initial[setting] || SETTINGS[setting].initial || '',
            ];
          });
          // The id outlives a rename in the class diagram: it stays until another field is chosen
          const { 'data-field-id': id = '', 'data-field-name': stored } = this.getAttributes();
          const fieldId = fieldOf(this)?.id ?? (this.get('field-name') === stored ? id : '');
          this.addAttributes({ 'data-gui-component': type, 'data-field-id': fieldId, ...Object.fromEntries(values) });
        };
        store();
        show(this);

        let field = this.get('field-name') as string | undefined;
        this.on(settings.map((setting) => `change:${setting}`).join(' '), () => {
          const chosen = this.get('field-name') as string | undefined;
          if (chosen && chosen !== field) {
            // A new field brings its name, unless the user gave the input a label of its own
            const label = this.get(LABEL);
            if (!label || (field && label === readableLabel(field))) this.set(LABEL, readableLabel(chosen));
            if (fieldOf(this)?.isRequired && settings.includes('required')) this.set('required', true);
            field = chosen;
          }
          store();
          // The picture follows the settings, so an undone setting draws it again
          editor.UndoManager.skip(() => show(this));
        });
      },
    },
  });
}
