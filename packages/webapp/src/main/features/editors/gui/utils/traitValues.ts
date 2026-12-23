/** A yes/no setting. A project can hold it as text, and the text "false" counts as true in a condition. */
export const isOn = (value: unknown, byDefault = false): boolean =>
  value === undefined || value === null || value === '' ? byDefault : /^(true|1)$/i.test(String(value));

/** The value a trait shows for a stored one: a checkbox needs a real boolean, or "false" is shown as ticked. */
export const traitValue = (trait: { type: string }, stored: unknown): unknown =>
  trait.type === 'checkbox' ? isOn(stored) : stored;
