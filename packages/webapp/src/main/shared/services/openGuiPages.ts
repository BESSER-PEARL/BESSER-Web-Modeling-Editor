import type { ModelNames } from '../types/project';

/** The pages of a GUI diagram as its open editor holds them now: it stores them only two seconds after an edit. */
export interface OpenGuiPages {
  diagramId: string;
  pages: unknown[];
  modelNames?: ModelNames;
}

let reader: (() => OpenGuiPages | null) | null = null;

/** The open GUI editor offers its pages; it takes the offer back when it closes. */
export function setOpenGuiPagesReader(read: (() => OpenGuiPages | null) | null): void {
  reader = read;
}

/** The pages of this diagram in the open editor; nothing when it shows another one or does not hold the stored pages. */
export function readOpenGuiPages(diagramId: string | undefined): OpenGuiPages | undefined {
  try {
    const open = reader?.();
    return open && open.diagramId === diagramId ? open : undefined;
  } catch (error) {
    console.warn('[GUI] The pages of the open editor could not be read:', error);
    return undefined;
  }
}
