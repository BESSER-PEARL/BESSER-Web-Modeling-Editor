import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { reportError } from '../../../shared/services/errors/reportError';
import { createPullRequest } from '../../../shared/api/github';
import { useGitHubAuth } from '../../../shared/hooks/useGitHubAuth';
import { type DeploymentTarget } from '../../../features/github/hooks/useGitHubRepo';
import { type DeployToRenderResult, useRenderDeploy } from '../../../features/deploy/hooks/useRenderDeploy';
import { LocalStorageRepository } from '../../../shared/services/storage/local-storage-repository';
import { ProjectStorageRepository } from '../../../shared/services/storage/ProjectStorageRepository';
import {
  getProjectGitHubLink,
  markProjectGitHubSynced,
  setPendingGitHubChange,
} from '../../../shared/services/storage/projectGitHubLink';
import type { BesserProject } from '../../../shared/types/project';
import { elapsedMs, errorProperties, track } from '../../../shared/services/analytics/events';
import {
  buildPersonalizationMapping,
  hasPersonalizationVariants,
  type PersonalizationMappingEntry,
} from '../../../features/deploy/utils/agentPersonalizationPayload';
import {
  restoreBaseAgentModels,
  stripAgentConfigToSystem,
} from '../../../features/deploy/utils/restoreBaseAgentModels';
import { sanitizeRepoName } from '../../../shared/utils/validation';
import { collectPersonalizationConflicts } from '../../../shared/utils/validate-user-profile-personalization';
import type { UMLModel } from '@besser/wme';

const hasWebAppDeploymentInputs = (project: BesserProject | null): boolean => {
  if (!project) return false;
  const hasClassDiagram = project.diagrams.ClassDiagram.some((diagram) => Boolean(diagram?.model));
  const hasGuiDiagram = project.diagrams.GUINoCodeDiagram.some((diagram) => Boolean(diagram?.model));
  return hasClassDiagram && hasGuiDiagram;
};

const hasAgentDeploymentInputs = (project: BesserProject | null): boolean => {
  if (!project) return false;
  return project.diagrams.AgentDiagram.some((diagram) => {
    if (!diagram?.model || typeof diagram.model !== 'object') return false;
    const modelWithNodes = diagram.model as { nodes?: unknown[] };
    return Array.isArray(modelWithNodes.nodes) && modelWithNodes.nodes.length > 0;
  });
};

const defaultRepoNameForTarget = (projectName: string, target: DeploymentTarget): string => {
  const baseName = sanitizeRepoName(projectName || '');
  if (target === 'agent') {
    if (!baseName) return 'besser-agent';
    return baseName.endsWith('-agent') ? baseName : `${baseName}-agent`;
  }
  return baseName || 'besser-webapp';
};

const isOwnedBy = (repo: { owner: string } | null, username: string): boolean =>
  repo?.owner.toLowerCase() === username.toLowerCase();

/** Where the last deploy of another account is kept once a second account deploys the project. */
const targetOfAccount = (target: DeploymentTarget, username: string): string => `${target}@${username.toLowerCase()}`;

/** The last deploy of the signed-in user: a deploy always goes to their account, so another account's is not theirs. */
const deployedRepoOf = (projectId: string, target: DeploymentTarget, username: string | null | undefined) => {
  const deployed = LocalStorageRepository.getDeployLinkedRepo(projectId, target);
  if (!deployed || !username || isOwnedBy(deployed, username)) return deployed;
  return LocalStorageRepository.getDeployLinkedRepo(projectId, targetOfAccount(target, username));
};

// The repo an earlier deploy used, else, for the web app, the project's own repo when the
// signed-in user owns it: one repository per project and account.
const linkedRepoFor = (
  projectId: string,
  target: DeploymentTarget,
  username: string | null | undefined,
): { owner: string; repo: string } | null => {
  const deployed = deployedRepoOf(projectId, target, username);
  if (deployed || target !== 'webapp' || !username) return deployed;
  const link = getProjectGitHubLink(projectId);
  return link && isOwnedBy(link, username) ? { owner: link.owner, repo: link.repo } : null;
};

