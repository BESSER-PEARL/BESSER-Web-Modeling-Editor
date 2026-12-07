import {
  ALL_DIAGRAM_TYPES,
  BesserProject,
  DiagramLineage,
  InterfaceMode,
  PerspectiveSettings,
  ProjectDiagram,
  createDefaultProject,
  createEmptyDiagram,
  DIAGRAM_KIND_BY_TYPE,
  ensureProjectMigrated,
  getActiveDiagram,
  isProject,
  MAX_DIAGRAMS_PER_TYPE,
  SupportedDiagramType,
  toUMLDiagramType,
} from '../../types/project';
import {
  localStorageDeployLinkedRepoPrefix,
  localStorageGitHubLinkPrefix,
  localStorageGitHubPushedExportPrefix,
  localStorageLegacyGitHubAutoCommit,
  localStorageLegacyGitHubLinkedRepos,
  localStorageProjectPrefix,
  localStorageLatestProject,
  localStorageProjectsList,
} from '../../constants/constant';
import { clearStoredConversation, clearStoredConversations } from './assistantStorage';
import { clearProjectRunRecords } from './specDrivenRunRecords';
import { clearProjectTestApp } from './testAppStorage';
import { checkLocalStorageQuota } from './localStorageQuota';
import { nextDiagramTitle } from '../../utils/diagramTitles';
import { deleteProjectTrace } from '../../traceability/traceStore';
import { removeAgentChanges } from './agentChangeMarks';

export class ProjectStorageRepository {

  // ── Write coalescing ────────────────────────────────────────────────────
  // Multiple async thunks may call saveProject in quick succession.
  // Although localStorage is synchronous, reentrant calls (e.g. from
  // notifyChange listeners that trigger another save) could interleave.
  // We use a simple flag to detect reentrant writes and coalesce them:
  // the latest project snapshot wins.

  private static isWriting = false;
  private static pendingProject: BesserProject | null = null;

  // ── Change notification mechanism ──────────────────────────────────────
  // Editors (GrapesJS, Quantum, etc.) write directly to localStorage for
  // performance. This listener pattern lets Redux stay in sync without
  // those editors needing to know about the store.

  private static changeListeners: Array<() => void> = [];

  /**
   * Monotonically increasing counter bumped on every write.
   * Consumers can compare against a cached value to detect real changes
   * and avoid redundant Redux dispatches.
   */
  static revision = 0;

  /**
   * When > 0, notifyChange() is suppressed.  Used by Redux thunks that
   * already update the store themselves (via saveProject inside a thunk
   * whose fulfilled handler writes to Redux).  Avoids a redundant
   * syncProjectFromStorage dispatch after every thunk-driven save.
   */
  private static suppressDepth = 0;

  /**
   * Execute `fn` without firing change listeners.  Calls can nest safely.
   *
   * Usage (in workspaceSlice reducers that call saveProject):
   *   ProjectStorageRepository.withoutNotify(() => {
   *     ProjectStorageRepository.saveProject(project);
   *   });
   */
  static withoutNotify(fn: () => void): void {
    this.suppressDepth += 1;
    try {
      fn();
    } finally {
      this.suppressDepth -= 1;
    }
  }

  /**
   * Register a callback that fires after any project write operation.
   * Returns an unsubscribe function.
   */
  static onProjectChange(listener: () => void): () => void {
    this.changeListeners.push(listener);
    return () => {
      this.changeListeners = this.changeListeners.filter(l => l !== listener);
    };
  }

  private static notifyChange(): void {
    if (this.suppressDepth > 0) return;
    this.revision += 1;
    for (const listener of this.changeListeners) {
      try {
        listener();
      } catch (e) {
        console.error('[ProjectStorageRepository] Change listener error:', e);
      }
    }
  }

