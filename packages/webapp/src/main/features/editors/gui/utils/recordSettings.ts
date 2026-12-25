import type { Component, Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { getClassMetadata, getClassOptions, getElementNameById } from '../diagram-helpers';
import { resolveClassId } from './chartBinding';
import { parseConditions } from './conditions';
import { labelInSentence, readableLabel } from '../../../../shared/utils/displayNames';
import { getFieldOptions } from './fieldOptions';
import { isRelation, relationsTo } from './recordRelations';
import { traitValue } from './traitValues';

const t = (key: string, values?: Record<string, unknown>) => i18n.t(`editors.gui.traits.${key}`, values);

/** A choice of a setting that names something: `id` is stored, projects from the assistant can hold the name instead. */
interface Reference {
  id: string;
  name?: string;
  label: string;
}

const NONE = '';

/** "Which records": all of them or, on the page of a record, those related to it. Stored as `context-end`. */
const relationTrait = () => ({ type: 'select', name: 'context-end', label: t('contextEnd'), options: [], changeProp: 1 });

/** The settings a table and a card list share. */
export const recordTraits = () => [
  { type: 'select', name: 'sort-field', label: t('sortField'), options: [], changeProp: 1 },
  {
    type: 'select', name: 'sort-direction', label: t('sortDirection'), changeProp: 1, default: 'asc',
    options: [{ id: 'asc', label: t('sortDirectionOptions.asc') }, { id: 'desc', label: t('sortDirectionOptions.desc') }],
  },
  { type: 'select', name: 'row-screen', label: t('rowScreen'), options: [], changeProp: 1 },
  relationTrait(),
];

export const attributeReferences = (classId: string): Reference[] =>
  (getClassMetadata(classId)?.attributes ?? []).map(({ id, name }) => ({ id, name, label: readableLabel(name) }));

/** The record pages of a class. */
function recordPages(editor: Editor, classId: string): Reference[] {
  if (!classId) return [];
  const className = getElementNameById(classId);
  return editor.Pages.getAll()
    .filter((page) => [classId, className].includes(page.get('record_class' as never) as string))
    .map((page) => ({ id: `page:${page.getId()}`, name: page.getName(), label: page.getName() || page.getId() }));
}

/** The class whose record the page of a component shows. */
function recordClassAround(component: Component, editor: Editor) {
  const root = component.closestType('wrapper') ?? component;
  const page = editor.Pages.getAll().find((candidate) => candidate.getMainComponent() === root);
  const stored = page?.get('record_class' as never) as string | undefined;
  return stored ? getClassOptions().find(({ value, label }) => value === stored || label === stored) : undefined;
}

/** Whether a component shows the one record that the record of its page is related to: the library of a book. */
export function showsOneRecord(component: Component, editor: Editor): boolean {
  const { 'data-source': classId, 'context-end': stored } = component.getAttributes();
  const recordClass = stored && recordClassAround(component, editor);
  return Boolean(recordClass) && relationsTo(recordClass.value, classId).find((end) => isRelation(stored, end))?.isMany === false;
}

/** The relations from the record a page shows to the class of the component on it. */
function relationsToRecord(component: Component, editor: Editor, classId: string): Reference[] {
  const recordClass = recordClassAround(component, editor);
  if (!recordClass || !classId) return [];
  return relationsTo(recordClass.value, classId)
    .map(({ role }) => ({
      id: role,
      label: t('contextEndRelated', {
        role: labelInSentence(readableLabel(role)), record: labelInSentence(readableLabel(recordClass.label)),
      }),
    }));
}

/** Give a select its choices, the stored one as it is stored. */
function offer(component: Component, name: string, none: string, references: Reference[]): void {
  const stored = component.getAttributes()[name];
  component.getTrait(name)?.set('options', [
    { id: NONE, label: none },
    ...references.map(({ id, name: byName, label }) => ({ id: stored && stored === byName ? stored : id, label })),
  ]);
}

/**
 * Refresh the choices of a component that shows records, since the class diagram and the pages change while it exists.
 * With `forget`, clear the settings that name something its class does not have. `attributeTraits` name an attribute.
 */
export function offerRecordChoices(editor: Editor, component: Component, attributeTraits: string[], forget = false): void {
  const classId: string = component.get('data-source') ?? '';
  const pages = recordPages(editor, classId);
  const relations = relationsToRecord(component, editor, classId);
  const attributes = attributeReferences(classId);
  const choices: [string, string, Reference[]][] = [
    ['row-screen', t(pages.length > 0 ? 'rowScreenNone' : 'rowScreenMissing'), pages],
    ['context-end', t(relations.length > 0 ? 'contextEndAll' : 'contextEndMissing'), relations],
    ...attributeTraits.map((name): [string, string, Reference[]] => [name, t('noAttribute'), attributes]),
  ];
  if (forget) {
    choices.forEach(([name, , references]) => {
      const stored = component.get(name);
      if (stored && !references.some(({ id, name: byName }) => [id, byName].includes(stored))) component.set(name, NONE);
    });
    const paths = getFieldOptions(classId).map(({ path }) => path);
    if (parseConditions(component.get('filter'))?.some(({ field }) => !paths.includes(field))) component.set('filter', NONE);
  }
  offer(component, 'data-source', t('chooseClass'), getClassOptions().map(({ value, label }) => ({ id: value, name: label, label })));
  choices.forEach(([name, none, references]) => offer(component, name, none, references));
}

/**
 * Give a key figure or a chart the setting "Which records" of a table, after the setting `after`. `classIds` are the
 * classes whose records the component shows. It is stored only once chosen, so older projects stay as they were.
 * Returns what offers the relations again: the class diagram and the page change while the component exists.
 */
export function addRelationSetting(editor: Editor, component: Component, classIds: () => string[], after: string): () => void {
  const traits = component.get('traits')!;
  const place = traits.models.findIndex((trait) => trait.get('name') === after);
  traits.add(relationTrait() as never, place < 0 ? {} : { at: place + 1 });
  const refresh = (forget = false) => {
    const relations = new Map(classIds().flatMap((classId) => relationsToRecord(component, editor, classId))
      .map((relation): [string, Reference] => [relation.id, relation]));
    const stored = component.getAttributes()['context-end'];
    if (forget && stored && !relations.has(stored)) component.set('context-end', NONE);
    offer(component, 'context-end', t(relations.size > 0 ? 'contextEndAll' : 'contextEndMissing'), [...relations.values()]);
  };
  // Nothing is written for a component that has no choice: a saved project stays as it was
  const stored = component.getAttributes()['context-end'];
  if (stored) component.set('context-end', stored, { silent: true });
  component.on('change:context-end', (_component: unknown, _value: unknown, options: object) => {
    const { 'context-end': _old, ...others } = component.get('attributes') as Record<string, unknown>;
    const chosen = component.get('context-end');
    component.set('attributes', (chosen ? { ...others, 'context-end': chosen } : others) as never, options);
  });
  // Another class, or other series: a relation that no longer leads to them would leave the component empty
  component.on('change:data-source change:series', () => refresh(true));
  refresh();
  return refresh;
}

/**
 * The stored "Which records" of a component, when its page shows a record the relation leads from: only then does the
 * app keep the component to the records of the open one. On another page it shows all records.
 */
export function keptRelation(editor: Editor, component: Component, classIds: string[]): string | undefined {
  const stored: string | undefined = component.getAttributes()['context-end'];
  const leads = classIds.some((classId) => relationsToRecord(component, editor, classId).some(({ id }) => id === stored));
  return stored && leads ? stored : undefined;
}

interface SettingTrait {
  type: string;
  name: string;
  /** Written when the component has none; without it (or when empty) a setting is stored only once it is chosen. */
  value?: unknown;
}

/**
 * Keep the settings a component has in the panel (its properties) and those it is saved with (its attributes) the same.
 * `onClassChange` runs when another class is chosen, not when a project is loaded, and before the attributes have it.
 */
export function bindTraits(component: Component, traits: SettingTrait[], onClassChange: (classId: string) => void): void {
  const attributes: Record<string, unknown> = { ...component.get('attributes') };
  const properties: Record<string, unknown> = {};
  // Imported code and the assistant can name the class; everything here looks it up by its id
  attributes['data-source'] = resolveClassId(attributes['data-source'] as string) ?? attributes['data-source'];
  traits.forEach((trait) => {
    const { name, value } = trait;
    attributes[name] ??= value === NONE ? undefined : value;
    if (attributes[name] === undefined) delete attributes[name];
    else properties[name] = traitValue(trait, attributes[name]);
  });
  component.set({ attributes, ...properties } as never);

  component.on('change:data-source', () => {
    const classId = component.get('data-source');
    if (classId) onClassChange(classId);
  });
  traits.forEach(({ name, value }) => {
    component.on(`change:${name}`, (_component: unknown, _value: unknown, options: object) => {
      const { [name]: _old, ...others } = component.get('attributes') as Record<string, unknown>;
      const chosen = component.get(name);
      const stored = chosen === undefined || (chosen === NONE && (value ?? NONE) === NONE) ? others : { ...others, [name]: chosen };
      component.set('attributes', stored as never, options);
    });
  });
}
