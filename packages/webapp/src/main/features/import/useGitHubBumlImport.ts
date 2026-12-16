import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { reportError } from '../../shared/services/errors/reportError';
import { convertToRawUrl, extractFileName, validateGitHubUrl } from '../../shared/utils/githubUrlUtils';
import { importProjectFromBUML } from '../../shared/services/project-import/projectImport';
import { useProject } from '../../app/hooks/useProject';
import { fetchGitHubFile, fetchRawGitHubFile } from '../../shared/api/github';
import { ApiError } from '../../shared/api/api-client';
import { errorProperties, track } from '../../shared/services/analytics/events';
import {
  type GitHubAuthStatus,
  getGitHubAuthState,
  getGitHubSession,
  signInWithGitHub,
  startGitHubAuth,
  subscribeGitHubAuth,
} from '../../shared/services/github/githubAuth';
import { writeBumlImportIntent } from '../../shared/services/storage/githubStorage';
import { showBumlConnectToast } from './bumlConnectToast';

/** How an import ended: `signing-in` means the page is leaving for GitHub's sign-in. */
export type BumlImportOutcome = 'imported' | 'failed' | 'signing-in';

export interface BumlImportOptions {
  /** The import resumes after a sign-in redirect: never start another one on its own. */
  resumed?: boolean;
}

/** The sign-in status once a stored session has been verified (never `checking`). */
const settledGitHubAuthStatus = (): Promise<GitHubAuthStatus> =>
  new Promise((resolve) => {
    startGitHubAuth();
    let unsubscribe: (() => void) | null = null;
    const settle = (): boolean => {
      const { status } = getGitHubAuthState();
      if (status === 'checking') return false;
      unsubscribe?.();
      resolve(status);
      return true;
    };
    if (!settle()) unsubscribe = subscribeGitHubAuth(() => void settle());
  });

/** Save the link through the OAuth redirect and leave for GitHub's sign-in. */
const signInToOpen = (githubUrl: string) => {
  writeBumlImportIntent(githubUrl);
  signInWithGitHub('buml_import');
};

export const useGitHubBumlImport = () => {
    const [isLoading, setIsLoading] = useState(false);
    const { loadProject } = useProject();
    const { t } = useTranslation();

    const importFromGitHub = useCallback(async (
        githubUrl: string,
        { resumed = false }: BumlImportOptions = {},
    ): Promise<BumlImportOutcome> => {
        // Validate GitHub URL
        if (!validateGitHubUrl(githubUrl)) {
            reportError(t('github.toasts.invalidGitHubUrl'));
            track('project_creation_failed', { via: 'url_import', reason: 'invalid_input' });
            return 'failed';
        }

        setIsLoading(true);
        const filename = extractFileName(githubUrl);
        const loadingToast = toast.loading(t('github.toasts.fetchingFromGitHub', { filename }));

        try {
            // A public file is read straight from raw.githubusercontent.com.
            const response = await fetchRawGitHubFile(convertToRawUrl(githubUrl));
            let fileContent: string;
            let fileRead: 'raw' | 'github_session' = 'raw';

            if (response.ok) {
                fileContent = await response.text();
            } else if (response.status === 404 || response.status === 403) {
                // GitHub answers 404 for a private repository's file: read it with the user's sign-in.
                const status = await settledGitHubAuthStatus();
                const githubSession = getGitHubSession();
                if (status === 'signed-in' && githubSession) {
                    try {
                        fileContent = (await fetchGitHubFile(githubSession, githubUrl)).content;
                        fileRead = 'github_session';
                    } catch (error) {
                        if (!(error instanceof ApiError) || error.status !== 404) throw error;
                        toast.dismiss(loadingToast);
                        reportError(t('github.toasts.fileNotFound'));
                        track('project_creation_failed', { via: 'url_import', reason: 'not_found', http_status: 404 });
                        return 'failed';
                    }
                } else if ((status === 'not-in-tab' || status === 'expired') && !resumed) {
                    // The user connected GitHub before: GitHub sends an authorised app straight back.
                    toast.dismiss(loadingToast);
                    track('project_creation_failed', { via: 'url_import', reason: 'needs_sign_in', http_status: response.status });
                    signInToOpen(githubUrl);
                    return 'signing-in';
                } else {
                    // Never connected (or a sign-in just failed): let the user choose to connect.
                    toast.dismiss(loadingToast);
                    track('project_creation_failed', { via: 'url_import', reason: 'needs_sign_in', http_status: response.status });
                    showBumlConnectToast(() => signInToOpen(githubUrl));
                    return 'failed';
                }
            } else {
                toast.dismiss(loadingToast);
                track('project_creation_failed', { via: 'url_import', reason: 'request', http_status: response.status });
                reportError(t('github.toasts.fetchFileFailed', { status: response.statusText }));
                return 'failed';
            }

            // Create a File object from the content
            const file = new File([fileContent], filename, { type: 'text/x-python' });
            toast.dismiss(loadingToast);

            // Use the project import function which calls /get-project-json-model
            const importedProject = await importProjectFromBUML(file);

            // Load the imported project
            await loadProject(importedProject.id);

            toast.success(t('github.toasts.importProjectSuccess', { name: importedProject.name }));
            // The imported project opens in the low-code editor.
            track('project_created', { interface: 'model', via: 'url_import', file_read: fileRead });
            return 'imported';
        } catch (error) {
            console.error('Error importing from GitHub:', error);
            toast.dismiss(loadingToast);

            let errorMessage = t('github.toasts.importModelFailed');
            if (error instanceof Error) {
                errorMessage = error.message;
            }

            reportError(errorMessage, { error });
            track('project_creation_failed', { via: 'url_import', reason: 'request', ...errorProperties(error) });
            return 'failed';
        } finally {
            setIsLoading(false);
        }
    }, [loadProject, t]);

    return { importFromGitHub, isLoading };
};
