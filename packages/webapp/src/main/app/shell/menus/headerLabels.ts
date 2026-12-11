/**
 * Which top-bar text labels show. WorkspaceTopBar measures its own row and sets `data-labels` on the
 * header to the fullest level that fits, so labels give way to icons before the logo or the project
 * name is squeezed, whatever the language, diagram or GitHub state:
 *   all   - every label
 *   core  - drops the extras (Star, the "Variant" kickers, the quality state chip)
 *   menus - also drops the secondary labels (Quality check, Personalize, overview, GitHub)
 *   icons - icons only
 *   tight - icons only, with narrower buttons and variant choice (a phone, or a tablet with that choice)
 * Each control keeps its accessible name and tooltip at every level.
 */
export const HEADER_LABEL_LEVELS = ['all', 'core', 'menus', 'icons', 'tight'] as const;
type HeaderLabelLevel = (typeof HEADER_LABEL_LEVELS)[number];

/** Header class that names the group the classes below read. */
export const HEADER_GROUP = 'group/topbar';

// Spelled out, not built from the list: Tailwind only generates classes it finds written in full.
const HIDDEN_AT: Record<Exclude<HeaderLabelLevel, 'all'>, string> = {
  core: 'group-data-[labels=core]/topbar:hidden',
  menus: 'group-data-[labels=menus]/topbar:hidden',
  icons: 'group-data-[labels=icons]/topbar:hidden',
  tight: 'group-data-[labels=tight]/topbar:hidden',
};

/** File, Generate, Deploy, Help: the last labels to go. */
export const MENU_LABEL = [HIDDEN_AT.icons, HIDDEN_AT.tight].join(' ');

/** Quality check, Personalize, the personalization overview and the GitHub control. */
export const SECONDARY_LABEL = [HIDDEN_AT.menus, HIDDEN_AT.icons, HIDDEN_AT.tight].join(' ');

/** Nice to have: the first to go. */
export const EXTRA_LABEL = [HIDDEN_AT.core, HIDDEN_AT.menus, HIDDEN_AT.icons, HIDDEN_AT.tight].join(' ');

/** On every top-bar button: the last resort narrows its padding. */
export const HEADER_BUTTON = 'group-data-[labels=tight]/topbar:px-1.5';

/** The agent's variant choice: narrower at the last resort, its full name stays in its title. */
export const HEADER_NARROW_SELECT = 'group-data-[labels=tight]/topbar:w-[128px]';
