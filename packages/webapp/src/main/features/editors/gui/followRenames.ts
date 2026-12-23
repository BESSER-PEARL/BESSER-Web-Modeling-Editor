import type { Component, Editor } from 'grapesjs';
import { descendants } from './defaultScreens';
import { getClassMetadata } from './diagram-helpers';
import type { AttributeMetadata } from './utils/classBindingHelpers';
import { readableLabel } from './utils/displayNames';

const attributeOf = (classId: unknown, id: unknown, name: unknown): AttributeMetadata | undefined => {
  const attributes = typeof classId === 'string' ? getClassMetadata(classId)?.attributes ?? [] : [];
  return attributes.find((attribute) => attribute.id === id) ?? attributes.find((attribute) => attribute.name === name);
};

/** A column or a field of a record with the id of its attribute, and with the name it has now. */
function followed(item: any, classId: unknown): any {
  if (item?.columnType === 'lookup') {
    const shown = attributeOf(item.lookupEntity, item.lookupFieldId, item.lookupField);
    return shown ? { ...item, lookupField: shown.name, lookupFieldId: shown.id } : item;
  }
  const attribute = attributeOf(classId, item?.fieldId, item?.field);
  if (!attribute) return item;
  // A label that the user wrote stays
  const label = item.label === readableLabel(item.field) ? { label: readableLabel(attribute.name) } : {};
  return { ...item, field: attribute.name, fieldId: attribute.id, ...label };
}

function followList(component: Component, key: 'columns' | 'fields'): void {
  const attributes = component.getAttributes();
  const items = attributes[key];
  if (!Array.isArray(items)) return;
  const updated = items.map((item) => followed(item, attributes['data-source']));
  if (JSON.stringify(updated) === JSON.stringify(items)) return;
  component.addAttributes({ [key]: updated });
  component.set(key as any, updated);
}

function followField(input: Component, classId: unknown): void {
  const attributes = input.getAttributes();
  const attribute = attributeOf(classId, attributes['data-field-id'], attributes['data-field-name']);
  if (!attribute || (attribute.id === attributes['data-field-id'] && attribute.name === attributes['data-field-name'])) return;
  input.addAttributes({ 'data-field-id': attribute.id, 'data-field-name': attribute.name });
  input.set('field-name' as any, attribute.name);
}

/**
 * Give table columns, record fields and form fields the id of their attribute, and the name it has in the class diagram
 * now. Older projects stored the name only, and lost the column when the attribute was renamed.
 */
export function followRenames(editor: Editor): void {
  // Upkeep, not an edit of the user: keep it off the undo stack
  editor.UndoManager.skip(() => editor.Pages.getAll().flatMap((page) => descendants(page.getMainComponent())).forEach((component) => {
    followList(component, 'columns');
    followList(component, 'fields');
    const { 'data-gui-type': type, 'data-source': classId } = component.getAttributes();
    if (type === 'Form' && classId) {
      descendants(component).filter((input) => input.getAttributes()['data-field-name']).forEach((input) => followField(input, classId));
    }
  }));
}
