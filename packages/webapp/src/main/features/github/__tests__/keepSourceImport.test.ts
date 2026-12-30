import { describe, expect, it, vi } from 'vitest';
import { keepGithubSourceImport } from '../keepSourceImport';
import type { ContinueFromGithubResult } from '../../../shared/services/github/continueFromGithub';

vi.mock('../../../app/store/workspaceSlice', () => ({
  setSourceImportThunk: vi.fn((payload: unknown) => ({ type: 'setSourceImport', payload })),
}));

const report = { kind: 'ddl', dialect: 'mysql', name: 'shop.sql', deviations: [] };
const withImport = { ok: true, sourceImport: { report, trace: { operations: [] } } } as unknown as ContinueFromGithubResult;
const dispatchOf = () => vi.fn((action: unknown) => ({ unwrap: () => Promise.resolve(action) }));

describe('keepGithubSourceImport', () => {
  it('keeps the report and the trace when the user asked for the trace', async () => {
    const dispatch = dispatchOf();
    await keepGithubSourceImport(dispatch as never, withImport, true);
    expect(dispatch).toHaveBeenCalledWith({
      type: 'setSourceImport',
      payload: { report, trace: { operations: [] } },
    });
  });

  it('keeps the report alone when no trace was asked for', async () => {
    const dispatch = dispatchOf();
    await keepGithubSourceImport(dispatch as never, withImport, false);
    expect(dispatch).toHaveBeenCalledWith({ type: 'setSourceImport', payload: { report, trace: undefined } });
  });

  it('does nothing for a repo that held no .sql file', async () => {
    const dispatch = dispatchOf();
    await keepGithubSourceImport(dispatch as never, { ok: true } as ContinueFromGithubResult, true);
    expect(dispatch).not.toHaveBeenCalled();
  });
});
