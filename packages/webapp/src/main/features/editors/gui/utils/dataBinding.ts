import type { Component } from 'grapesjs';

/** The settings that bind an element to a class of the class diagram. */
export const BINDING_SETTINGS = ['data-source', 'label-field', 'value-field'];

/** Not our table and card list, which have settings of their own. */
const BINDABLE_TYPES = ['select', 'textarea', 'list', 'data-list'];
const LIST_TAGS = ['ul', 'ol', 'table'];

/** Whether the generated app reads the binding of an element: a list or a table does, a text does not. */
export const isDataBindable = (component: Component): boolean =>
  BINDABLE_TYPES.includes(String(component.get('type'))) ||
  (['', 'default'].includes(String(component.get('type'))) && LIST_TAGS.includes(String(component.get('tagName')).toLowerCase()));

/** Remove the binding that a text could be given before, which nothing reads. */
export const removeUnusedBinding = (component: Component): void => {
  const attributes = component.getAttributes();
  if (component.get('type') !== 'text' || !BINDING_SETTINGS.some((name) => name in attributes)) return;
  BINDING_SETTINGS.forEach((name) => component.unset(name));
  component.removeAttributes(BINDING_SETTINGS);
  component.removeClass('has-data-binding');
};
