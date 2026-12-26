/**
 * What the browser remembers about a project's Spec-Driven Agent runs, read by
 * the spec-driven and GitHub features alike:
 *
 * - the project's last successful run, the base of the next modify run;
 * - the request the project's latest run was started with, in the user's words;
 * - the model each run started from (`runSeedModel`), so a later push can tell
 *   whether the canvas changed since and must not be replaced silently;
 * - what became of the model a run changed (taken, or its offer closed), kept
 *   apart from the capped seed list for as long as the server keeps the run.
 */
import {
  localStorageSpecDrivenActiveRunV2Prefix,
  localStorageSpecDrivenLastRunPrefix,
  localStorageSpecDrivenRunModelOutcomes,
  localStorageSpecDrivenRunRequestPrefix,
  localStorageSpecDrivenRunSeedModels,
} from '../../constants/constant';
import { diagramHasContent, type BesserProject } from '../../types/project';
import { openedLinks, type OpenedLink } from '../../utils/requiredLinks';
import { llmKeyRedactor } from '../llmKeyStorage';
import { archiveTtlSeconds, peekServerSpecDrivenConfig } from '../specDrivenConfig';
import { getProjectGitHubLink, modelContentFingerprint, modelFingerprint } from './projectGitHubLink';

/** Canonical backend run id: `uuid.uuid4().hex` → 32 lowercase hex chars. */
const RUN_ID_RE = /^[a-f0-9]{32}$/i;

/** Narrow an arbitrary value to a valid 32-hex run id. */
export function isValidRunId(value: unknown): value is string {
  return typeof value === 'string' && RUN_ID_RE.test(value);
}

/** A previously recorded successful run for a project. */
export interface LastRunRecord {
  runId: string;
  /** Epoch ms at which the run completed. */
  at: number;
  /** The run to start the next one from instead: it holds this one's code at the commit the linked branch is at. */
  continueFrom?: string;
}

/** Longest request text kept for a project. */
export const MAX_RUN_REQUEST_LENGTH = 4000;

const ORIGINAL_REQUEST_HEADING = "## The user's original request, verbatim";
const FOLLOW_UP_HEADING = '## Subsequent user request, verbatim';

/**
 * The user's own words in a run's instructions, or null when the assistant
 * framed none. It frames them as "## Assistant's notes ...", then the original
 * request after one framing sentence, then any "## Subsequent user request,
 * verbatim" sections. Kept are the original request and those sections; its
 * notes and any other section it adds are dropped. A retry or a fix is framed
 * as the last such section too: with `rememberNewest` false (the assistant's
 * `remember_newest`) that section is dropped, as the assistant does not
 * remember it either.
 */
