import type { Component } from 'grapesjs';
import { getClassOptions } from '../diagram-helpers';
import { resolveClassId } from '../utils/chartBinding';
import type { ClassMetadata } from '../utils/classBindingHelpers';
import { readableLabel } from '../../../../shared/utils/displayNames';

/** Offer the classes of the project as data source of a component. One stored by its name is stored by its id. */
export function offerClasses(component: Component): void {
  const classId = resolveClassId(component.getAttributes()['data-source']);
  if (classId) component.addAttributes({ 'data-source': classId });
  const options = getClassOptions().map(({ value, label }) => ({ id: value, label }));
  component.getTrait('data-source')?.set('options', options);
}

// The look of RecordDetails.css in the generated app
const CARD = 'padding: 24px; background: var(--ds-surface, #ffffff); color: var(--ds-text, #0f172a);'
  + ' border: 1px solid var(--ds-border, #e2e8f0); border-radius: var(--ds-radius, 8px);';
const GRID = 'display: grid; grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr)); gap: 20px 24px; margin: 0;';

const element = (tagName: string, style: string, content: string | Node[]): HTMLElement => {
  const el = document.createElement(tagName);
  el.style.cssText = style;
  el.append(...(typeof content === 'string' ? [content] : content));
  return el;
};

/** The details of a record with sample values, laid out as in the generated app. */
export function renderSampleRecord(el: HTMLElement, title: string, fields: { label: string; value: string }[]): void {
  el.replaceChildren(element('div', CARD, [
    element('h2', 'margin: 0 0 20px; font-size: 22px; line-height: 1.3;', `${title} 1`),
    element('dl', GRID, fields.map(({ label, value }) => element('div', '', [
      element('dt', 'margin-bottom: 4px; font-size: 13px; color: var(--ds-muted, #64748b);', label),
      element('dd', 'margin: 0; font-size: 15px;', value),
    ]))),
  ]));
}

/** What the canvas shows for a component that shows records: its name, its class and the names of its fields. */
export function renderRecordPlaceholder(
  el: HTMLElement,
  label: string,
  classMetadata: ClassMetadata | undefined,
  fields: string[] = [],
): void {
  const title = document.createElement('strong');
  title.textContent = classMetadata ? `${label}: ${readableLabel(classMetadata.name)}` : label;
  const lines = fields.map((field) => {
    const line = document.createElement('div');
    line.textContent = field;
    return line;
  });
  el.replaceChildren(title, ...lines);
}
