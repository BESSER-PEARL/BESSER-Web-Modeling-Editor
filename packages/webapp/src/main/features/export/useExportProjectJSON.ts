import { BesserProject, SupportedDiagramType } from '../../shared/types/project';
import { buildProjectExportEnvelope } from '../../shared/utils/projectExportUtils';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { downloadJson } from '../../shared/utils/download';
import { withoutSecrets } from '../../shared/utils/exportSecrets';
import { loadBesserVersion } from '../../shared/services/besserVersion';
import { loadProjectTrace } from '../../shared/traceability/traceStore';

// Export project as a single JSON file
export async function exportProjectAsJson(
  project: BesserProject,
  diagramTypes?: SupportedDiagramType[],
  includeTrace = false,
) {
  await loadBesserVersion();


  const freshProject = ProjectStorageRepository.loadProject(project.id);
  const projectToExport = freshProject || project;

  console.log('[Export] Using project data:', projectToExport.id);

  if (includeTrace) await loadProjectTrace(projectToExport.id);
  const exportData = withoutSecrets(buildProjectExportEnvelope(projectToExport, diagramTypes, { includeTrace }));

  const filename = `${projectToExport.name.replace(/[^a-z0-9]/gi, '_') || 'project'}.json`;
  downloadJson(exportData, filename);
}

// Main export function - directly exports the current project as JSON
export async function exportProjectById(
  project: BesserProject,
  diagramTypes?: SupportedDiagramType[],
  includeTrace = false,
) {
  await exportProjectAsJson(project, diagramTypes, includeTrace);
}
