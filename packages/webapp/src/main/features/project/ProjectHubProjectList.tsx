import React from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, CalendarDays, FolderOpen, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { BesserProject } from '../../shared/types/project';

// Project cards: the whole card opens the project (the primary action);
// delete is a hover/focus-revealed corner control so it can't be hit by
// accident but is always one hover away (dimmed but visible on touch).
export const ProjectList: React.FC<{
  projects: BesserProject[];
  currentProjectId: string | undefined;
  isBusy: boolean;
  onOpen: (projectId: string) => void | Promise<void>;
  onDelete: (projectId: string, projectName: string) => void | Promise<void>;
}> = ({ projects, currentProjectId, isBusy, onOpen, onDelete }) => {
  const { t } = useTranslation();
  return (
    <div className="grid gap-2.5 md:grid-cols-2">
      {projects.length === 0 && (
        <div className="rounded-xl border border-dashed border-border bg-muted/15 px-4 py-10 text-center text-sm text-muted-foreground md:col-span-2">
          {t('project.hub.list.emptyHint')}
        </div>
      )}

      {projects.map((project) => {
        const isCurrent = currentProjectId === project.id;
        return (
          <div
            key={project.id}
            className={cn(
              'group relative flex cursor-pointer flex-col gap-3 overflow-hidden rounded-xl border bg-card p-4 text-left transition-[transform,border-color,box-shadow,background-color] duration-200 ease-out has-[.project-card-open:active]:scale-[0.98] has-[.project-card-open:focus-visible]:ring-2 has-[.project-card-open:focus-visible]:ring-brand/40',
              isCurrent ? 'border-brand/40 bg-brand/4 hover:border-brand/50' : 'border-border hover:border-brand/30',
              isBusy && 'pointer-events-none opacity-60',
            )}
          >
            <div className="flex items-start gap-3 pr-7">
              <div
                className={cn(
                  'mt-0.5 inline-flex shrink-0 rounded-lg p-2 ring-1 transition-colors',
                  isCurrent
                    ? 'bg-brand/10 text-brand ring-brand/15'
                    : 'bg-brand/6 text-brand/70 ring-brand/10 group-hover:bg-brand/10 group-hover:text-brand',
                )}
              >
                <FolderOpen className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {/* Stretched over the whole card via ::after; delete stays a sibling. */}
                  <button
                    type="button"
                    className="project-card-open truncate text-left text-sm font-semibold tracking-tight after:absolute after:inset-0 after:rounded-xl focus-visible:outline-hidden"
                    onClick={() => void onOpen(project.id)}
                    disabled={isBusy}
                  >
                    {project.name}
                  </button>
                  {isCurrent && (
                    <Badge className="shrink-0 rounded-full border-brand/20 bg-brand/10 px-2 py-0 text-3xs font-medium text-brand">
                      {t('project.hub.list.active')}
                    </Badge>
                  )}
                </div>
                <p className="mt-0.5 line-clamp-2 text-2xs leading-relaxed text-muted-foreground">
                  {project.description || t('project.hub.list.noDescription')}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-mono text-3xs tracking-wide text-muted-foreground/70">
                <CalendarDays className="size-3" />
                {new Date(project.createdAt).toLocaleDateString(undefined, {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-has-[.project-card-open:focus-visible]:opacity-100">
                {t('project.hub.list.open')}
                <ArrowRight className="size-3.5 transition-transform duration-300 group-hover:translate-x-0.5" />
              </span>
            </div>

            <Button
              size="icon"
              variant="ghost"
              className="absolute right-2 top-2 size-7 text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-60"
              onClick={() => void onDelete(project.id, project.name)}
              disabled={isBusy}
              aria-label={t('project.hub.list.deleteAria', { name: project.name })}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        );
      })}
    </div>
  );
};
