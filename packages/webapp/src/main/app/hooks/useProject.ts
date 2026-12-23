import { UMLDiagramType, UMLModel } from '@besser/wme';
import { BesserProject, InterfaceMode, PerspectiveSettings, SupportedDiagramType } from '../../shared/types/project';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { renameAppInScreens } from '../../features/editors/gui/defaultScreens';
import { exportProjectAsJson } from '../../features/export/useExportProjectJSON';
import { useCallback } from 'react';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { normalizeProjectName } from '../../shared/utils/projectName';
import {
  loadProjectThunk,
  createProjectThunk,
  updateDiagramModelThunk,
  switchDiagramTypeThunk,
  clearError,
  updateProjectInfo,
  selectProject,
  selectActiveDiagram,
  selectActiveDiagramType,
  selectWorkspaceLoading,
  selectWorkspaceError,
} from '../store/workspaceSlice';

export const useProject = () => {
  const dispatch = useAppDispatch();
  
  // Redux state selectors (unified workspace slice)
  const currentProject = useAppSelector(selectProject);
  const currentProjectId = currentProject?.id;
  const currentDiagram = useAppSelector(selectActiveDiagram);
  const currentDiagramType = useAppSelector(selectActiveDiagramType);
  const loading = useAppSelector(selectWorkspaceLoading);
  const error = useAppSelector(selectWorkspaceError);
  
  // Actions
  const createProject = useCallback(async (
    name: string,
    description: string,
    owner: string,
    perspectives?: PerspectiveSettings,
    preferredInterface?: InterfaceMode,
    initialDiagramType?: SupportedDiagramType,
  ) => {
    const normalizedName = normalizeProjectName(name);
    if (!normalizedName) {
      throw new Error('Project name is required');
    }

    const result = await dispatch(
      createProjectThunk({ name: normalizedName, description, owner, perspectives, preferredInterface, initialDiagramType }),
    );
    if (createProjectThunk.fulfilled.match(result)) {
      return result.payload;
    }
    throw new Error(result.error?.message || 'Failed to create project');
  }, [dispatch]);

  const loadProject = useCallback(async (projectId?: string) => {
    const result = await dispatch(loadProjectThunk(projectId));
    if (loadProjectThunk.fulfilled.match(result)) {
      return result.payload;
    }
    throw new Error(result.error?.message || 'Failed to load project');
  }, [dispatch]);
  
  const switchDiagramType = useCallback(async (diagramType: UMLDiagramType) => {
    if (!currentProject) {
      throw new Error('No active project');
    }

    await dispatch(switchDiagramTypeThunk({ diagramType }));
  }, [dispatch, currentProject]);
  
  const updateCurrentDiagram = useCallback((model: UMLModel) => {
    if (!currentProject) {
      throw new Error('No active project');
    }
    
    dispatch(updateDiagramModelThunk({ model }));
  }, [dispatch, currentProject]);
  
  const clearProjectError = useCallback(() => {
    dispatch(clearError());
  }, [dispatch]);
  
  const updateProject = useCallback((updates: Partial<Pick<BesserProject, 'name' | 'description' | 'owner'>>) => {
    const normalizedUpdates = updates.name !== undefined
      ? { ...updates, name: normalizeProjectName(updates.name) }
      : updates;

    if (currentProjectId && normalizedUpdates.name !== undefined) {
      renameAppInScreens(currentProjectId, normalizedUpdates.name);
    }
    dispatch(updateProjectInfo(normalizedUpdates));
  }, [dispatch, currentProjectId]);
  
  // Utility functions
  const getAllProjects = useCallback(() => {
    return ProjectStorageRepository.getAllProjects();
  }, []);
  
  const deleteProject = useCallback(async (projectId: string) => {
    ProjectStorageRepository.deleteProject(projectId);
    
    // If we deleted the current project, load another one or create new
    if (currentProject?.id === projectId) {
      const remainingProjects = ProjectStorageRepository.getAllProjects();
      if (remainingProjects.length > 0) {
        await loadProject(remainingProjects[0].id);
      } else {
        await createProject('New_Project', 'New project with all diagram types', 'User');
      }
    }
  }, [currentProject?.id, loadProject, createProject]);
  
  const exportProject = useCallback(async (projectId?: string, forceRefresh: boolean = false) => {
    let project = projectId ? 
      ProjectStorageRepository.loadProject(projectId) : 
      currentProject;
    
    if (!project) {
      throw new Error('No project to export');
    }
    
    // If forceRefresh is true, reload the project from storage to get the latest data
    if (forceRefresh) {
      project = ProjectStorageRepository.loadProject(project.id);
      if (!project) {
        throw new Error('Failed to reload project data');
      }
    }
    
    // Use the simple JSON export function instead of ZIP export
    await exportProjectAsJson(project);
  }, [currentProject]);
  
  return {
    // State
    currentProject,
    currentDiagram,
    currentDiagramType,
    loading,
    error,
    
    // Actions
    createProject,
    loadProject,
    switchDiagramType,
    updateCurrentDiagram,
    clearProjectError,
    updateProject,
    
    // Utilities
    getAllProjects,
    deleteProject,
    exportProject,
  };
};
