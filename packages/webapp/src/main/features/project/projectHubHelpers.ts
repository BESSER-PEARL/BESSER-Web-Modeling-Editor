import { InterfaceMode, PerspectiveSettings, SupportedDiagramType } from '../../shared/types/project';
import { PERSPECTIVES, perspectivesFromDiagramList } from '../../shared/perspectives';

export type ProjectHubStep = 'welcome' | 'start' | 'create' | 'import' | 'spreadsheet' | 'open' | 'github';

/**
 * Per-link interface override read from the URL for this load only (never
 * persisted). `?agentic` / `?agentic=true` / `?mode=agent` open straight into
 * the agentic flow; `?mode=model` forces the modelling flow. Wins over the
 * stored "Remember my choice" default.
 */
export const readUrlInterfaceOverride = (): InterfaceMode | null => {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.has('agentic')) {
      const v = params.get('agentic');
      if (v === null || v === '' || v === 'true' || v === '1') {
        return 'agent';
      }
    }
    const mode = params.get('mode');
    if (mode === 'agent') return 'agent';
    if (mode === 'model') return 'model';
    return null;
  } catch {
    return null;
  }
};

export const defaultForm = {
  name: 'New_Project',
  description: '',
  owner: 'BESSER User',
};

// Default to "Show All" so the create-project flow preserves the prior default
// of all-diagrams-visible when the user doesn't pick a perspective explicitly.
export const DEFAULT_PERSPECTIVE_KEY = 'all';

// Apply a perspective preset at project-creation time. We can't reuse
// `applyPerspectivePresetThunk` here because the project doesn't exist yet —
// that thunk mutates `currentProject`, but in this flow there is no current
// project to mutate. Instead we compute the preset and pass it through
// `createProjectThunk` so the very first persisted state already has the
// chosen perspective. Keep this in lockstep with `applyPerspectivePresetThunk`
// (workspaceSlice.ts) so the two paths don't drift in how they map a preset
// key to a `PerspectiveSettings` map.
export const resolvePerspectives = (key: string): PerspectiveSettings | undefined => {
  const preset = PERSPECTIVES.find((p) => p.key === key);
  return preset ? perspectivesFromDiagramList(preset.diagrams) : undefined;
};

// The diagram a project created with the preset opens on (Multi-Agent → BPMN).
// Without one, createDefaultProject picks the first visible type in sidebar
// order, so the project never opens on a diagram hidden from the sidebar.
export const resolveEntryDiagram = (key: string): SupportedDiagramType | undefined =>
  PERSPECTIVES.find((p) => p.key === key)?.entryDiagram;

export const readableFileSize = (bytes: number): string => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};
