import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { GatewayGovernanceRequest } from '@besser/wme';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { GovernanceWorkspace } from './GovernanceEditor';
import { emptyDraft } from './model';
import type { GovernanceDraft } from './model';
import { parseGovernance } from './parse';
import { serializeGovernance } from './serialize';
import { validateGatewayDocument } from './validation';
import type { TeamProfileOption } from './teamProfiles';

interface Props {
  request: GatewayGovernanceRequest;
  onApply: (dsl: string) => boolean;
  onClose: () => void;
  teamProfiles?: TeamProfileOption[];
}

export function GatewayGovernanceDialog({ request, onApply, onClose, teamProfiles }: Props) {
  const { t } = useTranslation();
  const [returnFocus] = useState(() => document.activeElement);
  const original = useMemo(() => (request.dsl.trim() ? parseGovernance(request.dsl) : undefined), [request.dsl]);
  const [draft, setDraft] = useState<GovernanceDraft>(() =>
    original?.document ? { ...emptyDraft, document: original.document, tab: 'policies' } : emptyDraft,
  );
  const [applyFailed, setApplyFailed] = useState(false);
  const originalCanonical = useMemo(
    () => (original?.document ? serializeGovernance(original.document, original.policyOrder) : ''),
    [original],
  );
  const canonical = useMemo(
    () => serializeGovernance(draft.document, original?.policyOrder),
    [draft.document, original],
  );
  const unchanged = canonical === originalCanonical;
  const dsl = unchanged ? request.dsl : canonical;
  const issue = useMemo(() => {
    if (unchanged && original?.document) return;
    const output = parseGovernance(canonical);
    return output.document ? validateGatewayDocument(output.document) : 'gatewayIncomplete';
  }, [canonical, original, unchanged]);
  const editing = Object.values(draft.edits).some((index) => index !== undefined);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="flex max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-7xl flex-col gap-4 overflow-hidden p-4 sm:p-6"
        onCloseAutoFocus={(event) => {
          if (returnFocus instanceof HTMLElement && returnFocus.isConnected) {
            event.preventDefault();
            returnFocus.focus();
          }
        }}
        onKeyDown={(event) => event.stopPropagation()}
        onKeyUp={(event) => event.stopPropagation()}
      >
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle>{t('governance.gateway.title')}</DialogTitle>
          <DialogDescription>
            {request.gatewayName.trim()
              ? t('governance.gateway.description', { name: request.gatewayName })
              : t('governance.gateway.unnamedDescription')}
          </DialogDescription>
        </DialogHeader>
        {original?.line ? (
          <p role="alert" className="rounded-md border bg-muted p-3 text-sm">
            {t('governance.gateway.importError', { line: original.line })}
          </p>
        ) : (
          <GovernanceWorkspace
            embedded
            draft={draft}
            teamProfiles={teamProfiles}
            dsl={dsl}
            updateDraft={(changes) => setDraft((current) => ({ ...current, ...changes }))}
          />
        )}
        <DialogFooter className="shrink-0 border-t pt-3 sm:items-center">
          {!original?.line && (applyFailed || editing || issue) && (
            <p role={applyFailed ? 'alert' : 'status'} className="mr-auto text-left text-sm text-muted-foreground">
              {applyFailed
                ? t('governance.gateway.applyError')
                : editing
                  ? t('governance.gateway.pendingEdit')
                  : t(`governance.errors.${issue}`)}
            </p>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            {t('governance.gateway.cancel')}
          </Button>
          {!original?.line && (
            <Button
              type="button"
              disabled={Boolean(issue) || editing || applyFailed}
              onClick={() => {
                if (onApply(dsl)) onClose();
                else setApplyFailed(true);
              }}
            >
              {t('governance.gateway.apply')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
