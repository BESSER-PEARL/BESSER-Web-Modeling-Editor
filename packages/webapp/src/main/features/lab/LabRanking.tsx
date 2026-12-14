import React from 'react';
import { useTranslation } from 'react-i18next';
import { Trophy } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { LabContributor } from '../../shared/api/lab';
import { LabAvatar } from './LabChangeList';

/** Rows the home shows; the ranking itself holds every owner of a change. */
export const RANKING_ROWS = 5;

/** The home's ranking: who merged the most changes through the lab. Nothing while no change exists. */
export const LabRanking: React.FC<{ ranking: LabContributor[]; login: string; className?: string }> = ({
  ranking,
  login,
  className,
}) => {
  const { t } = useTranslation();
  if (ranking.length === 0) return null;
  return (
    <aside
      aria-labelledby="lab-ranking"
      data-testid="lab-ranking"
      className={cn('rounded-2xl border border-border bg-card p-4 shadow-sm', className)}
    >
      <h2 id="lab-ranking" className="ui-kicker text-brand">
        {t('lab.app.ranking.title', { defaultValue: 'Ranking' })}
      </h2>
      <ol className="mt-3 space-y-2">
        {ranking.slice(0, RANKING_ROWS).map((row, index) => (
          <li key={row.login} data-testid="lab-ranking-row" className="flex items-center gap-2 text-sm">
            <span className="w-4 shrink-0 text-center font-mono text-xs text-muted-foreground">
              {index === 0 && row.merged > 0 ? <Trophy className="size-4 text-brand" aria-hidden /> : index + 1}
            </span>
            <LabAvatar login={row.login} />
            <span className={cn('min-w-0 flex-1 truncate', row.login === login ? 'font-semibold text-foreground' : 'text-foreground')}>
              @{row.login}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {t('lab.app.ranking.merged', { defaultValue: '{{count}} merged', count: row.merged })}
              {' · '}
              {t('lab.app.ranking.pullRequests', {
                defaultValue: '{{count}} pull requests',
                defaultValue_one: '1 pull request',
                count: row.pullRequests,
              })}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-3 border-t border-border pt-3 text-xs italic text-muted-foreground">
        {t('lab.app.ranking.joke', { defaultValue: 'The lab agent wrote most of it and asks for no credit.' })}
      </p>
    </aside>
  );
};
