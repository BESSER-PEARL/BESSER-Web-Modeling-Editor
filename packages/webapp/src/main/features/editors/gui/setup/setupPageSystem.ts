import type { Editor } from 'grapesjs';
import { toast } from 'react-toastify';
import { globalAlert, globalConfirm, globalPrompt } from '../../../../shared/services/confirm/globalConfirm';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { ApiError } from '../../../../shared/api/api-client';
import { personalizeGuiPage } from '../../../../shared/api/generation';
import { describeAiRefusal } from '../../../../shared/services/errors/describeAiRefusal';
import type { GrapesJSProjectData } from '../../../../shared/types/project';
import i18n from '@/main/shared/i18n';
import { track, trackFailure } from '../../../../shared/services/analytics/events';
import { GUI_PERSONALIZE_EVENT, GUI_VARIANTS_REQUEST_EVENT, GUI_VARIANTS_STATE_EVENT, GUI_VARIANT_SELECT_EVENT } from '../../../../shared/constants/gui-personalize-event';
import { isReadAloudVariant, setPageReadAloud, setupGuiReadAloudControls } from './guiReadAloudControls';
import { aggregateGuiPresentation, aggregateGuiContent, guiReadAloudEnabled, applyGuiPresentation, captureGuiFontSizes, guiProfileOptions, READABILITY_FONT_STYLESHEETS, usesReadabilityWebFont, type GuiProfileOption } from '../../../../shared/utils/gui-personalization';
import { mergeSingletonBoxes, reinjectHiddenContainers } from '../../../../shared/utils/user-profile-graph';
import { isRecordPage, pageRoute, separateSharedRoutes, setStartPage, startPage } from '../utils/pageUtils';
import { buildNavigationGraph, linksLeftBy } from '../navigation/navigationGraph';
import { setupLinkSettings } from '../navigation/linkSettings';
import { addPage, changeRoute, deletePage, duplicatePage, movePage, renamePage } from '../navigation/pageOperations';


// Track initialization per editor instance
let pagesListRaf: number | null = null;

import { ACTIVE_VARIANT_FIELD, BASE_SNAPSHOT_FIELD, VARIANT_FIELD, openVariantId, type PageSnapshot, type PageVariant } from '../../../../shared/utils/buildWebAppVersions';

// Escape strings from the project (names, routes, ids, model text) before innerHTML interpolation.
export const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const getPageVariants = (page: any): PageVariant[] => {
  const raw = page?.get?.(VARIANT_FIELD);
  if (!raw || typeof raw !== 'string') return [];
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
};

const setPageVariants = (page: any, variants: PageVariant[]) => {
  if (!page?.set) return;
  page.set(VARIANT_FIELD, JSON.stringify(variants));
};

const getActiveVariantId = (page: any): string | null => {
  return page?.get?.(ACTIVE_VARIANT_FIELD) || null;
};

/** Says which version is on the canvas now. The undo history goes: its steps would put the former version in this one. */
const setActiveVariantId = (editor: Editor, page: any, variantId: string | null) => {
  if (!page?.set) return;
  page.set(ACTIVE_VARIANT_FIELD, variantId);
  editor.UndoManager?.clear?.();
};

