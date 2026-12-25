import type { Component, Editor } from 'grapesjs';
import { classesWithoutPage, descendants, toManyEnds } from './defaultScreens';
import { endId, getClassMetadata, getEndsByClassId, getEnumerationLiterals, getFormFields, type FormField, withOneClassDiagram } from './diagram-helpers';
import { modelNamesOf, setModelNames } from './followModel';
import { applyAdditions, findAdditions } from './screenAdditions';
import { addMissingFields } from './setup/formTypes';
import type { ModelNames } from '../../../shared/types/project';
import { resolveClassId } from './utils/chartBinding';
import { storeSetting } from './utils/componentSettings';
import { isEndId, ownName } from './utils/modelNames';
import { attributeAt, readOptions, writeOptions } from './utils/references';
import { recordColumns, type AutoTableColumn } from './utils/tableColumns';
import { readList } from './utils/traitValues';

/** Where a click adds something new: a column of a table, an input of a form, a choice of an input, or a list on a record's page. */
interface NewsPlace {
  page: string;
  componentId?: string;
  column?: AutoTableColumn;
  field?: FormField;
  choice?: string;
  addition?: string;
}

/** Something the class diagram got after the pages were made, that no page shows. */
export interface ModelNews {
  id: string;
  kind: 'class' | 'attribute' | 'relation' | 'value';
  /** The class or enumeration it belongs to; a class has none. */
  owner: string;
  name: string;
  places: NewsPlace[];
}

/** The place in one component for a new part of the class diagram, if it has one and does not show it. */
function placeIn(component: any, id: string, formClass: string | undefined): Omit<NewsPlace, 'page'> | undefined {
  const attrs = component.attributes ?? {};
  const classId = resolveClassId(attrs['data-source']);
  const isOf = (shownBy: string, role: string) => (isEndId(id)
    ? getEndsByClassId(shownBy).some((end) => end.role === role && endId(end) === id) : false);
  const columns = readList(attrs.columns);
  if (classId && component.type === 'table' && columns.length > 0) {
    const column = recordColumns(classId).find(({ fieldId, columnType, field }) => (columnType === 'field' ? fieldId === id : isOf(classId, field)));
    return column && !columns.some(({ field, fieldId }) => field === column.field || (fieldId && fieldId === column.fieldId)) ? { column } : undefined;
  }
  if (classId && (attrs['data-gui-type'] === 'Form' || component.tagName === 'form')) {
    const field = getFormFields(classId).find((one) => (one.isEnd ? one.isUsual && isOf(classId, one.name) : one.id === id));
    const isShown = (part: any): boolean => part.attributes?.['data-field-name'] === field?.name
      || (Array.isArray(part.components) ? part.components : []).some(isShown);
    return field && !isShown(component) ? { field } : undefined;
  }
  // An input with a copy of the choices of its enumeration
  const options = readOptions(attrs['data-options']);
  const attribute = formClass && options.length > 0 ? attributeAt(formClass, attrs['data-field-id'] ?? attrs['data-field-name'] ?? '') : undefined;
  const literal = attribute && getEnumerationLiterals(attribute.type)?.find((one) => one.id === id);
  return literal && !options.includes(literal.name) ? { choice: literal.name } : undefined;
}

function placesOf(gui: { pages?: any[] }, id: string): NewsPlace[] {
  return (gui.pages ?? []).flatMap((page) => {
    const name = page.name || page.id;
    const found: NewsPlace[] = [];
    const ends: unknown[] = [];
    const visit = (component: any, formClass?: string) => {
      if (!component || typeof component !== 'object') return;
      const attrs = component.attributes ?? {};
      ends.push(attrs['context-end']);
      const place = placeIn(component, id, formClass);
      if (place) found.push({ page: name, componentId: attrs.id, ...place });
      const isForm = attrs['data-gui-type'] === 'Form' || component.tagName === 'form';
      (Array.isArray(component.components) ? component.components : [])
        .forEach((child: any) => visit(child, isForm ? resolveClassId(attrs['data-source']) : formClass));
    };
    (page.frames ?? []).forEach((frame: any) => visit(frame.component));
    const recordClass = page.record_class && resolveClassId(page.record_class);
    const list = recordClass && isEndId(id) ? toManyEnds(recordClass).find((end) => endId(end) === id) : undefined;
    if (list && !ends.includes(list.role)) found.push({ page: name, addition: `related:${recordClass}:${list.role}` });
    return found;
  });
}

/** What the class diagram got since the pages were made and they could show, in the order it came. */
export const findNews = (gui: { pages?: any[]; modelNames?: ModelNames } | undefined): ModelNews[] => withOneClassDiagram(() => {
  const { names = {}, news = [] } = gui?.modelNames ?? {};
  if (!gui || news.length === 0) return [];
  const withoutPage = classesWithoutPage(gui).map(({ value }) => value);
  return news.flatMap((id): ModelNews[] => {
    if (withoutPage.includes(id)) return [{ id, kind: 'class', owner: '', name: names[id], places: [] }];
    const places = getClassMetadata(id) || !names[id] ? [] : placesOf(gui, id);
    if (places.length === 0) return [];
    const kind = isEndId(id) ? 'relation' : places[0].choice ? 'value' : 'attribute';
    return [{ id, kind, owner: names[id].split('.')[0], name: ownName(names[id]), places }];
  });
});

/** Do not tell of this again. */
export function dismissNews(editor: Editor, { id }: ModelNews): void {
  const known = modelNamesOf(editor);
  if (known) setModelNames(editor, { ...known, news: known.news.filter((other) => other !== id) });
}

/** Put something new on the pages that can show it. */
export async function showNews(editor: Editor, news: ModelNews): Promise<void> {
  const components = editor.Pages.getAll().flatMap((page) => descendants(page.getMainComponent()));
  news.places.forEach(({ componentId, column, field, choice }) => {
    const component = components.find((one) => one.getId() === componentId);
    if (component) addTo(component, { column, field, choice });
  });
  const wanted = news.kind === 'class' ? [`screens:${news.id}`] : news.places.flatMap(({ addition }) => addition ?? []);
  dismissNews(editor, news);
  if (wanted.length > 0) await applyAdditions(editor, findAdditions(editor).filter(({ id }) => wanted.includes(id)));
  else await editor.store();
}

function addTo(component: Component, { column, field, choice }: Omit<NewsPlace, 'page'>): void {
  if (column) storeSetting(component, 'columns', [...readList(component.getAttributes().columns), column]);
  if (field) addMissingFields(component, [field]);
  if (choice) component.set('select-options' as any, writeOptions([...readOptions(component.getAttributes()['data-options']), choice]));
}

/** The names of the pages it would be on. */
export const pagesOf = ({ places }: ModelNews): string => [...new Set(places.map(({ page }) => page))].join(', ');
