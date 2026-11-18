/** The GitHub OAuth app baked into this build for the local backend (scripts/build.mjs), if any. */
import { resolveOAuthApp, type GitHubOAuthApp } from './githubAuthFlow';

declare const __BESSER_GITHUB_OAUTH__: Partial<GitHubOAuthApp> | null | undefined;

const baked = typeof __BESSER_GITHUB_OAUTH__ === 'object' ? __BESSER_GITHUB_OAUTH__ : null;

export const localOAuthApp = (env: NodeJS.ProcessEnv, isPackaged: boolean): GitHubOAuthApp | null =>
  resolveOAuthApp(baked, env, isPackaged);
