/**
 * buildWebAppVersions
 *
 * Pure helpers that turn a stored GrapesJS GUI model (with per-page
 * personalization variants) into one or more **complete** GUI models — one per
 * "version" to generate.
 *
 * A *version* is a full web app in which every page uses that profile's variant
 * if it has one, and the Base page otherwise. These helpers are intentionally
 * free of any GrapesJS / editor dependency: they operate purely on the
 * serialized `GrapesJSProjectData` JSON that lives in project storage, so they
 * can run at generation time without the live editor being mounted.
 *
 * The variant data is persisted on each serialized page by the GUI editor
 * (see features/editors/gui/setup/setupPageSystem.ts): `besserPageVariants`
 * (JSON string of PageVariant[]) and `besserBaseSnapshot` (JSON string of a
 * PageSnapshot). The version open in the editor (`besserActiveVariantId`, else
 * Base) is the page's own content; its snapshot is only as new as the last
 * switch to another version. The shapes below are the shared source of truth (setupPageSystem imports them).
 */

import type { GrapesJSProjectData } from '../types/project';

/** Serialized page content: the wrapper's child components + its scoped CSS. */
export type PageSnapshot = {
  // Children of the page's main (wrapper) component — i.e. main.components().toJSON().
  components: any[];
  // CSS rule JSONs styling this page's content (each rule carries a pageId).
  css: any[];
  /** Resolved baseline font sizes in pixels, including React-widget text. */
  fontSizes?: Record<string, number>;
};

/** One personalized variant of a page, keyed to a user profile (UserDiagram). */
export type PageVariant = {
  id: string;
  profileId: string;
  profileName: string;
  /** Whether Read aloud was explicitly applied when this variant was created. */
  readAloudEnabled?: boolean;
  snapshot: PageSnapshot;
};

export const VARIANT_FIELD = 'besserPageVariants';
export const BASE_SNAPSHOT_FIELD = 'besserBaseSnapshot';
export const ACTIVE_VARIANT_FIELD = 'besserActiveVariantId';
export const VERSION_FIELDS = [VARIANT_FIELD, BASE_SNAPSHOT_FIELD, ACTIVE_VARIANT_FIELD] as const;

/** Selection mode chosen in the Web App generation dialog. */
export type WebAppVersionMode = 'base' | 'profile' | 'all';

/** A user profile that has at least one page variant somewhere in the model. */
export interface VersionProfile {
  profileId: string;
  profileName: string;
}

/** A concrete version to hand to the backend (folder slug + full GUI model). */
export interface WebAppVersion {
  /** Sanitized, unique folder name (e.g. "base", "clinician"). */
  slug: string;
  /** Human-readable name (e.g. "Base", "Clinician"). */
  name: string;
  /** Complete GrapesJS-format GUI model for this version. */
  guiModel: GrapesJSProjectData;
}

// The variant fields are persisted as JSON strings, but tolerate already-parsed
// objects (defensive against future storage/serialization changes).
function parseJsonField<T>(raw: unknown): T | null {
  if (raw == null) return null;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  if (typeof raw === 'object') return raw as T;
  return null;
}

// Custom attrs may live top-level on the serialized page or under `attributes`
// depending on the GrapesJS serializer; read both.
function readPageField(page: any, field: string): unknown {
  return page?.[field] ?? page?.attributes?.[field];
}

export function getPageVariants(page: any): PageVariant[] {
  const parsed = parseJsonField<PageVariant[]>(readPageField(page, VARIANT_FIELD));
  return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
}

export function getBaseSnapshot(page: any): PageSnapshot | null {
  return parseJsonField<PageSnapshot>(readPageField(page, BASE_SNAPSHOT_FIELD));
}

/** The id of the variant a page shows, or null for Base. */
export function openVariantId(page: any): string | null {
  const id = readPageField(page, ACTIVE_VARIANT_FIELD);
  return getPageVariants(page).find((variant) => variant.id === id)?.id ?? null;
}

/** The ids of a component and everything in it. */
const idsIn = (node: any): string[] =>
  [node?.attributes?.id, ...(Array.isArray(node?.components) ? node.components : []).flatMap(idsIn)].filter(Boolean);

/** Slugify a display name into a safe folder segment. Never returns empty. */
export const slugify = (value: string): string =>
  (value || 'version')
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'version';

/**
 * Collect the distinct user profiles that have at least one page variant across
 * the whole model. Returns [] when NO page has any variant (⇒ unchanged,
 * single-app generation).
 */
export const collectVariantProfiles = (
  model: GrapesJSProjectData | undefined | null,
): VersionProfile[] => {
  const pages = Array.isArray((model as any)?.pages) ? (model as any).pages : [];
  const seen = new Map<string, string>(); // profileId -> profileName
  for (const page of pages) {
    for (const v of getPageVariants(page)) {
      if (v?.profileId && !seen.has(v.profileId)) {
        seen.set(v.profileId, v.profileName || v.profileId);
      }
    }
  }
  return Array.from(seen, ([profileId, profileName]) => ({ profileId, profileName }));
};

