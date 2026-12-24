/**
 * AssistantWidget — floating chat widget that delegates all business logic
 * to the shared useAssistantLogic hook.
 *
 * Renders as a fixed FAB button in the bottom-right corner that toggles a
 * popup chat card.  Route-aware: only visible on editor pages and implements
 * diagram switching via route navigation.
 */

import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowDown, Check, CircleHelp, Code, Flag, KeyRound, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { ChatForm } from '@/components/chatbot-kit/ui/chat';
import { MessageInput } from '@/components/chatbot-kit/ui/message-input';
import { MessageList } from '@/components/chatbot-kit/ui/message-list';
import type { Message as ChatKitMessage } from '@/components/chatbot-kit/ui/chat-message';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useAppDispatch, useAppSelector } from '../../../app/store/hooks';
import { selectActiveDiagramType, switchDiagramTypeThunk } from '../../../app/store/workspaceSlice';
import { canResumeSpecDrivenRun, openPushDialog, selectHasLiveSpecDrivenRun } from '../../spec-driven';
import type { SupportedDiagramType } from '../../../shared/types/project';
import { readLlmKey } from '../../../shared/services/llmKeyStorage';
import type { GeneratorType } from '../../../shared/types/workspace-types';
import type { GenerationResult } from '../../generation';
import { useAssistantLogic, type ConnectionStatus, type MessageMeta } from '../hooks/useAssistantLogic';
import { isAssistantApplicableTo } from '../services/assistantSupport';
import { useOpenTraceability } from '../../traceability';
import { shouldOpenGuiTab, isReviewSpecAction, traceTargetOf, UNDO_GUI_CHIP_ACTION, type GuiActionRouteInput } from '../hooks/suggestedActionRouting';
import { useUndoGuiChip } from '../hooks/useUndoGuiChip';
import { AssistantByokDialog } from './AssistantByokDialog';
import { GenerationKeyChip } from './GenerationKeyChip';
import { ChangeTargetChip } from './ChangeTargetChip';
import { QuickActions } from './QuickActions';
import { Z_INDEX } from '../../../shared/constants/z-index';
import { readAssistantDrawerOpen } from '../../../shared/services/storage/assistantStorage';
import { PilotSessionNotice } from '../../../shared/components/pilot/PilotSessionNotice';

/* ------------------------------------------------------------------ */
/*  Constants & helpers                                                */
/* ------------------------------------------------------------------ */

const AGENT_AVATAR_SRC = '/img/agent_back.png';

const getConnectionDotClass = (status: ConnectionStatus): string => {
  switch (status) {
    case 'connected':
      return 'bg-emerald-500';
    case 'connecting':
    case 'closing':
      return 'bg-amber-500 animate-pulse motion-reduce:animate-none';
    default:
      return 'bg-red-500';
  }
};

const getConnectionLabelKey = (status: ConnectionStatus): string => {
  switch (status) {
    case 'connected':
      return 'assistant.connection.connected';
    case 'connecting':
      return 'common.connecting';
    case 'closing':
      return 'assistant.connection.closing';
    case 'closed':
    case 'disconnected':
      return 'assistant.connection.disconnected';
    default:
      return 'assistant.connection.unknown';
  }
};

/** The chips of the empty bubble: modeling requests only, since the bubble is the
 * in-editor modeling assistant (BESSER-PEARL/BESSER#747). */
export const WELCOME_SUGGESTION_KEYS = [
  'assistant.welcome.suggestions.library',
  'assistant.welcome.suggestions.payment',
  'assistant.welcome.suggestions.stateMachine',
] as const;

/** Width the open popup takes from the canvas's right edge, read by the notices in `WorkspaceShell`. */
const ASSISTANT_PANEL_WIDTH_VAR = '--besser-assistant-panel-width';
/** The popup's distance from that edge (`right-[15px]`). */
const PANEL_EDGE_GAP = 15;

/* ------------------------------------------------------------------ */
/*  Props                                                              */
/* ------------------------------------------------------------------ */