interface RepoName {
  owner: string;
  repo: string;
}

const isSameRepo = (a: RepoName | null, b: RepoName | null): boolean =>
  !!a && !!b && a.owner.toLowerCase() === b.owner.toLowerCase() && a.repo.toLowerCase() === b.repo.toLowerCase();

/** The commits a deploy to `repo` starts from: the project's last sync, and the last deploys. */
const deployBase = (projectId: string, target: DeploymentTarget, repo: RepoName | null) => {
  const link = getProjectGitHubLink(projectId);
  const deployed = deployedRepoOf(projectId, target, repo?.owner);
  return {
    baseCommitSha: isSameRepo(link, repo) ? link?.baseCommitSha : undefined,
    deployCommitShas: isSameRepo(deployed, repo)
      ? [deployed?.pendingDeployCommitSha, deployed?.deployCommitSha].filter((sha): sha is string => !!sha)
      : [],
  };
};

/**
 * Remember what a deploy pushed as the base of the next one. Always its own commit, which holds
 * `project` and nothing else: a merge also holds changes this browser has not loaded.
 */
const rememberDeploy = (
  project: BesserProject, target: DeploymentTarget, result: DeployToRenderResult, title: string,
): void => {
  const repo = { owner: result.owner, repo: result.repo_name };
  const isConflict = result.status === 'conflict';
  const previous = deployedRepoOf(project.id, target, repo.owner);
  const last = LocalStorageRepository.getDeployLinkedRepo(project.id, target);
  if (last && !isOwnedBy(last, repo.owner)) {
    LocalStorageRepository.setDeployLinkedRepo(project.id, targetOfAccount(target, last.owner), last);
  }
  LocalStorageRepository.setDeployLinkedRepo(project.id, target, {
    ...repo,
    branch: result.branch,
    ...(isConflict
      ? {
          deployCommitSha: isSameRepo(previous, repo) ? previous?.deployCommitSha : undefined,
          pendingDeployCommitSha: result.own_commit_sha,
        }
      : { deployCommitSha: result.own_commit_sha }),
  });
  const link = getProjectGitHubLink(project.id);
  if (!link || !isSameRepo(link, repo) || link.branch !== result.branch) return;
  if (!isConflict) {
    markProjectGitHubSynced(link, project, result.own_commit_sha);
  } else if (result.conflict_branch) {
    setPendingGitHubChange(project.id, {
      kind: 'conflict', branch: result.conflict_branch, title, createdAt: new Date().toISOString(),
    });
  }
};

const defaultDescriptionForTarget = (target: DeploymentTarget): string => (
  target === 'agent'
    ? 'Standalone agent generated by BESSER'
    : 'Web application generated by BESSER'
);

// Picks the deployment target to propose when the Deploy dialog opens.
// Prefers Standalone Agent when the user is currently on an Agent diagram —
// otherwise falls back to the first available target (Web App by default).
// Caller must ensure availableTargets is non-empty.
const preferredDeployTarget = (
  project: BesserProject | null,
  availableTargets: DeploymentTarget[],
): DeploymentTarget => {
  if (project?.currentDiagramType === 'AgentDiagram' && availableTargets.includes('agent')) {
    return 'agent';
  }
  return availableTargets[0];
};

interface UseDeploymentOptions {
  currentProject: BesserProject | null;
  isDeploymentAvailable: boolean;
}

