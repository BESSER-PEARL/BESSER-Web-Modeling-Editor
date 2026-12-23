import { isDefaultDiagramTitle } from '../../../../shared/utils/diagramTitles';
import { isDefaultProjectName } from '../../../../shared/utils/projectName';

/** Shown when neither the project nor its class diagram was given a name; the code generator's own fallback. */
export const NEUTRAL_APP_NAME = 'Generated app';

/**
 * The app's name as its users read it: the project's, else the class diagram's title, never an editor default.
 * Same rule as the backend's `resolve_app_name`, which names the generated app's browser tab.
 */
export function appDisplayName(projectName?: string, classDiagramTitle?: string): string {
  const readable = (name?: string) => (name ?? '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const project = readable(projectName);
  if (project && !isDefaultProjectName(project)) return project;
  const title = readable(classDiagramTitle);
  if (title && !isDefaultDiagramTitle('ClassDiagram', title)) return title;
  return NEUTRAL_APP_NAME;
}

/**
 * A readable label for a code name: "unit_price" -> "Unit price", "OrderItem" -> "Order item". Acronyms
 * ("customerID" -> "Customer ID") and words already spaced keep their capitals, as in the generated app's forms.
 */
export function readableLabel(name: string): string {
  return name
    .replace(/[_-]+/g, ' ')
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, (_, acronym: string, word: string) => `${acronym} ${word.toLowerCase()}`)
    .replace(/([\p{Ll}\d])(\p{Lu})(?=\p{Ll})/gu, (_, before: string, capital: string) => `${before} ${capital.toLowerCase()}`)
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./u, (first) => first.toUpperCase());
}

/** A readable label inside a sentence: "Order item" -> "order item"; an acronym keeps its capitals. */
export const labelInSentence = (label: string): string =>
  label.replace(/^\p{Lu}(?=\p{Ll})/u, (first) => first.toLowerCase());

/**
 * The English plural of a name: "Category" -> "Categories", "SalesPerson" -> "SalesPeople". One that ends in "s" already
 * names several ("Settings"), and one like "Equipment" has no plural.
 */
export function pluralize(name: string): string {
  if (/(equipment|staff|personnel|information|software|hardware|furniture|feedback|data|media)$/i.test(name)) return name;
  if (/person$/i.test(name)) return name.replace(/erson$/i, 'eople');
  if (/child$/i.test(name)) return `${name}ren`;
  if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies`;
  if (/(ss|us|x|z|ch|sh)$/i.test(name)) return `${name}es`;
  return name.endsWith('s') ? name : `${name}s`;
}
