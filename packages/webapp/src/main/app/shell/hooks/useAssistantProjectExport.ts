import { useEffect } from 'react';
import type { MutableRefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { reportError } from '../../../shared/services/errors/reportError';
import { track, trackFailure } from '../../../shared/services/analytics/events';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import { buildProjectExportEnvelope } from '../../../shared/utils/projectExportUtils';
import { normalizeProjectName } from '../../../shared/utils/projectName';
import { downloadFile, downloadJson } from '../../../shared/utils/download';
import { sanitizeRepoName } from '../../../shared/utils/validation';
import type { BesserProject } from '../../../shared/types/project';

/** Assistant-driven export (JSON / BUML): downloads the project when the assistant asks for it. */
export const useAssistantProjectExport = (
  currentProjectRef: MutableRefObject<BesserProject | null | undefined>,
  generateProjectBumlPreview: (project: BesserProject) => Promise<string>,
) => {
  const { t } = useTranslation();
  useEffect(() => {
    const handleAssistantExport = async (e: Event) => {
      const format = (e as CustomEvent<{ format: string }>).detail?.format ?? 'json';
      const project = currentProjectRef.current;

      if (!project) {
        track('diagram_export_failed', {
          format: format === 'buml' ? 'buml' : 'json',
          reason: 'no_model',
          source: 'assistant',
        });
        reportError(t('shell.errors.noProject'));
        return;
      }

      const freshProject = ProjectStorageRepository.loadProject(project.id) || project;

      if (format === 'buml') {
        try {
          const buml = await generateProjectBumlPreview(freshProject);
          const normalizedName =
            normalizeProjectName(project.name || 'project')
              .toLowerCase()
              .replace(/[^a-z0-9_]/g, '_') || 'project';
          downloadFile(buml, `${normalizedName}_buml.py`, 'text/x-python');
          track('diagram_exported', { format: 'buml', source: 'assistant' });
          toast.success(t('shell.export.bumlSuccess'));
        } catch (err) {
          trackFailure('diagram_export_failed', err, { format: 'buml', reason: 'request', source: 'assistant' });
          reportError(
            t('shell.export.bumlFailed', { message: err instanceof Error ? err.message : t('shell.errors.unknown') }),
            { error: err },
          );
        }
      } else {
        const exportData = buildProjectExportEnvelope(freshProject);
        const projectName = sanitizeRepoName(project.name || 'project') || 'project';
        downloadJson(exportData, `${projectName}_export.json`);
        track('diagram_exported', { format: 'json', source: 'assistant' });
        toast.success(t('shell.export.jsonSuccess'));
      }
    };

    window.addEventListener('wme:assistant-export-project', handleAssistantExport);
    return () => window.removeEventListener('wme:assistant-export-project', handleAssistantExport);
  }, [generateProjectBumlPreview, t]);
};