  // Save complete project (diagrams included)
  static saveProject(project: BesserProject): void {
    // Coalesce reentrant / rapid-fire writes: if a save is already in
    // progress, queue the latest snapshot and return immediately.
    if (ProjectStorageRepository.isWriting) {
      ProjectStorageRepository.pendingProject = project;
      return;
    }

    ProjectStorageRepository.isWriting = true;
    const write = () => {
      const projectKey = `${localStorageProjectPrefix}${project.id}`;
      localStorage.setItem(projectKey, JSON.stringify(project));

      // Update latest project pointer
      localStorage.setItem(localStorageLatestProject, project.id);

      // Update projects list
      this.updateProjectsList(project.id);
    };
    const isQuotaError = (error: unknown) => error instanceof DOMException && error.name === 'QuotaExceededError';
    try {
      try {
        write();
      } catch (error) {
        if (!isQuotaError(error)) throw error;
        // The assistant conversations kept in this browser are the one thing
        // safe to drop: each project's text copy still restores its chat.
        clearStoredConversations();
        write();
      }
    } catch (error) {
      console.error('Error saving project:', error);
      // Say what actually went wrong: a full browser store is the one failure
      // the user can fix themselves, and a bare "Failed to save project" hides it.
      if (isQuotaError(error)) {
        throw new Error(
          'Browser storage is full, so the project could not be saved. ' +
          'Export it and delete unused projects to free space.',
        );
      }
      throw new Error('Failed to save project');
    } finally {
      ProjectStorageRepository.isWriting = false;

      // Process any write that arrived while we were busy
      if (ProjectStorageRepository.pendingProject) {
        const pending = ProjectStorageRepository.pendingProject;
        ProjectStorageRepository.pendingProject = null;
        ProjectStorageRepository.saveProject(pending);
      }
    }

    // Notify listeners (Redux sync, etc.)
    this.notifyChange();

    // Check localStorage quota and warn if approaching limit
    checkLocalStorageQuota();
  }
  
  // Load complete project by ID
  static loadProject(projectId: string): BesserProject | null {
    try {
      const projectKey = `${localStorageProjectPrefix}${projectId}`;
      const projectData = localStorage.getItem(projectKey);
      
      if (!projectData) {
        console.warn(`Project not found: ${projectId}`);
        return null;
      }
      
      const project = JSON.parse(projectData);
      
      if (!isProject(project)) {
        console.warn(`Invalid project structure: ${projectId}`);
        return null;
      }

      return ensureProjectMigrated(project);
    } catch (error) {
      console.error('Error loading project:', error);
      return null;
    }
  }
  
  /** Id of the project the user last had open, or null. */
  static getLatestProjectId(): string | null {
    return localStorage.getItem(localStorageLatestProject);
  }

  static setLatestProjectId(projectId: string): void {
    localStorage.setItem(localStorageLatestProject, projectId);
  }

  // Get current active project
  static getCurrentProject(): BesserProject | null {
    const latestProjectId = this.getLatestProjectId();
    if (!latestProjectId) {
      return null;
    }
    
    return this.loadProject(latestProjectId);
  }
  
  // Get all projects (metadata only for performance)
  static getAllProjects(): Array<Pick<BesserProject, 'id' | 'name' | 'description' | 'owner' | 'createdAt'>> {
    const projectIds = this.getProjectsList();
    const projects: Array<Pick<BesserProject, 'id' | 'name' | 'description' | 'owner' | 'createdAt'>> = [];
    
    for (const id of projectIds) {
      const project = this.loadProject(id);
      if (project) {
        projects.push({
          id: project.id,
          name: project.name,
          description: project.description,
          owner: project.owner,
          createdAt: project.createdAt,
        });
      }
    }
    
    // Sort by creation date (newest first)
    return projects.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }
  
  // Create and save new project
  static createNewProject(
    name: string,
    description: string,
    owner: string,
    perspectives?: PerspectiveSettings,
    preferredInterface?: InterfaceMode,
    initialDiagramType?: SupportedDiagramType,
  ): BesserProject {
    const project = createDefaultProject(name, description, owner, perspectives, preferredInterface, initialDiagramType);
    this.saveProject(project);
    return project;
  }
  
  // Update specific diagram within project
  static updateDiagram(projectId: string, diagramType: SupportedDiagramType, diagram: ProjectDiagram, diagramIndex?: number): boolean {
    const project = this.loadProject(projectId);
    if (!project) {
      console.error(`Project not found: ${projectId}`);
      return false;
    }

    const index = diagramIndex ?? (project.currentDiagramIndices[diagramType] ?? 0);
    const diagrams = project.diagrams[diagramType];

    if (index < 0 || index >= diagrams.length) {
      console.error(`Diagram index ${index} out of bounds for ${diagramType}`);
      return false;
    }

    diagrams[index] = {
      ...diagram,
      lastUpdate: new Date().toISOString(),
    };

    this.saveProject(project);
    return true;
  }
  
  // Switch active diagram type
  static switchDiagramType(projectId: string, newType: SupportedDiagramType): ProjectDiagram | null {
    const project = this.loadProject(projectId);
    if (!project) {
      console.error(`Project not found: ${projectId}`);
      return null;
    }

    project.currentDiagramType = newType;
    this.saveProject(project);

    return getActiveDiagram(project, newType);
  }
  
