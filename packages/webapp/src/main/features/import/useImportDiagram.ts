import { isV3Format, liftV3ToV4 } from '@besser/wme';
import { useCallback } from 'react';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';
import i18n from '../../shared/i18n';
import { useAppDispatch } from '../../app/store/hooks';
import type { AppDispatch } from '../../app/store/store';
import { uuid } from '../../shared/utils/uuid';
import {
  BesserProject,
  ProjectDiagram,
  SupportedDiagramType,
  diagramHasContent,
  getActiveDiagram,
  getReferencedDiagram,
  isUMLModel,
  toSupportedDiagramType,
  MAX_DIAGRAMS_PER_TYPE,
} from '../../shared/types/project';
import { bumpEditorRevision, loadProjectThunk } from '../../app/store/workspaceSlice';
import { displayError } from '../../app/store/errorManagementSlice';
import { useNavigate } from 'react-router-dom';
import { MODEL_GENERATORS, recordDiagramCreated } from '../../shared/traceability/traceStore';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import {
  confirmDiagramUpdate,
  findDiagramToUpdate,
  findStoredDiagram,
  replaceDiagramContent,
  reportLayoutAdoption,
} from './bumlReimport';
import { convertBumlFile, useBumlToDiagram, isBumlFile, isJsonFile, isBpmnXmlFile } from './useBumlToDiagram';
import { useImportBpmnXml } from './useImportBpmnXml';
import { errorProperties, track } from '../../shared/services/analytics/events';

/** The file kind an import was given, for analytics. */
const importFormat = (file: File): string =>
  isBumlFile(file) ? 'buml' : isBpmnXmlFile(file) ? 'bpmn_xml' : isJsonFile(file) ? 'json' : 'unsupported';

type ImportFailureReason = 'unsupported' | 'limit_reached' | 'invalid' | 'request' | 'no_project' | 'exception';

/**
 * Detect v3-shape `{elements, relationships}` UMLModels
 * inside an imported `ProjectDiagram`, migrate them to v4 `{nodes, edges}`,
 * and surface a user-facing toast so the user knows the file was migrated.
 *
 * Returns the (possibly-migrated) diagram. Throws if the v3 detector fired
 * but the migrator threw — callers should let that bubble up so the import
 * is rejected with a clear error instead of silently corrupting data.
 *
 * Exported for unit-testing the v3 acceptance branch in isolation. It is a
 * plain function (not a hook), so it reads the shared i18n instance directly.
 */
export const maybeMigrateImportedDiagram = (diagram: ProjectDiagram): ProjectDiagram => {
  const model = diagram?.model;
  if (!model || !isV3Format(model, { projectModel: true })) return diagram;

  // The wrapping ProjectDiagram doesn't carry a SupportedDiagramType tag —
  // liftV3ToV4 falls back to (model as any).type which v3
  // models always carry.
  const migratedModel = liftV3ToV4(model);
  toast.info(i18n.t('import.toasts.migratedFromV3'), {
    autoClose: 4000,
  });
  return { ...diagram, model: migratedModel };
};

/** Read a `File` as UTF-8 text via `FileReader` (rejects with a translated message). */
const readFileAsText = (file: File, readFailedMessage: string): Promise<string> =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target?.result as string);
    reader.onerror = () => reject(new Error(readFailedMessage));
    reader.readAsText(file);
  });

