/**
 * Where the assistant's next change goes once the project has a generated app:
 * the app (its code) or the model (the diagrams). Shown beside the composer and
 * sent to the agent as `context.changeTarget`, which its classifier reads as a
 * fact instead of guessing from the wording.
 *
 * Shown while the project has a last Spec-Driven run (a finished run, or a
 * linked repository's app this browser continued from), except once that run's
 * result has expired and no linked repository holds the code: then there is no
 * app to change, and the agent would build it again. The default:
 * - the model, when the model differs from the one the run started from, or
 *   from the run's own model once the editor took it: the user has worked on
 *   the diagrams since, so a change is about them;
 * - else the app, also when it is not known what the run started from.
 * The user's click wins until the next run.
 */
import {
  readChangeTargetChoice,
  writeChangeTargetChoice,
  type AssistantChangeTarget,
} from '../../../shared/services/storage/assistantStorage';
import { getProjectGitHubLink, modelContentFingerprint } from '../../../shared/services/storage/projectGitHubLink';
import {
  readProjectLastRun,
  readRunModelOutcome,
  readRunSeed,
} from '../../../shared/services/storage/specDrivenRunRecords';
import type { BesserProject } from '../../../shared/types/project';
import { readLastGeneration } from '../../spec-driven';

export interface ChangeTargetState {
  target: AssistantChangeTarget;
  /** The user picked it; otherwise it is the default. */
  chosen: boolean;
  /** The run it applies to. */
  runId: string;
}

export function readChangeTarget(project: BesserProject | null | undefined): ChangeTargetState | undefined {
  if (!project?.id) return undefined;
  const last = readProjectLastRun(project.id);
  if (!last) return undefined;
  if (readLastGeneration(project.id)?.expired && !getProjectGitHubLink(project.id)?.hasCode) return undefined;
  const choice = readChangeTargetChoice(project.id);
  if (choice?.runId === last.runId) return { target: choice.target, chosen: true, runId: last.runId };
  const unedited = readRunModelOutcome(last.runId).resultContent ?? readRunSeed(last.runId).content;
  const edited = unedited !== undefined && unedited !== modelContentFingerprint(project);
  return { target: edited ? 'model' : 'app', chosen: false, runId: last.runId };
}

export function flipChangeTarget(project: BesserProject | null | undefined): void {
  const current = readChangeTarget(project);
  if (!project || !current) return;
  writeChangeTargetChoice(project.id, { runId: current.runId, target: current.target === 'app' ? 'model' : 'app' });
}
