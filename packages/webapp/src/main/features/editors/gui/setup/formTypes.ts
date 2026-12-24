import type { Component, Editor } from 'grapesjs';
import { toast } from 'react-toastify';
import i18n from '@/main/shared/i18n';
import { type FormField, getClassOptions, getEnumerationValues, getFormFields } from '../diagram-helpers';
import { readSettings } from '../utils/componentSettings';
import { readableLabel } from '../../../../shared/utils/displayNames';
import { getPageOptions } from '../utils/pageUtils';
import { CANVAS_STYLE, fieldOptions, partsOf, setText, textOf } from './inputTypes';

/** The form itself, and the plain `<form>`, `<input>`, `<select>` and `<textarea>` of the assistant's designs. */

const t = (key: string): string => i18n.t(`editors.gui.forms.${key}`);

const FORM_TYPE = 'gui-form';
const FORM_SETTINGS = {
  'data-source': 'data-source',
  'form-mode': 'data-mode',
  'success-screen': 'data-success-screen',
  'success-message': 'data-success-message',
};
/** What an empty form said in older projects, as an element of the page. */
const OLD_HINT = 'Drag input fields here';
const PLAIN_INPUTS = ['input', 'select', 'textarea'];
const NOT_FILLED_IN = ['submit', 'button', 'reset', 'image', 'hidden'];

const isField = (component: Component): boolean => {
  const attributes = component.getAttributes();
  return Boolean(attributes['data-field-name'] || attributes.name || String(component.get('type')).startsWith('gui-input-'));
};

const hasFields = (form: Component): boolean => {
  let found = false;
  form.onAll((part) => { found ||= part !== form && (isField(part) || PLAIN_INPUTS.includes(part.get('tagName') ?? '')); });
  return found;
};

/** Whether a button does something else than save the form: open a page, run a method, change or delete a record. */
function hasOwnAction(button: Component): boolean {
  const attributes = button.getAttributes();
  const action = button.get('action-type') || attributes['data-action-type'] || 'navigate';
  return attributes.type === 'reset' || Boolean(button.get('target-screen') || attributes['data-target-screen'])
    || !['navigate', 'create'].includes(action);
}

/** The button that submits: the one of type "submit", else the first without an action (the generator's `_choose_submit`). */
function submitButton(form: Component): Component | undefined {
  const buttons = partsOf(form, 'button');
  return buttons.find((button) => button.getAttributes().type === 'submit') ?? buttons.find((button) => !hasOwnAction(button));
}

/** The submit button, or the row of buttons it is in. */
function submitRow(form: Component): Component | undefined {
  const submit = submitButton(form);
  return submit && form.components().models.find((child) => child === submit || partsOf(child, 'button').includes(submit));
}

// ─── The fields of a class ───────────────────────────────────────────────────

const BLOCK_BY_TYPE: Record<string, string> = {
  int: 'number', integer: 'number', float: 'number', bool: 'checkbox', boolean: 'checkbox',
  date: 'date', time: 'time', datetime: 'datetime',
};

function blockOf({ name, type, isEnd, isMany }: FormField): string {
  if (isEnd) return isMany ? 'multi-select' : 'dropdown';
  if (getEnumerationValues(type)) return 'dropdown';
  const block = BLOCK_BY_TYPE[type.toLowerCase()];
  if (block) return block;
  if (/password$/i.test(name)) return 'password';
  return /e_?mail$/i.test(name) ? 'email' : 'text';
}

/** The input for a field of a class. */
export const inputFor = (field: FormField) => ({
  type: `gui-input-${blockOf(field)}`,
  'field-name': field.name,
  'input-label': readableLabel(field.label ?? field.name),
  required: field.isRequired,
});

/** Add an input for everything (or each of `wanted`) a record of the form's class can hold and the form does not show yet. */
export function addMissingFields(form: Component, wanted?: FormField[]): Component[] {
  const classId = form.getAttributes()['data-source'];
  if (!classId) return [];
  const shown = new Set<string>();
  form.onAll((part) => {
    const attributes = part.getAttributes();
    if (part !== form) shown.add(attributes['data-field-name'] || attributes.name);
  });
  const fields = (wanted ?? getFormFields(classId).filter(({ isUsual }) => isUsual))
    .filter(({ name }) => !shown.has(name))
    .map(inputFor);
  const row = submitRow(form);
  return form.append(fields, row ? { at: row.index() } : {});
}

// ─── Form ────────────────────────────────────────────────────────────────────

