import type { Component } from 'grapesjs';

/** The settings that bind an element to a class of the class diagram. */
export const BINDING_SETTINGS = ['data-source', 'label-field', 'value-field'];

const BINDABLE_TYPES = ['select', 'textarea', 'list', 'data-list', 'table'];
const LIST_TAGS = ['ul', 'ol', 'table'];

/** Whether the generated app reads the binding of an element: a list or a table does, a text does not. */
export const isDataBindable = (component: Component): boolean =>
  BINDABLE_TYPES.includes(String(component.get('type'))) ||
  (['', 'default'].includes(String(component.get('type'))) && LIST_TAGS.includes(String(component.get('tagName')).toLowerCase()));

/** Remove the binding that texts and inputs could be given before, which nothing reads. */
export const removeUnusedBinding = (component: Component): void => {
  const type = String(component.get('type'));
  const attributes = component.getAttributes();
  if ((type !== 'text' && type !== 'input') || !BINDING_SETTINGS.some((name) => name in attributes)) return;
  BINDING_SETTINGS.forEach((name) => component.unset(name));
  component.removeAttributes(BINDING_SETTINGS);
  component.removeClass('has-data-binding');
};
