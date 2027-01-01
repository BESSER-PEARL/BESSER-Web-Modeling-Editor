/**
 * The request a project's latest run was started with is kept per project, in
 * the user's own words as the assistant framed them, so a later run (or the
 * assistant) still has the application's description after a vague
 * follow-up, a failed run or a reload.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  closeRunModelOffer,
  MAX_RUN_REQUEST_LENGTH,
  readNextRunBase,
  readProjectLastRun,
  readProjectRunRequest,
  readRunModelOutcome,
  recordProjectRunRequest,
  recordRunResultModel,
  runRequestFromInstructions,
  writeProjectLastRun,
} from '../specDrivenRunRecords';
import { localStorageSpecDrivenLastRunPrefix } from '../../../constants/constant';
import { writeLlmKey } from '../../llmKeyStorage';
import { clearProjectGitHubLink, setProjectGitHubLink } from '../projectGitHubLink';

const RUN = 'a'.repeat(32);

const serverConfig = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }));
vi.mock('../../specDrivenConfig', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../specDrivenConfig')>()),
  peekServerSpecDrivenConfig: () => serverConfig.current,
}));

/** Instructions as the assistant frames them. */
const framed = (original: string) =>
  "## Assistant's notes (may be inaccurate)\n\n" +
  'Use these only for choices the user confirmed.\n\n' +
  'Summary: an order tracker with customers.\n\n' +
  "## The user's original request, verbatim\n\n" +
  'This is the authority. Where the summary above is shorter or differs, this text wins.\n\n' +
  original;

const ORIGINAL = 'Build an order tracker where customers place orders.';
const FOLLOW_UP_SECTION =
  '## Subsequent user request, verbatim\n\n' +
  'This later request takes precedence where it changes earlier requirements.\n\n' +
  'Add a status to each order.';
const WITH_FOLLOW_UP = `${ORIGINAL}\n\n${FOLLOW_UP_SECTION}`;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('runRequestFromInstructions', () => {
  it("keeps the user's original request, without the notes or the framing sentence", () => {
    expect(runRequestFromInstructions(framed(ORIGINAL))).toBe(ORIGINAL);
  });

  it('keeps a later request the assistant appended verbatim', () => {
    expect(runRequestFromInstructions(framed(WITH_FOLLOW_UP))).toBe(WITH_FOLLOW_UP);
  });

  it('drops a section the assistant wrote itself', () => {
    const fixNote = '## Subsequent user request\n\nThe user asked to fix the issues of the previous result.';
    expect(runRequestFromInstructions(framed(`${ORIGINAL}\n\n${fixNote}\n\n${FOLLOW_UP_SECTION}`))).toBe(WITH_FOLLOW_UP);
  });

  it('drops the newest section when the assistant says it states nothing new', () => {
    const retry = '## Subsequent user request, verbatim\n\nThis later request takes precedence.\n\ntry again';
    const instructions = framed(`${WITH_FOLLOW_UP}\n\n${retry}`);
    expect(runRequestFromInstructions(instructions, false)).toBe(WITH_FOLLOW_UP);
    // An agent that does not send the field: kept, as before.
    expect(runRequestFromInstructions(instructions)).toBe(`${WITH_FOLLOW_UP}\n\n${retry}`);
  });

  it("keeps the user's own headings", () => {
    const described = `${ORIGINAL}\n\n## Screens\n\nA list of orders.`;
    expect(runRequestFromInstructions(framed(described))).toBe(described);
  });

  it('finds no user words in instructions the assistant did not frame', () => {
    expect(runRequestFromInstructions('Generate a backend with an orders table and token login.')).toBeNull();
  });
});