/**
 * Build a complete GUI model for a single version.
 *
 * @param model      the stored base GUI model
 * @param profileId  null ⇒ Base version; otherwise the target profile's id
 *
 * Per page:
 *  - No variants at all, or the version is the one open in the editor ⇒ leave
 *    the page's existing content + styles untouched.
 *  - Base version ⇒ use the page's besserBaseSnapshot.
 *  - Profile version ⇒ use the matching variant snapshot, else the base snapshot.
 *
 * The page's wrapper children are replaced with the chosen snapshot's
 * components, and the flat top-level `styles` array is rebuilt so each resolved
 * page contributes exactly its snapshot's CSS (globals and untouched pages'
 * rules are preserved).
 */
export const buildVersionGuiModel = (
  model: GrapesJSProjectData,
  profileId: string | null,
): GrapesJSProjectData => {
  const clone: GrapesJSProjectData = structuredClone(model);
  const pages = Array.isArray(clone.pages) ? clone.pages : [];
  const resolvedPageIds = new Set<string>();
  /** The elements of the versions that were open: the snapshots have rules of their own for the same ids. */
  const replacedIds = new Set<string>();
  const appendedCss: any[] = [];

  for (const page of pages) {
    const variants = getPageVariants(page);
    if (variants.length === 0) {
      // Page never entered the personalization system — keep it as-is.
      continue;
    }

    const variant = profileId === null ? undefined : variants.find((v) => v.profileId === profileId);
    if ((variant?.id ?? null) === openVariantId(page)) continue;
    const snapshot = variant?.snapshot ?? getBaseSnapshot(page);

    if (!snapshot) {
      // Variants exist but no base snapshot recorded — safest is to leave the
      // current frame content and its styles untouched.
      continue;
    }

    const pageId: string | undefined = page?.id;

    // (b) Swap the wrapper's children for the chosen snapshot's components.
    const wrapper = page?.frames?.[0]?.component;
    if (wrapper) {
      idsIn(wrapper).forEach((id) => replacedIds.add(`#${id}`));
      wrapper.components = structuredClone(snapshot.components ?? []);
    }

    // (c) Collect this page's CSS; stamp pageId on any rule missing it so the
    //     styles-array rebuild below can group/keep rules consistently.
    if (pageId) resolvedPageIds.add(pageId);
    for (const rule of snapshot.css ?? []) {
      const cloned = structuredClone(rule);
      if (pageId && cloned && cloned.pageId == null) cloned.pageId = pageId;
      appendedCss.push(cloned);
    }
  }

  // Rebuild the flat styles array: keep globals (no pageId) and rules for pages
  // we did NOT resolve; drop the resolved pages' old rules and those of their
  // elements; append the chosen snapshots' CSS.
  const baseStyles = Array.isArray(clone.styles) ? clone.styles : [];
  const keptStyles = baseStyles.filter(
    (rule: any) => !resolvedPageIds.has(rule?.pageId) && !(rule?.selectors?.length === 1 && replacedIds.has(rule.selectors[0])),
  );
  clone.styles = [...keptStyles, ...appendedCss];

  // The variant blobs are only needed to *build* versions; the backend ignores
  // them. Strip them so each version payload doesn't carry every profile's
  // snapshots (which would bloat the "All versions" request N-fold).
  for (const page of pages) {
    delete page[VARIANT_FIELD];
    delete page[BASE_SNAPSHOT_FIELD];
    delete page[ACTIVE_VARIANT_FIELD];
    if (page.attributes) {
      delete page.attributes[VARIANT_FIELD];
      delete page.attributes[BASE_SNAPSHOT_FIELD];
      delete page.attributes[ACTIVE_VARIANT_FIELD];
    }
  }

  return clone;
};

/**
 * Build the ordered list of versions to generate for the chosen mode.
 * Returns [] when the model has no variants at all (caller then generates a
 * single, unchanged app).
 *
 * Slugs are unique; "base" is reserved for the Base version (a profile literally
 * named "Base" is disambiguated to "base-2", etc.).
 */
export const buildAllWebAppVersions = (
  model: GrapesJSProjectData,
  mode: WebAppVersionMode,
  selectedProfileId: string | null,
): WebAppVersion[] => {
  const profiles = collectVariantProfiles(model);
  if (profiles.length === 0) return [];

  const usedSlugs = new Set<string>();
  const uniqueSlug = (base: string): string => {
    const root = base || 'version';
    let candidate = root;
    let i = 2;
    while (usedSlugs.has(candidate)) candidate = `${root}-${i++}`;
    usedSlugs.add(candidate);
    return candidate;
  };

  const baseVersion = (): WebAppVersion => ({
    slug: uniqueSlug('base'),
    name: 'Base',
    guiModel: buildVersionGuiModel(model, null),
  });
  const profileVersion = (p: VersionProfile): WebAppVersion => ({
    slug: uniqueSlug(slugify(p.profileName)),
    name: p.profileName,
    guiModel: buildVersionGuiModel(model, p.profileId),
  });

  if (mode === 'base') return [baseVersion()];

  if (mode === 'profile') {
    const p = profiles.find((x) => x.profileId === selectedProfileId);
    // Fall back to Base if the selected profile vanished.
    return p ? [profileVersion(p)] : [baseVersion()];
  }

  // 'all' → Base first (reserves the "base" slug), then every profile.
  return [baseVersion(), ...profiles.map(profileVersion)];
};
