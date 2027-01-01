/** A yes/no setting. A project can hold it as text, and the text "false" counts as true in a condition. */
export const isOn = (value: unknown, byDefault = false): boolean =>
  value === undefined || value === null || value === '' ? byDefault : /^(true|1)$/i.test(String(value));

/** A setting that is a list, without empty entries: older projects and the assistant store its JSON text. */
export function readList(stored: unknown): any[] {
  if (Array.isArray(stored)) return stored.filter(Boolean);
  try {
    const list = JSON.parse(String(stored ?? '[]'));
    return Array.isArray(list) ? list.filter(Boolean) : [];
  } catch {
    return [];
  }
}

/** The value a trait shows for a stored one: a checkbox needs a real boolean, or "false" is shown as ticked. */
export const traitValue = (trait: { type: string }, stored: unknown): unknown =>
  trait.type === 'checkbox' ? isOn(stored) : stored;