export const useImportDiagram = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const convertBumlToDiagram = useBumlToDiagram();
  const convertBpmnXmlToDiagram = useImportBpmnXml();

  const importDiagram = useCallback(
    async (file: File) => {
      try {
        let diagram: ProjectDiagram;

        if (isBumlFile(file)) {
          // Handle Python/BUML file - convert to diagram
          diagram = await convertBumlToDiagram(file);
        } else if (isBpmnXmlFile(file)) {
          // Handle BPMN 2.0 XML file - parse to a v4 diagram (already v4-shape)
          diagram = await convertBpmnXmlToDiagram(file);
        } else if (isJsonFile(file)) {
          // Handle JSON file - parse directly
          const fileContent = await readFileAsText(file, t('import.errors.readFileFailed'));

          diagram = JSON.parse(fileContent);
          diagram.id = uuid();
        } else {
          throw new Error(t('import.errors.unsupportedFileTypeBpmn'));
        }

        // Accept legacy v3 single-file exports by
        // migrating them through the v3 → v4 shape converter before
        // validation. Without this, v3 JSON exports (elements/relationships
        // shape) are rejected with "Invalid diagram: missing model or
        // type information" because isUMLModel checks for the v4
        // nodes/edges arrays.
        diagram = maybeMigrateImportedDiagram(diagram);

        // Ensure the diagram has a valid model with type
        if (!isUMLModel(diagram.model)) {
          throw new Error(t('import.errors.invalidMissingType'));
        }

        dispatch(bumpEditorRevision());
        navigate('/', { relative: 'path' });
      } catch (error) {
        console.error('Error importing diagram:', error);

        let errorMessage = t('import.errors.unknownOccurred');
        if (error instanceof Error) {
          errorMessage = error.message;
        }

        dispatch(
          displayError(t('import.errors.title'), t('import.errors.couldNotImportFile', { message: errorMessage })),
        );
      }
    },
    [dispatch, navigate, convertBumlToDiagram, convertBpmnXmlToDiagram, t],
  );

  return importDiagram;
};

/** Whether the project can take one more diagram of this type. */
export const hasRoomForDiagram = (project: BesserProject, diagramType: SupportedDiagramType): boolean =>
  (project.diagrams[diagramType] ?? []).length < MAX_DIAGRAMS_PER_TYPE;

/** The diagrams that use one of another type: the current one, as long as they do not name theirs. */
const USED_BY: Partial<Record<SupportedDiagramType, SupportedDiagramType[]>> = {
  ClassDiagram: ['GUINoCodeDiagram', 'ObjectDiagram'],
  AgentDiagram: ['GUINoCodeDiagram'],
};

/**
 * The project's diagrams, where each names the diagram of this type it uses: another one can then become current.
 * An empty diagram, such as that of a new project, is not in use: what named none goes on with the imported one.
 */
const withNamedReferences = (project: BesserProject, diagramType: SupportedDiagramType): BesserProject['diagrams'] => {
  const diagrams = { ...project.diagrams };
  for (const user of USED_BY[diagramType] ?? []) {
    diagrams[user] = (diagrams[user] ?? []).map((diagram) => {
      const used = getReferencedDiagram(project, diagram, diagramType);
      return used && diagramHasContent(used)
        ? { ...diagram, references: { ...diagram.references, [diagramType]: used.id } }
        : diagram;
    });
  }
  return diagrams;
};

/**
 * Add an imported diagram to the project as a new one and make it the current one of its type. In place of an empty
 * diagram it keeps the id of that one, which pages and object diagrams refer to; else it gets a new id.
 */
