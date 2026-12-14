import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Trophy } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { LabContributor } from '../../shared/api/lab';
import { LabAvatar } from './LabChangeList';

/** Rows the home's card shows; the dialog shows every owner of a change. */
export const RANKING_ROWS = 5;

const Place: React.FC<{ index: number; row: LabContributor }> = ({ index, row }) => (
  <span className="w-4 shrink-0 text-center font-mono text-xs text-muted-foreground">
    {index === 0 && row.merged > 0 ? <Trophy className="size-4 text-brand" aria-hidden /> : index + 1}
  </span>
);

/**
 * The home's ranking: who merged the most changes through the lab. The card opens the whole ranking, with full
 * logins and every count. Nothing while no change exists.
 */
export const LabRanking: React.FC<{ ranking: LabContributor[]; login: string; className?: string }> = ({
  ranking,
  login,
  className,
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (ranking.length === 0) return null;
  const merged = (count: number) => t('lab.app.ranking.merged', { defaultValue: '{{count}} merged', count });
  const pullRequests = (count: number) =>
    t('lab.app.ranking.pullRequests', { defaultValue: '{{count}} pull requests', defaultValue_one: '1 pull request', count });
  const joke = t('lab.app.ranking.joke', { defaultValue: 'The lab agent wrote most of it and asks for no credit.' });
  const nameClass = (row: LabContributor) => (row.login === login ? 'font-semibold text-foreground' : 'text-foreground');
  return (
    <>
      <aside aria-labelledby="lab-ranking" data-testid="lab-ranking" className={className}>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t('lab.app.ranking.open', { defaultValue: 'Open the full ranking' })}
          className="block w-full rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition-colors duration-150 hover:border-brand/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <h2 id="lab-ranking" className="ui-kicker text-brand">
            {t('lab.app.ranking.title', { defaultValue: 'Ranking' })}
          </h2>
          <ol className="mt-3 space-y-2">
            {ranking.slice(0, RANKING_ROWS).map((row, index) => (
              <li key={row.login} data-testid="lab-ranking-row" className="flex items-center gap-2 text-sm">
                <Place index={index} row={row} />
                <LabAvatar login={row.login} />
                <span className={cn('min-w-0 flex-1 truncate', nameClass(row))}>@{row.login}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {merged(row.merged)}
                  {' · '}
                  {pullRequests(row.pullRequests)}
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-3 border-t border-border pt-3 text-xs italic text-muted-foreground">{joke}</p>
        </button>
      </aside>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('lab.app.ranking.title', { defaultValue: 'Ranking' })}</DialogTitle>
            <DialogDescription>
              {t('lab.app.ranking.description', {
                defaultValue: 'Changes each person owns in the lab: most merged first, then pull requests, then changes.',
              })}
            </DialogDescription>
          </DialogHeader>
          <ol className="max-h-[60vh] divide-y divide-border overflow-y-auto">
            {ranking.map((row, index) => (
              <li key={row.login} data-testid="lab-ranking-full-row" className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                <Place index={index} row={row} />
                <LabAvatar login={row.login} />
                <a
                  href={`https://github.com/${encodeURIComponent(row.login)}`}
                  target="_blank"
                  rel="noreferrer"
                  className={cn('min-w-0 flex-1 break-all underline-offset-2 hover:underline', nameClass(row))}
                >
                  @{row.login}
                </a>
                <span className="text-xs text-muted-foreground">
                  {merged(row.merged)}
                  {' · '}
                  {pullRequests(row.pullRequests)}
                  {' · '}
                  {t('lab.app.ranking.changes', { defaultValue: '{{count}} changes', defaultValue_one: '1 change', count: row.changes })}
                </span>
              </li>
            ))}
          </ol>
          <p className="text-xs italic text-muted-foreground">{joke}</p>
        </DialogContent>
      </Dialog>
    </>
  );
};