export function useDeployment({ currentProject, isDeploymentAvailable }: UseDeploymentOptions) {
  const { t } = useTranslation();
  const {
    isAuthenticated,
    githubSession,
    username,
  } = useGitHubAuth();
  const { deployToRender, isDeploying: isDeployingToRender, deploymentResult } = useRenderDeploy();

  const [isDeployDialogOpen, setIsDeployDialogOpen] = useState(false);
  const [isDeployResultOpen, setIsDeployResultOpen] = useState(false);
  const [githubRepoName, setGithubRepoName] = useState('');
  const [githubRepoDescription, setGithubRepoDescription] = useState('');
  const [githubRepoPrivate, setGithubRepoPrivate] = useState(true);
  const [useExistingRepo, setUseExistingRepo] = useState(false);
  const [linkedRepo, setLinkedRepo] = useState<{ owner: string; repo: string } | null>(null);
  const [commitMessage, setCommitMessage] = useState('');
  const [deploymentTarget, setDeploymentTarget] = useState<DeploymentTarget>('webapp');
  const [includePersonalization, setIncludePersonalization] = useState(false);

  const showPersonalizationOption = useMemo(
    () => hasPersonalizationVariants(currentProject),
    [currentProject],
  );

  // If variants disappear (diagram switched, variants cleared), drop the toggle
  // so we never send a stale mapping to the backend.
  useEffect(() => {
    if (!showPersonalizationOption && includePersonalization) {
      setIncludePersonalization(false);
    }
  }, [showPersonalizationOption, includePersonalization]);

  const availableDeployTargets = useMemo<DeploymentTarget[]>(() => {
    const targets: DeploymentTarget[] = [];
    if (hasWebAppDeploymentInputs(currentProject)) {
      targets.push('webapp');
    }
    if (hasAgentDeploymentInputs(currentProject)) {
      targets.push('agent');
    }
    return targets;
  }, [currentProject]);

  // Reset linked repo state when project/target changes.
  useEffect(() => {
    if (currentProject) {
      const linked = linkedRepoFor(currentProject.id, deploymentTarget, username);
      setLinkedRepo(linked);
      setUseExistingRepo(!!linked);
    } else {
      setLinkedRepo(null);
      setUseExistingRepo(false);
    }
  }, [currentProject?.id, deploymentTarget, username]);

  const handleOpenDeployDialog = useCallback(() => {
    if (!isDeploymentAvailable) {
      toast.info(t('deploy.toasts.availableFor'));
      track('render_deploy_blocked', { reason: 'unavailable' });
      return;
    }
    if (!isAuthenticated) {
      toast.info(t('deploy.toasts.connectGitHubFirst'));
      track('render_deploy_blocked', { reason: 'not_signed_in' });
      return;
    }
    if (!currentProject) {
      reportError(t('project.toasts.createOrLoadFirst'));
      track('render_deploy_blocked', { reason: 'no_project' });
      return;
    }

    if (availableDeployTargets.length === 0) {
      toast.info(t('deploy.toasts.requiresDiagrams'));
      track('render_deploy_blocked', { reason: 'missing_diagrams' });
      return;
    }

    const initialTarget = preferredDeployTarget(currentProject, availableDeployTargets);
    setDeploymentTarget(initialTarget);

    setCommitMessage('');
    const linked = linkedRepoFor(currentProject.id, initialTarget, username);
    if (linked) {
      setLinkedRepo(linked);
      setGithubRepoName(linked.repo);
      setUseExistingRepo(true);
    } else {
      setLinkedRepo(null);
      setUseExistingRepo(false);
      setGithubRepoName(defaultRepoNameForTarget(currentProject.name, initialTarget));
    }
    setGithubRepoDescription(defaultDescriptionForTarget(initialTarget));
    setGithubRepoPrivate(true);
    setIsDeployDialogOpen(true);
  }, [isDeploymentAvailable, isAuthenticated, currentProject, availableDeployTargets, username]);

  const handleOpenDeployDialogRef = useRef(handleOpenDeployDialog);
  handleOpenDeployDialogRef.current = handleOpenDeployDialog;

  // Listen for assistant-driven deploy event
  useEffect(() => {
    const handleAssistantDeploy = (_e: Event) => {
      handleOpenDeployDialogRef.current();
    };

    window.addEventListener('wme:assistant-deploy-app', handleAssistantDeploy);
    return () => window.removeEventListener('wme:assistant-deploy-app', handleAssistantDeploy);
  }, []);

  const handleDeploymentTargetChange = useCallback((target: DeploymentTarget) => {
    setDeploymentTarget(target);
    // Reset personalization toggle when switching targets — it only applies to
    // agent deploys, and a stale "on" from a previous agent session
    // shouldn't leak into a fresh webapp -> agent switch.
    if (target !== 'agent') {
      setIncludePersonalization(false);
    }
    if (!currentProject) {
      return;
    }

    const linked = linkedRepoFor(currentProject.id, target, username);
    if (linked) {
      setLinkedRepo(linked);
      setUseExistingRepo(true);
      setGithubRepoName(linked.repo);
    } else {
      setLinkedRepo(null);
      setUseExistingRepo(false);
      setGithubRepoName(defaultRepoNameForTarget(currentProject.name, target));
    }
    setGithubRepoDescription(defaultDescriptionForTarget(target));
    setCommitMessage('');
  }, [currentProject, username]);

  const handlePublishToRender = useCallback(async () => {
    if (!currentProject) {
      reportError(t('deploy.toasts.noProjectAvailable'));
      track('render_deploy_blocked', { reason: 'no_project' });
      return;
    }
    if (!githubSession) {
      reportError(t('deploy.toasts.githubSessionNotFound'));
      track('render_deploy_blocked', { reason: 'not_signed_in' });
      return;
    }
    if (!githubRepoName.trim()) {
      reportError(t('deploy.toasts.repoNameRequired'));
      track('render_deploy_blocked', { reason: 'invalid_input' });
      return;
    }

    const projectForDeploy = ProjectStorageRepository.loadProject(currentProject.id) || currentProject;

    let personalizationMapping: PersonalizationMappingEntry[] | null = null;
    if (deploymentTarget === 'agent' && includePersonalization) {
      let mapping: PersonalizationMappingEntry[];
      try {
        mapping = buildPersonalizationMapping(projectForDeploy);
      } catch (error) {
        // Two merged profile boxes set a field to different values: show the
        // validator's localized conflicts rather than failing silently.
        const conflicts = (projectForDeploy.diagrams?.UserDiagram ?? []).flatMap((diagram) =>
          collectPersonalizationConflicts(diagram.model as UMLModel),
        );
        reportError(conflicts.length ? conflicts.join('\n\n') : t('deploy.toasts.personalizationInvalid'), { error });
        track('render_deploy_blocked', { reason: 'invalid_input' });
        return;
      }
      if (mapping.length === 0) {
        reportError(t('deploy.toasts.noPersonalizationMappings'));
        track('render_deploy_blocked', { reason: 'invalid_input' });
        return;
      }
      personalizationMapping = mapping;
    }

    // Webapp deploys embed the agent model directly in the generated app, so
    // always ship the base (pre-personalization) snapshot — and a system-only
    // agent config — even if the user ran Save & Apply in the Agent
    // Configuration panel. This matches the "None" selection in the
    // standalone agent generator.
    const projectForPayload: BesserProject = deploymentTarget === 'webapp'
      ? stripAgentConfigToSystem(restoreBaseAgentModels(projectForDeploy))
      : projectForDeploy;

    track('render_deploy_started', {
      deployment_target: deploymentTarget,
      is_private: githubRepoPrivate,
      is_redeployment: useExistingRepo,
      personalization: personalizationMapping !== null,
    });
    const startedAt = performance.now();
    const result = await deployToRender(projectForPayload, {
      // An existing repository is addressed by its exact name, which may hold a dot.
      repoName: useExistingRepo ? (linkedRepo?.repo ?? githubRepoName.trim()) : sanitizeRepoName(githubRepoName),
      description: githubRepoDescription.trim() || defaultDescriptionForTarget(deploymentTarget),
      isPrivate: githubRepoPrivate,
      githubSession,
      useExisting: useExistingRepo,
      commitMessage,
      deploymentTarget,
      personalizationMapping,
      ...(useExistingRepo ? deployBase(currentProject.id, deploymentTarget, linkedRepo) : {}),
    });

    if (!('stage' in result)) {
      rememberDeploy(projectForPayload, deploymentTarget, result, commitMessage.trim() || t('deploy.result.prTitle'));
      setIsDeployDialogOpen(false);
      setIsDeployResultOpen(true);
    }

    if (result.success) {
      // No repo name, owner or URL: the privacy policy promises no project names or identity.
      track('render_deploy_success', {
        deployment_status: 'success',
        is_private: githubRepoPrivate,
        files_uploaded: result.files_uploaded,
        is_redeployment: useExistingRepo,
        diagram_type: currentProject.currentDiagramType,
        deployment_target: deploymentTarget,
        duration_ms: elapsedMs(startedAt),
      });
    } else {
      track('render_deploy_failure', {
        deployment_status: 'failed',
        is_private: githubRepoPrivate,
        diagram_type: currentProject.currentDiagramType,
        deployment_target: deploymentTarget,
        stage: 'stage' in result ? result.stage : 'conflict',
        duration_ms: elapsedMs(startedAt),
        ...('stage' in result && result.error !== undefined ? errorProperties(result.error) : {}),
      });
    }
  }, [currentProject, githubSession, githubRepoName, githubRepoDescription, githubRepoPrivate, useExistingRepo, linkedRepo, commitMessage, deployToRender, deploymentTarget, includePersonalization]);

  /** Open the pull request of a deploy that waits on its own branch; its URL, or null when GitHub refused it. */
  const handleOpenDeployPullRequest = useCallback(async (): Promise<string | null> => {
    if (!githubSession || !deploymentResult?.conflict_branch) return null;
    try {
      const pr = await createPullRequest(githubSession, {
        owner: deploymentResult.owner,
        repo: deploymentResult.repo_name,
        head: deploymentResult.conflict_branch,
        base: deploymentResult.branch,
        title: commitMessage.trim() || t('deploy.result.prTitle'),
      });
      const pending = currentProject ? getProjectGitHubLink(currentProject.id)?.pendingChange : undefined;
      if (currentProject && pending?.branch === deploymentResult.conflict_branch) {
        setPendingGitHubChange(currentProject.id, { ...pending, pullRequestUrl: pr.html_url, pullRequestNumber: pr.number });
      }
      track('github_action_completed', { action: 'open_conflict_pull_request' });
      return pr.html_url;
    } catch (error) {
      track('github_action_failed', { action: 'open_conflict_pull_request', ...errorProperties(error) });
      reportError(error instanceof Error ? error.message : t('github.push.toasts.pullRequestFailed'), { error });
      return null;
    }
  }, [githubSession, deploymentResult, commitMessage, currentProject, t]);

  const handleCreateNewInstead = useCallback(() => {
    if (currentProject?.id) {
      const last = LocalStorageRepository.getDeployLinkedRepo(currentProject.id, deploymentTarget);
      // Another account's deploy stays known for that account.
      if (!username || isOwnedBy(last, username)) LocalStorageRepository.clearDeployLinkedRepo(currentProject.id, deploymentTarget);
      if (username) LocalStorageRepository.clearDeployLinkedRepo(currentProject.id, targetOfAccount(deploymentTarget, username));
    }
    setLinkedRepo(null);
    setUseExistingRepo(false);
    setGithubRepoName(defaultRepoNameForTarget(currentProject?.name || '', deploymentTarget));
  }, [currentProject, deploymentTarget, username]);

  return {
    // State
    isDeployDialogOpen,
    isDeployResultOpen,
    githubRepoName,
    githubRepoDescription,
    githubRepoPrivate,
    useExistingRepo,
    linkedRepo,
    commitMessage,
    deploymentTarget,
    availableDeployTargets,
    isDeployingToRender,
    deploymentResult,
    includePersonalization,
    showPersonalizationOption,

    // Setters
    setIsDeployDialogOpen,
    setIsDeployResultOpen,
    setGithubRepoName,
    setGithubRepoDescription,
    setGithubRepoPrivate,
    setCommitMessage,
    setIncludePersonalization,

    // Handlers
    handleOpenDeployDialog,
    handleDeploymentTargetChange,
    handlePublishToRender,
    handleCreateNewInstead,
    handleOpenDeployPullRequest,
  };
}