export async function addImportedDiagram(
  dispatch: AppDispatch,
  project: BesserProject,
  diagramType: SupportedDiagramType,
  imported: Pick<ProjectDiagram, 'title' | 'model' | 'description'>,
  generator: (typeof MODEL_GENERATORS)[keyof typeof MODEL_GENERATORS] = MODEL_GENERATORS.fileImport,
): Promise<ProjectDiagram> {
  const updatedDiagrams = [...(project.diagrams[diagramType] ?? [])];
  const current = getActiveDiagram(project, diagramType);
  const empty = current && !diagramHasContent(current) ? current : undefined;
  const index = empty ? updatedDiagrams.indexOf(empty) : updatedDiagrams.length;
  const newDiagram: ProjectDiagram = {
    ...empty,
    id: empty?.id ?? uuid(),
    title: imported.title,
    model: imported.model,
    lastUpdate: new Date().toISOString(),
    description: imported.description,
  };
  updatedDiagrams[index] = newDiagram;
  const updatedProject = {
    ...project,
    diagrams: { ...withNamedReferences(project, diagramType), [diagramType]: updatedDiagrams },
    currentDiagramIndices: { ...project.currentDiagramIndices, [diagramType]: index },
  };

  // Save to localStorage and reload the project into Redux to keep them in sync
  ProjectStorageRepository.saveProject(updatedProject);
  // An imported diagram is created by the import, with everything in it, not edited in by the user.
  recordDiagramCreated(updatedProject, diagramType, newDiagram, { generator });
  await dispatch(loadProjectThunk(project.id));

  // If importing a Class Diagram, update the diagram bridge for Object Diagram compatibility
  if (diagramType === 'ClassDiagram' && isUMLModel(newDiagram.model)) {
    try {
      const { diagramBridge } = await import('@besser/wme');
      diagramBridge.setClassDiagramData(newDiagram.model);
    } catch {
      /* bridge not available */
    }
  }
  return newDiagram;
}

// Helper function to import a single diagram JSON and add it to the current project
export const useImportDiagramToProject = () => {
  const dispatch = useAppDispatch();
  const { t } = useTranslation();
  const convertBumlToDiagram = useBumlToDiagram();
  const convertBpmnXmlToDiagram = useImportBpmnXml();

  const importDiagramToProject = useCallback(
    async (file: File) => {
      const format = importFormat(file);
      // Set before each step that can throw, so the failure event says which one did.
      let failureReason: ImportFailureReason = 'exception';
      try {
        let diagram: ProjectDiagram;

        if (isBumlFile(file)) {
          // Handle Python/BUML file - convert to diagram
          failureReason = 'request';
          diagram = await convertBumlToDiagram(file);
        } else if (isBpmnXmlFile(file)) {
          // Handle BPMN 2.0 XML file - parse to a v4 diagram (already v4-shape)
          failureReason = 'invalid';
          diagram = await convertBpmnXmlToDiagram(file);
        } else if (isJsonFile(file)) {
          failureReason = 'invalid';
          // Handle JSON file - parse directly
          const fileContent = await readFileAsText(file, t('import.errors.readFileFailed'));

          diagram = JSON.parse(fileContent);
        } else {
          failureReason = 'unsupported';
          throw new Error(t('import.errors.unsupportedFileTypeBpmn'));
        }

        // Migrate v3-shape uploads before validation.
        diagram = maybeMigrateImportedDiagram(diagram);

        // Validate that it's a valid diagram
        if (!isUMLModel(diagram.model)) {
          failureReason = 'invalid';
          throw new Error(t('import.errors.invalidFormat'));
        }
        failureReason = 'exception';

        // Get the current project
        let currentProject = ProjectStorageRepository.getCurrentProject();
        if (!currentProject) {
          failureReason = 'no_project';
          throw new Error(t('import.errors.noProjectOpen'));
        }

        // Convert UMLDiagramType to SupportedDiagramType
        const diagramType = toSupportedDiagramType(diagram.model.type);

        // A B-UML file named after a diagram of the project updates that diagram in place, if the user agrees.
        const existing = isBumlFile(file) ? findDiagramToUpdate(currentProject, diagramType, diagram.title) : undefined;
        if (existing) {
          const projectId = currentProject.id;
          if (await confirmDiagramUpdate(existing, diagramType, file.name)) {
            // Converted again, now with the diagram as it is stored after the dialog.
            failureReason = 'request';
            const target = findStoredDiagram(projectId, diagramType, existing.id)?.diagram;
            const converted = await convertBumlFile(file, target);
            failureReason = 'exception';
            const { model } = maybeMigrateImportedDiagram(converted.diagram);
            const updated = isUMLModel(model) && replaceDiagramContent(projectId, diagramType, existing.id, model);
            if (updated) {
              reportLayoutAdoption(converted.warnings, updated.title);
              await dispatch(loadProjectThunk(projectId));
              track('diagram_imported', { format, diagram_type: diagramType, source: 'update' });
              return {
                success: true,
                diagramType,
                diagramTitle: updated.title,
                message: t('import.success.diagramUpdated', { title: updated.title, file: file.name }),
              };
            }
          }
          // Add it as a new diagram, to the project as it is after the dialog.
          currentProject = ProjectStorageRepository.loadProject(projectId) ?? currentProject;
        }

        if (!hasRoomForDiagram(currentProject, diagramType)) {
          failureReason = 'limit_reached';
          throw new Error(t('import.errors.maxDiagramsReached', { max: MAX_DIAGRAMS_PER_TYPE, diagramType }));
        }
        const imported = await addImportedDiagram(dispatch, currentProject, diagramType, {
          ...diagram,
          description: diagram.description || t('import.descriptions.imported', { diagramType }),
        });

        track('diagram_imported', { format, diagram_type: diagramType, source: 'file' });
        return {
          success: true,
          diagramType,
          diagramTitle: imported.title,
          message: t('import.success.diagramImported', { diagramType, projectName: currentProject.name }),
        };
      } catch (error) {
        track('diagram_import_failed', { format, source: 'file', reason: failureReason, ...errorProperties(error) });
        // Errors are NOT dispatched to errorManagementSlice here — the callers
        // (WorkspaceShell handlers, ProjectHubDialog) surface them via
        // react-toastify, and a duplicate persistent banner would be noise.
        throw error;
      }
    },
    [dispatch, convertBumlToDiagram, convertBpmnXmlToDiagram, t],
  );

  return importDiagramToProject;
};

