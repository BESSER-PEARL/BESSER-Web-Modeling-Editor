import './recordFieldsTrait.css';
import type { Component, Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { getClassMetadata, getLinkedEnds } from '../diagram-helpers';
import { getHeadingAttribute } from '../utils/shownAttributes';
import { recordColumns, type AutoTableColumn } from '../utils/tableColumns';

/** An entry of the `fields` of record details. */
interface RecordField {
  field: string;
  fieldId?: string;
}

const isField = (stored: RecordField, column: AutoTableColumn): boolean =>
  (stored.fieldId && column.fieldId ? stored.fieldId === column.fieldId : stored.field === column.field);

/** The attribute whose value is the heading of the record. A link is known by the two records it joins. */
export const recordHeading = (classId: string): string | undefined => {
  const classMetadata = getClassMetadata(classId);
  return classMetadata && getLinkedEnds(classId).length === 0 ? getHeadingAttribute(classMetadata)?.name : undefined;
};

/** What the details can show below the heading; without a choice they show all of it. */
export const offeredFields = (classId: string): AutoTableColumn[] => {
  const heading = recordHeading(classId);
  return recordColumns(classId).filter(({ field }) => field !== heading);
};

const chosenFields = (component: Component): RecordField[] => {
  const { fields } = component.getAttributes();
  return Array.isArray(fields) ? fields.map((stored) => (typeof stored === 'string' ? { field: stored } : stored)) : [];
};

/** The columns the details show, in their order. A field the class does not have any more is left out, as in the app. */
export function shownFields(component: Component): AutoTableColumn[] {
  const classId = component.getAttributes()['data-source'];
  const chosen = chosenFields(component);
  if (chosen.length === 0) return offeredFields(classId);
  const all = recordColumns(classId);
  return chosen.flatMap((stored) => all.find((column) => isField(stored, column)) ?? []);
}

/** The fields of the former class are none of the new one's: show all of the new one's. */
export function dropFormerFields(component: Component): void {
  if (chosenFields(component).length > 0 && shownFields(component).length === 0) component.removeAttributes('fields');
}

/** The trait type `record-fields`: a checkbox for each field. The last one stays, as no field would mean all of them. */
export function registerRecordFieldsTrait(editor: Editor): void {
  const draw = (el: HTMLElement, component: Component) => {
    const offered = offeredFields(component.getAttributes()['data-source']);
    const shown = shownFields(component);
    const store = (columns: AutoTableColumn[]) => {
      if (columns.length === offered.length && offered.every(({ field }) => columns.some((column) => column.field === field))) {
        component.removeAttributes('fields');
      } else {
        component.addAttributes({ fields: columns.map(({ field, fieldId }) => ({ field, ...(fieldId && { fieldId }) })) });
      }
      draw(el, component);
    };
    el.replaceChildren(...offered.map((column) => {
      const place = shown.findIndex(({ field }) => field === column.field);
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = place >= 0;
      box.disabled = box.checked && shown.length === 1;
      box.addEventListener('change', () =>
        store(place < 0 ? [...shown, column] : shown.filter((_, index) => index !== place)));
      const row = document.createElement('label');
      row.append(box, column.label);
      return row;
    }));
  };

  editor.TraitManager.addType('record-fields', {
    // The boxes store the fields themselves
    eventCapture: [],
    createInput: () => Object.assign(document.createElement('div'), { className: 'record-fields-choice' }),
    onUpdate: ({ elInput, component }: { elInput: HTMLElement; component: Component }) => draw(elInput, component),
  } as never);
}

export const recordFieldsTrait = () => ({ type: 'record-fields', name: 'fields', label: i18n.t('editors.gui.traits.fieldsShown') });
