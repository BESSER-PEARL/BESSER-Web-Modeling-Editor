/**
 * Put a GUI the assistant edited into the GUI the user has now.
 *
 * The assistant answers with the whole GUI it was sent (`base`), changed. What the user did while it answered is
 * in `live`, so only what the assistant changed since `base` is taken over: pages, page order, style rules (per
 * property) and the other keys of the project data. Undoing an edit is the same merge with the two sides swapped.
 *
 * An edit reaches the version of a page that was open when it was asked for. The stored versions of other user profiles
 * stay as the user has them now.
 */
import type { GrapesJSProjectData } from '../types/project';
import { ACTIVE_VARIANT_FIELD, BASE_SNAPSHOT_FIELD, getPageVariants, openVariantId, VARIANT_FIELD } from './buildWebAppVersions';

type Page = { id?: string; name?: string } & Record<string, unknown>;
type Rule = { style?: Record<string, unknown> } & Record<string, unknown>;

export interface GuiEdit {
  /** The GUI as the assistant answered it. */
  reply: GrapesJSProjectData;
  /** The GUI the assistant was sent; unknown for a request of an earlier browser session. */
  base?: GrapesJSProjectData;
  live: GrapesJSProjectData;
  /** The pages the assistant says it changed; an older agent does not say. */
  changedPages?: string[];
  /** Whether the user left a page as it was in `base`; compares the two when not given. */
  isUntouched?: (live: Page, base: Page) => boolean;
  /** Pages that keep the user's version. */
  keep?: string[];
}

export interface MergedGui {
  model: GrapesJSProjectData;
  /** The pages taken from the reply. */
  changed: string[];
  /** The pages both sides changed, which the reply replaces unless `keep` names them. */
  clashes: Array<{ id: string; name: string }>;
}

/** A GUI to put into the open editor. */
export interface GuiLoadRequest {
  model: unknown;
  base?: GrapesJSProjectData;
  changedPages?: string[];
  /** An undo; else the edit is the assistant's. */
  source?: 'user';
  /** Called when the user is asked something first. */
  onAsk?: () => void;
}

/** What the open editor is asked with when it is to save its pages now. */
export interface GuiFlushRequest {
  /** Set by the editor while the user is asked which version stays, this one or the one of another browser tab. */
  waitFor?: Promise<void>;
}

export interface GuiLoadResult {
  ok: boolean;
  error?: string;
  /** The pages that keep the user's version, by the user's choice. */
  keptPages?: string[];
  /** The changed pages with versions for other user profiles, which stay as they were. */
  otherVersions?: string[];
  /** What to load to go back; missing when nothing changed. */
  undo?: { model: GrapesJSProjectData; base: GrapesJSProjectData };
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, item]) => [key, sorted(item)]),
  );
}

/** Whether two parts of a GUI are the same JSON, whatever the order of their keys. */
export const sameGuiPart = (a: unknown, b: unknown): boolean =>
  a === b || JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/** The page as it is open, without its stored versions. */
const asOpen = (page: any): unknown => ({
  ...page, [VARIANT_FIELD]: undefined, [BASE_SNAPSHOT_FIELD]: undefined, [ACTIVE_VARIANT_FIELD]: openVariantId(page) ?? undefined,
});

/** Whether two pages show the same. */
export const sameGuiPage = (a: unknown, b: unknown): boolean => sameGuiPart(asOpen(a), asOpen(b));

/** Whether the stored versions of a page are the same. */
const sameVersions = (a: Page, b: Page): boolean =>
  sameGuiPart(getPageVariants(a), getPageVariants(b)) && (!openVariantId(a) || a[BASE_SNAPSHOT_FIELD] === b[BASE_SNAPSHOT_FIELD]);

/** `page` with the stored versions of `mine`. */
const withVersionsOf = (mine: Page, page: Page): Page => {
  const merged = { ...page };
  for (const field of [VARIANT_FIELD, BASE_SNAPSHOT_FIELD]) {
    if (mine[field] === undefined) delete merged[field];
    else merged[field] = mine[field];
  }
  return merged;
};

/** Whether the version of a page that `page` shows was deleted from `mine`. */
const isVersionGone = (page: Page, mine: Page): boolean => {
  const open = openVariantId(page);
  return open !== null && !getPageVariants(mine).some((variant) => variant.id === open);
};

/** An older agent rewrites this attribute on every table, also on the pages it was not asked about. */
const withoutMethodButtons = (page: Page): Page =>
  JSON.parse(JSON.stringify(page, (key, value) => (key === 'data-method-buttons' ? undefined : value)));

/** The page a new GUI opens with, or one just added: nothing on it can be lost. */
const isBlank = (page: Page): boolean =>
  !((page.frames ?? []) as Array<{ component?: { components?: unknown } }>).some((frame) => {
    const content = frame.component?.components;
    return Array.isArray(content) ? content.length > 0 : Boolean(content);
  });

const pageId = (page: Page): string => String(page.id ?? page.name ?? '');

/** A style rule by selector, media and state; the second rule of the same key is another one. */
function rulesByKey(rules: Rule[]): Map<string, Rule> {
  const byKey = new Map<string, Rule>();
  for (const rule of rules) {
    // The editor saves a class selector as its name, the assistant as `{name}`.
    const selectors = (Array.isArray(rule.selectors) ? rule.selectors : []).map((selector: unknown) =>
      typeof selector === 'string' ? selector.replace(/^\./, '') : (selector as { name?: string })?.name ?? selector);
    const key = JSON.stringify(sorted({ ...rule, style: undefined, selectors }));
    let nth = 0;
    while (byKey.has(`${key}#${nth}`)) nth += 1;
    byKey.set(`${key}#${nth}`, rule);
  }
  return byKey;
}

