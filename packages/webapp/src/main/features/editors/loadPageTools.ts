export type PageTools = typeof import('./gui/pageTools');

let loaded: PageTools | undefined;
let loading: Promise<PageTools> | undefined;

/** The page tools when they are there already. */
export const loadedPageTools = (): PageTools | undefined => loaded;

/** Loads the code that reads and changes pages, which the start page does without. After a failure it can be tried again. */
export const loadPageTools = (): Promise<PageTools> => (loading ??= import('./gui/pageTools').then(
  (tools) => (loaded = tools),
  (error) => {
    loading = undefined;
    throw error;
  },
));