export function runRequestFromInstructions(instructions: string, rememberNewest = true): string | null {
  const text = instructions.trim();
  const start = text.startsWith("## Assistant's notes") ? text.indexOf(ORIGINAL_REQUEST_HEADING) : -1;
  if (start < 0) return null;
  const [original, ...sections] = text
    .slice(start + ORIGINAL_REQUEST_HEADING.length)
    .split(/\n(?=## Subsequent user request\b)/);
  const paragraphs = original.trim().split(/\n\s*\n/);
  if (/^This is the authority\b/.test(paragraphs[0] ?? '')) paragraphs.shift();
  const followUps = sections.filter((section) => section.startsWith(FOLLOW_UP_HEADING)).map((section) => section.trim());
  if (!rememberNewest) followUps.pop();
  return [paragraphs.join('\n\n').trim(), ...followUps].filter(Boolean).join('\n\n') || null;
}

const runRequestKey = (projectId: string): string => `${localStorageSpecDrivenRunRequestPrefix}${projectId}`;

/** The request the project's latest run was started with, or null. */
export function readProjectRunRequest(projectId: string): string | null {
  if (!projectId) return null;
  try {
    const request = window.localStorage.getItem(runRequestKey(projectId));
    return request ? request.slice(0, MAX_RUN_REQUEST_LENGTH) : null;
  } catch {
    return null;
  }
}

/**
 * Remember the request a run is started with, as the user's words (see
 * `runRequestFromInstructions`): a pasted key removed, then cut to
 * MAX_RUN_REQUEST_LENGTH. Instructions without them keep the previous request.
 */
export function recordProjectRunRequest(projectId: string, instructions: string, rememberNewest = true): void {
  const request = runRequestFromInstructions(instructions, rememberNewest);
  if (!projectId || !request) return;
  try {
    window.localStorage.setItem(runRequestKey(projectId), llmKeyRedactor()(request).slice(0, MAX_RUN_REQUEST_LENGTH));
  } catch {
    /* ignore */
  }
}

const lastRunKey = (projectId: string): string => `${localStorageSpecDrivenLastRunPrefix}${projectId}`;

/**
 * Read the stored last successful run for a project, or `null` when none
 * / unusable. Validates the run id (32-hex) and timestamp so a corrupted
 * or hand-edited entry degrades to "no last run" (a fresh build) rather
 * than sending a bad `base_run_id`.
 */
export function readProjectLastRun(projectId: string): LastRunRecord | null {
  if (!projectId) return null;
  try {
    const raw = window.localStorage.getItem(lastRunKey(projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastRunRecord> | null;
    if (!parsed || !isValidRunId(parsed.runId)) return null;
    const at = typeof parsed.at === 'number' && Number.isFinite(parsed.at) ? parsed.at : 0;
    return { runId: parsed.runId, at, ...(isValidRunId(parsed.continueFrom) ? { continueFrom: parsed.continueFrom } : {}) };
  } catch {
    return null;
  }
}

/** The run the project's next run starts from. Only a linked repository holds the code of a `continueFrom` run for long. */
export function readNextRunBase(projectId: string): LastRunRecord | null {
  const last = readProjectLastRun(projectId);
  if (!last) return null;
  return { runId: (getProjectGitHubLink(projectId) && last.continueFrom) || last.runId, at: last.at };
}

/** Persist the last successful run for a project. No-op on failure. */
export function writeProjectLastRun(projectId: string, runId: string, at: number, continueFrom?: string): void {
  if (!projectId || !isValidRunId(runId)) return;
  try {
    window.localStorage.setItem(lastRunKey(projectId), JSON.stringify({ runId, at, continueFrom }));
  } catch {
    /* ignore */
  }
}

/** Forget a deleted project's last run, request (the user's content) and runs left to follow. */
export function clearProjectRunRecords(projectId: string): void {
  if (!projectId) return;
  try {
    window.localStorage.removeItem(lastRunKey(projectId));
    window.localStorage.removeItem(runRequestKey(projectId));
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith(localStorageSpecDrivenActiveRunV2Prefix))
      .filter((key) => window.localStorage.getItem(key)?.includes(JSON.stringify(projectId)))
      .forEach((key) => window.localStorage.removeItem(key));
  } catch {
    /* ignore */
  }
}

// Pushes come from recent run cards; older runs fall back to asking the user.
const MAX_RUN_SEED_MODELS = 20;

/** What a run started from, beyond the model's exact fingerprint. */
export interface RunSeedContext {
  /** The commit the project's link was at. */
  baseCommitSha?: string;
  /** `modelContentFingerprint` of the model. */
  content?: string;
  /** `modelFingerprint` of the model without planned diagrams (`withoutPlannedDiagrams`), on a run that plans one. */
  withoutPlan?: string;
  /** The links that are open in what the run got and not in the model: what the run gives back has them open too. */
  openedLinks?: OpenedLink[];
}

/**
 * `project` without the Component diagrams a run planned, and without empty Component tabs, which such a diagram
 * takes: what a run's class model is compared on. The planned diagram arrives, and may be edited or deleted,
 * while the run goes on; that is no change to the model the run works from.
 */
export const withoutPlannedDiagrams = (project: BesserProject): BesserProject => ({
  ...project,
  diagrams: {
    ...project.diagrams,
    ComponentDiagram: (project.diagrams?.ComponentDiagram ?? []).filter((d) => !d.plannedBy && diagramHasContent(d)),
  },
});

type RunSeedEntry = [string, string, RunSeedContext?];

const readRunSeedModels = (): RunSeedEntry[] => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(localStorageSpecDrivenRunSeedModels) || '[]');
    return Array.isArray(parsed)
      ? parsed.filter((e): e is RunSeedEntry => Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string')
      : [];
  } catch {
    return [];
  }
};

/** Remember the fingerprint (`modelFingerprint`) of the model run `runId` started from. */
export function recordRunSeedModel(runId: string, fingerprint: string, context?: RunSeedContext): void {
  if (!isValidRunId(runId)) return;
  const entries = readRunSeedModels().filter(([id]) => id !== runId);
  entries.push(context ? [runId, fingerprint, context] : [runId, fingerprint]);
  try {
    window.localStorage.setItem(localStorageSpecDrivenRunSeedModels, JSON.stringify(entries.slice(-MAX_RUN_SEED_MODELS)));
  } catch {
    /* ignore */
  }
}

/** What became of the model run `runId` changed. */
export interface RunModelOutcome {
  /** `modelContentFingerprint` of the run's own model, once the editor took it. */
  resultContent?: string;
  /** The run card folds the offer to one line: the user said "Not now", or kept their model on a push. */
  closed?: boolean;
  /** `resultContent` without planned diagrams. */
  resultWithoutPlan?: string;
  /** The run's planned diagram was put in the project once: if it is gone, the user deleted it. */
  planHandedOver?: boolean;
}

type StoredRunModelOutcome = RunModelOutcome & { at: number };

const readRunModelOutcomes = (): Record<string, StoredRunModelOutcome> => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(localStorageSpecDrivenRunModelOutcomes) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

/**
 * Merge `outcome` into run `runId`'s, whether or not its seed is known. Outcomes older than
 * the server keeps a run's download are dropped; none while that lifetime is unknown.
 */
function writeRunModelOutcome(runId: string, outcome: RunModelOutcome): void {
  if (!isValidRunId(runId)) return;
  const config = peekServerSpecDrivenConfig();
  const oldest = config ? Date.now() - archiveTtlSeconds(config) * 1000 : -Infinity;
  const all = readRunModelOutcomes();
  const kept = Object.entries(all).filter(([id, entry]) => id !== runId && entry?.at >= oldest);
  kept.push([runId, { ...all[runId], ...outcome, at: Date.now() }]);
  try {
    window.localStorage.setItem(localStorageSpecDrivenRunModelOutcomes, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    /* ignore */
  }
}

/** What became of the model run `runId` changed; empty while nothing did. */
export function readRunModelOutcome(runId: string): RunModelOutcome {
  const { at: _at, ...outcome } = readRunModelOutcomes()[runId] ?? { at: 0 };
  return outcome;
}

/** Remember that the project now holds run `runId`'s own model; `withoutPlan`: the same without planned diagrams. */
export function recordRunResultModel(runId: string, content: string, withoutPlan?: string): void {
  writeRunModelOutcome(runId, { resultContent: content, resultWithoutPlan: withoutPlan });
}

/** Remember that `project` now holds run `runId`'s own model. */
export function recordRunResult(runId: string, project: BesserProject): void {
  recordRunResultModel(runId, modelContentFingerprint(project), modelContentFingerprint(withoutPlannedDiagrams(project)));
}

/** Remember that run `runId`'s planned diagram was put in the project. */
export function recordPlanHandedOver(runId: string): void {
  writeRunModelOutcome(runId, { planHandedOver: true });
}

/** Fold the offer of run `runId`'s model on its card to one line. */
export function closeRunModelOffer(runId: string): void {
  writeRunModelOutcome(runId, { closed: true });
}

/** Show the offer of run `runId`'s model on its card again. */
export function reopenRunModelOffer(runId: string): void {
  writeRunModelOutcome(runId, { closed: false });
}

/** The fingerprint of the model run `runId` started from, or null when it is not known. */
export function readRunSeedModel(runId: string): string | null {
  return readRunSeedModels().find(([id]) => id === runId)?.[1] ?? null;
}

/** What run `runId` started from, besides its fingerprint; empty when it is not known. */
export function readRunSeed(runId: string): RunSeedContext {
  return readRunSeedModels().find(([id]) => id === runId)?.[2] ?? {};
}

/** The links run `runId` got open and `project` does not have so; judged by `project` once the run's seed is gone. */
export const linksOpenedForRun = (runId: string, project: BesserProject): OpenedLink[] =>
  readRunSeed(runId).openedLinks ?? openedLinks(project);

/**
 * Whether the project still holds the model run `runId` started from. The editor
 * rewrites a pulled model, so the exact fingerprint can differ with nothing edited;
 * that also counts when the link has settled on this model, no save moved it since
 * the run started and its content is the same.
 */
export function projectHoldsRunSeed(runId: string, project: BesserProject): boolean {
  const seed = readRunSeedModel(runId);
  if (seed && seed === modelFingerprint(project)) return true;
  const link = getProjectGitHubLink(project.id);
  const started = readRunSeed(runId);
  if (started.withoutPlan && started.withoutPlan === modelFingerprint(withoutPlannedDiagrams(project))) return true;
  return !!(
    link?.syncedModel
    && !link.baselinePending
    && link.syncedModel === modelFingerprint(project)
    && started.baseCommitSha === link.baseCommitSha
    && started.content === modelContentFingerprint(project)
  );
}

/** Whether the project holds run `runId`'s own model, as the editor took it, unedited since. */
export function projectHoldsRunResult(runId: string, project: BesserProject): boolean {
  const { resultContent, resultWithoutPlan } = readRunModelOutcome(runId);
  return (resultContent !== undefined && resultContent === modelContentFingerprint(project))
    || (resultWithoutPlan !== undefined && resultWithoutPlan === modelContentFingerprint(withoutPlannedDiagrams(project)));
}
