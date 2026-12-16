import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { inputBaseClass } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { labRefusal, listLabBranches, type LabBranch } from '../../shared/api/lab';
import { useLabShell } from './LabAuthGate';

/**
 * The branch a new change starts from, when not the repositories' usual ones: read from GitHub when opened. Says where
 * the pull requests go, and for the branch of Bootstrapped itself what to expect.
 */
export const LabBranchField: React.FC<{
  value: string | null;
  onChange: (branch: string | null) => void;
  /** Back to the usual branches: the field is put away. */
  onClose: () => void;
}> = ({ value, onChange, onClose }) => {
  const { t } = useTranslation();
  const { session, home } = useLabShell();
  const [branches, setBranches] = useState<LabBranch[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listLabBranches(session).then(
      (list) => !cancelled && setBranches(list),
      (failure: unknown) => !cancelled && setError(labRefusal(failure).message),
    );
    return () => {
      cancelled = true;
    };
  }, [session]);

  const repoNames = (repos: string[]) => repos.map((repo) => t(`lab.repos.${repo}`, { defaultValue: repo })).join(', ');
  const picked = branches?.find((branch) => branch.name === value) ?? null;
  const others = home.bases.filter((base) => picked && !picked.repos.some((repo) => repo === base.repo));
  return (
    <div className="mt-3 rounded-xl border border-border bg-muted/30 p-3" data-testid="lab-branch-field">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-0 flex-1 basis-64 flex-col gap-1 text-xs text-muted-foreground">
          {t('lab.app.home.branch', { defaultValue: 'Start from the branch' })}
          <select
            value={value ?? ''}
            disabled={branches === null}
            onChange={(event) => onChange(event.target.value || null)}
            className={cn(inputBaseClass, 'h-9 w-full min-w-0 py-1')}
          >
            <option value="">
              {branches === null && !error
                ? t('lab.app.home.branchesLoading', { defaultValue: 'Reading the branches...' })
                : t('lab.app.home.branchUsualOption', { defaultValue: 'The usual branches' })}
            </option>
            {branches?.map((branch) => (
              <option key={branch.name} value={branch.name}>
                {branch.isLab
                  ? t('lab.app.home.branchLab', { defaultValue: '{{name}}: BESSER Bootstrapped itself', name: branch.name })
                  : `${branch.name} (${repoNames(branch.repos)})`}
              </option>
            ))}
          </select>
        </label>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          <X className="size-4" aria-hidden />
          {t('lab.app.home.branchClose', { defaultValue: 'Cancel' })}
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
      {picked && (
        <div data-testid="lab-branch-note" className="mt-2 max-w-[75ch] space-y-1 text-xs text-muted-foreground">
          <p>
            {t('lab.app.home.branchNote', {
              defaultValue: 'In {{repos}}, the change starts from this branch and its pull request goes back into it.',
              repos: repoNames(picked.repos),
            })}
            {others.length > 0 &&
              ` ${t('lab.app.home.branchOthers', {
                defaultValue: 'It is not in {{repos}}: the usual branch is used there.',
                repos: repoNames(others.map((base) => base.repo)),
              })}`}
          </p>
          {picked.isLab && (
            <p className="text-foreground">
              {t('lab.app.home.branchLabNote', {
                defaultValue:
                  "This is the code of this site, and the agent is told how it is built. The site itself changes only after the pull requests are merged and the new version is deployed. Try it shows the web editor, not the lab's own screens.",
              })}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
