import { useCallback, useState } from 'react';
import { useGitHubRepo, CreateRepoOptions, DeploymentTarget, GitHubDeploymentUrls } from '../../github';
import type { BesserProject } from '../../../shared/types/project';

// Re-exported under the old name so existing imports keep working.
export type RenderDeploymentUrls = GitHubDeploymentUrls;

export interface DeployToRenderResult {
  success: true;
  repo_url: string;
  repo_name: string;
  owner: string;
  deployment_urls: RenderDeploymentUrls;
  files_uploaded: number;
  message: string;
  is_first_deploy: boolean;
  // Deployment flavor returned by backend (``webapp`` or ``agent``). Surfaced
  // here so consumers like ``DeployResultDialog`` can branch their copy/UI on
  // standalone-agent vs webapp deploys.
  deployment_type?: DeploymentTarget;
}

/** A deploy that produced no repository: `github` = the repository step failed, `exception` = this hook threw. */
export interface DeployToRenderFailure {
  success: false;
  stage: 'github' | 'exception';
  error?: unknown;
}

/**
 * Hook for deploying projects to Render via GitHub.
 * This combines GitHub repo creation with Render deployment URL generation.
 */
export const useRenderDeploy = () => {
  const { createRepo, isCreating } = useGitHubRepo();
  const [isDeploying, setIsDeploying] = useState(false);
  const [deploymentResult, setDeploymentResult] = useState<DeployToRenderResult | null>(null);

  /**
   * Generates the Render deployment URL for a GitHub repository.
   * @param repoUrl - The GitHub repository URL
   * @returns The Render one-click deploy URL
   */
  const getRenderDeployUrl = (repoUrl: string): string => {
    // Render's one-click deploy URL format
    return `https://render.com/deploy?repo=${encodeURIComponent(repoUrl)}`;
  };

  /**
   * Deploys a project to Render by first creating a GitHub repository
   * and then providing the Render deployment URL.
   * @param projectData - The project data to deploy
   * @param options - Repository creation options
   * @returns The deployment result with both GitHub and Render URLs, or why it failed
   */
  const deployToRender = useCallback(
    async (
      projectData: BesserProject,
      options: CreateRepoOptions,
    ): Promise<DeployToRenderResult | DeployToRenderFailure> => {
      console.log('Starting Render deployment via GitHub...');
      setIsDeploying(true);
      setDeploymentResult(null);

      try {
        // First, create the GitHub repository
        const repoResult = await createRepo(projectData, options);

        if (!repoResult.success) {
          return { success: false, stage: 'github', error: 'error' in repoResult ? repoResult.error : undefined };
        }

        // The backend already computed the correct ``deployment_urls`` (including
        // live_frontend/live_backend on redeploys and is_first_deploy). Pass
        // them through — do NOT rebuild them locally, or the "Create Blueprint"
        // URL will override the live-site link we want to use on redeploys.
        const result: DeployToRenderResult = {
          success: true,
          repo_url: repoResult.repo_url,
          repo_name: repoResult.repo_name,
          owner: repoResult.owner,
          deployment_urls: repoResult.deployment_urls,
          files_uploaded: repoResult.files_uploaded,
          message: repoResult.message,
          is_first_deploy: repoResult.is_first_deploy,
          deployment_type: repoResult.deployment_type,
        };

        setDeploymentResult(result);
        return result;
      } catch (error) {
        console.error('Render deployment error:', error);
        return { success: false, stage: 'exception', error };
      } finally {
        setIsDeploying(false);
      }
    },
    [createRepo],
  );

  return {
    deployToRender,
    isDeploying: isDeploying || isCreating,
    deploymentResult,
    getRenderDeployUrl,
  };
};