  // Add a new diagram to a type (returns index, or null if at limit)
  static addDiagram(
    projectId: string,
    diagramType: SupportedDiagramType,
    title?: string,
    /** Set on hook-driven derivations; absent on user-created diagrams. */
    derivedFrom?: DiagramLineage,
  ): { index: number; diagram: ProjectDiagram } | null {
    const project = this.loadProject(projectId);
    if (!project) {
      return null;
    }

    const diagrams = project.diagrams[diagramType];
    if (diagrams.length >= MAX_DIAGRAMS_PER_TYPE) {
      return null;
    }

    const umlType = toUMLDiagramType(diagramType);
    const kind = DIAGRAM_KIND_BY_TYPE[diagramType];

    // Pick a title that doesn't collide with an existing one (case-insensitive).
    // If the caller passed a title, start from it and append " 2", " 3", ... on
    // collision so templates / duplicate actions keep working. If no title,
    // use nextDiagramTitle (already unique). Bounded by MAX_DIAGRAMS_PER_TYPE
    // so pathological states can't infinite-loop.
    const existingTitles = new Set(diagrams.map((d) => d.title.trim().toLowerCase()));
    const baseTitle = title || nextDiagramTitle(diagramType, diagrams.map((d) => d.title));
    let uniqueTitle = baseTitle;
    if (existingTitles.has(uniqueTitle.trim().toLowerCase())) {
      const maxAttempts = MAX_DIAGRAMS_PER_TYPE + 1;
      for (let attempt = 2; attempt <= maxAttempts + 1; attempt += 1) {
        const candidate = `${baseTitle} ${attempt}`;
        if (!existingTitles.has(candidate.trim().toLowerCase())) {
          uniqueTitle = candidate;
          break;
        }
      }
      if (existingTitles.has(uniqueTitle.trim().toLowerCase())) {
        return null;
      }
    }
    const diagram = createEmptyDiagram(uniqueTitle, umlType, kind);

    // Populate default cross-references for diagram types that need them
    if (diagramType === 'GUINoCodeDiagram' || diagramType === 'ObjectDiagram') {
      const refs: Partial<Record<SupportedDiagramType, string>> = {};
      const classDiagrams = project.diagrams.ClassDiagram;
      if (classDiagrams.length > 0) {
        refs.ClassDiagram = classDiagrams[0].id;
      }
      if (diagramType === 'GUINoCodeDiagram') {
        const agentDiagrams = project.diagrams.AgentDiagram;
        if (agentDiagrams.length > 0) {
          refs.AgentDiagram = agentDiagrams[0].id;
        }
      }
      if (Object.keys(refs).length > 0) {
        diagram.references = refs;
      }
    }

    if (derivedFrom) {
      diagram.derivedFrom = derivedFrom;
    }

    diagrams.push(diagram);
    const newIndex = diagrams.length - 1;
    project.currentDiagramIndices[diagramType] = newIndex;

    this.saveProject(project);
    return { index: newIndex, diagram };
  }

  // Remove a diagram by index (cannot remove the last one).
  // Cleans up dangling ID-based references on all other diagrams.
  static removeDiagram(projectId: string, diagramType: SupportedDiagramType, diagramIndex: number): boolean {
    const project = this.loadProject(projectId);
    if (!project) {
      return false;
    }

    const diagrams = project.diagrams[diagramType];
    if (diagrams.length <= 1 || diagramIndex < 0 || diagramIndex >= diagrams.length) {
      return false;
    }

    const deletedId = diagrams[diagramIndex].id;
    diagrams.splice(diagramIndex, 1);

    // Adjust active index
    const currentIndex = project.currentDiagramIndices[diagramType];
    if (currentIndex >= diagrams.length) {
      project.currentDiagramIndices[diagramType] = diagrams.length - 1;
    } else if (currentIndex > diagramIndex) {
      project.currentDiagramIndices[diagramType] = currentIndex - 1;
    }

    // Clean up dangling references: any diagram referencing the deleted ID
    // gets its reference reset to the first diagram of that type.
    const fallbackId = diagrams[0]?.id;
    for (const type of ALL_DIAGRAM_TYPES) {
      for (const d of project.diagrams[type]) {
        if (d.references?.[diagramType] === deletedId) {
          d.references[diagramType] = fallbackId;
        }
      }
    }

    // `derivedFrom` on other diagrams is deliberately left pointing at the
    // deleted id: DiagramTabs renders the "source diagram deleted" badge from
    // it. The deleted diagram's own element-lineage sidecar is garbage now.
    if (project.elementLineage) {
      delete project.elementLineage[deletedId];
    }

    this.saveProject(project);
    return true;
  }

