import { Dispatch, SetStateAction, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { requestAssistantOpenOnLoad } from '../../shared/services/storage/assistantStorage';
import {
  clearBumlImportIntent,
  readBumlImportIntent,
  readContinueFromGithubIntent,
} from '../../shared/services/storage/githubStorage';
import { useGitHubBumlImport } from '../../features/import/useGitHubBumlImport';
import { notifyError } from '../../shared/services/errors/reportError';
import { trackInterfaceChoice } from '../../shared/services/analytics/interfaceChoice';
import { track, trackFailure } from '../../shared/services/analytics/events';

const KNOWN_ROUTES = [
  '/',
  '/project-settings',
  '/agent-config',
  '/agent-personalization',
  '/agent-personalization-2',
];

interface UseProjectBootstrapOptions {
  hasProject: boolean;
  loadProject: (projectId: string) => Promise<void>;
  pathname: string;
}

interface UseProjectBootstrapResult {
  showProjectHub: boolean;
  setShowProjectHub: Dispatch<SetStateAction<boolean>>;
}

export const useProjectBootstrap = ({
  hasProject,
  loadProject,
  pathname,
}: UseProjectBootstrapOptions): UseProjectBootstrapResult => {
  const [showProjectHub, setShowProjectHub] = useState(false);
  const [hasCheckedForProject, setHasCheckedForProject] = useState(false);
  const bootstrapStartedRef = useRef(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const { importFromGitHub, isLoading: isGitHubImportLoading } = useGitHubBumlImport();
  const hasTokenInUrl = !KNOWN_ROUTES.includes(pathname);

  // Captured once at mount: was the user mid-"Continue from GitHub" when they
  // were bounced through the GitHub OAuth redirect? If so, keep the Project Hub
  // OPEN on return (even when a latest project loads) so the hub can jump the
  // user straight to the repo picker. The ProjectHubDialog consumes-and-clears
  // the flag; this ref keeps the intent for the lifetime of this load only.
  const continueFromGithubReopenRef = useRef<boolean>(readContinueFromGithubIntent() !== null);

  // The B-UML file to import, read once on mount — not reactively — to avoid
  // re-triggers: ?buml=, else the link a ?buml= import saved before it left
  // for GitHub's sign-in (a private repository's file), which resumes it.
  const [bumlImport] = useState<{ url: string; resumed: boolean } | null>(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('buml');
    if (fromUrl) return { url: fromUrl, resumed: false };
    const saved = readBumlImportIntent();
    return saved ? { url: saved, resumed: true } : null;
  });
  const bumlImportStartedRef = useRef(false);
  // True while that import runs: the hub stays closed, the imported project opens.
  const bumlImportActiveRef = useRef<boolean>(bumlImport !== null);
  const hasProjectRef = useRef(hasProject);
  hasProjectRef.current = hasProject;

  useEffect(() => {
    const checkForLatestProject = async () => {
      if (hasCheckedForProject) {
        return;
      }
      if (bootstrapStartedRef.current) {
        return;
      }
      bootstrapStartedRef.current = true;

      if (hasTokenInUrl) {
        setShowProjectHub(false);
        setHasCheckedForProject(true);
        return;
      }

      const latestProjectId = ProjectStorageRepository.getLatestProjectId();

      if (latestProjectId) {
        try {
          await loadProject(latestProjectId);
          track('project_opened', { source: 'startup' });
          setShowProjectHub(false);
        } catch (error) {
          trackFailure('project_open_failed', error, { source: 'startup' });
          setShowProjectHub(!bumlImportActiveRef.current);
        }
      } else {
        setShowProjectHub(!bumlImportActiveRef.current);
      }

      // Returning from the GitHub OAuth redirect mid-"Continue from GitHub":
      // force the hub open (overriding the latest-project close above) so the
      // hub can resume on the repo picker.
      if (continueFromGithubReopenRef.current) {
        setShowProjectHub(true);
      }

      setHasCheckedForProject(true);
    };

    checkForLatestProject().catch(notifyError('Loading latest project'));
  }, [loadProject, hasCheckedForProject, hasTokenInUrl]);

  // ?agentic / ?mode=agent → the user should land in the editor with the
  // assistant drawer open. Flag it once at mount; WorkspaceShell consumes it
  // when a project is present. New agentic projects created through the hub set
  // the same flag from ProjectHubDialog; this covers the existing-project case
  // where no creation flow runs. Read once — not reactively.
  const agenticUrlRef = useRef<boolean>(
    (() => {
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.has('agentic')) {
          const v = params.get('agentic');
          if (v === null || v === '' || v === 'true' || v === '1') {
            return true;
          }
        }
        return params.get('mode') === 'agent';
      } catch {
        return false;
      }
    })(),
  );
  useEffect(() => {
    if (!agenticUrlRef.current) {
      return;
    }
    trackInterfaceChoice('agent', 'url');
    requestAssistantOpenOnLoad();
  }, []);

  useEffect(() => {
    if (!bumlImport || bumlImportStartedRef.current) {
      return;
    }
    bumlImportStartedRef.current = true;
    // Cleared before the import starts: a sign-in that fails again cannot loop.
    clearBumlImportIntent();

    // Remove ?buml= from URL immediately to prevent any re-triggers
    if (!bumlImport.resumed) {
      const url = new URL(window.location.href);
      url.searchParams.delete('buml');
      window.history.replaceState({}, '', url.toString());
    }

    importFromGitHub(bumlImport.url, { resumed: bumlImport.resumed })
      .then((outcome) => {
        // Leaving for GitHub's sign-in: keep the hub closed until the page goes.
        if (outcome === 'signing-in') return;
        bumlImportActiveRef.current = false;
        if (outcome === 'failed' && !hasProjectRef.current) setShowProjectHub(true);
      })
      .catch((error) => {
        bumlImportActiveRef.current = false;
        notifyError('Importing B-UML project')(error);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Track whether a project was previously loaded so we only react to the
  // null ↔ non-null transition, not to every autosave of the project.
  const hadProjectRef = useRef<boolean>(hasProject);

  useEffect(() => {
    if (!hasCheckedForProject) {
      return;
    }

    if (hasTokenInUrl) {
      setShowProjectHub(false);
      hadProjectRef.current = hasProject;
      return;
    }

    if (hasProject !== hadProjectRef.current) {
      // Don't let the latest-project load slam the hub shut when the user is
      // returning to finish a "Continue from GitHub" — the hub owns its own
      // close (the repo picker's Continue / Cancel).
      if (!continueFromGithubReopenRef.current) {
        setShowProjectHub(!hasProject);
      }
      hadProjectRef.current = hasProject;
    }
  }, [hasProject, hasCheckedForProject, hasTokenInUrl]);

  return {
    showProjectHub,
    setShowProjectHub,
  };
};
