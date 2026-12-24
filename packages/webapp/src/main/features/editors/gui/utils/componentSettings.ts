import type { Component } from 'grapesjs';

/** Settings that are true or false on the component and text in its attributes. */
const SWITCHES = new Set(['required', 'default-checked', 'multiple-files', 'alert-dismissible', 'confirmation-required']);

/**
 * Fill the settings of a component from the attributes that `attributeOf` says they are saved in. A project
 * imported from Python has only the attributes, and the settings' own defaults would overwrite them.
 *
 * @returns the names of the settings that changed
 */
export function readSettings(model: any, attributeOf: Record<string, string>): Set<string> {
  const attributes = model.getAttributes();
  const settings: Record<string, unknown> = {};
  for (const [setting, attribute] of Object.entries(attributeOf)) {
    const stored = attributes[attribute];
    if (stored === undefined || stored === '' || String(model.get(setting) ?? '') === String(stored)) continue;
    // A file changed by hand can hold a number or true where the settings take text
    const isText = typeof stored !== 'number' && typeof stored !== 'boolean';
    settings[setting] = SWITCHES.has(setting) ? String(stored) === 'true' : isText ? stored : String(stored);
  }
  model.set(settings, { silent: true });
  return new Set(Object.keys(settings));
}

/** Sets a setting where the canvas, the settings panel and the code generator read it; an empty one is left out. */
export function storeSetting(component: Component, setting: string, value: unknown): void {
  if (value === '') component.removeAttributes(setting);
  else component.addAttributes({ [setting]: value as string });
  component.set(setting as any, value);
}
