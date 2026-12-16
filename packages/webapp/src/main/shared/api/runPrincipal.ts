/**
 * Run ownership (BESSER `services/spec_driven/run_access.py`, "Run ownership"
 * in `docs/source/spec_driven_agent/api.rst`): a Spec-Driven run belongs to the
 * principal that started or imported it. The tab asks `POST /run-principal`
 * for one once, keeps it for its session and sends it as `X-BESSER-Principal`
 * on every spec-driven call. Minted while the tab is signed in to GitHub, it is
 * that user's principal; otherwise a random one.
 */
import { apiClient } from './api-client';
import type { components } from './generated/besser-openapi';
import { readGitHubSession } from '../services/storage/githubStorage';
import { readRunPrincipal, writeRunPrincipal } from '../services/storage/runPrincipalStorage';

export const RUN_PRINCIPAL_HEADER = 'X-BESSER-Principal';

const MINT_TIMEOUT_MS = 15_000;

let minting: Promise<string | null> | null = null;

/** Undefined without a principal, so a request without one is sent exactly as before. */
const principalHeader = (principal: string | null): Record<string, string> | undefined =>
  principal ? { [RUN_PRINCIPAL_HEADER]: principal } : undefined;

/**
 * The header for a call on a run the tab already has: the principal it holds,
 * never a new one (a new principal owns none of the tab's runs).
 */
export const runPrincipalHeaders = (): Record<string, string> | undefined => principalHeader(readRunPrincipal());

/**
 * The header for a call that creates a run (generate, the two imports): the
 * tab's principal, minted on first use. Undefined when the server gave none; the
 * call then goes without it, which a server in `log` mode still serves.
 */
export async function runPrincipalHeadersMinting(): Promise<Record<string, string> | undefined> {
  return principalHeader(await getRunPrincipal());
}

/** The tab's principal, minted once per tab session (concurrent callers share one request). */
export function getRunPrincipal(): Promise<string | null> {
  const stored = readRunPrincipal();
  if (stored) return Promise.resolve(stored);
  minting ??= mintRunPrincipal().finally(() => {
    minting = null;
  });
  return minting;
}

async function mintRunPrincipal(): Promise<string | null> {
  let githubSession: string | null = null;
  try {
    githubSession = readGitHubSession();
  } catch {
    // Unreadable storage: an anonymous principal.
  }
  try {
    const { principal } = await apiClient.post<components['schemas']['RunPrincipalResponse']>(
      '/run-principal',
      {},
      { headers: githubSession ? { 'X-GitHub-Session': githubSession } : undefined, timeout: MINT_TIMEOUT_MS },
    );
    if (typeof principal !== 'string' || !principal) throw new Error('The answer holds no principal');
    writeRunPrincipal(principal);
    return principal;
  } catch (error) {
    console.warn('[runPrincipal] The server gave no run principal; this call goes without one.', error);
    return null;
  }
}
