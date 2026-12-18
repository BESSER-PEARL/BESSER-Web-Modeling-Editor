import type { DraftFieldsProps, EntrySection, GovernanceDraft } from './model';

export function entryEditing<T>(
  { draft, updateDraft, allowEntryEdits }: DraftFieldsProps,
  section: EntrySection,
  entries: readonly T[],
  fill: (entry: T) => Partial<GovernanceDraft>,
  reset: Partial<GovernanceDraft>,
) {
  const index = draft.edits[section];
  function stop() {
    const edits = { ...draft.edits };
    delete edits[section];
    if (section === 'composedPolicies') delete edits.phases;
    return { ...reset, edits };
  }
  return {
    index,
    others: entries.filter((_, i) => i !== index),
    replace: (entry: T) =>
      index === undefined ? [...entries, entry] : entries.map((current, i) => (i === index ? entry : current)),
    stop,
    clear: () => (index === undefined ? {} : stop()),
    controls: allowEntryEdits ? {
      index,
      onEdit: (i: number) => {
        const edits = { ...draft.edits, [section]: i };
        if (section === 'composedPolicies') delete edits.phases;
        updateDraft({ ...fill(entries[i]), edits });
      },
      onCancel: () => updateDraft(stop()),
    } : undefined,
  };
}