const getBaseSnapshot = (page: any): PageSnapshot | null => {
  const raw = page?.get?.(BASE_SNAPSHOT_FIELD);
  if (!raw || typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const setBaseSnapshot = (page: any, snapshot: PageSnapshot) => {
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

const captureSnapshot = (editor: Editor, page: any): PageSnapshot => {
  const main = page?.getMainComponent?.();
  const components = main ? JSON.parse(JSON.stringify(main.components().toJSON())) : [];
  const css = getLivePageRules(editor, page).map((rule: any) =>
    JSON.parse(JSON.stringify(rule.toJSON())),
  );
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
const loadReadabilityFontsIfUsed = (editor: Editor, styles: string, doc = editor.Canvas?.getDocument?.()) => {
  if (!doc?.head || !usesReadabilityWebFont(styles) || doc.head.querySelector('link[data-besser-readability-font]')) return;
  READABILITY_FONT_STYLESHEETS.forEach((href) => {
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.setAttribute('data-besser-readability-font', '');
    doc.head.appendChild(link);
  });
};

const applySnapshot = (editor: Editor, page: any, snapshot: PageSnapshot) => {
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
const saveActiveLive = (editor: Editor, page: any) => {
  const snapshot = captureSnapshot(editor, page);
  const activeId = getActiveVariantId(page);
  const variants = getPageVariants(page);
  // Only the page on the canvas can be measured: any other keeps its measured sizes.
  const former = activeId == null ? getBaseSnapshot(page) : variants.find((v) => v.id === activeId)?.snapshot;
  if (!snapshot.fontSizes && former?.fontSizes) snapshot.fontSizes = former.fontSizes;
  if (activeId == null) {
    setBaseSnapshot(page, snapshot);
    return;
  }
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
    targetId == null
      ? getBaseSnapshot(page)
      : (getPageVariants(page).find((v) => v.id === targetId)?.snapshot ?? null);
  if (nextSnapshot) {
    applySnapshot(editor, page, nextSnapshot);
  }
  setActiveVariantId(editor, page, targetId);
};

/**
 * Open the version of the pages `ids` that `gui` shows of them, to edit it there. Returns the pages where another one was
 * open, and what opens it again.
 */
export function openVersionsOf(editor: Editor, gui: GrapesJSProjectData, ids: string[]): { pages: string[]; reopen: () => void } {
  const former = new Map<string, string | null>();
  gui.pages.filter((page) => ids.includes(page.id)).forEach((stored) => {
    const page = editor.Pages.get(stored.id);
    if (!page) return;
    const [open, wanted] = [openVariantId(page), openVariantId(stored)];
    if (open === wanted) return;
    former.set(stored.id, open);
    switchVariant(editor, page, wanted);
  });
  return {
    pages: [...former.keys()],
    reopen: () => former.forEach((variantId, id) => {
      const page = editor.Pages.get(id);
      if (page) switchVariant(editor, page, variantId);
    }),
  };
}

type ProfileOption = GuiProfileOption;

const getAvailableProfiles = (): ProfileOption[] => {
  try {
    const project = ProjectStorageRepository.getCurrentProject();
    if (!project) {
      return [];
    }

    const userDiagrams = project.diagrams?.UserDiagram || [];
    return guiProfileOptions(userDiagrams as Parameters<typeof guiProfileOptions>[0]);
  } catch (err) {
    console.warn('[Personalization] Error fetching profiles:', err);
    return [];
  }
};

// Show a blocking modal with an indeterminate progress bar while a long task
// runs. Returns a function that closes it.
const openLoadingModal = (editor: Editor, title: string, message: string): (() => void) => {
  const modal = editor.Modal;
  modal.setTitle(title);
  modal.setContent(`
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; min-width: 340px; padding: 4px 0 8px;">
      <p style="margin: 0 0 14px; color: hsl(var(--foreground)); line-height: 1.5;">${escapeHtml(message)}</p>
      <div style="position: relative; height: 8px; border-radius: 999px; background: hsl(var(--muted)); overflow: hidden;">
        <div style="position: absolute; top: 0; bottom: 0; left: -40%; width: 40%; border-radius: 999px; background: hsl(var(--brand)); animation: gjsPersonalizeIndet 1.2s ease-in-out infinite;"></div>
      </div>
      <p style="margin: 12px 0 0; color: hsl(var(--muted-foreground)); font-size: 12px;">${i18n.t('editors.gui.pages.loadingNotice')}</p>
      <style>
        @keyframes gjsPersonalizeIndet {
          0% { left: -40%; }
          50% { left: 40%; }
          100% { left: 100%; }
        }
      </style>
    </div>
  `);
  modal.open();
  return () => {
    try {
      modal.close();
    } catch {
      /* modal already closed */
    }
  };
};

// Call the backend to LLM-personalize the current page content for a profile.
// Returns a new PageSnapshot ({components, css}) or throws on failure.
const personalizeSnapshotWithAI = async (
  editor: Editor,
  page: any,
  profile: ProfileOption,
  baseline: PageSnapshot = captureSnapshot(editor, page),
  options?: { adaptFromProfile: boolean; guiPersonalization?: { presentation: ReturnType<typeof aggregateGuiPresentation>; content?: ReturnType<typeof aggregateGuiContent> } },
): Promise<PageSnapshot> => {
  const response = await personalizeGuiPage<PageSnapshot>({
    guiPage: baseline,
    pageName: page?.getName?.() || 'page',
    userProfileModel: reinjectHiddenContainers(mergeSingletonBoxes(profile.model)),
    ...options,
  });

  const result = response?.guiPage;
  if (!result || !Array.isArray(result.components)) {
    throw new Error(i18n.t('editors.gui.pages.personalizationServiceInvalid'));
  }
  const pageId = page?.getId?.();
  return {
    components: result.components,
    // Keep variant CSS scoped to this page regardless of what the LLM echoes back.
    css: Array.isArray(result.css)
      ? result.css.map((rule: any) => (pageId ? { ...rule, pageId } : rule))
      : [],
  };
};

const openProfilePickerModal = async (
  editor: Editor,
  options: {
    title: string;
    description: string;
    confirmLabel: string;
    // Pages to choose from. The checklist is only shown for two or more pages.
    pages?: Array<{ id: string; name: string }>;
    onConfirm: (
      profile: ProfileOption,
      choices: { personalize: boolean; applyRules: boolean; pageIds: string[] },
    ) => void | Promise<void>;
  },
) => {
  const profiles = getAvailableProfiles();
  if (profiles.length === 0) {
    await globalAlert({
      title: options.title,
      description: i18n.t('editors.gui.pages.noProfiles'),
      confirmLabel: i18n.t('editors.gui.pages.ok'),
    });
    return;
  }

  const modal = editor.Modal;
  const selectId = 'gjs-personalization-profile-select';
  const toggleHtml = `
      <div style="margin-top:14px; font-size:13px; color:hsl(var(--foreground)); line-height:1.4;">
        <strong>${escapeHtml(i18n.t('editors.gui.pages.definedGuiRules'))}</strong><br/>
        <span style="color:hsl(var(--muted-foreground));">${escapeHtml(i18n.t('editors.gui.pages.definedGuiRulesDescription'))}</span>
        <span id="gjs-personalization-rules-status" role="status" style="display:block; color:hsl(var(--muted-foreground)); margin-top:4px;"></span>
      </div>`;
  const pageChoices = options.pages && options.pages.length >= 2 ? options.pages : [];
  const pagesHtml = pageChoices.length
    ? `
      <div style="margin-top:14px;">
        <div style="margin-bottom:6px; font-size:12px; font-weight:600; color:hsl(var(--foreground)); text-transform:uppercase; letter-spacing:0.04em;">${escapeHtml(i18n.t('editors.gui.pages.pagesLabel'))}</div>
        <label style="display:flex; align-items:center; gap:8px; padding:4px 0; cursor:pointer; font-size:14px; font-weight:600;">
          <input type="checkbox" id="gjs-personalization-pages-all" checked /> ${escapeHtml(i18n.t('editors.gui.pages.allPages'))}
        </label>
        <div style="max-height:150px; overflow-y:auto; border:1px solid hsl(var(--border)); border-radius:6px; padding:4px 10px;">
          ${pageChoices.map((choice) => `
          <label style="display:flex; align-items:center; gap:8px; padding:4px 0; cursor:pointer; font-size:14px;">
            <input type="checkbox" class="gjs-personalization-page-check" value="${escapeHtml(choice.id)}" checked /> ${escapeHtml(choice.name)}
          </label>`).join('')}
        </div>
      </div>`
    : '';
  const content = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; min-width: 320px;">
      <p style="margin: 0 0 12px; color: hsl(var(--foreground)); line-height: 1.5;">${escapeHtml(options.description)}</p>
      <label for="${selectId}" style="display:block; margin-bottom:8px; font-size:12px; font-weight:600; color:hsl(var(--foreground)); text-transform:uppercase; letter-spacing:0.04em;">${escapeHtml(i18n.t('editors.gui.pages.userProfile'))}</label>
      <select id="${selectId}" style="width:100%; padding:8px 10px; border:1px solid hsl(var(--input)); border-radius:6px; font-size:14px; background:hsl(var(--background)); color:hsl(var(--foreground));">
        ${profiles.map((profile) => `<option value="${escapeHtml(profile.id)}">${escapeHtml(profile.name)}</option>`).join('')}
      </select>
      ${pagesHtml}
      ${toggleHtml}
      <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:16px;">
        <button type="button" id="gjs-personalization-cancel-btn" style="padding:8px 12px; border:1px solid hsl(var(--input)); border-radius:6px; background:hsl(var(--background)); color:hsl(var(--foreground)); cursor:pointer;">${i18n.t('common.cancel')}</button>
        <button type="button" id="gjs-personalization-confirm-btn" style="padding:8px 12px; border:none; border-radius:6px; background:hsl(var(--brand)); color:hsl(var(--brand-foreground)); cursor:pointer;">${options.confirmLabel}</button>
      </div>
    </div>
  `;

  modal.setTitle(options.title);
  modal.setContent(content);
  modal.open();

  setTimeout(() => {
    const cancelBtn = document.getElementById('gjs-personalization-cancel-btn');
    const confirmBtn = document.getElementById('gjs-personalization-confirm-btn');
    const select = document.getElementById(selectId) as HTMLSelectElement | null;
    const rulesStatus = document.getElementById('gjs-personalization-rules-status');
    let hasRules = false;
    let hasPages = true;
    const refreshConfirm = () => {
      if (!confirmBtn) return;
      const enabled = hasRules && hasPages;
      (confirmBtn as HTMLButtonElement).disabled = !enabled;
      confirmBtn.style.opacity = enabled ? '1' : '0.5';
    };
    const updateRulesAvailability = () => {
      const profile = profiles.find((profile) => profile.id === select?.value) || profiles[0];
      const count = Object.keys(aggregateGuiPresentation(profile.model)).length + Object.keys(aggregateGuiContent(profile.model)).length + (guiReadAloudEnabled(profile.model) ? 1 : 0);
      hasRules = count > 0;
      if (rulesStatus) rulesStatus.textContent = count > 0
        ? `${i18n.t('editors.gui.pages.guiSettings', { count })}${guiReadAloudEnabled(profile.model) ? i18n.t('editors.gui.pages.readAloudHint') : ''}`
        : 'No GUI rules defined for this profile. Add them under GUI \u2192 Presentation, Content, or Modality in the user profile first.';
      refreshConfirm();
    };
    updateRulesAvailability();
    select?.addEventListener('change', updateRulesAvailability);

    // "All pages" toggles every page, and follows the single checkboxes.
    const allPages = document.getElementById('gjs-personalization-pages-all') as HTMLInputElement | null;
    const pageChecks = Array.from(document.querySelectorAll<HTMLInputElement>('.gjs-personalization-page-check'));
    const selectedPageIds = () => pageChecks.filter((check) => check.checked).map((check) => check.value);
    const updatePageSelection = () => {
      const count = selectedPageIds().length;
      if (allPages) {
        allPages.checked = count === pageChecks.length;
        allPages.indeterminate = count > 0 && count < pageChecks.length;
      }
      hasPages = !(pageChecks.length > 0 && count === 0);
      refreshConfirm();
    };
    allPages?.addEventListener('change', () => {
      pageChecks.forEach((check) => { check.checked = allPages.checked; });
      updatePageSelection();
    });
    pageChecks.forEach((check) => check.addEventListener('change', updatePageSelection));

    cancelBtn?.addEventListener('click', () => modal.close());
    confirmBtn?.addEventListener('click', async () => {
      const selectedProfile = profiles.find((profile) => profile.id === select?.value) || profiles[0];
      const personalize = false; // the AI-only adaptation was removed: defined rules are the only option
      const applyRules = true;
      const pageIds = pageChecks.length ? selectedPageIds() : (options.pages ?? []).map((choice) => choice.id);
      modal.close();
      await options.onConfirm(selectedProfile, { personalize, applyRules, pageIds });
    });
  }, 50);
};

// Delete chooser shown when a page has personalization variants: lists Base +
// every variant and lets the user delete a single variant or the whole page.
// Deleting "Base" (or "Delete all") removes the page and every variant with it.
const openPageDeleteModal = (
  editor: Editor,
  page: any,
  handlers: {
    deleteEntirePage: () => void;
    deleteVariant: (variantId: string) => void;
  },
  linksLeft: string,
) => {
  const variants = getPageVariants(page);
  const activeId = getActiveVariantId(page);
  const modal = editor.Modal;

  const variantRows = variants
    .map(
      (v) => `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; padding:8px 10px; border:1px solid hsl(var(--border)); border-radius:6px; margin-bottom:6px;">
        <span style="font-size:14px; color:hsl(var(--foreground));">${escapeHtml(v.profileName)}${activeId === v.id ? ` <span style="color:hsl(var(--brand)); font-size:11px; font-weight:600;">(${i18n.t('editors.gui.pages.active')})</span>` : ''}</span>
        <button type="button" class="gjs-del-variant-btn" data-variant-id="${escapeHtml(v.id)}" style="padding:6px 10px; border:1px solid hsl(var(--destructive)); color:hsl(var(--destructive)); background:transparent; border-radius:6px; cursor:pointer; font-size:12px;">${i18n.t('editors.gui.pages.delete')}</button>
      </div>`,
    )
    .join('');

  const content = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; min-width: 360px;">
      <p style="margin:0 0 12px; color:hsl(var(--foreground)); line-height:1.5;">${escapeHtml(i18n.t('editors.gui.pages.deleteVariantDescription', { name: page.getName() }))}</p>
      ${linksLeft ? `<p style="margin:0 0 12px; color:hsl(var(--foreground)); line-height:1.5;">${escapeHtml(linksLeft)}</p>` : ''}
      <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; padding:8px 10px; border:1px solid hsl(var(--border)); border-radius:6px; margin-bottom:6px; background:hsl(var(--muted));">
        <span style="font-size:14px; color:hsl(var(--foreground));">${i18n.t('editors.gui.pages.basePage')} <span style="color:hsl(var(--muted-foreground)); font-size:11px;">— ${i18n.t('editors.gui.pages.basePageDescription')}</span></span>
        <button type="button" id="gjs-del-base-btn" style="padding:6px 10px; border:none; color:hsl(var(--destructive-foreground)); background:hsl(var(--destructive)); border-radius:6px; cursor:pointer; font-size:12px;">${i18n.t('editors.gui.pages.deleteAll')}</button>
      </div>
      ${variantRows}
      <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:16px;">
        <button type="button" id="gjs-del-cancel-btn" style="padding:8px 12px; border:1px solid hsl(var(--input)); border-radius:6px; background:hsl(var(--background)); color:hsl(var(--foreground)); cursor:pointer;">${i18n.t('common.cancel')}</button>
      </div>
    </div>
  `;

  modal.setTitle(i18n.t('editors.gui.pages.deletePageOrVariant'));
  modal.setContent(content);
  modal.open();

  setTimeout(() => {
    document.getElementById('gjs-del-cancel-btn')?.addEventListener('click', () => modal.close());
    document.getElementById('gjs-del-base-btn')?.addEventListener('click', () => {
      modal.close();
      handlers.deleteEntirePage();
    });
    document.querySelectorAll('.gjs-del-variant-btn').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        const id = (ev.currentTarget as HTMLElement).getAttribute('data-variant-id');
        modal.close();
        if (id) handlers.deleteVariant(id);
      });
    });
  }, 50);
};

/** What a person should know before deleting a page: which links and buttons of other pages open it. */
const describeLinksLeft = (editor: Editor, page: any): string => {
  const graph = buildNavigationGraph(editor.Pages.getAll());
  const links = linksLeftBy(graph, page.getId()).map((link) =>
    i18n.t('editors.gui.pages.linkOnPage', { link: link.label, page: graph.pages.find((p) => p.id === link.fromPageId)?.name }));
  if (!links.length) return '';
  const shown = links.length > 5 ? `${links.slice(0, 5).join(', ')}, …` : links.join(', ');
  return i18n.t('editors.gui.pages.deleteLeavesLinks', { count: links.length, links: shown });
};

/** Create the personalized variant of one page for the chosen profile. */
const createVariantForPage = async (
  editor: Editor,
  page: any,
  profile: ProfileOption,
  { personalize, applyRules }: { personalize: boolean; applyRules: boolean },
) => {
  // Persist any edits in the currently-active variant/base first.
  saveActiveLive(editor, page);

  // Ensure a Base snapshot exists so "Base" can always be restored.
  if (!getBaseSnapshot(page)) {
    setBaseSnapshot(page, captureSnapshot(editor, page));
  }
  const baseSnapshot = getBaseSnapshot(page) ?? captureSnapshot(editor, page);
  const presentation = aggregateGuiPresentation(profile.model);
  const content = aggregateGuiContent(profile.model);
  const simplifyText = applyRules && presentation.languageComplexity === 'simple';
  const translateText = applyRules && !!presentation.language && presentation.language !== 'original';
  const changeSentenceLength = applyRules && !!presentation.sentenceLength && presentation.sentenceLength !== 'original';
  const adaptContent = applyRules && content.adaptContentToUserProfile === true;
  const summarizeContent = applyRules && content.summarizeLongContent === true;
  const personalizeText = simplifyText || translateText || changeSentenceLength || adaptContent || summarizeContent;
  const eventProperties = {
    ai_profile_adaptation: personalize,
    apply_gui_rules: applyRules,
    language: translateText ? presentation.language! : 'original',
    simple_text: simplifyText,
    sentence_length: changeSentenceLength ? presentation.sentenceLength! : 'original',
    adapt_content: adaptContent,
    summarize_content: summarizeContent,
    read_aloud: applyRules && guiReadAloudEnabled(profile.model),
  };
  let usedVisualFallback = false;
  const finishSnapshot = (snapshot: PageSnapshot): PageSnapshot => {
    const result = applyRules
      ? applyGuiPresentation({ ...snapshot, fontSizes: snapshot.fontSizes ?? baseSnapshot.fontSizes }, presentation, page.getId())
      : snapshot;
    const readAloudRequested = applyRules && guiReadAloudEnabled(profile.model);
    const marked = JSON.parse(JSON.stringify(result)) as PageSnapshot;
    const languageTags: Record<string, string> = { english: 'en', french: 'fr', german: 'de', spanish: 'es', portuguese: 'pt', luxembourgish: 'lb', italian: 'it' };
    const languageTag = presentation.language && languageTags[presentation.language];
    const visit = (component: any) => {
      if (!readAloudRequested && component.attributes) delete component.attributes['data-besser-read-aloud'];
      if (readAloudRequested && (component.type === 'text' || ['p', 'blockquote', 'article'].includes(String(component.tagName).toLowerCase()))) {
        component.attributes = { ...component.attributes, 'data-besser-read-aloud': 'true', ...(languageTag ? { lang: languageTag } : {}) };
      }
      if (Array.isArray(component.components)) component.components.forEach(visit);
    };
    marked.components.forEach(visit);
    return marked;
  };

  // Rules start from Base so another profile's styling cannot leak in.
  // When combined with AI, apply explicit settings to the LLM output.
  // On AI failure, offer a copy or rules-only fallback; declining aborts.
  const buildSnapshot = async (): Promise<PageSnapshot | null> => {
    if (!personalize && !personalizeText) return finishSnapshot(applyRules ? baseSnapshot : captureSnapshot(editor, page));

    const closeLoading = openLoadingModal(
      editor,
      !personalize ? translateText && !simplifyText && !changeSentenceLength && !adaptContent && !summarizeContent ? i18n.t('editors.gui.pages.translatePage') : i18n.t('editors.gui.pages.personalizePageText') : i18n.t('editors.gui.pages.personalizingTitle'),
      `Adapting "${page.getName()}" for ${profile.name}…`,
    );
    let snap: PageSnapshot | null = null;
    let failure: string | null = null;
    try {
      snap = await personalizeSnapshotWithAI(
        editor, page, profile, applyRules ? baseSnapshot : captureSnapshot(editor, page),
        { adaptFromProfile: personalize, ...(applyRules ? { guiPersonalization: { presentation, ...(adaptContent || summarizeContent ? { content } : {}) } } : {}) },
      );
    } catch (err) {
      failure =
        err instanceof ApiError
          ? describeAiRefusal(err) ?? err.message
          : err instanceof DOMException && err.name === 'TimeoutError'
            ? i18n.t('editors.gui.pages.requestTimedOut')
            : err instanceof Error
              ? err.message
              : i18n.t('validation.toasts.unknownError');
    } finally {
      closeLoading();
    }

    if (snap) {
      toast.success(i18n.t('editors.gui.pages.personalizedFor', { page: page.getName(), profile: profile.name }));
      return finishSnapshot(snap);
    }

    // Personalization failed — show the error and ask whether to fall
    // back to a manual copy.
    const makeCopy = await globalConfirm({
      title: i18n.t('editors.gui.pages.personalizationFailed'),
      description: `${failure ?? i18n.t('editors.gui.pages.somethingWentWrong')}\n\n${applyRules
        ? personalizeText ? i18n.t('editors.gui.pages.visualFallbackText') : i18n.t('editors.gui.pages.visualFallbackRules')
        : i18n.t('editors.gui.pages.visualFallbackCopy')}`,
      confirmLabel: personalizeText ? i18n.t('editors.gui.pages.applyVisualRules') : applyRules ? i18n.t('editors.gui.pages.applyRules') : i18n.t('editors.gui.pages.createCopy'),
      cancelLabel: i18n.t('common.cancel'),
    });
    if (!makeCopy) {
      track('editor_action_failed', { editor: 'gui', action: 'personalize_variant', reason: 'personalization_failed' });
      return null;
    }
    usedVisualFallback = true;
    return finishSnapshot(applyRules ? baseSnapshot : captureSnapshot(editor, page));
  };

  const variants = getPageVariants(page);
  const existing = variants.find((v) => v.profileId === profile.id) ?? variants.find((v) => v.profileId === profile.legacyId);

  if (existing) {
    // Re-adding an existing profile replaces its content.
    const confirmed = await globalConfirm({
      title: i18n.t('editors.gui.pages.variantExists'),
      description: personalize
        ? i18n.t('editors.gui.pages.variantExistsAiDescription', { name: profile.name })
        : i18n.t(applyRules ? 'editors.gui.pages.variantExistsRulesDescription' : 'editors.gui.pages.variantExistsBaseDescription', { name: profile.name }),
      confirmLabel: personalize ? i18n.t('editors.gui.pages.regenerateAi') : applyRules ? i18n.t('editors.gui.pages.applyRules') : i18n.t('editors.gui.pages.replaceWithBase'),
      variant: 'danger',
    });
    if (!confirmed) {
      // Leave it untouched — just surface the existing variant.
      switchVariant(editor, page, existing.id);
      updatePagesList(editor);
      return;
    }
    const snapshot = personalize || applyRules ? await buildSnapshot() : baseSnapshot;
    if (!snapshot) {
      // User declined the fallback copy — leave the variant untouched.
      switchVariant(editor, page, existing.id);
      updatePagesList(editor);
      return;
    }
    applySnapshot(editor, page, snapshot);
    const idx = variants.findIndex((v) => v.id === existing.id);
    variants[idx] = { ...existing, profileId: profile.id, snapshot, readAloudEnabled: applyRules && guiReadAloudEnabled(profile.model) };
    setPageVariants(page, variants);
    setActiveVariantId(editor, page, existing.id);
    updatePagesList(editor);
    track('editor_action', { editor: 'gui', action: 'personalize_variant', ...eventProperties, visual_fallback: usedVisualFallback });

    return;
  }

  const snapshot = await buildSnapshot();
  if (!snapshot) {
    // User declined the fallback copy — don't create a variant.
    updatePagesList(editor);
    return;
  }
  // Plain copy already matches the canvas; adapted content must be mounted.
  if (personalize || applyRules) applySnapshot(editor, page, snapshot);

  const newVariant: PageVariant = {
    id: `variant-${profile.id}-${Date.now()}`,
    profileId: profile.id,
    profileName: profile.name,
    readAloudEnabled: applyRules && guiReadAloudEnabled(profile.model),
    snapshot,
  };

  setPageVariants(page, [...variants, newVariant]);
  setActiveVariantId(editor, page, newVariant.id);
  updatePagesList(editor);
  track('editor_action', { editor: 'gui', action: 'personalize_variant', ...eventProperties, visual_fallback: usedVisualFallback });


};

/**
 * Ask for a profile (and, with two or more pages, which pages), then create the
 * variants. `choosePages` shows the page checklist, which is hidden for one page.
 */
const openAddVariantModal = async (editor: Editor, pages: any[], options?: { choosePages?: boolean }) => {
  const choosePages = !!options?.choosePages && pages.length >= 2;

  await openProfilePickerModal(editor, {
    title: choosePages ? i18n.t('editors.gui.pages.createVariantsTitle') : i18n.t('editors.gui.pages.createVariantTitle'),
    description: choosePages
      ? i18n.t('editors.gui.pages.createVariantsDescription')
      : i18n.t('editors.gui.pages.createVariantDescription', { name: pages[0]?.getName?.() }),
    confirmLabel: choosePages ? i18n.t('editors.gui.pages.createVariants') : i18n.t('editors.gui.pages.createVariant'),
    pages: choosePages ? pages.map((page) => ({ id: page.getId(), name: page.getName() })) : undefined,
    onConfirm: async (profile, { personalize, applyRules, pageIds }) => {
      const targets = choosePages ? pages.filter((page) => pageIds.includes(page.getId())) : pages;
      const original = editor.Pages?.getSelected();
      for (const target of targets) {
        // Show each page first so its live content and fonts can be measured.
        if (targets.length > 1 && editor.Pages?.getSelected() !== target) {
          editor.Pages.select(target);
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
        try {
          await createVariantForPage(editor, target, profile, { personalize, applyRules });
        } catch (error) {
          trackFailure('editor_action_failed', error, { editor: 'gui', action: 'personalize_variant', reason: 'exception' });
          throw error;
        }
      }
      if (original && editor.Pages?.getSelected() !== original) editor.Pages.select(original);
    },
  });
};

export function setupPageSystem(editor: Editor) {
  // Check if this specific editor already has the page system initialized
  if ((editor as any).__pageSystemInitialized) return;
  (editor as any).__pageSystemInitialized = true;
  
  addPagesPanelCSS();
  setupPagesTabInSidebar(editor);
  setupPageCommands(editor);
  setupPageListeners(editor);
  setupGuiReadAloudControls(editor);
  setupLinkSettings(editor);

  // The top bar button cannot reach the editor instance, so it sends an event.
  const onTopBarPersonalize = () => editor.runCommand('personalization:add-variant');
  window.addEventListener(GUI_PERSONALIZE_EVENT, onTopBarPersonalize);

  // The variant dropdown of the top bar switches the selected page between Base and a profile variant.
  const onTopBarVariantSelect = (event: Event) => {
    const page = editor.Pages?.getSelected();
    if (!page) return;
    const variantId = (event as CustomEvent<{ variantId?: string | null }>).detail?.variantId || null;
    switchVariant(editor, page, variantId);
    updatePagesList(editor);

  };
  const onTopBarVariantsRequest = () => publishVariantState(editor);
  window.addEventListener(GUI_VARIANT_SELECT_EVENT, onTopBarVariantSelect);
  window.addEventListener(GUI_VARIANTS_REQUEST_EVENT, onTopBarVariantsRequest);
  editor.on('destroy', () => {
    window.removeEventListener(GUI_PERSONALIZE_EVENT, onTopBarPersonalize);
    window.removeEventListener(GUI_VARIANT_SELECT_EVENT, onTopBarVariantSelect);
    window.removeEventListener(GUI_VARIANTS_REQUEST_EVENT, onTopBarVariantsRequest);
    window.dispatchEvent(new CustomEvent(GUI_VARIANTS_STATE_EVENT, { detail: { options: [], activeId: null } }));
  });
  
  // Suppress harmless ResizeObserver warning in development
  if (import.meta.env.DEV) {
    window.addEventListener('error', e => {
      if (e.message === 'ResizeObserver loop completed with undelivered notifications.') {
        e.stopImmediatePropagation();
      }
    }, true);
  }
}

export function loadDefaultPages(editor: Editor) {
  const pages = editor.Pages;
  if (!pages || pages.getAll().length > 0) return;
  
  const defaults = [
    { id: 'home', name: i18n.t('editors.gui.pages.defaultHome') },
    { id: 'about', name: i18n.t('editors.gui.pages.defaultAbout') },
    { id: 'contact', name: i18n.t('editors.gui.pages.defaultContact') }
  ];
  
  defaults.forEach(p => pages.add(p));
  const homePage = pages.get('home');
  if (homePage) pages.select(homePage);
}

/**
 * Setup Pages as a proper tab in the GrapesJS right sidebar
 */
function setupPagesTabInSidebar(editor: Editor) {
  const panelManager = editor.Panels;
  
  // Add the Pages button to the views panel (alongside Blocks, Styles, Layers, etc.)
  editor.on('load', () => {
    // Create and append the pages panel to views-container
    createAndAppendPagesPanel(editor);
    
    panelManager.addButton('views', {
      id: 'open-pages-tab',
      className: 'fa fa-file-alt gjs-pn-btn',
      command: 'open-pages-tab',
      togglable: true,
      attributes: { title: i18n.t('editors.gui.pages.title') },
      label: `<svg viewBox="0 0 24 24" style="width: 18px; height: 18px; fill: currentColor;">
        <path d="M19,5V19H5V5H19M19,3H5A2,2 0 0,0 3,5V19A2,2 0 0,0 5,21H19A2,2 0 0,0 21,19V5A2,2 0 0,0 19,3M7,7H9V9H7V7M7,11H9V13H7V11M7,15H9V17H7V15M11,7H17V9H11V7M11,11H17V13H11V11M11,15H17V17H11V15Z" />
      </svg>`,
    });
    
    // Also remove the old floating panel button if exists
    try {
      panelManager.removeButton('options', 'open-pages');
    } catch {
      // Ignore if button doesn't exist
    }
    
    // Initialize the pages list after editor is loaded
    setTimeout(() => updatePagesList(editor), 100);
    
    // Listen for other panel buttons to restore their panels when clicked
    setupPanelSwitchListeners(editor);
  });

  // Add command to toggle pages panel
  editor.Commands.add('open-pages-tab', {
    run(editor: Editor, sender: any) {
      const pagesPanel = document.getElementById('gjs-pages-panel');
      if (pagesPanel) {
        pagesPanel.style.display = 'flex';
        updatePagesList(editor);
      }
      // Hide other panels (blocks, styles, layers, traits)
      hideOtherPanels();
      sender?.set?.('active', true);
    },
    stop(editor: Editor, sender: any) {
      const pagesPanel = document.getElementById('gjs-pages-panel');
      if (pagesPanel) {
        pagesPanel.style.display = 'none';
      }
      // Restore other panels visibility
      restoreOtherPanels();
      sender?.set?.('active', false);
    }
  });
}

/**
 * Setup listeners for other panel buttons to properly restore panels
 */
function setupPanelSwitchListeners(editor: Editor) {
  const panelManager = editor.Panels;
  
  // Get the views panel buttons (Blocks, Styles, Layers, etc.)
  const viewsPanel = panelManager.getPanel('views');
  if (!viewsPanel) return;
  
  const buttons = viewsPanel.get('buttons');
  if (!buttons) return;
  
  // Listen to each button's active state change
  buttons.forEach((btn: any) => {
    const btnId = btn.get('id');
    // Skip our pages tab button
    if (btnId === 'open-pages-tab') return;
    
    // When another button becomes active, hide pages panel and restore other panels
    btn.on('change:active', (model: any, active: boolean) => {
      if (active) {
        const pagesPanel = document.getElementById('gjs-pages-panel');
        if (pagesPanel) {
          pagesPanel.style.display = 'none';
        }
        restoreOtherPanels();
        
        // Deactivate pages button
        const pagesBtn = panelManager.getButton('views', 'open-pages-tab');
        if (pagesBtn) {
          pagesBtn.set('active', false);
        }
      }
    });
  });
}

/**
 * Create and append the Pages panel to views-container
 */
function createAndAppendPagesPanel(editor: Editor) {
  // Check if panel already exists
  if (document.getElementById('gjs-pages-panel')) return;
  
  const viewsContainer = document.querySelector('.gjs-pn-views-container');
  if (!viewsContainer) {
    console.warn('[Pages] views-container not found');
    return;
  }
  
  const container = document.createElement('div');
  container.id = 'gjs-pages-panel';
  container.className = 'gjs-pages-panel';
  container.style.display = 'none';
  
  container.innerHTML = `
    <div class="gjs-pages-header">
      <span class="gjs-pages-title">${i18n.t('editors.gui.pages.title')}</span>
    </div>
    <div class="gjs-pages-search-container">
      <input type="text" id="gjs-page-search" class="gjs-pages-search" placeholder="${i18n.t('editors.gui.pages.searchPlaceholder')}" />
    </div>
    <div class="gjs-pages-actions">
      <button id="gjs-add-page-btn" class="gjs-pages-add-btn" title="${i18n.t('editors.gui.pages.addNewPage')}" aria-label="${i18n.t('editors.gui.pages.addNewPage')}">
        <svg viewBox="0 0 24 24" style="width: 16px; height: 16px; fill: currentColor;">
          <path d="M19,13H13V19H11V13H5V11H11V5H13V11H19V13Z" />
        </svg>
        <span>${i18n.t('editors.gui.pages.addPage')}</span>
      </button>
      <button id="gjs-pages-map-btn" class="gjs-pages-map-btn" title="${i18n.t('editors.gui.navigationMap.open')}" aria-label="${i18n.t('editors.gui.navigationMap.open')}">
        <svg viewBox="0 0 24 24" style="width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round;">
          <rect x="3" y="3" width="6" height="6" rx="1" /><rect x="15" y="3" width="6" height="6" rx="1" /><rect x="9" y="15" width="6" height="6" rx="1" /><path d="M9 6h6M6 9v3a3 3 0 0 0 3 3M18 9v3a3 3 0 0 1-3 3" />
        </svg>
        <span>${i18n.t('editors.gui.navigationMap.button')}</span>
      </button>
    </div>
    <div id="gjs-pages-list" class="gjs-pages-list"></div>
  `;
  
  viewsContainer.appendChild(container);
  
  // Setup event listeners
  document.getElementById('gjs-add-page-btn')?.addEventListener('click', () => {
    editor.runCommand('add-page');
  });

  document.getElementById('gjs-pages-map-btn')?.addEventListener('click', () => {
    editor.runCommand('open-navigation-map');
  });
  
  document.getElementById('gjs-page-search')?.addEventListener('input', (e) => {
    const term = (e.target as HTMLInputElement).value.toLowerCase();
    document.querySelectorAll('.gjs-page-item').forEach((item: any) => {
      const nameEl = item.querySelector('.gjs-page-name');
      const name = nameEl?.textContent?.toLowerCase() || '';
      item.style.display = name.includes(term) ? 'flex' : 'none';
    });
  });
}

/**
 * Hide other GrapesJS panels when Pages tab is active
 */
function hideOtherPanels() {
  // GrapesJS default panels
  const panelSelectors = [
    '.gjs-block-categories',
    '.gjs-blocks-c', 
    '.gjs-sm-sectors',
    '.gjs-layer-items',
    '.gjs-clm-tags',
    '.gjs-trt-traits',
  ];
  
  panelSelectors.forEach(selector => {
    const panel = document.querySelector(selector) as HTMLElement;
    if (panel) {
      panel.style.display = 'none';
    }
  });
}

/**
 * Restore other GrapesJS panels when switching away from Pages tab
 */
function restoreOtherPanels() {
  // Restore GrapesJS default panels
  const panelSelectors = [
    '.gjs-block-categories',
    '.gjs-blocks-c', 
    '.gjs-sm-sectors',
    '.gjs-layer-items',
    '.gjs-clm-tags',
    '.gjs-trt-traits',
  ];
  
  panelSelectors.forEach(selector => {
    const panel = document.querySelector(selector) as HTMLElement;
    if (panel) {
      panel.style.display = '';
    }
  });
}

// Tell the top bar which variants the selected page has (Base + one per profile).
function publishVariantState(editor: Editor) {
  try {
    const page = editor.Pages?.getSelected();
    const variants = page ? getPageVariants(page) : [];
    window.dispatchEvent(new CustomEvent(GUI_VARIANTS_STATE_EVENT, {
      detail: {
        options: variants.map((v) => ({ id: v.id, label: v.profileName })),
        activeId: page ? getActiveVariantId(page) : null,
      },
    }));
  } catch (err) {
    console.warn('[Personalization] could not publish variant state:', err);
  }
}

/** Ask for a name or an address; undefined when nothing was typed. `title` and `question` are keys of `editors.gui.pages`. */
const askText = async (title: string, question: string, value?: string): Promise<string | undefined> => {
  const text = await globalPrompt({ title: i18n.t(`editors.gui.pages.${title}`), description: i18n.t(`editors.gui.pages.${question}`), value });
  return text?.trim() || undefined;
};

function updatePagesList(editor: Editor) {
  publishVariantState(editor);
  const list = document.getElementById('gjs-pages-list');
  if (!list || !editor.Pages) return;
  
  // Cancel any pending animation frame to prevent multiple updates
  if (pagesListRaf !== null) {
    cancelAnimationFrame(pagesListRaf);
  }
  
  // Defer DOM-heavy operations using requestAnimationFrame
  pagesListRaf = requestAnimationFrame(() => {
    pagesListRaf = null;
    // The editor may have been closed since
    if (!editor.Pages) return;

    const selected = editor.Pages.getSelected();
    list.innerHTML = '';
    
    const all = editor.Pages.getAll();
    const start = startPage(all);
    all.forEach((page: any, index: number) => {
     try {
      const readAloud = isReadAloudVariant(page);
      const isStart = page === start;
      const item = document.createElement('div');
      item.className = 'gjs-page-item' + (selected?.getId() === page.getId() ? ' selected' : '');
      const action = (name: string, label: string, attributes = '') =>
        `<button type="button" class="gjs-page-btn ${name}-btn" ${attributes}>${i18n.t(`editors.gui.pages.${label}`)}</button>`;

      // Personalized variants are created with the Personalize button and switched with the dropdown of the top bar.
      item.innerHTML = `
        <div class="gjs-page-row">
          <div class="gjs-page-info">
            <span class="gjs-page-name">${escapeHtml(page.getName())}</span>
            <span class="gjs-page-route">${escapeHtml(pageRoute(page))}</span>
            ${isStart ? `<span class="gjs-page-start">${i18n.t('editors.gui.pages.startPage')}</span>` : ''}
          </div>
          <button type="button" class="gjs-page-menu-btn" aria-expanded="false" title="${i18n.t('editors.gui.pages.pageActions')}" aria-label="${escapeHtml(`${i18n.t('editors.gui.pages.pageActions')}: ${page.getName()}`)}">⋯</button>
        </div>
        <div class="gjs-page-actions">
          ${isStart || isRecordPage(page) ? '' : action('start-page', 'setStartPage')}
          ${index > 0 ? action('move-page-up', 'movePageUp') : ''}
          ${index < all.length - 1 ? action('move-page-down', 'movePageDown') : ''}
          ${action('rename-page', 'renamePage')}
          ${action('route-page', 'editRoute')}
          ${action('duplicate-page', 'duplicatePage')}
          ${action('read-aloud', readAloud ? 'disableReadAloud' : 'enableReadAloud', `aria-pressed="${readAloud}"`)}
          ${action('delete-page', 'deletePage')}
        </div>
        ${readAloud ? `<div class="gjs-page-audio-hint">${i18n.t('editors.gui.pages.readAloudEnabledHint')}</div>` : ''}
      `;
      
      item.addEventListener('click', (e) => {
        const target = e.target as HTMLElement;
        if (target.tagName !== 'BUTTON' && !target.closest('button') && target.tagName !== 'SELECT' && target.tagName.toLowerCase() !== 'option') {
          editor.Pages.select(page);
        }
      });
      
      item.querySelector('.gjs-page-menu-btn')?.addEventListener('click', (e) => {
        const isOpen = item.classList.toggle('open');
        (e.currentTarget as HTMLElement).setAttribute('aria-expanded', String(isOpen));
      });

      const onAction = (name: string, run: () => void | Promise<void>) =>
        item.querySelector(`.${name}-btn`)?.addEventListener('click', async () => {
          await run();
          updatePagesList(editor);
        });

      onAction('start-page', () => setStartPage(editor, page));
      onAction('move-page-up', () => movePage(editor, page, -1));
      onAction('move-page-down', () => movePage(editor, page, 1));

      onAction('route-page', async () => {
        const wanted = await askText('editRoute', 'promptRoute', pageRoute(page));
        if (!wanted) return;
        changeRoute(editor, page, wanted);
        const route = pageRoute(page);
        if (route !== `/${wanted.replace(/^\/+/, '')}`) toast.info(i18n.t('editors.gui.pages.addressChanged', { address: route }));
      });

      onAction('rename-page', async () => {
        const newName = await askText('renamePage', 'promptRename', page.getName());
        if (newName) renamePage(editor, page, newName);
      });

      onAction('duplicate-page', async () => {
        const suggested = `${page.getName()} ${i18n.t('editors.gui.pages.copySuffix')}`;
        const newName = await askText('duplicatePage', 'promptDuplicate', suggested);
        if (newName) editor.Pages.select(duplicatePage(editor, page, newName));
      });

      // Read aloud toggle: works on the live canvas of Base or the active variant,
      // regardless of any user model. Only the selected page has a mounted canvas.
      item.querySelector('.read-aloud-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (editor.Pages.getSelected()?.getId() !== page.getId()) editor.Pages.select(page);
        const enable = !isReadAloudVariant(page);
        setPageReadAloud(page, enable);
        const activeId = getActiveVariantId(page);
        if (activeId) {
          const all = getPageVariants(page);
          const idx = all.findIndex((v) => v.id === activeId);
          if (idx >= 0) {
            all[idx] = { ...all[idx], readAloudEnabled: enable };
            setPageVariants(page, all);
          }
        }
        updatePagesList(editor);
      });

      item.querySelector('.delete-page-btn')?.addEventListener('click', async (e) => {
        e.stopPropagation();

        // Removes the whole page (and therefore every variant on it).
        const removePageEntirely = async () => {
          // Prevent deleting the last page
          if (editor.Pages.getAll().length <= 1) {
            await globalAlert({
              title: i18n.t('editors.gui.pages.cannotDeleteTitle'),
              description: i18n.t('editors.gui.pages.cannotDeleteDescription'),
              confirmLabel: i18n.t('editors.gui.pages.ok'),
            });
            return;
          }

          deletePage(editor, page);
          updatePagesList(editor);
          track('editor_action', { editor: 'gui', action: 'page_deleted', pages_count: editor.Pages.getAll().length });
        };

        const variants = getPageVariants(page);
        const linksLeft = describeLinksLeft(editor, page);

        // No variants — keep the simple confirm.
        if (variants.length === 0) {
          const confirmed = await globalConfirm({
            title: i18n.t('editors.gui.pages.deletePageTitle'),
            description: [i18n.t('editors.gui.pages.deleteConfirm', { name: page.getName() }), linksLeft].filter(Boolean).join(' '),
            confirmLabel: i18n.t('editors.gui.pages.delete'),
            variant: 'danger',
          });
          if (confirmed) await removePageEntirely();
          return;
        }

        // Has variants — let the user delete a single variant or the whole page.
        openPageDeleteModal(editor, page, {
          deleteEntirePage: () => {
            void removePageEntirely();
          },
          deleteVariant: (variantId) => {
            setPageVariants(
              page,
              getPageVariants(page).filter((v) => v.id !== variantId),
            );
            // If the deleted variant was active, fall back to Base content.
            if (getActiveVariantId(page) === variantId) {
              const base = getBaseSnapshot(page);
              if (base) applySnapshot(editor, page, base);
              setActiveVariantId(editor, page, null);
            }
            updatePagesList(editor);

          },
        }, linksLeft);
      });
      
      list.appendChild(item);
     } catch (err) {
       // A single broken page must not blank the entire panel — render a
       // minimal, still-selectable fallback row and keep going.
       console.error('[Pages] Failed to render a page item; using fallback:', err);
       try {
         const fallback = document.createElement('div');
         fallback.className = 'gjs-page-item';
         const label = (() => {
           try {
             return page?.getName?.() || i18n.t('editors.gui.pages.untitledPage');
           } catch {
             return i18n.t('editors.gui.pages.untitledPage');
           }
         })();
         fallback.innerHTML = `<div class="gjs-page-info"><span class="gjs-page-name">${escapeHtml(label)}</span></div>`;
         fallback.addEventListener('click', () => {
           try {
             editor.Pages.select(page);
           } catch {
             /* ignore */
           }
         });
         list.appendChild(fallback);
       } catch {
         /* give up on this row */
       }
     }
    });
  });
}

function setupPageCommands(editor: Editor) {
  // Legacy command for backwards compatibility - now redirects to the new tab command
  editor.Commands.add('show-pages', {
    run() {
      editor.runCommand('open-pages-tab');
    },
    stop() {
      editor.stopCommand('open-pages-tab');
    }
  });
  
  editor.Commands.add('add-page', {
    async run() {
      const name = await askText('addPage', 'promptNewPage');
      if (!name || !editor.Pages) return;
      editor.Pages.select(addPage(editor, name));
      updatePagesList(editor);
      track('editor_action', { editor: 'gui', action: 'page_added', pages_count: editor.Pages.getAll().length });
    }
  });

  // Start the "create personalized variant" flow for the selected page. Used by
  // the Personalize button in the top bar, which lives outside the editor.
  editor.Commands.add('personalization:add-variant', {
    run() {
      const pages = editor.Pages?.getAll() ?? [];
      if (pages.length) void openAddVariantModal(editor, pages, { choosePages: true });
    },
  });
}

function setupPageListeners(editor: Editor) {
  // Ensure listeners aren't added multiple times
  if ((editor as any).__pagesListenersAttached) return;
  (editor as any).__pagesListenersAttached = true;
  
  const events = ['page:add', 'page:remove', 'page:select', 'page:update'];
  events.forEach(event => editor.on(event, () => updatePagesList(editor)));
  // A saved project can open on a variant that already uses a readability font.
  editor.on('canvas:frame:load', ({ window }: { window: Window }) =>
    loadReadabilityFontsIfUsed(editor, editor.getCss() ?? '', window.document));
  
  editor.on('load', () => {
    setTimeout(() => {
      loadDefaultPages(editor);
      separateSharedRoutes(editor);
      updatePagesList(editor);
    }, 500);
  });
}

function addPagesPanelCSS() {
  // Check if CSS is already added
  if (document.getElementById('gjs-pages-panel-css')) return;
  
  const style = document.createElement('style');
  style.id = 'gjs-pages-panel-css';
  style.textContent = `
    /* Pages Panel - Integrated into GrapesJS sidebar */
    .gjs-pages-panel {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background: hsl(var(--card));
      display: flex;
      flex-direction: column;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    }
    
    .gjs-pages-header {
      display: flex;
      justify-content: flex-start;
      align-items: center;
      padding: 10px 12px;
      background: hsl(var(--muted));
      border-bottom: 1px solid hsl(var(--border));
    }
    
    .gjs-pages-title {
      font-size: 12px;
      font-weight: 600;
      color: hsl(var(--foreground));
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    
    .gjs-pages-actions {
      display: flex;
      gap: 6px;
      padding: 8px 12px;
      border-bottom: 1px solid hsl(var(--border));
    }

    .gjs-pages-map-btn {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 34px;
      padding: 0 10px;
      background: transparent;
      border: 1px solid hsl(var(--border));
      border-radius: 4px;
      color: hsl(var(--foreground));
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: border-color 150ms ease-out, color 150ms ease-out;
    }

    .gjs-pages-map-btn:hover {
      border-color: hsl(var(--brand));
      color: hsl(var(--brand));
    }
    
    .gjs-pages-add-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      width: 100%;
      height: 34px;
      background: hsl(var(--brand));
      border: none;
      border-radius: 4px;
      color: hsl(var(--brand-foreground));
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 150ms ease-out;
    }
    
    .gjs-pages-add-btn:hover {
      background: hsl(var(--brand-dark));
    }
    
    .gjs-pages-add-btn svg {
      flex-shrink: 0;
    }
    
    .gjs-pages-search-container {
      padding: 8px 12px;
    }
    
    .gjs-pages-search {
      width: 100%;
      padding: 8px 12px;
      border: 1px solid hsl(var(--input));
      border-radius: 4px;
      font-size: 13px;
      background: hsl(var(--background));
      color: hsl(var(--foreground));
      box-sizing: border-box;
    }
    
    .gjs-pages-search:focus {
      outline: none;
      border-color: hsl(var(--ring));
      box-shadow: 0 0 0 2px hsl(var(--ring) / 0.15);
    }
    
    .gjs-pages-search::placeholder {
      color: hsl(var(--muted-foreground));
    }
    
    .gjs-pages-list {
      flex: 1;
      overflow-y: auto;
      padding: 8px;
    }
    
    .gjs-page-item {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: 8px;
      padding: 10px 12px;
      margin-bottom: 4px;
      background: hsl(var(--background));
      border: 1px solid hsl(var(--border));
      border-radius: 6px;
      cursor: pointer;
      transition: background-color 150ms ease-out, border-color 150ms ease-out;
    }
    
    .gjs-page-item:hover {
      background: hsl(var(--muted));
      border-color: hsl(var(--brand));
    }
    
    .gjs-page-item.selected {
      background: hsl(var(--brand));
      border-color: hsl(var(--brand));
    }
    
    .gjs-page-info {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      gap: 2px;
      text-align: left;
    }

    .gjs-page-profile {
      display: inline-flex;
      align-self: flex-start;
      padding: 1px 6px;
      border-radius: 999px;
      background: hsl(var(--brand) / 0.12);
      color: hsl(var(--brand));
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.02em;
      text-transform: uppercase;
    }
    
    .gjs-page-name {
      font-size: 13px;
      font-weight: 500;
      color: hsl(var(--foreground));
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    
    .gjs-page-route {
      font-size: 11px;
      color: hsl(var(--muted-foreground));
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-family: monospace;
    }
    
    .gjs-page-item.selected .gjs-page-name {
      color: hsl(var(--brand-foreground));
    }
    
    .gjs-page-item.selected .gjs-page-route {
      color: hsl(var(--brand-foreground) / 0.75);
    }
    
    .gjs-page-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .gjs-page-start {
      align-self: flex-start;
      margin-top: 2px;
      padding: 1px 8px;
      border: 1px solid currentColor;
      border-radius: 999px;
      font-size: 11px;
      color: hsl(var(--muted-foreground));
    }

    .gjs-page-menu-btn {
      flex-shrink: 0;
      width: 28px;
      height: 28px;
      background: transparent;
      border: none;
      border-radius: 4px;
      cursor: pointer;
      font-size: 18px;
      line-height: 1;
      color: hsl(var(--foreground));
    }

    .gjs-page-menu-btn:hover {
      background: hsl(var(--foreground) / 0.08);
    }

    .gjs-page-item.selected .gjs-page-start,
    .gjs-page-item.selected .gjs-page-menu-btn {
      color: hsl(var(--brand-foreground));
    }

    .gjs-page-actions {
      display: none;
      flex-direction: column;
    }
    .gjs-page-audio-hint { font-size:12px; color:#174ea6; }
    .gjs-page-item.selected .gjs-page-audio-hint { color:#fff; }

    .gjs-page-item.open .gjs-page-actions {
      display: flex;
    }
    
    .gjs-page-btn {
      padding: 6px 8px;
      background: transparent;
      border: none;
      border-radius: 4px;
      cursor: pointer;
      font-size: 13px;
      text-align: left;
      color: hsl(var(--foreground));
      transition: background-color 150ms ease-out, color 150ms ease-out;
    }
    
    .gjs-page-btn:hover {
      background: hsl(var(--foreground) / 0.08);
      color: hsl(var(--foreground));
    }
    
    .gjs-page-item.selected .gjs-page-btn {
      color: hsl(var(--brand-foreground));
    }
    
    .gjs-page-item.selected .gjs-page-btn:hover {
      background: hsl(var(--brand-foreground) / 0.2);
      color: hsl(var(--brand-foreground));
    }
    
    .gjs-page-btn.delete-page-btn:hover {
      background: hsl(var(--destructive));
      color: hsl(var(--destructive-foreground));
    }
    
    .gjs-page-item.selected .gjs-page-btn.delete-page-btn:hover {
      background: hsl(var(--destructive));
    }
    
    /* Scrollbar styling */
    .gjs-pages-list::-webkit-scrollbar {
      width: 6px;
    }
    
    .gjs-pages-list::-webkit-scrollbar-track {
      background: transparent;
    }
    
    .gjs-pages-list::-webkit-scrollbar-thumb {
      background: hsl(var(--muted-foreground) / 0.25);
      border-radius: 3px;
    }
    
    .gjs-pages-list::-webkit-scrollbar-thumb:hover {
      background: hsl(var(--muted-foreground) / 0.4);
    }
    
    /* "Use on all pages" in the settings of a menu: a button, not a line of text */
    .gjs-trt-trait .gjs-btn--full {
      padding: 7px 10px;
      border: 1px solid hsl(var(--border));
      border-radius: 4px;
      background: hsl(var(--background));
    }

    .gjs-trt-trait .gjs-btn--full:hover {
      border-color: hsl(var(--brand));
      color: hsl(var(--brand));
    }

    /* Hide the old floating panel if it exists */
    .pages-panel-container {
      display: none !important;
    }
  `;
  document.head.appendChild(style);
}

