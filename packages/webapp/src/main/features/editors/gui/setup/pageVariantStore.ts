/**
 * Page variants of the GUI editor: where a page keeps its personalized variants, the active one and its
 * Base snapshot, and how a snapshot is captured from and applied to the canvas.
 */
import type { Editor } from 'grapesjs';
import type { PageSnapshot, PageVariant } from '../../../../shared/utils/buildWebAppVersions';
import {
  READABILITY_FONT_STYLESHEETS,
  captureGuiFontSizes,
  usesReadabilityWebFont,
} from '../../../../shared/utils/gui-personalization';

const VARIANT_STORAGE_FIELD = 'besserPageVariants';
const ACTIVE_VARIANT_FIELD = 'besserActiveVariantId';
const BASE_SNAPSHOT_FIELD = 'besserBaseSnapshot';

const slugify = (value: string): string =>
  (value || 'page')
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'page';

// Escape user-controlled strings (page/profile names) before innerHTML interpolation.
export const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const getPageVariants = (page: any): PageVariant[] => {
  const raw = page?.get?.(VARIANT_STORAGE_FIELD);
  if (!raw || typeof raw !== 'string') return [];
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
};

export const setPageVariants = (page: any, variants: PageVariant[]) => {
  if (!page?.set) return;
  page.set(VARIANT_STORAGE_FIELD, JSON.stringify(variants));
};

export const getActiveVariantId = (page: any): string | null => {
  return page?.get?.(ACTIVE_VARIANT_FIELD) || null;
};

export const setActiveVariantId = (page: any, variantId: string | null) => {
  if (!page?.set) return;
  page.set(ACTIVE_VARIANT_FIELD, variantId);
};