/** The live rule with the properties the assistant changed. */
function mergeRule(live: Rule, base: Rule, reply: Rule): Rule {
  const style = { ...live.style };
  const [before, after] = [base.style ?? {}, reply.style ?? {}];
  for (const property of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[property] === after[property]) continue;
    delete style[property]; // set again at the end, so it wins over the longhands the editor saves
    if (property in after) style[property] = after[property];
  }
  return { ...live, style };
}

function mergeStyles(live: Rule[], base: Rule[], reply: Rule[]): Rule[] {
  const [liveRules, baseRules, replyRules] = [live, base, reply].map(rulesByKey);
  const merged: Rule[] = [];
  for (const [key, rule] of replyRules) {
    const [mine, before] = [liveRules.get(key), baseRules.get(key)];
    if (mine && before) merged.push(mergeRule(mine, before, rule));
    else if (mine || !before || !sameGuiPart(before.style, rule.style)) merged.push(rule);
  }
  for (const [key, rule] of liveRules) {
    if (!replyRules.has(key) && !baseRules.has(key)) merged.push(rule);
  }
  return merged;
}

/**
 * The page to open after an edit: the open one while the user is working on it; else a page the edit added; else the
 * open one when it is part of the edit or nothing is page-bound (a theme); else the first page that changed.
 */
export function pageToShow(
  open: string, changed: string[], added: string[], isWorking: boolean, pages: string[],
): string | undefined {
  const stays = changed.length === 0 || changed.includes(open);
  return [...(isWorking ? [open] : []), ...added, ...(stays ? [open] : []), ...changed, open].find((id) => pages.includes(id));
}

export function mergeGuiEdit({
  reply, base, live, changedPages, isUntouched = sameGuiPage, keep = [],
}: GuiEdit): MergedGui {
  // A page never saved by the editor has no id yet: it goes by its name.
  const liveIds = new Map(live.pages.map((page: Page) => [page.name, page.id]));
  const byId = (model?: GrapesJSProjectData) =>
    new Map((model?.pages ?? []).map((page: Page) => [page.id ?? liveIds.get(page.name) ?? pageId(page), page]));
  const [replyPages, livePages, basePages] = [byId(reply), byId(live), byId(base)];

  const changed: string[] = [];
  const clashes: MergedGui['clashes'] = [];
  const pages: Page[] = [];
  const editedByUser = (id: string) => {
    const [mine, before] = [livePages.get(id), basePages.get(id)];
    if (!mine || !before) return false;
    const losesVersions = !replyPages.has(id) && !sameVersions(mine, before);
    return losesVersions || (!isBlank(mine) && !isUntouched(mine, before));
  };
  const take = (id: string, page: Page | undefined) => {
    const mine = livePages.get(id);
    if (mine && page && isUntouched(mine, page)) {
      pages.push(mine); // already so, as after an undo that left other pages
      return;
    }
    if (mine && editedByUser(id)) {
      clashes.push({ id, name: String(mine.name ?? id) });
      if (keep.includes(id)) {
        pages.push(mine);
        return;
      }
    }
    changed.push(id);
    if (page) pages.push(mine ? withVersionsOf(mine, page) : page);
  };

  for (const [id, page] of replyPages) {
    const [mine, before] = [livePages.get(id), basePages.get(id)];
    if (before && !mine) continue; // the user deleted it meanwhile
    if (mine && isVersionGone(page, mine)) {
      pages.push(mine);
      continue;
    }
    const isChanged = !mine || !before
      ? !mine || !changedPages || changedPages.includes(id)
      : changedPages
        ? changedPages.includes(id)
        : !sameGuiPart(withoutMethodButtons(before), withoutMethodButtons(page));
    if (isChanged) take(id, page);
    else pages.push(mine!);
  }
  // Pages the user has and the reply does not: added meanwhile, or removed by the assistant.
  for (const [id, page] of livePages) {
    if (replyPages.has(id)) continue;
    if (basePages.has(id)) take(id, undefined);
    else if (base && !(isBlank(page) && basePages.size === 0)) pages.push(page);
  }

  // The page order is the user's, unless the assistant changed it.
  const order = (model?: GrapesJSProjectData) => [...byId(model).keys()];
  const common = (ids: string[], other: Map<string, Page>) => ids.filter((id) => other.has(id));
  if (base && sameGuiPart(common(order(base), replyPages), common(order(reply), basePages))) {
    const at = new Map(order(live).map((id, index) => [id, index]));
    const known = pages.filter((page) => at.has(pageId(page))).sort((a, b) => at.get(pageId(a))! - at.get(pageId(b))!);
    pages.forEach((page, index) => {
      if (at.has(pageId(page))) pages[index] = known.shift()!;
    });
  }

  const model = { ...live } as GrapesJSProjectData & Record<string, unknown>;
  const [from, to] = [base as Record<string, unknown> | undefined, reply as unknown as Record<string, unknown>];
  for (const key of new Set([...Object.keys(from ?? {}), ...Object.keys(to)])) {
    // The names of the class diagram belong to the pages the user has: the caller made both sides follow it
    if (key === 'pages' || key === 'styles' || key === 'modelNames' || (from && sameGuiPart(from[key], to[key]))) continue;
    if (key in to) model[key] = to[key];
    else delete model[key];
  }
  model.pages = pages;
  model.styles = base ? mergeStyles(live.styles ?? [], base.styles ?? [], reply.styles ?? []) : reply.styles;
  return { model, changed, clashes };
}