/** The app shows the message on the page of the form, so only a form that stays there has one. */
function offerMessage(form: Component): void {
  const stays = !form.get('success-screen');
  if (stays === Boolean(form.getTrait('success-message'))) return;
  if (stays) form.addTrait([{ type: 'text', name: 'success-message', label: t('message'), placeholder: t('messageExample'), changeProp: true }]);
  else form.removeTrait('success-message');
}

/** Settings whose choices depend on the project and the page: read again each time the form is selected. */
function refreshForm(editor: Editor, form: Component): void {
  const list = (options: { value: string; label: string }[]) => options.map(({ value, label }) => ({ id: value, label }));
  const pageShowsRecord = Boolean(editor.Pages.getSelected()?.get('record_class' as never));
  form.getTrait('data-source')?.set('options', [{ id: '', label: t('chooseClass') }, ...list(getClassOptions())]);
  form.getTrait('form-mode')?.set('options', [
    { id: 'create', label: t('modeCreate') },
    { id: 'edit', label: t(pageShowsRecord ? 'modeEdit' : 'modeEditNoRecord') },
  ]);
  const savedClass = form.get('form-mode') === 'edit' ? undefined : form.getAttributes()['data-source'];
  const pages = getPageOptions(editor, form, { chosen: form.get('success-screen'), savedClass });
  form.getTrait('success-screen')?.set('options', [
    { id: '', label: t('stay') },
    ...list(pages.filter(({ value }) => value.startsWith('page:'))),
  ]);
  offerMessage(form);
}

export function registerFormType(editor: Editor): void {
  editor.Components.addType(FORM_TYPE, {
    model: {
      defaults: {
        name: i18n.t(`editors.gui.blocks.${FORM_TYPE}`, { defaultValue: 'Form' }),
        tagName: 'form',
        draggable: true,
        droppable: true,
        attributes: { class: 'gui-form ds-card', 'data-gui-type': 'Form' },
        traits: [
          { type: 'select', name: 'data-source', label: t('class'), options: [], changeProp: true },
          {
            type: 'button', name: 'add-fields', text: t('addFields'), full: true,
            command: (_: Editor, trait: { component: Component }) => {
              if (!trait.component.getAttributes()['data-source']) toast.info(t('chooseClassFirst'));
              else if (!addMissingFields(trait.component).length) toast.info(t('allFieldsShown'));
            },
          },
          { type: 'select', name: 'form-mode', label: t('mode'), options: [], default: 'create', changeProp: true },
          {
            type: 'text', name: 'submit-text', label: t('buttonText'),
            getValue: ({ component }: { component: Component }) =>
              textOf(submitButton(component)) || component.getAttributes()['data-submit-label'] || '',
            setValue: ({ component, value }: { component: Component; value: string }) => {
              const button = submitButton(component);
              // The palette's own button keeps its text in a setting
              if (button?.get('type') === 'action-button') button.set('button-label', value);
              else if (button) setText(button, value);
              if (!button || 'data-submit-label' in component.getAttributes()) component.addAttributes({ 'data-submit-label': value });
            },
          },
          { type: 'select', name: 'success-screen', label: t('afterSaving'), options: [], changeProp: true },
        ],
        components: [],
      },
      init(this: Component) {
        readSettings(this, FORM_SETTINGS);
        this.components().models.filter((child) => textOf(child) === OLD_HINT).forEach((hint) => hint.remove());
        if (!submitButton(this)) {
          // The app shows a button in every form
          this.append({
            tagName: 'button', attributes: { type: 'submit', class: 'ds-btn ds-btn-primary' },
            components: [{ type: 'textnode', content: this.getAttributes()['data-submit-label'] || t('save') }],
          });
        }
        refreshForm(editor, this);
        this.on(Object.keys(FORM_SETTINGS).map((setting) => `change:${setting}`).join(' '), () => {
          this.addAttributes(Object.fromEntries(
            Object.entries(FORM_SETTINGS).map(([setting, attribute]) => [attribute, this.get(setting) || ''])));
        });
        this.on('change:success-screen', () => offerMessage(this));
        this.on('change:data-source change:form-mode', () => refreshForm(editor, this));
        this.on('change:data-source', (_: Component, classId: string, options: { fromUndo?: boolean } = {}) => {
          if (classId && !options.fromUndo && !hasFields(this)) addMissingFields(this);
        });
        // A field dropped below the button goes above it
        this.components().on('add', (child: Component, _: unknown, options: { temporary?: boolean; fromUndo?: boolean; action?: string } = {}) => {
          if (options.temporary || options.fromUndo || options.action === 'move-component' || !isField(child)) return;
          queueMicrotask(() => {
            const row = submitRow(this);
            if (row && child.parent() === this && child.index() === row.index() + 1) child.move(this, { at: row.index() });
          });
        });
      },
    },
  });

  // On the canvas only: neither the hint nor the space it takes is part of the page
  editor.on('canvas:frame:load:body', ({ window: { document } }: { window: Window }) => {
    const style = document.createElement('style');
    style.textContent = `.gui-form:not(:has([data-gui-type], input, select, textarea))::before {
      content: ${JSON.stringify(t('hint'))}; display: block; margin-bottom: 12px; padding: 16px; text-align: center;
      font-size: 13px; color: #64748b; border: 2px dashed #cbd5e1; border-radius: 6px; }${CANVAS_STYLE}`;
    document.head.append(style);
  });

  editor.on('component:selected', (component: Component) => {
    if (component.is(FORM_TYPE)) refreshForm(editor, component);
    const field = component.getTrait('field-name') ?? (PLAIN_INPUTS.includes(component.get('type') ?? '') && component.getTrait('name'));
    if (field) field.set('options', fieldOptions(component, field.getValue() ?? ''));
  });
}

