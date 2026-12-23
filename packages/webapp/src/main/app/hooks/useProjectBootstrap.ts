import { Dispatch, SetStateAction, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import { ProjectStorageRepository } from '../../shared/services/storage/ProjectStorageRepository';
import { requestAssistantOpenOnLoad } from '../../shared/services/storage/assistantStorage';
import {
  clearBumlImportIntent,
  readBumlImportIntent,
  readContinueFromGithubIntent,
} from '../../shared/services/storage/githubStorage';
import { useGitHubBumlImport } from '../../features/import/useGitHubBumlImport';
import { findTemplateType } from '../../features/project/templateIds';
import i18n from '../../shared/i18n';
import { notifyError, reportError } from '../../shared/services/errors/reportError';
import { trackInterfaceChoice } from '../../shared/services/analytics/interfaceChoice';
import { track, trackFailure } from '../../shared/services/analytics/events';

const KNOWN_ROUTES = [
  '/',
  '/project-settings',
  '/agent-config',
  '/agent-personalization',
  '/agent-personalization-2',
];

/** Remove a parameter that was acted on from the address, so a reload does not act on it again. */
const dropUrlParam = (name: string): void => {
  const url = new URL(window.location.href);
  url.searchParams.delete(name);
  window.history.replaceState({}, '', url.toString());
};

/** Open the example a `?template=<id>` link names, as a new project. False, with a message, when it cannot. */
const openTemplateLink = async (id: string, loadProject: (projectId: string) => Promise<void>): Promise<boolean> => {
  const type = findTemplateType(id);
  if (!type) {
    track('project_creation_failed', { via: 'template', reason: 'not_found' });
    toast.info(i18n.t('project.templates.toasts.unknownLink'));
    return false;
  }
  try {
    const { openTemplateAsProject } = await import('../../features/project/openTemplateAsProject');
    await openTemplateAsProject(type, loadProject);
    return true;
  } catch (error) {
    const reason = error instanceof Error ? error.message : i18n.t('project.templates.unknownError');
    reportError(i18n.t('project.templates.toasts.loadFailed', { error: reason }), { error });
    return false;
  }
};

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
  // The example of a ?template= link, read once on mount too.
  const [templateLink] = useState(() => new URLSearchParams(window.location.search).get('template'));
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

      if (templateLink !== null) {
        dropUrlParam('template');
        if (await openTemplateLink(templateLink, loadProject)) {
          setHasCheckedForProject(true);
          return;
        }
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
  }, [loadProject, hasCheckedForProject, hasTokenInUrl, templateLink]);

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
    if (!bumlImport.resumed) dropUrlParam('buml');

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
