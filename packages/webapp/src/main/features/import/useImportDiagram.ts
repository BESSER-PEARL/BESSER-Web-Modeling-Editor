import { useCallback } from 'react';
import { toast } from 'react-toastify';
import i18n from '../../shared/i18n';
import { useAppDispatch } from '../../app/store/hooks';
import { uuid } from '../../shared/utils/uuid';
import {
  ProjectDiagram,
  isUMLModel,
  isV3UMLModel,
  toSupportedDiagramType,
  MAX_DIAGRAMS_PER_TYPE,
} from '../../shared/types/project';
import { migrateUMLModelV3ToV4 } from '../../shared/services/storage/migrate-uml-v3-to-v4';
import { bumpEditorRevision, loadProjectThunk } from '../../app/store/workspaceSlice';
import { displayError } from '../../app/store/errorManagementSlice';
import { useNavigate } from 'react-router-dom';
import { MODEL_GENERATORS, recordDiagramCreated } from '../../shared/traceability/traceStore';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { useBumlToDiagram, isBumlFile, isJsonFile, isBpmnXmlFile } from './useBumlToDiagram';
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
  if (!model || !isV3UMLModel(model)) return diagram;

  // The wrapping ProjectDiagram doesn't carry a SupportedDiagramType tag —
  // migrateUMLModelV3ToV4 falls back to (model as any).type which v3
  // models always carry.
  const migratedModel = migrateUMLModelV3ToV4(model);
  toast.info(i18n.t('import.toasts.migratedFromV3'), {
    autoClose: 4000,
  });
  return { ...diagram, model: migratedModel };
};

export const useImportDiagram = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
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
          // Handle BPMN 2.0 XML file - parse with bpmn-xml-importer
          diagram = await convertBpmnXmlToDiagram(file);
        } else if (isJsonFile(file)) {
          // Handle JSON file - parse directly
          const fileContent = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target?.result as string);
            reader.onerror = () => reject(new Error('Failed to read file'));
            reader.readAsText(file);
          });

          diagram = JSON.parse(fileContent);
          diagram.id = uuid();
        } else {
          throw new Error('Unsupported file type. Please select a .json, .py, or .bpmn file.');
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
          throw new Error('Invalid diagram: missing model or type information');
        }

        dispatch(bumpEditorRevision());
        navigate('/', { relative: 'path' });
      } catch (error) {
        console.error('Error importing diagram:', error);

        let errorMessage = 'Unknown error occurred';
        if (error instanceof Error) {
          errorMessage = error.message;
        }

        dispatch(displayError('Import failed', `Could not import selected file: ${errorMessage}`));
      }
    },
    [dispatch, navigate, convertBumlToDiagram, convertBpmnXmlToDiagram],
  );

  return importDiagram;
};

