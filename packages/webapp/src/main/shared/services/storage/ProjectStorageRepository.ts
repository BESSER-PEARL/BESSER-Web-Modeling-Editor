import { isV3Format } from '@besser/wme';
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
  diagramHasContent,
  ensureProjectMigrated,
  getActiveDiagram,
  isProject,
  isUMLModel,
  MAX_DIAGRAMS_PER_TYPE,
  PROJECT_SCHEMA_VERSION,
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
import i18n from '../../i18n';
import { reportError } from '../errors/reportError';
import { clearStoredConversation, clearStoredConversations } from './assistantStorage';
import { clearProjectRunRecords } from './specDrivenRunRecords';
import { modelFingerprint, restampMigratedGitHubLink } from './projectGitHubLink';
import {
  LOCAL_STORAGE_WARNING_CHARS,
  checkLocalStorageQuota,
  getLocalStorageUsageChars,
  isQuotaExceededError,
  pageFullOfImages,
} from './localStorageQuota';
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
    try {
      const write = () => {
        const projectKey = `${localStorageProjectPrefix}${project.id}`;
        localStorage.setItem(projectKey, JSON.stringify(project));

        // Update latest project pointer
        localStorage.setItem(localStorageLatestProject, project.id);

        // Update projects list
        this.updateProjectsList(project.id);
      };
      try {
        write();
      } catch (error) {
        if (!isQuotaExceededError(error)) throw error;
        // Rollback copies must never cost the user their current work; next,
        // the assistant conversations kept in this browser are safe to drop:
        // each project's text copy still restores its chat.
        if (!this.evictV3Backups()) clearStoredConversations();
        try {
          write();
        } catch (retryError) {
          if (!isQuotaExceededError(retryError)) throw retryError;
          clearStoredConversations();
          write();
        }
      }
    } catch (error) {
      console.error('Error saving project:', error);
      // Say what actually went wrong: a full browser store is the one failure
      // the user can fix themselves, and a bare "Failed to save project" hides it.
      if (isQuotaExceededError(error)) {
        const pageWithImages = pageFullOfImages(project);
        const message = pageWithImages
          ? i18n.t('shared.storage.saveFailedImages', { page: pageWithImages })
          : i18n.t(
              'shared.storage.saveFailedFull',
              'Browser storage is full, so your changes could not be saved. Export your projects and delete the ones you no longer need.',
            );
        reportError(message, { toastId: 'localStorage-save-failed-full' });
        throw new Error(message);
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

      this.backupPreMigrationProject(projectId, projectData, project);
      // Taken before the migration, which rewrites the project in place.
      const storedFingerprint = this.needsMigration(project) ? modelFingerprint(project) : null;
      const migrated = ensureProjectMigrated(project);
      if (storedFingerprint !== null) restampMigratedGitHubLink(migrated, storedFingerprint);
      return migrated;
    } catch (error) {
      console.error('Error loading project:', error);
      return null;
    }
  }
  
  /** Whether loading this stored project changes its models or diagram set. */
  private static needsMigration(project: BesserProject): boolean {
    if (!(project.schemaVersion >= PROJECT_SCHEMA_VERSION)) return true;
    return Object.values(project.diagrams).some((entry) =>
      (Array.isArray(entry) ? entry : [entry]).some((d) => !!d && isV3Format(d.model, { projectModel: true })),
    );
  }

  /**
   * An editor older than 9.0, open in another tab, cannot read v4 models: it
   * shows a migrated diagram as empty and autosaves it back as an empty v3
   * model. Given such a save (`storedJson`) and this tab's copy (`held`),
   * returns the saved project with `held`'s diagram wherever the save brings a
   * v3 model for a diagram `held` has as a non-empty v4 model, or null when
   * there is none (the save can be taken as it is).
   */
  static keepMigratedDiagrams(storedJson: string, held: BesserProject): BesserProject | null {
    let incoming: unknown;
    try {
      incoming = JSON.parse(storedJson);
    } catch {
      return null;
    }
    if (!isProject(incoming) || incoming.id !== held.id) return null;
    const keep = new Map<string, ProjectDiagram>();
    for (const type of ALL_DIAGRAM_TYPES) {
      const entry: unknown = incoming.diagrams[type];
      for (const diagram of (Array.isArray(entry) ? entry : [entry]) as Array<ProjectDiagram | undefined>) {
        if (!diagram || !isV3Format(diagram.model, { projectModel: true })) continue;
        const ours = held.diagrams[type]?.find((d) => d.id === diagram.id);
        if (ours && isUMLModel(ours.model) && diagramHasContent(ours)) keep.set(diagram.id, ours);
      }
    }
    if (keep.size === 0) return null;
    const merged = ensureProjectMigrated(incoming);
    for (const type of ALL_DIAGRAM_TYPES) {
      merged.diagrams[type] = merged.diagrams[type].map((d) => keep.get(d.id) ?? d);
    }
    return merged;
  }

  /**
   * Key of a project's pre-migration copy: the exact JSON the old (v3) editor
   * stored, kept so a rollback to that editor can restore it. Restore
   * procedure: docs/source/webapp/local-projects.rst ("Rolling back").
   */
  static v3BackupKey(projectId: string): string {
    return `${localStorageProjectPrefix}${projectId}_v3backup`;
  }

  // Written once, the first time a project holding v3 models is loaded, and
  // never overwritten (a later load may see an old editor's empty v3 save).
  // Skipped when it would push storage near its quota: a backup must never
  // take the space the user's own saves need.
  private static backupPreMigrationProject(projectId: string, raw: string, project: BesserProject): void {
    const key = this.v3BackupKey(projectId);
    if (localStorage.getItem(key) !== null) return;
    const hasV3Model = Object.values(project.diagrams).some((entry) =>
      (Array.isArray(entry) ? entry : [entry]).some((d) => !!d && isV3Format(d.model, { projectModel: true })),
    );
    if (!hasV3Model) return;
    if (getLocalStorageUsageChars() + key.length + raw.length > LOCAL_STORAGE_WARNING_CHARS) {
      console.warn(`[ProjectStorageRepository] Storage is nearly full; skipping the pre-migration backup of ${projectId}.`);
      return;
    }
    try {
      localStorage.setItem(key, raw);
    } catch (error) {
      console.warn(`[ProjectStorageRepository] Could not back up project ${projectId} before migration:`, error);
    }
  }

  /** Remove every pre-migration backup; true when there was one to remove. */
  private static evictV3Backups(): boolean {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(localStorageProjectPrefix) && key.endsWith('_v3backup')) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
    if (keys.length > 0) console.warn(`[ProjectStorageRepository] Storage full: removed ${keys.length} pre-migration backup(s).`);
    return keys.length > 0;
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
  
  /** The project exactly as stored: not migrated, so nothing is written (no pre-migration backup). */
  static readStoredProject(projectId: string): BesserProject | null {
    try {
      const project = JSON.parse(localStorage.getItem(`${localStorageProjectPrefix}${projectId}`) ?? 'null');
      return isProject(project) ? project : null;
    } catch {
      return null;
    }
  }

  // Get all projects (metadata only for performance)
  static getAllProjects(): Array<Pick<BesserProject, 'id' | 'name' | 'description' | 'owner' | 'createdAt'>> {
    const projectIds = this.getProjectsList();
    const projects: Array<Pick<BesserProject, 'id' | 'name' | 'description' | 'owner' | 'createdAt'>> = [];
    
    // Metadata straight from the stored JSON: `loadProject` migrates and backs
    // up v3 projects, which only a project the user opens should pay for.
    for (const id of projectIds) {
      const project = this.readStoredProject(id);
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

  /** Update a diagram wherever its tab is now; false when it was deleted. */
  static updateDiagramById(projectId: string, diagramType: SupportedDiagramType, diagram: ProjectDiagram): boolean {
    const index = this.loadProject(projectId)?.diagrams[diagramType].findIndex((d) => d.id === diagram.id) ?? -1;
    return index >= 0 && this.updateDiagram(projectId, diagramType, diagram, index);
  }

  // Switch active diagram type
  static switchDiagramType(projectId: string, newType: SupportedDiagramType, index?: number): ProjectDiagram | null {
    const project = this.loadProject(projectId);
    if (!project) {
      console.error(`Project not found: ${projectId}`);
      return null;
    }

    if (index !== undefined) {
      if (!project.diagrams[newType][index]) return null;
      project.currentDiagramIndices[newType] = index;
    }
    project.currentDiagramType = newType;
    this.saveProject(project);

    return getActiveDiagram(project, newType) ?? null;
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
      localStorage.removeItem(this.v3BackupKey(projectId));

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