  // Update a diagram's cross-references (ID-based)
  static updateDiagramReferences(
    projectId: string,
    diagramType: SupportedDiagramType,
    diagramIndex: number,
    references: Partial<Record<SupportedDiagramType, string>>,
  ): boolean {
    const project = this.loadProject(projectId);
    if (!project) return false;

    const diagrams = project.diagrams[diagramType];
    if (diagramIndex < 0 || diagramIndex >= diagrams.length) return false;

    diagrams[diagramIndex] = {
      ...diagrams[diagramIndex],
      references: { ...diagrams[diagramIndex].references, ...references },
    };

    this.saveProject(project);
    return true;
  }

  // Switch active diagram index within a type
  static switchDiagramIndex(projectId: string, diagramType: SupportedDiagramType, index: number): ProjectDiagram | null {
    const project = this.loadProject(projectId);
    if (!project) {
      return null;
    }

    const diagrams = project.diagrams[diagramType];
    if (index < 0 || index >= diagrams.length) {
      return null;
    }

    project.currentDiagramIndices[diagramType] = index;
    this.saveProject(project);
    return diagrams[index];
  }

  // Delete project
  static deleteProject(projectId: string): void {
    try {
      // Remove project data
      const projectKey = `${localStorageProjectPrefix}${projectId}`;
      localStorage.removeItem(projectKey);

      // Update projects list
      const projectsList = this.getProjectsList();
      const updatedList = projectsList.filter(id => id !== projectId);
      localStorage.setItem(localStorageProjectsList, JSON.stringify(updatedList));

      // Clear latest project if it was deleted
      const latestProjectId = localStorage.getItem(localStorageLatestProject);
      if (latestProjectId === projectId) {
        localStorage.removeItem(localStorageLatestProject);
      }

      // Clean up GitHub-related metadata for this project
      this.cleanupGitHubMetadata(projectId);
      clearStoredConversation(projectId);
      clearProjectRunRecords(projectId);
      removeAgentChanges(projectId);

      // The project's trace is stored under its own key
      deleteProjectTrace(projectId);
      // The test app itself expires on the app host.
      clearProjectTestApp(projectId);

      // Notify listeners (Redux sync, etc.)
      this.notifyChange();

      // console.log('Project deleted successfully:', projectId);
    } catch (error) {
      console.error('Error deleting project:', error);
      throw new Error('Failed to delete project');
    }
  }

  /**
   * Remove orphaned GitHub metadata entries for a deleted project.
   * Cleans up besser_github_linked_repos, besser_github_auto_commit,
   * and besser_deploy_linked_ keys.
   */
  private static cleanupGitHubMetadata(projectId: string): void {
    // Clean up linked repos entry
    try {
      const linkedReposRaw = localStorage.getItem(localStorageLegacyGitHubLinkedRepos);
      if (linkedReposRaw) {
        const links = JSON.parse(linkedReposRaw);
        if (links && typeof links === 'object' && projectId in links) {
          delete links[projectId];
          localStorage.setItem(localStorageLegacyGitHubLinkedRepos, JSON.stringify(links));
        }
      }
    } catch {
      // If data is corrupt, remove the entire key to prevent further issues
      localStorage.removeItem(localStorageLegacyGitHubLinkedRepos);
    }

    // Clean up auto-commit settings entry
    try {
      const autoCommitRaw = localStorage.getItem(localStorageLegacyGitHubAutoCommit);
      if (autoCommitRaw) {
        const settings = JSON.parse(autoCommitRaw);
        if (settings && typeof settings === 'object' && projectId in settings) {
          delete settings[projectId];
          localStorage.setItem(localStorageLegacyGitHubAutoCommit, JSON.stringify(settings));
        }
      }
    } catch {
      localStorage.removeItem(localStorageLegacyGitHubAutoCommit);
    }

    // Clean up deploy linked repo entries (per-project keys). The bare key is
    // the legacy Render webapp link; ``_github`` is the Spec-Driven Agent "Push to
    // GitHub" link, kept separate so it never collides with Render targets.
    localStorage.removeItem(`${localStorageDeployLinkedRepoPrefix}${projectId}`);
    localStorage.removeItem(`${localStorageDeployLinkedRepoPrefix}${projectId}_github`);
    localStorage.removeItem(`${localStorageGitHubLinkPrefix}${projectId}`);
    localStorage.removeItem(`${localStorageGitHubPushedExportPrefix}${projectId}`);
  }
  
  // Helper: Update projects list
  private static updateProjectsList(projectId: string): void {
    const existingList = this.getProjectsList();
    if (!existingList.includes(projectId)) {
      existingList.push(projectId);
      localStorage.setItem(localStorageProjectsList, JSON.stringify(existingList));
    }
  }
  
  // Helper: Get projects list
  private static getProjectsList(): string[] {
    const listData = localStorage.getItem(localStorageProjectsList);
    if (listData) {
      try {
        return JSON.parse(listData) as string[];
      } catch {
        return [];
      }
    }
    return [];
  }
  
}