// Helper function to import a single diagram JSON and add it to the current project
export const useImportDiagramToProject = () => {
  const dispatch = useAppDispatch();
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
          // Handle BPMN 2.0 XML file - parse with bpmn-xml-importer
          failureReason = 'invalid';
          diagram = await convertBpmnXmlToDiagram(file);
        } else if (isJsonFile(file)) {
          failureReason = 'invalid';
          // Handle JSON file - parse directly
          const fileContent = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target?.result as string);
            reader.onerror = () => reject(new Error('Failed to read file'));
            reader.readAsText(file);
          });

          diagram = JSON.parse(fileContent);
        } else {
          failureReason = 'unsupported';
          throw new Error('Unsupported file type. Please select a .json, .py, or .bpmn file.');
        }

        // Migrate v3-shape uploads before validation.
        diagram = maybeMigrateImportedDiagram(diagram);

        // Validate that it's a valid diagram
        if (!isUMLModel(diagram.model)) {
          failureReason = 'invalid';
          throw new Error('Invalid diagram format: missing model or type');
        }
        failureReason = 'exception';

        // Get the current project
        const currentProject = ProjectStorageRepository.getCurrentProject();
        if (!currentProject) {
          failureReason = 'no_project';
          throw new Error('No project is currently open. Please create or open a project first.');
        }

        // Convert UMLDiagramType to SupportedDiagramType
        const diagramType = toSupportedDiagramType(diagram.model.type);

        // Generate new ID for the imported diagram to avoid conflicts
        const newId = uuid();
        const importedDiagram: ProjectDiagram = {
          ...diagram,
          id: newId,
          title: `${diagram.title}`,
          lastUpdate: new Date().toISOString(),
        };

        // Add the imported diagram as a new entry (never overwrite existing diagrams)
        const existingDiagrams = currentProject.diagrams[diagramType] ?? [];
        if (existingDiagrams.length >= MAX_DIAGRAMS_PER_TYPE) {
          failureReason = 'limit_reached';
          throw new Error(
            `Cannot import: maximum of ${MAX_DIAGRAMS_PER_TYPE} ${diagramType} diagrams per project has been reached.`,
          );
        }
        const newDiagram = {
          id: newId,
          title: importedDiagram.title,
          model: importedDiagram.model,
          lastUpdate: importedDiagram.lastUpdate,
          description: importedDiagram.description || `Imported ${diagramType} diagram`,
        };

        const updatedDiagrams = [...existingDiagrams, newDiagram];
        const newIndex = updatedDiagrams.length - 1;

        const updatedProject = {
          ...currentProject,
          diagrams: {
            ...currentProject.diagrams,
            [diagramType]: updatedDiagrams,
          },
          currentDiagramIndices: {
            ...currentProject.currentDiagramIndices,
            [diagramType]: newIndex,
          },
        };

        // Save to localStorage and reload the project into Redux to keep them in sync
        ProjectStorageRepository.saveProject(updatedProject);
        // An imported diagram is created by the import, with everything in it, not edited in by the user.
        recordDiagramCreated(updatedProject, diagramType, newDiagram, { generator: MODEL_GENERATORS.fileImport });
        await dispatch(loadProjectThunk(currentProject.id));

        // If importing a Class Diagram, update the diagram bridge for Object Diagram compatibility
        if (diagramType === 'ClassDiagram' && isUMLModel(importedDiagram.model)) {
          try {
            const { diagramBridge } = await import('@besser/wme');
            diagramBridge.setClassDiagramData(importedDiagram.model);
          } catch {
            /* bridge not available */
          }
        }

        track('diagram_imported', { format, diagram_type: diagramType, source: 'file' });
        return {
          success: true,
          diagramType,
          diagramTitle: importedDiagram.title,
          message: `${diagramType} diagram imported into project "${currentProject.name}".`,
        };
      } catch (error) {
        track('diagram_import_failed', { format, source: 'file', reason: failureReason, ...errorProperties(error) });
        // Don't dispatch displayError here — the caller (WorkspaceShell handler)
        // surfaces the error via react-toastify, and a duplicate persistent
        // banner from errorManagementSlice would be uniformity drift.
        throw error;
      }
    },
    [dispatch, convertBumlToDiagram, convertBpmnXmlToDiagram],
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

// Complete workflow function for importing a diagram to the current project
export const useImportDiagramToProjectWorkflow = () => {
  const importDiagramToProject = useImportDiagramToProject();

  const handleImportDiagramToProject = useCallback(async () => {
    try {
      // Select the file
      const file = await selectDiagramFileForProject();

      // Import the diagram to the project (now handles both JSON and Python files)
      const result = await importDiagramToProject(file);

      return result;
    } catch (error) {
      console.error('Failed to import diagram to project:', error);
      throw error;
    }
  }, [importDiagramToProject]);

  return handleImportDiagramToProject;
};

// File picker restricted to BPMN 2.0 XML files.
export function selectBpmnXmlFileForProject(): Promise<File> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.bpmn,.xml';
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

// Workflow scoped to BPMN diagrams: pick a .bpmn / .xml file and add it to the current project.
export const useImportBpmnDiagramToProjectWorkflow = () => {
  const importDiagramToProject = useImportDiagramToProject();

  const handleImportBpmnDiagram = useCallback(async () => {
    try {
      const file = await selectBpmnXmlFileForProject();
      const result = await importDiagramToProject(file);
      return result;
    } catch (error) {
      console.error('Failed to import BPMN diagram to project:', error);
      throw error;
    }
  }, [importDiagramToProject]);

  return handleImportBpmnDiagram;
};
