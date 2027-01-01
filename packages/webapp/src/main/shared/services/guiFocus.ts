/** Where the user is in the GUI editor, for a request that says "this" or "here". */
export interface GuiFocus {
  pageName: string;
  /** The place of the selected element in the `components` tree of the page; empty without a selection. */
  path: number[];
}

let reader: (() => GuiFocus | null) | null = null;

/** The open GUI editor offers its focus; it takes the offer back when it closes. */
export function setGuiFocusReader(read: (() => GuiFocus | null) | null): void {
  reader = read;
}

export function readGuiFocus(): GuiFocus | null {
  return reader?.() ?? null;
}
