/** A project switch stops the run that works on the open project: the user is asked first. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const globalConfirm = vi.hoisted(() => vi.fn());
vi.mock('../../../shared/services/confirm/globalConfirm', () => ({ globalConfirm }));

import { store } from '../../../app/store/store';
import { createProjectThunk } from '../../../app/store/workspaceSlice';
import { setProjectGitHubLink } from '../../../shared/services/storage/projectGitHubLink';
import { claimRunSlot, releaseRunSlot } from '../state/specDrivenSlice';
import { userKeepsRun } from '..';

let openId = '';

beforeEach(async () => {
  globalConfirm.mockReset();
  store.dispatch(releaseRunSlot());
  openId = (await store.dispatch(createProjectThunk({ name: 'Library', description: '', owner: '' })).unwrap()).id;
});

describe('userKeepsRun', () => {
  it('asks while a run works, and returns what the user chose', async () => {
    store.dispatch(claimRunSlot('running'));
    globalConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await store.dispatch(userKeepsRun({ projectId: 'another' }))).toBe(true);
    expect(await store.dispatch(userKeepsRun())).toBe(false);
    expect(globalConfirm.mock.calls[0][0]).toMatchObject({
      title: 'Stop the running generation?',
      description: expect.stringContaining('open "Library" again to get it'),
    });
  });

  it('does not promise the files of a project that is deleted', async () => {
    store.dispatch(claimRunSlot('running'));
    globalConfirm.mockResolvedValueOnce(true);
    await store.dispatch(userKeepsRun({ deleting: true }));
    expect(globalConfirm.mock.calls[0][0].description).toMatch(/is lost/);
  });

  it('does not ask when nothing would be stopped', async () => {
    expect(await store.dispatch(userKeepsRun())).toBe(false);
    store.dispatch(claimRunSlot('preparing'));
    expect(await store.dispatch(userKeepsRun())).toBe(false);
    store.dispatch(claimRunSlot('running'));
    expect(await store.dispatch(userKeepsRun({ projectId: openId }))).toBe(false);
    setProjectGitHubLink(openId, { owner: 'ana', repo: 'shop', branch: 'main' });
    expect(await store.dispatch(userKeepsRun({ repo: { owner: 'Ana', repo: 'Shop' } }))).toBe(false);
    expect(globalConfirm).not.toHaveBeenCalled();
  });
});
