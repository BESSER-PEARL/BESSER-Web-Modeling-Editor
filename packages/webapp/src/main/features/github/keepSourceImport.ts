import type { AppDispatch } from '../../app/store/store';
import { setSourceImportThunk } from '../../app/store/workspaceSlice';
import type { ContinueFromGithubResult } from '../../shared/services/github/continueFromGithub';

/**
 * Keep what the repo's `.sql` file import found on the project just loaded: the features not covered yet and,
 * when `recordTrace` is set, the recovery trace (the project then records its trace from this import on).
 * The same for every way of opening a repo, so each keeps what the database import keeps.
 */
export async function keepGithubSourceImport(
  dispatch: AppDispatch,
  result: ContinueFromGithubResult,
  recordTrace: boolean,
): Promise<void> {
  if (!result.sourceImport) return;
  await dispatch(setSourceImportThunk({
    report: result.sourceImport.report,
    trace: recordTrace ? result.sourceImport.trace : undefined,
  })).unwrap();
}
