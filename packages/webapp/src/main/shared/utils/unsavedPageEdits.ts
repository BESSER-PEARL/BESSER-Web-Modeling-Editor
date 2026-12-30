/**
 * The page editor saves two seconds after an edit, and a text only once its typing ends. Code that is about to put
 * another version in the place of the stored project asks it here for what the project does not hold yet.
 */
export const UNSAVED_PAGE_EDITS_EVENT = 'wme:unsaved-page-edits';

export interface UnsavedPageEditsRequest {
  /** Save the edits now; else the editor only says whether there are any. */
  save: boolean;
  /** Set by the open page editor. */
  found?: boolean;
  /** Ends once they are saved: the user may be asked first which version stays, this one or that of another browser tab. */
  waitFor?: Promise<void>;
}

const ask = (save: boolean): UnsavedPageEditsRequest => {
  const request: UnsavedPageEditsRequest = { save };
  window.dispatchEvent(new CustomEvent(UNSAVED_PAGE_EDITS_EVENT, { detail: request }));
  return request;
};

export const hasUnsavedPageEdits = (): boolean => !!ask(false).found;

export async function saveUnsavedPageEdits(): Promise<void> {
  await ask(true).waitFor;
}
