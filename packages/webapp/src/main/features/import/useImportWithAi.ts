import { useCallback } from 'react';
import type { UMLDiagramType } from '@besser/wme';
import { useTranslation } from 'react-i18next';
import { useAppDispatch } from '../../app/store/hooks';
import { displayError } from '../../app/store/errorManagementSlice';
import { ApiError } from '../../shared/api/api-client';
import { getJsonModelFromImage, getJsonModelFromKg } from '../../shared/api/conversion';
import { MODEL_GENERATORS } from '../../shared/traceability/traceStore';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { MAX_DIAGRAMS_PER_TYPE, isUMLModel, toSupportedDiagramType, type SupportedDiagramType } from '../../shared/types/project';
import { addImportedDiagram, hasRoomForDiagram, maybeMigrateImportedDiagram } from './useImportDiagram';

/** What an AI model reads a class diagram from: a picture, or a knowledge-graph file. */
export type AiImportSource = 'image' | 'kg';

const SOURCES = {
  image: {
    read: getJsonModelFromImage,
    generator: MODEL_GENERATORS.pictureImport,
    description: 'import.descriptions.importedFromImage',
    success: 'import.success.image',
    failure: 'import.errors.couldNotImportFromImage',
  },
  kg: {
    read: getJsonModelFromKg,
    generator: MODEL_GENERATORS.fileImport,
    description: 'import.descriptions.importedFromKg',
    success: 'import.success.kg',
    failure: 'import.errors.couldNotImportFromKg',
  },
} as const;

export interface AiImportResult {
  diagramType: SupportedDiagramType;
  message: string;
  /** What the picture or file shows and the diagram does not hold, a sentence each. */
  leftOut: string[];
}

/** Add the class diagram an AI model reads from a file to the open project, beside the diagrams it has. */
export const useImportWithAi = () => {
  const dispatch = useAppDispatch();
  const { t } = useTranslation();

  return useCallback(
    async (from: AiImportSource, file: File, apiKey: string): Promise<AiImportResult> => {
      const source = SOURCES[from];
      try {
        const opened = ProjectStorageRepository.getCurrentProject();
        if (!opened) throw new Error(t('import.errors.noProjectOpen'));
        const refuseWithoutRoom = (project: typeof opened, diagramType: SupportedDiagramType) => {
          if (!hasRoomForDiagram(project, diagramType)) {
            throw new Error(t('import.errors.maxDiagramsReached', { max: MAX_DIAGRAMS_PER_TYPE, diagramType }));
          }
        };
        // Before the user pays for the reading
        refuseWithoutRoom(opened, 'ClassDiagram');

        const answer = await source.read(file, apiKey).catch((error: unknown) => {
          throw error instanceof ApiError ? new Error(error.detail || `HTTP error! status: ${error.status}`, { cause: error }) : error;
        });
        const { model } = maybeMigrateImportedDiagram({ ...answer, id: '', title: '', lastUpdate: '' } as never);
        if (!isUMLModel(model)) throw new Error(t('import.errors.invalidFromBackend'));

        const diagramType = toSupportedDiagramType(model.type as UMLDiagramType);
        // As it is stored now: the project can have changed while the file was read. It opens on the new diagram.
        const project = ProjectStorageRepository.loadProject(opened.id) ?? opened;
        refuseWithoutRoom(project, diagramType);
        await addImportedDiagram(dispatch, { ...project, currentDiagramType: diagramType }, diagramType, {
          title: answer.title || file.name,
          model,
          description: (answer as { description?: string }).description || t(source.description, { diagramType }),
        }, source.generator);
        return {
          diagramType,
          message: t(source.success, { diagramType, projectName: project.name }),
          leftOut: (answer.warnings ?? []).map((warning) => String(warning.message)),
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : t('import.errors.unknownDuringImport');
        dispatch(displayError(t('import.errors.title'), t(source.failure, { message })));
        throw error;
      }
    },
    [dispatch, t],
  );
};