// Helper function to trigger file selection for importing diagrams to project
export function selectDiagramFileForProject(): Promise<File> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.py,.bpmn,.xml'; // JSON, BUML (Python), and BPMN 2.0 XML
    input.multiple = false;

    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) {
        resolve(file);
      } else {
        reject(new Error('No file selected'));
      }
    };

    input.oncancel = () => {
      reject(new Error('File selection cancelled'));
    };

    input.click();
  });
}

// File picker restricted to BPMN 2.0 XML files.
export function selectBpmnXmlFileForProject(): Promise<File> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.bpmn,.xml'; // BPMN 2.0 XML only
    input.multiple = false;

    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) {
        resolve(file);
      } else {
        reject(new Error('No file selected'));
      }
    };

    input.oncancel = () => {
      reject(new Error('File selection cancelled'));
    };

    input.click();
  });
}

// Complete workflow function for importing a diagram to the current project
export const useImportDiagramToProjectWorkflow = () => {
  const importDiagramToProject = useImportDiagramToProject();

  const handleImportDiagramToProject = useCallback(async () => {
    try {
      // Select the file
      const file = await selectDiagramFileForProject();

      // Import the diagram to the project (JSON, Python/BUML, or BPMN 2.0 XML)
      const result = await importDiagramToProject(file);

      return result;
    } catch (error) {
      console.error('Failed to import diagram to project:', error);
      throw error;
    }
  }, [importDiagramToProject]);

  return handleImportDiagramToProject;
};

// Workflow scoped to BPMN diagrams: pick a .bpmn / .xml file and add it to the current project.
export const useImportBpmnDiagramToProjectWorkflow = () => {
  const importDiagramToProject = useImportDiagramToProject();

  const handleImportBpmnDiagramToProject = useCallback(async () => {
    try {
      // Select a BPMN 2.0 XML file
      const file = await selectBpmnXmlFileForProject();

      // Import the BPMN diagram to the project
      const result = await importDiagramToProject(file);

      return result;
    } catch (error) {
      console.error('Failed to import BPMN diagram to project:', error);
      throw error;
    }
  }, [importDiagramToProject]);

  return handleImportBpmnDiagramToProject;
};
