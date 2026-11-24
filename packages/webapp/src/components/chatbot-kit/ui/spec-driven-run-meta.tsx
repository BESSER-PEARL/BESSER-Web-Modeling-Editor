/**
 * Run metadata of the Spec-Driven card: duration, tokens and cost formatting,
 * the "notify me" control and the result-expiry note. Split out of chat-message.tsx.
 */
import { useEffect, useState } from 'react';
import type { TFunction } from 'i18next';
import { AlertTriangle, Bell, BellRing, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  canOfferRunNotification,
  isRunNotificationOn,
  turnOnRunNotification,
} from '@/main/features/spec-driven/runFinishNotice';

/** `3m 10s` / `45s` / `10m` — compact duration for the runtime meter. */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m === 0) return `${rem}s`;
  if (rem === 0) return `${m}m`;
  return `${m}m ${rem}s`;
}

/** Compact token count: 940 → "940", 3_200 → "3.2k", 2_900_000 → "2.9M". */
export function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '0';
  if (n < 1_000) return `${Math.round(n)}`;
  if (n < 1_000_000) {
    const k = n / 1_000;
    return `${k < 10 ? k.toFixed(1).replace(/\.0$/, '') : Math.round(k)}k`;
  }
  const mm = n / 1_000_000;
  return `${mm < 10 ? mm.toFixed(2).replace(/\.?0+$/, '') : Math.round(mm)}M`;
}

/**
 * What the run cost, as a clearly-labelled estimate: token counts times a static
 * price table, so an approximation rather than an invoice.
 *
 * Exactly $0 is meaningful rather than missing — the keyless free tier and
 * self-hosted models are priced at zero deliberately (_is_free_local_model in
 * llm_client.py), so "no cost" is the true answer, not an absent measurement.
 */
export function renderRunCost(costUsd?: number) {
  if (typeof costUsd !== 'number' || !Number.isFinite(costUsd)) return null;
  if (costUsd <= 0) {
    return <div className="text-2xs text-muted-foreground/80">No cost — this run used the free tier.</div>;
  }
  // Sub-cent runs are common; two decimals would render them all as "$0.00".
  const shown = costUsd < 0.01 ? costUsd.toFixed(4) : costUsd.toFixed(2);
  return (
    <div
      className="text-2xs text-muted-foreground/80"
      title="Estimated from token counts at list prices. Approximate — not a bill."
    >
      ~<span className="font-mono">${shown}</span> estimated cost
    </div>
  );
}

/**
 * "Notify me when it is done" on a running card: asks the browser's permission
 * on click; hidden where notifications are unsupported or refused.
 */
export function RunNotifyControl() {
  const { t } = useTranslation();
  const [on, setOn] = useState(isRunNotificationOn);
  const [offered, setOffered] = useState(canOfferRunNotification);
  if (on) {
    return (
      <span className="ml-auto inline-flex items-center gap-1 text-2xs text-muted-foreground">
        <BellRing className="h-3 w-3" />
        {t('assistant.runCard.notifyOn')}
      </span>
    );
  }
  if (!offered) return null;
  return (
    <Button
      type="button"
      size="xs"
      variant="ghost"
      className="ml-auto text-2xs text-muted-foreground"
      onClick={() => {
        void turnOnRunNotification().then((granted) => {
          setOn(granted);
          setOffered(canOfferRunNotification());
        });
      }}
    >
      <Bell />
      {t('assistant.runCard.notifyMe')}
    </Button>
  );
}

/** The configured download lifetime in words: whole hours when it is a multiple of an hour, else minutes. */
function lifetimeText(t: TFunction, ttlSeconds: number): string {
  return ttlSeconds >= 3600 && ttlSeconds % 3600 === 0
    ? t('assistant.runCard.lifetimeHours', { count: ttlSeconds / 3600 })
    : t('assistant.runCard.lifetimeMinutes', { count: Math.max(1, Math.round(ttlSeconds / 60)) });
}

/** "14:30", or "12 Nov, 14:30" when the time is not today. */
export function formatExpiry(at: number): string {
  const when = new Date(at);
  const sameDay = when.toDateString() === new Date().toDateString();
  return when.toLocaleString(undefined, {
    ...(sameDay ? {} : { day: 'numeric', month: 'short' }),
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** True once `expiresAt` has passed; re-renders at that moment. */
export function useExpired(expiresAt: number | undefined): boolean {
  const [expired, setExpired] = useState(() => expiresAt !== undefined && Date.now() >= expiresAt);
  useEffect(() => {
    if (expiresAt === undefined) {
      setExpired(false);
      return;
    }
    const left = expiresAt - Date.now();
    setExpired(left <= 0);
    if (left <= 0) return;
    const timer = setTimeout(() => setExpired(true), Math.min(left, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [expiresAt]);
  return expired;
}

/** The server no longer holds the run's output: say so and offer a new run. */
export function ResultExpiredNote({
  ttlSeconds,
  onGenerateAgain,
}: {
  ttlSeconds?: number;
  onGenerateAgain?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2 border-t border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800/30 dark:bg-amber-950/20 dark:text-amber-200"
    >
      <AlertTriangle className="h-3 w-3 shrink-0" />
      <span className="min-w-0 flex-1">
        {ttlSeconds === undefined
          ? t('assistant.runCard.expiredNoLifetime')
          : t('assistant.runCard.expired', { lifetime: lifetimeText(t, ttlSeconds) })}
      </span>
      {onGenerateAgain ? (
        <Button type="button" size="xs" onClick={onGenerateAgain}>
          <RotateCcw />
          {t('assistant.runCard.generateAgain')}
        </Button>
      ) : null}
    </div>
  );
}
