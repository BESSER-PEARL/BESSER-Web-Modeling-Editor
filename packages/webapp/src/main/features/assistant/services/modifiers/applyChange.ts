import i18n from '../../../../shared/i18n';
import type { BESSERModel } from '../UMLModelingService';
import type { DiagramModifier, ModelModification } from './base';

export interface ChangeOutcome {
  /** The model after the change, or the given one when nothing was applied. */
  model: BESSERModel;
  applied: boolean;
  /** Why the change was left out, or, when `applied`, why its move into another container was. */
  skipped?: string;
}

const sameModel = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A model without the sizes and empty lists an edit fills in on the way: they are no change to its content. */
const contentOf = (model: unknown) =>
  JSON.stringify(model, (key, value) =>
    ['width', 'height', 'measured'].includes(key) || (Array.isArray(value) && value.length === 0) ? undefined : value);

const nothingChanged = () =>
  i18n.t('assistant.edit.nothingChanged', {
    defaultValue: 'nothing changed, the diagram already has this or the chat cannot change it',
  });

/** Whether an edit changes the content of `model`. */
function changesContent(modifier: DiagramModifier, model: BESSERModel, edit: ModelModification): boolean {
  try {
    return contentOf(modifier.applyModification(model, edit)) !== contentOf(model);
  } catch {
    return false;
  }
}

/** Every `id` in a model: boxes, connections, rows and off-canvas components. */
function idsIn(value: unknown, found = new Set<string>()): Set<string> {
  if (value && typeof value === 'object') {
    const { id } = value as { id?: unknown };
    if (typeof id === 'string') found.add(id);
    Object.values(value).forEach((child) => idsIn(child, found));
  }
  return found;
}

/** Whether what `removal` names was in the model before the batch and is gone from `current`. */
function removedEarlier(modifier: DiagramModifier, before: BESSERModel, current: BESSERModel, removal: ModelModification): boolean {
  let without: BESSERModel;
  try {
    without = modifier.applyModification(before, removal);
  } catch {
    return false;
  }
  if (sameModel(before, without)) return false;
  const kept = idsIn(without);
  const present = idsIn(current);
  return [...idsIn(before)].every((id) => kept.has(id) || !present.has(id));
}

/** Whether `owner` is where the element was before the batch: its container may have been renamed since. */
function wasIn(modifier: DiagramModifier, before: BESSERModel, move: ModelModification): boolean {
  try {
    modifier.applyModification(before, move);
    return true;
  } catch {
    return false;
  }
}

/** The names and ids a removal was given, quoted for the notice. */
function namesIn({ target, changes }: ModelModification): string {
  const values = [...Object.values(target ?? {}), ...Object.values(changes ?? {})];
  const names = values.filter((value): value is string => typeof value === 'string' && value.trim() !== '');
  return [...new Set(names)].map((name) => `'${name}'`).join(', ');
}

/**
 * Apply one requested change. `before` is the model the batch started from: a removal that finds
 * nothing is done when an earlier change removed its target, and is skipped otherwise; so is an edit
 * that changes nothing, unless an earlier change already did it. An edit whose `owner` is refused
 * keeps its other fields.
 */
export function applyChange(
  modifier: DiagramModifier,
  before: BESSERModel,
  current: BESSERModel,
  modification: ModelModification,
): ChangeOutcome {
  const isRemoval = modification.action.startsWith('remove_');
  let skipped: string;
  try {
    const model = modifier.applyModification(current, modification);
    if (isRemoval ? !sameModel(current, model) : contentOf(current) !== contentOf(model)) return { model, applied: true };
    if (!isRemoval && changesContent(modifier, before, modification)) return { model: current, applied: true };
    skipped = isRemoval
      ? `nothing in the diagram matches ${namesIn(modification) || 'this removal'}`
      : nothingChanged();
  } catch (error) {
    skipped = error instanceof Error ? error.message.replace(/\.+$/, '') : '';
  }
  if (isRemoval && removedEarlier(modifier, before, current, modification)) return { model: current, applied: true };

  const { owner, ...others } = modification.changes ?? {};
  if (owner && modification.action.startsWith('modify_')) {
    const rest = applyChange(modifier, before, current, { ...modification, changes: others });
    const failed = !rest.applied && rest.skipped !== nothingChanged();
    if (failed || wasIn(modifier, before, { ...modification, changes: { owner } })) return rest;
    return { model: rest.model, applied: !sameModel(current, rest.model), skipped };
  }
  return { model: current, applied: false, skipped };
}
