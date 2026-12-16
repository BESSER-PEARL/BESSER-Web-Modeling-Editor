/**
 * "Changes go to: the app / the model", beside the composer once the project
 * has a generated app (rule in `services/changeTarget.ts`). One click switches
 * it; it never blocks sending.
 */

import React, { useEffect, useReducer } from 'react';
import { useTranslation } from 'react-i18next';
import { Code2, Shapes } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useAppSelector } from '../../../app/store/hooks';
import { selectProject } from '../../../app/store/workspaceSlice';
import { ASSISTANT_CHANGE_TARGET_EVENT } from '../../../shared/services/storage/assistantStorage';
import { SPEC_DRIVEN_RUN_SUCCEEDED_EVENT, selectHasLiveSpecDrivenRun } from '../../spec-driven';
import { flipChangeTarget, readChangeTarget } from '../services/changeTarget';

export const ChangeTargetChip: React.FC<{ className?: string }> = ({ className }) => {
  const { t } = useTranslation();
  const project = useAppSelector(selectProject);
  // A run ending writes the project's last run: read it again then.
  useAppSelector(selectHasLiveSpecDrivenRun);
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    window.addEventListener(ASSISTANT_CHANGE_TARGET_EVENT, refresh);
    window.addEventListener(SPEC_DRIVEN_RUN_SUCCEEDED_EVENT, refresh);
    return () => {
      window.removeEventListener(ASSISTANT_CHANGE_TARGET_EVENT, refresh);
      window.removeEventListener(SPEC_DRIVEN_RUN_SUCCEEDED_EVENT, refresh);
    };
  }, []);

  const state = readChangeTarget(project);
  if (!state) return null;
  const app = state.target === 'app';
  const Icon = app ? Code2 : Shapes;
  const title = t(app ? 'assistant.changeTarget.appTitle' : 'assistant.changeTarget.modelTitle');
  return (
    <button
      type="button"
      onClick={() => flipChangeTarget(project)}
      title={title}
      aria-label={title}
      className={cn(
        'inline-flex min-w-0 max-w-[14rem] items-center gap-1 rounded-full border border-border/50 bg-background/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-brand/30 hover:bg-brand/5 hover:text-foreground',
        className,
      )}
    >
      <Icon className="size-3 shrink-0 text-brand" />
      <span className="truncate">{t(app ? 'assistant.changeTarget.app' : 'assistant.changeTarget.model')}</span>
    </button>
  );
};
