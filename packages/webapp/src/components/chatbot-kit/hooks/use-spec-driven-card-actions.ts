/**
 * The Spec-Driven run card's actions: Stop, Finish now, (re)download from the server or
 * from a deterministic run's blob, and preparing a deterministic run for
 * "Save to GitHub". Split out of SpecDrivenCard (spec-driven-card.tsx).
 */
import { useState } from 'react';

import type { SpecDrivenMessageState } from '@/main/features/spec-driven/types';
import { cancelSpecDrivenRun, finishSpecDrivenRun } from '@/main/shared/api/specDriven';
import { fetchAndSaveSpecDrivenArtifact } from '@/main/shared/utils/specDrivenDownload';
import { emitDeliveryEvent } from '@/main/shared/services/telemetry/pilotTelemetry';
import { storeGeneratedCodeForPush } from '@/main/shared/services/github/saveGeneratedCode';
import { downloadFile } from '@/main/shared/utils/download';
import { track } from '@/main/shared/services/analytics/events';

interface SpecDrivenCardActionsInput
  extends Pick<
    SpecDrivenMessageState,
    'runId' | 'status' | 'fileName' | 'isZip' | 'deterministic' | 'deterministicBlob'
  > {
  onStop?: (runId: string) => void;
  onPushToGithub?: (runId: string) => void;
}

export function useSpecDrivenCardActions({
  runId,
  status,
  fileName,
  isZip,
  deterministic,
  deterministicBlob,
  onStop,
  onPushToGithub,
}: SpecDrivenCardActionsInput) {
  const [stopRequested, setStopRequested] = useState(false);
  const [finishRequested, setFinishRequested] = useState(false);
  const [finishFailed, setFinishFailed] = useState(false);
  const [redownloadState, setRedownloadState] = useState<'idle' | 'busy' | 'failed'>('idle');
  // The run no longer auto-saves the artifact (consent fix). Track
  // whether the user has saved it yet so the button reads "Download"
  // before the first save and "Download again" afterwards.
  const [hasDownloaded, setHasDownloaded] = useState(false);

  const handleStop = () => {
    if (!runId || stopRequested) return;
    setStopRequested(true);
    if (onStop) {
      onStop(runId);
      return;
    }
    // If the cancel request fails the run keeps streaming; re-enable Stop so the user can retry.
    void cancelSpecDrivenRun(runId).then((accepted) => {
      if (!accepted) setStopRequested(false);
    });
  };

  // "Finish now": the run stops working at its next step and runs its final checks on what it has.
  const handleFinish = () => {
    if (!runId || finishRequested) return;
    setFinishRequested(true);
    setFinishFailed(false);
    // A lost request leaves the run working: offer the button again and say so.
    void finishSpecDrivenRun(runId).then((accepted) => {
      if (accepted) return;
      setFinishRequested(false);
      setFinishFailed(true);
    });
  };

  const handleRedownload = async () => {
    if (!runId || !fileName || redownloadState === 'busy') return;
    setRedownloadState('busy');
    const result = await fetchAndSaveSpecDrivenArtifact(runId, fileName, isZip === true);
    setRedownloadState(result.ok ? 'idle' : 'failed');
    if (result.ok) {
      track('spec_result_downloaded', { is_zip: isZip === true, again: hasDownloaded, size_bytes: result.sizeBytes });
      setHasDownloaded(true);
    } else {
      track('spec_result_download_failed', { is_zip: isZip === true, again: hasDownloaded });
    }
  };

  // Deterministic runs hold the artifact in-hand (no server run id), so the
  // Download button saves the blob directly instead of re-fetching by run id.
  const handleDeterministicDownload = () => {
    if (!deterministicBlob) return;
    // Opt-in research telemetry (no-op unless the tab was opened with
    // `?pilot=<label>`). This click never reaches the shared fetch helper,
    // so it is recorded here.
    emitDeliveryEvent('download', runId || undefined);
    try {
      downloadFile(deterministicBlob, fileName || 'generated_code.zip', deterministicBlob.type || 'application/zip');
      track('spec_result_downloaded', { is_zip: true, again: hasDownloaded, size_bytes: deterministicBlob.size });
      setHasDownloaded(true);
    } catch {
      track('spec_result_download_failed', { is_zip: true, again: hasDownloaded });
      setRedownloadState('failed');
    }
  };
  const canDetDownload = status === 'done' && deterministic === true && deterministicBlob instanceof Blob;
  // A deterministic run has no server run to push: store its file as one
  // first, then open the same "Save to GitHub" dialog a Spec-Driven run gets.
  const [preparingPush, setPreparingPush] = useState(false);
  const handleDeterministicPush = async () => {
    if (!deterministicBlob || !onPushToGithub || preparingPush) return;
    setPreparingPush(true);
    try {
      const pushRunId = await storeGeneratedCodeForPush(deterministicBlob, fileName || 'generated_code.zip');
      if (pushRunId) onPushToGithub(pushRunId);
    } finally {
      setPreparingPush(false);
    }
  };

  return {
    stopRequested,
    handleStop,
    finishRequested,
    finishFailed,
    handleFinish,
    redownloadState,
    handleRedownload,
    hasDownloaded,
    canDetDownload,
    handleDeterministicDownload,
    preparingPush,
    handleDeterministicPush,
  };
}
