import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { layoutModel } from '@besser/wme';
import { useAppDispatch } from '../../app/store/hooks';
import { ApiError } from '../../shared/api/api-client';
import { textToDomainModel } from '../../shared/api/conversion';
import { errorProperties, track } from '../../shared/services/analytics/events';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { MAX_DIAGRAMS_PER_TYPE, isUMLModel, type ProjectDiagram } from '../../shared/types/project';
import { addImportedDiagram, hasRoomForDiagram } from './useImportDiagram';

/** The files the backend reads a class diagram from (`/text-to-domain-model`). */
export const TEXT_IMPORT_EXTENSIONS = ['.sql', '.ddl', '.puml', '.plantuml', '.pu', '.drawio', '.xml', '.txt'];

/** Every pasted text comes as "Imported diagram": the second one is "Imported diagram 2". */
const untakenTitle = (title: string, diagrams: ProjectDiagram[]): string => {
  let free = title;
  for (let number = 2; diagrams.some((diagram) => diagram.title === free); number += 1) free = `${title} ${number}`;
  return free;
};

export interface TextImportResult {
  title: string;
  /** What the file says and the diagram does not hold, a sentence per kind. */
  leftOut: string[];
}

/** Add the class diagram a SQL script or a UML drawing states to the open project, arranged by the editor. */
export const useImportTextToProject = () => {
  const dispatch = useAppDispatch();
  const { t } = useTranslation();

  return useCallback(
    async (file: File): Promise<TextImportResult> => {
      const diagramType = 'ClassDiagram';
      const format = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase();
      // Set before each step that can throw, so the failure event says which one did.
      let reason: 'no_project' | 'limit_reached' | 'request' | 'invalid' | 'exception' = 'no_project';
      try {
        const opened = ProjectStorageRepository.getCurrentProject();
        if (!opened) throw new Error(t('import.errors.noProjectOpen'));
        reason = 'limit_reached';
        if (!hasRoomForDiagram(opened, diagramType)) {
          throw new Error(t('import.errors.maxDiagramsReached', { max: MAX_DIAGRAMS_PER_TYPE, diagramType }));
        }

        reason = 'request';
        const { title, model, warnings } = await textToDomainModel(file).catch((error: unknown) => {
          throw error instanceof ApiError && error.detail ? new Error(error.detail, { cause: error }) : error;
        });
        reason = 'invalid';
        if (!isUMLModel(model)) throw new Error(t('import.errors.invalidFromBackend'));
        const arranged = await layoutModel(model);

        reason = 'exception';
        // As it is stored now: the project can have changed while the file was read. It opens on the new diagram.
        const project = ProjectStorageRepository.loadProject(opened.id) ?? opened;
        await addImportedDiagram(dispatch, { ...project, currentDiagramType: diagramType }, diagramType, {
          title: untakenTitle(title, project.diagrams[diagramType]),
          model: arranged,
          description: t('import.descriptions.imported', { diagramType }),
        });
        track('diagram_imported', { format, diagram_type: diagramType, source: 'text' });
        return { title, leftOut: (warnings ?? []).map((warning) => String(warning.message)) };
      } catch (error) {
        track('diagram_import_failed', { format, source: 'text', reason, ...errorProperties(error) });
        throw error;
      }
    },
    [dispatch, t],
  );
};