export const getBaseSnapshot = (page: any): PageSnapshot | null => {
  const raw = page?.get?.(BASE_SNAPSHOT_FIELD);
  if (!raw || typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export const setBaseSnapshot = (page: any, snapshot: PageSnapshot) => {
  if (!page?.set) return;
  page.set(BASE_SNAPSHOT_FIELD, JSON.stringify(snapshot));
};

// --- Snapshot capture / restore -------------------------------------------
// The personalization UX keeps ONE GrapesJS page and swaps its content in and
// out per profile. Each profile (and the implicit "Base") owns an independent
// snapshot of the page's component tree + its page-scoped CSS rules. Because
// only one snapshot is ever mounted at a time, "the page's current CSS rules"
// always equals "the active variant's CSS", so we can swap both atomically and
// no component-id remapping is required.

// Walk a live GrapesJS component and all of its descendants.
const collectLiveComponents = (root: any): any[] => {
  const out: any[] = [];
  const walk = (c: any) => {
    if (!c) return;
    out.push(c);
    const kids = c.components?.();
    kids?.forEach?.((k: any) => walk(k));
  };
  walk(root);
  return out;
};

// Resolve the CSS rules that style the page's CURRENT live content. Uses
// GrapesJS's own component->rules resolver (getComponentRules) for every
// component in the tree — reliable across id/class selectors and independent of
// whether rules carry a pageId — plus any rules explicitly tagged with this
// page's id. This is what makes per-variant CSS truly isolated: a pageId-only
// or selector-string filter missed the unscoped Base rules, so personalized
// styles leaked into Base.
const getLivePageRules = (editor: Editor, page: any): any[] => {
  const seen = new Set<any>();
  const rules: any[] = [];
  const main = page?.getMainComponent?.();
  if (main) {
    collectLiveComponents(main).forEach((comp: any) => {
      let compRules: any[] = [];
      try {
        compRules = editor.Css.getComponentRules(comp) || [];
      } catch {
        compRules = [];
      }
      compRules.forEach((r: any) => {
        if (!seen.has(r)) {
          seen.add(r);
          rules.push(r);
        }
      });
    });
  }
  const pageId = page?.getId?.();
  if (pageId) {
    try {
      editor.Css.getAll().forEach((r: any) => {
        let json: any;
        try {
          json = r.toJSON();
        } catch {
          return;
        }
        if (json?.pageId === pageId && !seen.has(r)) {
          seen.add(r);
          rules.push(r);
        }
      });
    } catch {
      /* ignore */
    }
  }
  return rules;
};

export const captureSnapshot = (editor: Editor, page: any): PageSnapshot => {
  const main = page?.getMainComponent?.();
  const components = main ? JSON.parse(JSON.stringify(main.components().toJSON())) : [];
  const css = getLivePageRules(editor, page).map((rule: any) => JSON.parse(JSON.stringify(rule.toJSON())));
  const fontSizes: Record<string, number> = {};
  collectLiveComponents(main).forEach((component: any) => {
    const element = component.getEl?.();
    const id = component.getId?.();
    if (element && id) Object.assign(fontSizes, captureGuiFontSizes(element, id, component.get?.('type') === 'table'));
  });
  return { components, css, ...(Object.keys(fontSizes).length ? { fontSizes } : {}) };
};

// The readability web fonts come from third-party hosts: load them into the
// canvas only when the page uses one, so a project without one requests nothing.
export const loadReadabilityFontsIfUsed = (editor: Editor, styles: string, doc = editor.Canvas?.getDocument?.()) => {
  if (!doc?.head || !usesReadabilityWebFont(styles) || doc.head.querySelector('link[data-besser-readability-font]'))
    return;
  READABILITY_FONT_STYLESHEETS.forEach((href) => {
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.setAttribute('data-besser-readability-font', '');
    doc.head.appendChild(link);
  });
};

export const applySnapshot = (editor: Editor, page: any, snapshot: PageSnapshot) => {
  const main = page?.getMainComponent?.();
  // Remove every rule styling the CURRENT (outgoing) content before swapping, so
  // the incoming snapshot's rules can't merge into a stale rule and so the
  // outgoing variant's styles don't linger on the next one (the Base leak).
  getLivePageRules(editor, page).forEach((rule: any) => {
    try {
      editor.Css.remove(rule);
    } catch (err) {
      console.warn('[Personalization] Failed to remove CSS rule:', err);
    }
  });
  // Swap the component tree.
  if (main) {
    main.components().reset(snapshot?.components || []);
  }
  // Re-add the incoming snapshot's rules. Add per-rule (this reliably applies
  // the styles); addCollection() dropped them in this GrapesJS build.
  (snapshot?.css || []).forEach((ruleJson: any) => {
    try {
      editor.Css.getAll().add(ruleJson);
    } catch (err) {
      console.warn('[Personalization] Failed to add CSS rule:', err);
    }
  });
  loadReadabilityFontsIfUsed(editor, JSON.stringify(snapshot ?? {}));
};

// Persist the live canvas into whichever variant/base is currently active.
export const saveActiveLive = (editor: Editor, page: any) => {
  const snapshot = captureSnapshot(editor, page);
  const activeId = getActiveVariantId(page);
  if (activeId == null) {
    setBaseSnapshot(page, snapshot);
    return;
  }
  const variants = getPageVariants(page);
  const idx = variants.findIndex((v) => v.id === activeId);
  if (idx >= 0) {
    variants[idx] = { ...variants[idx], snapshot };
    setPageVariants(page, variants);
  } else {
    // Active id points at nothing (stale) — treat current content as base.
    setBaseSnapshot(page, snapshot);
  }
};

// Switch the page to a different variant (null = Base): save outgoing, load incoming.
export const switchVariant = (editor: Editor, page: any, targetId: string | null) => {
  const activeId = getActiveVariantId(page);
  if (targetId === activeId) return;
  saveActiveLive(editor, page);
  const nextSnapshot =
    targetId == null ? getBaseSnapshot(page) : (getPageVariants(page).find((v) => v.id === targetId)?.snapshot ?? null);
  if (nextSnapshot) {
    applySnapshot(editor, page, nextSnapshot);
  }
  setActiveVariantId(page, targetId);
};

export const getPageRoute = (page: any): string => {
  try {
    const name = page?.getName?.() || 'page';
    return page?.get?.('route_path') || '/' + slugify(name);
  } catch {
    // Never let route computation blank out the whole pages list.
    return '/page';
  }
};

export const createUniquePageId = (baseName: string): string => `${slugify(baseName)}-${Date.now()}`;