// ─── Plain forms and inputs ──────────────────────────────────────────────────

/** The label a plain input belongs to: around it, naming it with `for`, or right before it. */
function labelOf(input: Component): Component | undefined {
  const { id, name } = input.getAttributes();
  let root = input.parent();
  while (root && root.get('tagName') !== 'form' && root.parent()) root = root.parent();
  const labels = root ? partsOf(root, 'label') : [];
  const before = input.parent()?.components().at(input.index() - 1);
  return labels.find((label) => partsOf(label, input.get('tagName') ?? '').includes(input))
    ?? labels.find((label) => [id, name].filter(Boolean).includes(label.getAttributes().for))
    ?? (input.index() > 0 && before?.get('tagName') === 'label' ? before : undefined);
}

/** Settings for the inputs of a plain form, which keep the shape and the look the design gave them. */
export function registerPlainInputTypes(editor: Editor): void {
  PLAIN_INPUTS.forEach((type) => {
    editor.Components.addType(type, {
      model: {
        defaults: {
          droppable: false,
          traits: [
            {
              type: 'text', name: 'label-text', label: t('label'),
              getValue: ({ component }: { component: Component }) => textOf(labelOf(component)),
              setValue: ({ component, value }: { component: Component; value: string }) => {
                const label = labelOf(component);
                const text = label?.components().models.find((child) => child.is('textnode'));
                if (text) text.replaceWith({ type: 'textnode', content: value });
                else if (label) label.append({ type: 'textnode', content: value });
              },
            },
            { type: 'select', name: 'name', label: t('field'), options: [] },
            ...(type === 'select' ? [] : [{ type: 'text', name: 'placeholder', label: t('placeholder') }]),
            { type: 'checkbox', name: 'required', label: t('required') },
          ],
        },
      },
    });
  });
}

type ComponentJson = Record<string, any>;

const isUntyped = ({ type, tagName }: ComponentJson): boolean => !type || type === 'default' || type === tagName;

const holds = (component: ComponentJson, wanted: (child: ComponentJson) => boolean): boolean =>
  Array.isArray(component.components)
  && component.components.some((child: ComponentJson) => child && typeof child === 'object' && (wanted(child) || holds(child, wanted)));

/**
 * Give the plain forms and inputs of a page, as the assistant writes them, the component types that have settings.
 * The project data is changed in place, before the editor loads it. A search form stays as it is: it saves nothing.
 */
export function nameFormParts<T>(node: T, inForm = false): T {
  if (Array.isArray(node)) {
    node.forEach((child) => nameFormParts(child, inForm));
  } else if (node && typeof node === 'object') {
    const component = node as ComponentJson;
    const { tagName, attributes = {} } = component;
    let inside = inForm;
    if (tagName === 'form' && isUntyped(component)) {
      const searches = attributes.role === 'search' || holds(component, (child) => child.attributes?.type === 'search');
      if (!searches && holds(component, (child) => PLAIN_INPUTS.includes(child.tagName))) {
        component.type = FORM_TYPE;
        component.attributes = { ...attributes, 'data-gui-type': 'Form' };
        inside = true;
      }
    } else if (component.type === FORM_TYPE) {
      inside = true;
    } else if (inForm && PLAIN_INPUTS.includes(tagName) && isUntyped(component) && !NOT_FILLED_IN.includes(attributes.type)) {
      component.type = tagName;
    }
    if (String(component.type).startsWith('gui-input-')) return node;
    ['pages', 'frames', 'component', 'components'].forEach((key) => nameFormParts(component[key], inside));
  }
  return node;
}