interface AssistantWidgetProps {
  onAssistantGenerate?: (type: GeneratorType, config?: unknown) => Promise<GenerationResult>;
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export const AssistantWidget: React.FC<AssistantWidgetProps> = ({ onAssistantGenerate }) => {
  const { t } = useTranslation();
  const [isVisible, setIsVisible] = useState(false);
  const [showDisclaimer, setShowDisclaimer] = useState(false);
  const [byokOpen, setByokOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  // Reflect whether a BYOK key is saved (re-reads when the dialog closes).
  const savedApiKey = readLlmKey();

  const dispatch = useAppDispatch();
  const location = useLocation();
  const navigate = useNavigate();
  const activeDiagramType = useAppSelector(selectActiveDiagramType);
  // While a Spec-Driven run card is live it shows its own progress —
  // suppress the chat's "Typing" chip so it doesn't stick for the whole
  // run (the run card, not the chip, is the progress surface).
  const hasLiveSpecDrivenRun = useAppSelector(selectHasLiveSpecDrivenRun);

  const isOnEditorPage = location.pathname === '/';
  // The modeling assistant is UML-oriented: it has no reasoning over NN
  // architectures and cannot edit a Knowledge Graph, so hide it entirely on
  // those diagrams (see services/assistantSupport.ts).
  const isAssistantApplicable = isAssistantApplicableTo(activeDiagramType);

  /* ---- Widget-specific diagram switching ---- */

  const switchDiagram = async (targetType: string): Promise<boolean> => {
    if (location.pathname !== '/') {
      navigate('/');
    }

    try {
      await dispatch(switchDiagramTypeThunk({ diagramType: targetType as SupportedDiagramType })).unwrap();
      return true;
    } catch {
      return false;
    }
  };

  /* ---- Shared assistant logic ---- */

  const {
    messages,
    inputValue,
    setInputValue,
    isGenerating,
    connectionStatus,
    messageMeta,
    progressSteps,
    lastSentMessage,
    messageListContainerRef,
    showScrollToBottom,
    scrollMessagesToBottom,
    handleSubmit,
    generateAgain,
    latestRunId,
    resumeRun,
    sendVoiceMessage,
    stopGenerating,
    reportIssue,
    assistantClient,
    handleUndoGui,
  } = useAssistantLogic({
    isActive: isVisible,
    switchDiagram,
    onGenerate: onAssistantGenerate,
    surface: 'widget',
  });

  /* ---- Quick action handler: submit a prompt directly ---- */
  const handleQuickAction = useCallback((prompt: string) => {
    handleSubmit(undefined, { overrideText: prompt });
  }, [handleSubmit]);

  /* ---- Suggested-action chip handler: route "modify the GUI" to the GUI tab ---- */
  const openTraceability = useOpenTraceability();
  const handleSuggestedAction = useCallback((action: GuiActionRouteInput) => {
    // The agent's answer about the trace: open the Traceability page on that view (the user clicked it).
    const traceTarget = traceTargetOf(action);
    if (traceTarget) {
      openTraceability(traceTarget);
      return;
    }
    // "Review the spec" hides the widget so the diagram on the canvas is
    // visible — it's a UI-only action, never relayed to the agent.
    if (isReviewSpecAction(action)) {
      setIsVisible(false);
      return;
    }
    if (action.action === UNDO_GUI_CHIP_ACTION) {
      void handleUndoGui();
      return;
    }
    if (shouldOpenGuiTab(action)) {
      void switchDiagram('GUINoCodeDiagram');
      return;
    }
    handleSubmit(undefined, { overrideText: action.prompt ?? '' });
  }, [handleSubmit, openTraceability]);

  /* ---- Keyboard shortcuts on input ---- */
  // Escape is handled by the composer (blur, keeping the draft) and the
  // popup-level listener below (close), not here.
  const handleInputKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'ArrowUp' && !inputValue && lastSentMessage) {
      e.preventDefault();
      setInputValue(lastSentMessage);
    }
  }, [inputValue, lastSentMessage, setInputValue]);

  /* ---- Escape closes the popup and returns focus to the toggle ---- */
  useEffect(() => {
    if (!isVisible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      // A dialog above the popup (privacy, API key) owns Escape.
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      setIsVisible(false);
      toggleRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isVisible]);

  /* ---- The notices on the canvas end where the open popup starts ---- */
  useLayoutEffect(() => {
    if (!isVisible) return;
    const publish = () => {
      const panel = containerRef.current?.querySelector<HTMLElement>('#assistant-widget-panel');
      const width = panel ? panel.offsetWidth + PANEL_EDGE_GAP : 0;
      document.documentElement.style.setProperty(ASSISTANT_PANEL_WIDTH_VAR, `${width}px`);
    };
    publish();
    window.addEventListener('resize', publish);
    return () => {
      window.removeEventListener('resize', publish);
      document.documentElement.style.setProperty(ASSISTANT_PANEL_WIDTH_VAR, '0px');
    };
  }, [isVisible]);

  /* ---- Opening moves focus into the composer ---- */
  useEffect(() => {
    if (!isVisible) return;
    // Phones would pop the keyboard over the popup; leave focus alone there.
    if (window.matchMedia?.('(pointer: coarse)')?.matches) return;
    const frame = requestAnimationFrame(() => {
      containerRef.current?.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [isVisible]);

  /* ---- Per-message options (stable so memoised messages skip re-render) ---- */
  const handlePushToGithub = useCallback((runId: string) => dispatch(openPushDialog(runId)), [dispatch]);
  const messageOptions = useCallback((message: ChatKitMessage) => {
    const meta = messageMeta[message.id];
    // onPushToGithub is always threaded so SpecDrivenCards can push;
    // the status badge is added only when the message has one.
    // Opening the push dialog is a pure dispatch — it's mounted
    // app-level (SpecDrivenPushDialogHost) and Redux-driven.
    const onGenerateAgain = message.specDriven?.runId === latestRunId ? generateAgain : undefined;
    const onResume = canResumeSpecDrivenRun(message.specDriven?.runId) ? resumeRun : undefined;
    if (!meta?.badge) return { onPushToGithub: handlePushToGithub, onGenerateAgain, onResume };
    return {
      onPushToGithub: handlePushToGithub,
      onGenerateAgain,
      onResume,
      status: <MessageBadge badge={meta.badge} label={meta.badgeLabel} />,
    };
  }, [messageMeta, handlePushToGithub, generateAgain, latestRunId, resumeRun]);

  /* ---- Compute last assistant message for QuickActions ---- */
  const lastAssistantMsg = messages.length > 0
    ? [...messages].reverse().find((m) => m.role === 'assistant')
    : undefined;
  const lastMeta = lastAssistantMsg ? messageMeta[lastAssistantMsg.id] : undefined;
  const undoGuiChip = useUndoGuiChip(isGenerating ? undefined : lastAssistantMsg?.id);
  const quickActions = [...(lastMeta?.suggestedActions ?? []), ...undoGuiChip];

  /* ---- Hide when not on an editor page or on a non-applicable diagram ---- */

  useEffect(() => {
    if (!isOnEditorPage || !isAssistantApplicable) {
      setIsVisible(false);
    }
  }, [isOnEditorPage, isAssistantApplicable]);

  /* ---- External toggle event ---- */

  useEffect(() => {
    const toggle = () => {
      if (!isOnEditorPage || !isAssistantApplicable) return;
      setIsVisible((p) => !p);
    };
    window.addEventListener('besser:toggle-agent-widget', toggle);
    return () => window.removeEventListener('besser:toggle-agent-widget', toggle);
  }, [isOnEditorPage, isAssistantApplicable]);

  /* ---- Hide widget when the workspace drawer is open ---- */

  // Initialize from the persisted drawer state so a restored-open drawer hides
  // the FAB on first paint (no reliance on the sync event racing our mount).
  const [drawerOpen, setDrawerOpen] = useState<boolean>(readAssistantDrawerOpen);

  useEffect(() => {
    const onDrawer = (e: Event) => {
      const open = (e as CustomEvent).detail?.open ?? false;
      setDrawerOpen(open);
      if (open) setIsVisible(false);
    };
    window.addEventListener('besser:assistant-drawer', onDrawer);
    return () => window.removeEventListener('besser:assistant-drawer', onDrawer);
  }, []);

  /* ---- Render ---- */

  if (!isOnEditorPage || !isAssistantApplicable || drawerOpen) return null;

  return (
    <>
      {/* ── Floating widget container ── */}
      {/* Bottom-right of the canvas, centred on the same line as the controls bar
          (phones: above it); in the GUI editor, left of the GrapesJS side panel
          (15% of the editor width; from 768px on at least 240px). */}
      <div data-floats-over-canvas ref={containerRef} className={cn('fixed bottom-[14px]', activeDiagramType === 'GUINoCodeDiagram' ? 'right-[calc(15vw+1rem)] md:right-[calc(max(15vw,240px)+1rem)]' : 'right-[15px] max-sm:bottom-[58px] max-sm:right-[10px]')} style={{ zIndex: Z_INDEX.NOTIFICATION, marginRight: 'var(--besser-properties-panel-width, 0px)', transition: 'margin-right 0.2s ease' }}>
        {/* ── Chat card ── */}
        <Card
          id="assistant-widget-panel"
          className={cn(
            'absolute bottom-[56px] right-0 flex h-[min(78vh,700px)] w-[min(96vw,520px)] origin-bottom-right flex-col overflow-hidden rounded-2xl border border-border/40 bg-background shadow-elevation-3 transition-[transform,opacity] duration-200 ease-out sm:w-[480px] lg:w-[520px]',
            isVisible ? 'translate-y-0 scale-100 opacity-100' : 'pointer-events-none translate-y-4 scale-95 opacity-0',
          )}
          aria-hidden={!isVisible}
          {...((!isVisible ? { inert: '' } : {}) as React.HTMLAttributes<HTMLElement>)}
        >
          {/* Header */}
          <div className="relative flex items-center justify-between overflow-hidden border-b border-border/40 px-4 py-3.5">
            <div className="flex items-center gap-3">
              <div className="flex size-9 items-center justify-center overflow-hidden rounded-xl bg-brand/10 ring-1 ring-brand/15">
                <img src={AGENT_AVATAR_SRC} alt={t('assistant.agentAvatarAlt')} className="size-6 object-contain dark:invert" />
              </div>
              <div>
                <p className="text-sm font-semibold leading-none tracking-tight text-foreground">{t('assistant.modelingAssistant')}</p>
                <p className="mt-1 text-[11px] font-medium text-muted-foreground">{t('assistant.byBesser')}</p>
              </div>
            </div>
            <div className="flex min-w-0 items-center gap-2.5">
              <GenerationKeyChip onClick={() => setByokOpen(true)} className="max-w-[10rem]" />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className={cn(
                  'relative size-7 rounded-lg transition-colors hover:bg-brand/5 hover:text-foreground',
                  savedApiKey ? 'text-brand' : 'text-muted-foreground',
                )}
                onClick={() => setByokOpen(true)}
                title={savedApiKey ? t('assistant.chat.apiKeySet') : t('assistant.chat.useOwnApiKey')}
                aria-label={savedApiKey ? t('assistant.chat.apiKeySet') : t('assistant.chat.useOwnApiKey')}
              >
                <KeyRound className="size-3.5" />
                {savedApiKey ? (
                  <Check className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full bg-background text-brand" />
                ) : null}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 rounded-lg text-muted-foreground transition-colors hover:bg-brand/5 hover:text-foreground"
                onClick={() => reportIssue()}
                title={t('assistant.chat.reportIssue')}
                aria-label={t('assistant.chat.reportIssue')}
              >
                <Flag className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 rounded-lg text-muted-foreground transition-colors hover:bg-brand/5 hover:text-foreground"
                onClick={() => setShowDisclaimer(true)}
                title={t('assistant.privacy.iconLabel')}
                aria-label={t('assistant.privacy.iconLabel')}
              >
                <CircleHelp className="size-3.5" />
              </Button>
            </div>
          </div>

          {/* Message list */}
          <div className="relative min-h-0 flex-1">
          {/* relative: the screen-reader announcer is absolute and must stay inside this scroll box */}
          <div ref={messageListContainerRef} className="relative h-full overflow-y-auto overscroll-contain bg-gradient-to-b from-muted/10 via-background to-muted/5 p-4">
            {messages.length === 0 && !isGenerating ? (
              <div className="flex h-full flex-col items-center justify-center gap-4 px-4 text-center">
                <div className="flex size-14 items-center justify-center rounded-2xl bg-brand/8 ring-1 ring-brand/10">
                  <img src={AGENT_AVATAR_SRC} alt={t('assistant.agentAvatarAlt')} className="size-9 object-contain dark:invert" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-foreground">{t('assistant.welcome.greeting')}</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    {t('assistant.welcome.intro')}
                  </p>
                </div>
                {/* Same chip style as the drawer's starter prompts. */}
                <div className="flex max-w-sm flex-wrap justify-center gap-2">
                  {WELCOME_SUGGESTION_KEYS.map((key) => t(key)).map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      className="rounded-full border border-brand/15 bg-card/60 px-3.5 py-1.5 text-xs font-medium text-muted-foreground transition-[color,background-color,border-color] duration-200 hover:border-brand/30 hover:bg-brand/5 hover:text-foreground"
                      onClick={() => handleQuickAction(suggestion)}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
                {/* Free-tier promo — no API key needed; link opens the shared BYOK dialog */}
                <p className="text-[11px] text-muted-foreground">
                  {t('assistant.welcome.freeTier')}{' '}
                  <button
                    type="button"
                    onClick={() => setByokOpen(true)}
                    className="font-medium text-brand underline-offset-2 transition-colors hover:text-brand-dark hover:underline"
                  >
                    {t('assistant.welcome.changeModel')}
                  </button>
                </p>
                {/* Study-mode notice (regular sessions render nothing) */}
                <PilotSessionNotice />
              </div>
            ) : (
            <>
            {/* Study-mode notice (regular sessions render nothing) */}
            <PilotSessionNotice className="mb-3" />
            <MessageList
              messages={messages}
              isTyping={isGenerating && !hasLiveSpecDrivenRun}
              typingLabel={progressSteps.length > 0 ? progressSteps[progressSteps.length - 1] : undefined}
              showTimeStamps={false}
              messageOptions={messageOptions}
            />
            </>
            )}

            {/* Progress indicator — evolving step list so long operations
                visibly show motion. Clears automatically on completion. */}

            {/* Quick actions after last assistant message */}
            {quickActions.length > 0 && (
              <QuickActions actions={quickActions} onAction={handleSuggestedAction} />
            )}

            {/* Limit reached / auth error → offer the user their own key */}
            {lastMeta?.needsApiKey && (
              <div className="mt-2 flex justify-start">
                <Button
                  type="button"
                  size="sm"
                  className="h-8 gap-1.5 rounded-lg bg-brand text-brand-foreground hover:bg-brand-dark"
                  onClick={() => setByokOpen(true)}
                >
                  <KeyRound className="size-3.5" />
                  {t('assistant.chat.addApiKey')}
                </Button>
              </div>
            )}
          </div>
          {/* Scroll-to-bottom — shown while the user has scrolled up;
              streaming no longer force-follows their position */}
          {showScrollToBottom && (
            <button
              type="button"
              aria-label={t('assistant.chat.scrollToBottom', 'Scroll to bottom')}
              onClick={scrollMessagesToBottom}
              className="absolute bottom-3 right-4 z-10 rounded-full border border-border/60 bg-background/95 p-2 text-muted-foreground shadow-md backdrop-blur transition-colors hover:bg-muted hover:text-foreground animate-in fade-in-0 slide-in-from-bottom-1"
            >
              <ArrowDown className="size-4" />
            </button>
          )}
          </div>

          {/* Input + status */}
          <div className="shrink-0 border-t border-border/40 bg-background/85 px-4 py-3 backdrop-blur-md">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <span className={cn('size-1.5 rounded-full', getConnectionDotClass(connectionStatus))} />
                <span className="font-medium">{t(getConnectionLabelKey(connectionStatus))}</span>
              </div>
              <ChangeTargetChip />
            </div>
            <ChatForm className="w-full" isPending={isGenerating} handleSubmit={handleSubmit}>
              {({ files, setFiles }) => (
                <MessageInput
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={handleInputKeyDown}
                  placeholder={t('assistant.composer.placeholder')}
                  onVoiceSend={(blob) => sendVoiceMessage(blob)}
                  allowAttachments
                  files={files}
                  setFiles={setFiles}
                  isGenerating={isGenerating}
                  stop={stopGenerating}
                />
              )}
            </ChatForm>
          </div>
        </Card>

        {/* ── FAB toggle button ── */}
        <Button
          ref={toggleRef}
          type="button"
          size="icon"
          aria-expanded={isVisible}
          aria-controls="assistant-widget-panel"
          className={cn(
            // Same surface as the "Describe your app" pill: one family of AI entry points.
            'group relative size-11 rounded-full border text-foreground shadow-elevation-2 backdrop-blur-md transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] motion-reduce:transition-none',
            'focus-visible:ring-2 focus-visible:ring-brand/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
            isVisible
              ? 'border-brand/40 bg-background hover:bg-background'
              : 'border-border/70 bg-background/85 hover:border-brand/40 hover:bg-background',
          )}
          onClick={() => setIsVisible((p) => !p)}
          title={isVisible ? t('assistant.fab.close') : t('assistant.fab.open')}
          aria-label={isVisible ? t('assistant.fab.close') : t('assistant.fab.open')}
        >
          {isVisible ? (
            <X className="size-4 transition-transform duration-150 ease-out [@media(hover:hover)]:group-hover:rotate-90" />
          ) : (
            <>
              {/* Line-art on transparent: inverted in dark so it reads on the dark surface. */}
              <img src={AGENT_AVATAR_SRC} alt={t('assistant.agentAvatarAlt')} className="size-7 transition-transform duration-150 ease-out dark:invert [@media(hover:hover)]:group-hover:scale-105" />
              {connectionStatus === 'connected' && (
                <span className="absolute -right-0.5 -top-0.5 size-3 rounded-full border-2 border-background bg-emerald-500" />
              )}
            </>
          )}
        </Button>
      </div>

      {/* ── Disclaimer dialog ── */}
      <Dialog open={showDisclaimer} onOpenChange={setShowDisclaimer}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CircleHelp className="size-5" />
              {t('assistant.privacy.title')}
            </DialogTitle>
            <DialogDescription>
              {t('assistant.privacy.subtitle')}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 text-sm leading-relaxed text-muted-foreground">
            <p><strong className="text-foreground">{t('assistant.privacy.noticeHeading')}</strong></p>
            <p>{t('assistant.privacy.body')}</p>
            <ul className="flex list-disc flex-col gap-1 pl-5">
              <li>{t('assistant.privacy.bullets.sent')}</li>
              <li>{t('assistant.privacy.bullets.encrypted')}</li>
              <li>{t('assistant.privacy.bullets.processed')}</li>
              <li>{t('assistant.privacy.bullets.stored')}</li>
            </ul>
            <p><strong className="text-foreground">{t('assistant.privacy.privacyLabel')}</strong> {t('assistant.privacy.privacyBody')}</p>
          </div>
          <DialogFooter>
            <Button type="button" onClick={() => setShowDisclaimer(false)}>{t('assistant.privacy.understand')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Bring-your-own-key dialog ── */}
      <AssistantByokDialog open={byokOpen} onOpenChange={setByokOpen} client={assistantClient} />

      {/* Push-to-GitHub dialog is mounted app-level (SpecDrivenPushDialogHost) and
          opened via dispatch(openPushDialog(runId)) — see messageOptions above. */}
    </>
  );
};

/* ------------------------------------------------------------------ */
/*  MessageBadge — small inline badge for injection/error/generation   */
/* ------------------------------------------------------------------ */

const BADGE_STYLES: Record<NonNullable<MessageMeta['badge']>, { icon: React.ReactNode; className: string }> = {
  injection: {
    icon: <Check className="size-3" />,
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400',
  },
  error: {
    icon: <AlertTriangle className="size-3" />,
    className: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400',
  },
  generation: {
    icon: <Code className="size-3" />,
    className: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-400',
  },
};

const MessageBadge: React.FC<{ badge: NonNullable<MessageMeta['badge']>; label?: string }> = ({ badge, label }) => {
  const style = BADGE_STYLES[badge];
  if (!style) return null;
  return (
    <Badge variant="outline" className={cn('gap-1 text-[10px] font-medium', style.className)}>
      {style.icon}
      {label || badge}
    </Badge>
  );
};