describe('the recorded run request', () => {
  it('records the first description', () => {
    recordProjectRunRequest('p1', framed(ORIGINAL));
    expect(readProjectRunRequest('p1')).toBe(ORIGINAL);
  });

  it('replaces it with a request that adds to it', () => {
    recordProjectRunRequest('p1', framed(ORIGINAL));
    recordProjectRunRequest('p1', framed(WITH_FOLLOW_UP));
    expect(readProjectRunRequest('p1')).toBe(WITH_FOLLOW_UP);
  });

  it('keeps the previous request when a run is started with instructions the assistant did not frame', () => {
    recordProjectRunRequest('p1', framed(ORIGINAL));
    recordProjectRunRequest('p1', 'regenerate with fixes.');
    recordProjectRunRequest('p1', 'Generate a backend with an orders table and token login.');
    expect(readProjectRunRequest('p1')).toBe(ORIGINAL);
  });

  it('does not keep a retry the assistant did not remember', () => {
    // The record is sent back as the request once the assistant has lost its memory of the project.
    const retry = '## Subsequent user request, verbatim\n\nThis later request takes precedence.\n\nfix it';
    recordProjectRunRequest('p1', framed(`${ORIGINAL}\n\n${retry}`), false);
    expect(readProjectRunRequest('p1')).toBe(ORIGINAL);
  });

  it('is kept per project', () => {
    recordProjectRunRequest('p1', framed(ORIGINAL));
    expect(readProjectRunRequest('p2')).toBeNull();
  });

  it('is cut to the record limit', () => {
    recordProjectRunRequest('p1', framed('x'.repeat(MAX_RUN_REQUEST_LENGTH + 50)));
    expect(readProjectRunRequest('p1')).toHaveLength(MAX_RUN_REQUEST_LENGTH);
  });

  it('never keeps an API key pasted into the request', () => {
    writeLlmKey('openai', 'sk-pasted-secret');
    recordProjectRunRequest('p1', framed('Build a book catalogue, use sk-pasted-secret for it.'));
    expect(JSON.stringify({ ...window.localStorage })).not.toContain('sk-pasted-secret');
    expect(readProjectRunRequest('p1')).toBe('Build a book catalogue, use [API key removed] for it.');
  });

  it('removes a key before cutting, so no part of a key that crosses the limit is kept', () => {
    const key = 'sk-proj-KEYKEYKEYKEYKEYKEYKEYKEYKEY0123456789';
    writeLlmKey('openai', key);
    const filler = 'Build an app. '.repeat(300).slice(0, MAX_RUN_REQUEST_LENGTH - 20);
    recordProjectRunRequest('p1', framed(`${filler} ${key} tail`));
    expect(readProjectRunRequest('p1')).not.toContain(key.slice(0, 12));
  });
});

describe('the last-run record', () => {
  it('round-trips', () => {
    writeProjectLastRun('p1', RUN, 1000);
    expect(readProjectLastRun('p1')).toEqual({ runId: RUN, at: 1000 });
  });

  it('ignores a request field an earlier build may have written', () => {
    window.localStorage.setItem(
      `${localStorageSpecDrivenLastRunPrefix}p1`,
      JSON.stringify({ runId: RUN, at: 1000, request: 'Build a task board.' }),
    );
    expect(readProjectLastRun('p1')).toEqual({ runId: RUN, at: 1000 });
    expect(readNextRunBase('p1')).toEqual({ runId: RUN, at: 1000 });
  });

  it('can name the run that continues it on GitHub, until the link or the run is another one', () => {
    const next = 'c'.repeat(32);
    setProjectGitHubLink('p1', { owner: 'me', repo: 'shop', branch: 'main' });
    writeProjectLastRun('p1', RUN, 1000, next);
    expect(readProjectLastRun('p1')?.runId).toBe(RUN);
    expect(readNextRunBase('p1')).toEqual({ runId: next, at: 1000 });

    clearProjectGitHubLink('p1');
    expect(readNextRunBase('p1')?.runId).toBe(RUN);

    setProjectGitHubLink('p1', { owner: 'me', repo: 'shop', branch: 'main' });
    writeProjectLastRun('p1', 'b'.repeat(32), 2000);
    expect(readNextRunBase('p1')).toEqual({ runId: 'b'.repeat(32), at: 2000 });
  });
});

describe("what became of a run's model", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const OTHER = 'b'.repeat(32);

  beforeEach(() => {
    serverConfig.current = null;
    vi.useRealTimers();
  });

  it('is kept for a run whose seed this browser never recorded', () => {
    recordRunResultModel(RUN, 'the run model');
    closeRunModelOffer(OTHER);
    expect(readRunModelOutcome(RUN)).toEqual({ resultContent: 'the run model' });
    expect(readRunModelOutcome(OTHER)).toEqual({ closed: true });
  });

  it('is dropped once the server no longer keeps the run, and kept while that lifetime is unknown', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T00:00:00Z'));
    closeRunModelOffer(RUN);
    vi.setSystemTime(new Date(Date.now() + 3 * DAY));

    recordRunResultModel(OTHER, 'the run model');
    expect(readRunModelOutcome(RUN)).toEqual({ closed: true });

    serverConfig.current = { download_ttl_seconds: 3600, archive_ttl_seconds: 2 * 24 * 3600 };
    recordRunResultModel(OTHER, 'the run model');
    expect(readRunModelOutcome(RUN)).toEqual({});
    expect(readRunModelOutcome(OTHER)).toEqual({ resultContent: 'the run model' });
    vi.useRealTimers();
  });
});
