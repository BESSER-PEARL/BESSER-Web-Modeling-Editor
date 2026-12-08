import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { DeployToRenderResult } from '../hooks/useRenderDeploy';

interface DeployResultDialogProps {
  open: boolean;
  deploymentResult: DeployToRenderResult | null;
  onOpenChange: (open: boolean) => void;
  /** Unused: the actions are now real links. Kept so existing callers compile. */
  onOpenExternal?: (url: string) => void;
}

export const DeployResultDialog: React.FC<DeployResultDialogProps> = ({ open, deploymentResult, onOpenChange }) => {
  const { t } = useTranslation();
  // Redeploys reuse the existing render.yaml suffix so the live frontend URL
  // is stable. On a first deploy we still send the user through Render's
  // "Create Blueprint" flow since no services exist yet, and link the app's
  // future URL beside it when the backend returned one.
  const deploymentType = deploymentResult?.deployment_type ?? 'webapp';
  const isAgentDeployment = deploymentType === 'agent';
  const isRedeploy = deploymentResult?.is_first_deploy === false;
  const liveFrontend = deploymentResult?.deployment_urls.live_frontend;
  const liveAgent = deploymentResult?.deployment_urls.live_chatbot;
  const renderUrl = deploymentResult?.deployment_urls.render;
  const liveTarget = isAgentDeployment ? liveAgent : liveFrontend;
  const primaryUrl = isRedeploy && liveTarget ? liveTarget : renderUrl;
  const liveLabel = isAgentDeployment ? t('deploy.result.openLiveAgent') : t('deploy.result.openLiveApp');
  const primaryLabel = isRedeploy && liveTarget ? liveLabel : t('deploy.result.openRenderDeployment');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {isRedeploy
              ? isAgentDeployment
                ? t('deploy.result.titleUpdatedAgent')
                : t('deploy.result.titleUpdated')
              : isAgentDeployment
                ? t('deploy.result.titleCreatedAgent')
                : t('deploy.result.titleCreated')}
          </DialogTitle>
          <DialogDescription>
            {isRedeploy
              ? isAgentDeployment
                ? t('deploy.result.descUpdatedAgent')
                : t('deploy.result.descUpdated')
              : isAgentDeployment
                ? t('deploy.result.descCreatedAgent')
                : t('deploy.result.descCreated')}
          </DialogDescription>
        </DialogHeader>
        {deploymentResult && (
          <div className="flex flex-col gap-4">
            <div className="rounded-md border border-success/30 bg-success/10 px-3 py-2 text-sm text-success">
              <p className="break-all font-medium">
                {deploymentResult.owner}/{deploymentResult.repo_name}
              </p>
              <p className="text-xs">{t('deploy.result.filesChanged', { count: deploymentResult.files_uploaded })}</p>
            </div>
            {isRedeploy && (
              <div className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
                <p className="font-medium">{t('deploy.result.notSeeingChanges')}</p>
                <p className="mt-1 text-xs">
                  {t('deploy.result.manualSyncIntro')}{' '}
                  <span className="font-semibold">{t('deploy.result.manualSyncLabel')}</span>
                  {isAgentDeployment ? t('deploy.result.manualSyncBodyAgent') : t('deploy.result.manualSyncBody')}
                </p>
              </div>
            )}
            {primaryUrl && (
              <Button asChild className="w-full">
                <a href={primaryUrl} target="_blank" rel="noopener noreferrer">
                  {primaryLabel}
                </a>
              </Button>
            )}
            {!isRedeploy && liveTarget && (
              <div className="flex flex-col gap-1">
                <Button asChild variant="outline" className="w-full">
                  <a href={liveTarget} target="_blank" rel="noopener noreferrer">
                    {liveLabel}
                  </a>
                </Button>
                <p className="text-xs text-muted-foreground">{t('deploy.result.liveAfterApply')}</p>
              </div>
            )}
            {isRedeploy && (
              <Button asChild variant="outline" className="w-full">
                <a href="https://dashboard.render.com/blueprints" target="_blank" rel="noopener noreferrer">
                  {t('deploy.result.openBlueprint')}
                </a>
              </Button>
            )}
            <Button asChild variant="outline" className="w-full">
              <a href={deploymentResult.repo_url} target="_blank" rel="noopener noreferrer">
                {t('deploy.result.viewRepo')}
              </a>
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
