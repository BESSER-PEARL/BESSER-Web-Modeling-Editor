import type { Component } from 'grapesjs';
import { getClassOptions } from '../diagram-helpers';
import type { ClassMetadata } from '../utils/classBindingHelpers';
import { readableLabel } from '../utils/displayNames';

/** Offer the classes of the project as data source of a component. */
export function offerClasses(component: Component): void {
  const options = getClassOptions().map(({ value, label }) => ({ id: value, label }));
  component.getTrait('data-source')?.set('options', options);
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
