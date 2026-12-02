/**
 * Where the user's next change goes once the project has a generated app: the
 * app (its code) or the model (the diagrams). On 2 December 2026, "could you
 * improve the UI design a bit?" after a run was answered with the GUI diagram's
 * "How would you like me to create your screens?" when the user meant the app;
 * the indicator turns that guess into a fact the agent reads.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { flipChangeTarget, readChangeTarget } from '../changeTarget';
import {
  ASSISTANT_CHANGE_TARGET_EVENT,
  writeChangeTargetChoice,
} from '../../../../shared/services/storage/assistantStorage';
import {
  recordRunResultModel,
  recordRunSeedModel,
  writeProjectLastRun,
} from '../../../../shared/services/storage/specDrivenRunRecords';
import { modelContentFingerprint } from '../../../../shared/services/storage/projectGitHubLink';
import type { BesserProject } from '../../../../shared/types/project';

const RUN = 'a'.repeat(32);
const NEXT_RUN = 'b'.repeat(32);

const project = (classes: string[]): BesserProject =>
  ({
    id: 'p1',
    name: 'Shop',
    diagrams: {
      ClassDiagram: [
        {
          id: 'cd1',
          title: 'Class',
          model: {
            elements: Object.fromEntries(classes.map((name, i) => [`c${i}`, { id: `c${i}`, type: 'Class', name }])),
            relationships: {},
          },
        },
      ],
    },
  }) as unknown as BesserProject;

const AT_RUN = project(['Product', 'Order']);
const EDITED = project(['Product', 'Order', 'Payment']);

const runFrom = (seed: BesserProject | null, runId = RUN) => {
  writeProjectLastRun('p1', runId, 1_000);
  if (seed) recordRunSeedModel(runId, 'fp', { content: modelContentFingerprint(seed) });
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('readChangeTarget', () => {
  it('is absent while the project has no generated app', () => {
    expect(readChangeTarget(AT_RUN)).toBeUndefined();
    expect(readChangeTarget(null)).toBeUndefined();
  });

  it('defaults to the app right after a run', () => {
    runFrom(AT_RUN);
    expect(readChangeTarget(AT_RUN)).toEqual({ target: 'app', chosen: false, runId: RUN });
  });

  it('defaults to the model once the model changed since the run started', () => {
    runFrom(AT_RUN);
    expect(readChangeTarget(EDITED)).toEqual({ target: 'model', chosen: false, runId: RUN });
  });

  // A push of the run's commit loads the run's own model into the project (useSpecDrivenGithubPush):
  // no edit by the user, so the next change is still about the app.
  it("defaults to the app while the project holds the model the run produced", () => {
    const fromRun = project(['Product', 'Order', 'Customer']);
    runFrom(AT_RUN);
    recordRunResultModel(RUN, modelContentFingerprint(fromRun));
    expect(readChangeTarget(fromRun)).toEqual({ target: 'app', chosen: false, runId: RUN });
    expect(readChangeTarget(project(['Product', 'Order', 'Customer', 'Payment']))?.target).toBe('model');
  });

  it('defaults to the app when it is not known what the run started from', () => {
    runFrom(null);
    expect(readChangeTarget(EDITED)?.target).toBe('app');
  });

  it("follows the user's choice for this run, whatever the facts say", () => {
    runFrom(AT_RUN);
    writeChangeTargetChoice('p1', { runId: RUN, target: 'model' });
    expect(readChangeTarget(AT_RUN)).toEqual({ target: 'model', chosen: true, runId: RUN });
  });

  it('forgets a choice made for an earlier run', () => {
    writeChangeTargetChoice('p1', { runId: RUN, target: 'model' });
    runFrom(AT_RUN, NEXT_RUN);
    expect(readChangeTarget(AT_RUN)).toEqual({ target: 'app', chosen: false, runId: NEXT_RUN });
  });
});

describe('flipChangeTarget', () => {
  it('switches between the app and the model, and says so', () => {
    runFrom(AT_RUN);
    const changed = vi.fn();
    window.addEventListener(ASSISTANT_CHANGE_TARGET_EVENT, changed);
    flipChangeTarget(AT_RUN);
    expect(readChangeTarget(AT_RUN)?.target).toBe('model');
    flipChangeTarget(AT_RUN);
    expect(readChangeTarget(AT_RUN)).toEqual({ target: 'app', chosen: true, runId: RUN });
    expect(changed).toHaveBeenCalledTimes(2);
    window.removeEventListener(ASSISTANT_CHANGE_TARGET_EVENT, changed);
  });

  it('does nothing without a generated app', () => {
    flipChangeTarget(AT_RUN);
    expect(readChangeTarget(AT_RUN)).toBeUndefined();
  });
});
