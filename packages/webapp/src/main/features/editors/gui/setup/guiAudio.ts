import type { PageSnapshot } from '../../../../shared/utils/buildWebAppVersions';
import { ApiError } from '../../../../shared/api/api-client';
import { generateGuiAudio } from '../../../../shared/api/generation';
import { describeAiRefusal } from '../../../../shared/services/errors/describeAiRefusal';
import i18n from '@/main/shared/i18n';

const tr = (key: string) => i18n.t(`editors.gui.readAloud.errors.${key}`);

/** Return a single temporary preview clip, without changing the model. */
export async function requestGuiAudio(snapshot: PageSnapshot, language?: string, signal?: AbortSignal): Promise<Blob> {
  try {
    const result = await generateGuiAudio(
      { guiPage: snapshot, ...(language && language !== 'original' ? { language } : {}) }, signal);
    if (signal?.aborted) throw new DOMException('Preview canceled', 'AbortError');
    if (!Array.isArray(result?.clips)) throw new Error(tr('unexpectedResponse'));
    if (!result.clips.length) throw new Error(tr('noReadableText'));
    if (result.clips.length !== 1) throw new Error(tr('oneBlockAtATime'));
    const clip = result.clips[0];
    if (clip.mimeType !== 'audio/wav' || typeof clip.audio !== 'string' || !clip.audio) throw new Error(tr('invalidClip'));
    const bytes = Uint8Array.from(atob(clip.audio), character => character.charCodeAt(0));
    return new Blob([bytes], { type: 'audio/wav' });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) throw new Error(tr('unavailable'));
    if (error instanceof DOMException && error.name === 'TimeoutError') throw new Error(tr('timeout'));
    const aiRefusal = describeAiRefusal(error);
    if (aiRefusal) throw new Error(aiRefusal);
    throw error;
  }
}
