/**
 * The findings of the last quality check (BESSER `ValidationFinding`), shown in the findings panel.
 *
 * `validateDiagram` stores them; the summary toast or a refused generation opens the panel; a new check or a
 * switch to another diagram than theirs clears them, so the panel never lists the findings of another diagram.
 */
import { useSyncExternalStore } from 'react';
import type { components } from '../../api/generated/besser-openapi';

export type ValidationFinding = components['schemas']['ValidationFinding'];

export interface ValidationFindingsState {
  findings: ValidationFinding[];
  open: boolean;
  /** The diagram the findings are about, when it is not the open one: they stay when it opens. */
  diagramId?: string;
}

const EMPTY: ValidationFindingsState = { findings: [], open: false };
let state = EMPTY;
const listeners = new Set<() => void>();

const setState = (next: ValidationFindingsState) => {
  state = next;
  listeners.forEach((listener) => listener());
};

/** Keep the findings of a check that just finished (the panel stays as it is until opened). */
export function setValidationFindings(findings: ValidationFinding[]): void {
  setState({ findings, open: state.open && findings.length > 0 });
}

/** The findings are about this diagram, which opens next. */
export function keepValidationFindingsFor(diagramId: string): void {
  if (state.findings.length > 0) setState({ ...state, diagramId });
}

export function openValidationFindings(): void {
  if (state.findings.length > 0 && !state.open) setState({ ...state, open: true });
}

export function closeValidationFindings(): void {
  if (state.open) setState({ ...state, open: false });
}

export function clearValidationFindings(): void {
  if (state !== EMPTY) setState(EMPTY);
}

export function getValidationFindings(): ValidationFindingsState {
  return state;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useValidationFindings(): ValidationFindingsState {
  return useSyncExternalStore(subscribe, getValidationFindings);
}
