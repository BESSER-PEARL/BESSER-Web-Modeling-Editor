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
import { modelContentFingerprint, setProjectGitHubLink } from '../../../../shared/services/storage/projectGitHubLink';
import { FALLBACK_SMART_GEN_CONFIG, peekServerSpecDrivenConfig } from '../../../../shared/services/specDrivenConfig';
import type { BesserProject } from '../../../../shared/types/project';

vi.mock('../../../../shared/services/specDrivenConfig', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../shared/services/specDrivenConfig')>()),
  peekServerSpecDrivenConfig: vi.fn(() => null),
}));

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

/** The same classes as the editor holds them once migrated to v4. */
const projectV4 = (classes: string[]): BesserProject =>
  ({
    id: 'p1',
    name: 'Shop',
    diagrams: {
      ClassDiagram: [
        {
          id: 'cd1',
          title: 'Class',
          model: {
            version: '4.0.0',
            type: 'ClassDiagram',
            assessments: {},
            edges: [],
            nodes: classes.map((name, i) => ({
              id: `c${i}`,
              type: 'class',
              position: { x: 0, y: 0 },
              data: { name, attributes: [], methods: [] },
            })),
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
  vi.mocked(peekServerSpecDrivenConfig).mockReturnValue(null);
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
  it('defaults to the app while the project holds the model the run produced', () => {
    const fromRun = project(['Product', 'Order', 'Customer']);
    runFrom(AT_RUN);
    recordRunResultModel(RUN, modelContentFingerprint(fromRun));
    expect(readChangeTarget(fromRun)).toEqual({ target: 'app', chosen: false, runId: RUN });
    expect(readChangeTarget(project(['Product', 'Order', 'Customer', 'Payment']))?.target).toBe('model');
  });

  // The run's card loads the run's model too (runModelOffer), and the outcome outlives the
  // run's seed, which is one of the last 20 runs across all projects.
  it("still defaults to the app once the run's seed is gone, while the project holds the run's model", () => {
    const fromRun = project(['Product', 'Order', 'Customer']);
    runFrom(AT_RUN);
    recordRunResultModel(RUN, modelContentFingerprint(fromRun));
    for (let i = 0; i < 20; i++) recordRunSeedModel(i.toString(16).padStart(32, 'c'), 'other');
    expect(readChangeTarget(fromRun)?.target).toBe('app');
    expect(readChangeTarget(project(['Product', 'Order', 'Customer', 'Payment']))?.target).toBe('model');
  });

  it('defaults to the app when it is not known what the run started from', () => {
    runFrom(null);
    expect(readChangeTarget(EDITED)?.target).toBe('app');
  });

  it('does not read an unedited model as edited when the seed was taken before the v3 -> v4 migration', () => {
    // The seed is the v3 project the run started from; the editor holds the same model migrated.
    runFrom(AT_RUN);
    expect(readChangeTarget(projectV4(['Product', 'Order']))).toEqual({ target: 'app', chosen: false, runId: RUN });
    // A real edit after the migration is still seen.
    expect(readChangeTarget(projectV4(['Product', 'Order', 'Payment']))?.target).toBe('model');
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

// An expired result with no repository holding the code: the agent would build the whole
// app again for "change the colours", so there is no app for the change to go to.
describe('readChangeTarget once the last result has expired', () => {
  const ttl = { ...FALLBACK_SMART_GEN_CONFIG, archive_ttl_seconds: 3600 };

  beforeEach(() => vi.mocked(peekServerSpecDrivenConfig).mockReturnValue(ttl));

  it('is absent, so the agent is not told the change goes to an app', () => {
    runFrom(AT_RUN); // finished at 1 000 ms after the epoch: long past the hour
    expect(readChangeTarget(AT_RUN)).toBeUndefined();
    flipChangeTarget(AT_RUN);
    expect(readChangeTarget(AT_RUN)).toBeUndefined();
  });

  it('is shown while a linked repository holds the code a run continues from', () => {
    runFrom(AT_RUN);
    setProjectGitHubLink('p1', { owner: 'me', repo: 'shop', branch: 'main', hasCode: true });
    expect(readChangeTarget(AT_RUN)?.target).toBe('app');
  });

  it('is shown while the result is still within its lifetime', () => {
    writeProjectLastRun('p1', RUN, Date.now());
    expect(readChangeTarget(AT_RUN)?.target).toBe('app');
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
