import React, { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ArrowRight, Check, Github, Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { InterfaceMode } from '../../shared/types/project';
import { SoftwarePatternType } from './create-diagram-from-template-modal/software-pattern/software-pattern-types';

/** The examples offered by name; the others are behind "See all". */
const EXAMPLES = [
  { type: SoftwarePatternType.LIBRARY_FULL_STACK, label: 'project.landing.examples.library' },
  { type: SoftwarePatternType.MUSEUM_AGENT_GUI, label: 'project.landing.examples.museum' },
  { type: SoftwarePatternType.MULTI_AGENT_BUG_FIXING, label: 'project.landing.examples.bugFixing' },
];

export interface FirstRunLandingGithub {
  connected: boolean;
  username: string | null;
  /** Starts the OAuth sign-in; the hub returns to this landing afterwards. */
  onConnect: () => void;
  /** Opens the hub's "Continue from GitHub" repository picker, signing in first when needed. */
  onOpenRepository: () => void;
}

export interface FirstRunLandingExamples {
  /** The example being opened, if any. */
  opening: SoftwarePatternType | null;
  onOpen: (type: SoftwarePatternType) => void;
  onSeeAll: () => void;
}

interface FirstRunLandingProps {
  /** Fires when a portal is chosen — `remember` reflects the checkbox state. */
  onChoose: (mode: InterfaceMode, remember: boolean) => void;
  /** "More options" → the classic Project Hub start screen. */
  onMoreOptions: () => void;
  /** Pre-tick "Remember my choice" (e.g. the user set a default before). */
  defaultRemember?: boolean;
  /** Ready projects, offered under the portals. */
  examples: FirstRunLandingExamples;
  /** GitHub connection shown under the portals. */
  github: FirstRunLandingGithub;
}

/**
 * First-run mode chooser: a brand-new user picks between the low-code modelling
 * canvas ("Model it") and the agentic assistant ("Describe it"). Rendered as the
 * `'welcome'` step inside {@link ProjectHubDialog}. Each portal speaks its
 * mode's own visual language — a UML class-diagram fragment on a grid vs. a
 * prompt typing itself into structure on a dot field — which is the signature.
 *
 * Built on BESSER's own tokens (font-display = Instrument Serif, font-mono =
 * IBM Plex Mono, brand teal); theme-aware via the app's class-based dark mode.
 */
export const FirstRunLanding: React.FC<FirstRunLandingProps> = ({
  onChoose,
  onMoreOptions,
  defaultRemember = false,
  examples,
  github,
}) => {
  const { t } = useTranslation();
  const [remember, setRemember] = useState(defaultRemember);
  const samplePrompt = t('project.landing.agent.samplePrompt');

  return (
    <div
      className="frl relative flex max-h-[92vh] flex-col overflow-y-auto overflow-x-hidden bg-background"
      // The typing animation reveals the sample prompt one character per step, so its
      // width and step count follow the length of the translated prompt.
      style={{ '--frl-typed-len': samplePrompt.length } as React.CSSProperties}
    >
      <style>{`
        .frl-rise{opacity:0;translate:0 12px;animation:frlRise .7s cubic-bezier(.2,.7,.2,1) forwards}
        .frl-d1{animation-delay:.04s}.frl-d2{animation-delay:.12s}.frl-d3{animation-delay:.22s}
        .frl-d4{animation-delay:.32s}.frl-d5{animation-delay:.42s}.frl-d6{animation-delay:.54s}.frl-d7{animation-delay:.64s}
        @keyframes frlRise{to{opacity:1;translate:none}}
        .frl-edge{stroke-dasharray:150;stroke-dashoffset:150;animation:frlDraw 1.1s .5s cubic-bezier(.6,0,.2,1) forwards}
        @keyframes frlDraw{to{stroke-dashoffset:0}}
        .frl-typed{white-space:nowrap;overflow:hidden;border-right:2px solid hsl(var(--brand));width:calc(var(--frl-typed-len)*1ch);max-width:100%;
          animation:frlType 1.9s .5s steps(var(--frl-typed-len)) both, frlCaret .8s steps(1) 5 .5s}
        @keyframes frlType{from{width:0}to{width:calc(var(--frl-typed-len)*1ch)}}
        @keyframes frlCaret{50%{border-color:transparent}}
        .frl-built{opacity:0;animation:frlPop .5s 2.3s forwards}
        @keyframes frlPop{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
        @media (prefers-reduced-motion:no-preference){
          .frl-card-model:hover .frl-edge,.frl-card-model:focus-visible .frl-edge{animation:frlDraw .9s cubic-bezier(.6,0,.2,1) forwards}
          .frl-card-agent:hover .frl-typed,.frl-card-agent:focus-visible .frl-typed{animation:frlType 1.3s steps(var(--frl-typed-len)) both, frlCaret .8s steps(1) 3}
          .frl-card-agent:hover .frl-built,.frl-card-agent:focus-visible .frl-built{animation:frlPop .4s 1.3s forwards}
        }
        @media (prefers-reduced-motion:reduce){
          .frl-rise{opacity:1;translate:none;animation:none}
          .frl-edge{stroke-dashoffset:0;animation:none}
          .frl-typed{width:calc(var(--frl-typed-len)*1ch);border-right-color:transparent;animation:none}
          .frl-built{opacity:1;animation:none}
        }
      `}</style>

      {/* Radix requires a title for the dialog; the visible hero is the heading. */}
      <DialogTitle className="sr-only">{t('project.landing.dialogTitle')}</DialogTitle>

      {/* ambient teal glow + grain, matching the app's welcome surfaces */}
      <div
        aria-hidden
        className="pointer-events-none absolute -right-16 -top-24 size-80 rounded-full opacity-50 blur-2xl"
        style={{ background: 'radial-gradient(circle at center, hsl(var(--brand)/0.22), transparent 62%)' }}
      />
      <div aria-hidden className="grain-overlay pointer-events-none absolute inset-0 opacity-40" />

      <div className="relative z-[1] px-6 py-5 sm:px-9 sm:py-7">
        <p className="frl-rise frl-d1 font-mono text-[0.7rem] uppercase tracking-[0.28em] text-brand">
          {t('project.landing.eyebrow')}
        </p>
        <h1
          className="frl-rise frl-d2 mt-3 font-display text-4xl leading-[1.02] tracking-tight text-foreground sm:text-5xl"
          style={{ textWrap: 'balance' }}
        >
          <Trans i18nKey="project.landing.heading" components={{ em: <em className="text-primary" /> }} />
        </h1>
        <p className="frl-rise frl-d3 mt-3 hidden text-muted-foreground sm:block">
          {t('project.landing.subtitle')}
        </p>

        {/* ---- the two portals; on a phone only their text, so that the examples are in view under them ---- */}
        <div className="mt-5 grid gap-3 sm:grid-cols-2 sm:gap-4">
          {/* MODEL IT */}
          <button
            type="button"
            onClick={() => onChoose('model', remember)}
            className="frl-card-model frl-rise frl-d4 group relative flex sm:min-h-[300px] flex-col overflow-hidden rounded-2xl border border-border bg-card p-4 text-left sm:p-6 transition-[transform,border-color,box-shadow,background-color] duration-500 ease-out hover:border-brand/50 hover:shadow-elevation-3 active:scale-[0.98] [@media(hover:hover)]:hover:-translate-y-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 opacity-60"
              style={{
                backgroundImage:
                  'linear-gradient(hsl(var(--brand)/0.10) 1px, transparent 1px), linear-gradient(90deg, hsl(var(--brand)/0.10) 1px, transparent 1px)',
                backgroundSize: '26px 26px',
                maskImage: 'linear-gradient(180deg,#000,transparent 78%)',
                WebkitMaskImage: 'linear-gradient(180deg,#000,transparent 78%)',
              }}
            />
            <span className="ui-kicker relative hidden text-brand sm:block">
              {t('project.landing.model.kicker')}
            </span>
            <div aria-hidden className="relative my-4 hidden h-[120px] sm:block">
              <svg className="h-full w-full overflow-visible" viewBox="0 0 300 130" preserveAspectRatio="xMidYMid meet" role="img" aria-label={t('project.landing.model.illustration')}>
                <g>
                  <rect className="fill-muted stroke-border" strokeWidth={1.4} x="4" y="20" width="104" height="78" rx="6" />
                  <path className="fill-brand/20" d="M4 26a6 6 0 0 1 6-6h92a6 6 0 0 1 6 6v10H4z" />
                  <text className="fill-foreground font-mono" style={{ fontSize: 8.5, fontWeight: 600 }} x="16" y="33">{t('project.landing.model.sampleClassA')}</text>
                  <line className="stroke-border" x1="4" y1="52" x2="108" y2="52" />
                  <rect className="fill-muted-foreground/50" x="16" y="60" width="60" height="4" rx="2" />
                  <rect className="fill-muted-foreground/50" x="16" y="72" width="74" height="4" rx="2" />
                  <rect className="fill-muted-foreground/50" x="16" y="84" width="48" height="4" rx="2" />
                </g>
                <g>
                  <rect className="fill-muted stroke-border" strokeWidth={1.4} x="192" y="34" width="104" height="78" rx="6" />
                  <path className="fill-brand/20" d="M192 40a6 6 0 0 1 6-6h92a6 6 0 0 1 6 6v10h-104z" />
                  <text className="fill-foreground font-mono" style={{ fontSize: 8.5, fontWeight: 600 }} x="204" y="47">{t('project.landing.model.sampleClassB')}</text>
                  <line className="stroke-border" x1="192" y1="66" x2="296" y2="66" />
                  <rect className="fill-muted-foreground/50" x="204" y="74" width="66" height="4" rx="2" />
                  <rect className="fill-muted-foreground/50" x="204" y="86" width="52" height="4" rx="2" />
                  <rect className="fill-muted-foreground/50" x="204" y="98" width="70" height="4" rx="2" />
                </g>
                <polyline className="frl-edge fill-none stroke-brand" strokeWidth={1.7} points="108,60 150,60 150,73 192,73" />
                <circle className="fill-brand" cx="108" cy="60" r="2.4" />
                <circle className="fill-brand" cx="192" cy="73" r="2.4" />
                <text className="fill-primary font-mono" style={{ fontSize: 8 }} x="114" y="55">1</text>
                <text className="fill-primary font-mono" style={{ fontSize: 8 }} x="181" y="68">*</text>
              </svg>
            </div>
            <h2 className="relative flex items-center justify-between gap-3 text-2xl font-semibold tracking-tight text-foreground">
              {t('project.landing.model.title')}
              <ArrowRight aria-hidden className="size-4 shrink-0 text-primary sm:hidden" />
            </h2>
            <p className="relative mt-1 text-sm text-muted-foreground sm:mt-2 sm:max-w-[34ch]">
              {t('project.landing.model.description')}
            </p>
            <div className="relative mt-auto hidden items-center justify-end gap-3 pt-5 sm:flex">
              <span className="inline-flex items-center gap-2 whitespace-nowrap text-sm font-semibold text-primary">
                {t('project.landing.model.cta')}
                <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
              </span>
            </div>
          </button>

          {/* DESCRIBE IT */}
          <button
            type="button"
            onClick={() => onChoose('agent', remember)}
            className="frl-card-agent frl-rise frl-d5 group relative flex sm:min-h-[300px] flex-col overflow-hidden rounded-2xl border border-border bg-card p-4 text-left sm:p-6 transition-[transform,border-color,box-shadow,background-color] duration-500 ease-out hover:border-brand/50 hover:shadow-elevation-3 active:scale-[0.98] [@media(hover:hover)]:hover:-translate-y-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 opacity-70"
              style={{
                backgroundImage: 'radial-gradient(hsl(var(--brand)/0.22) 1.4px, transparent 1.6px)',
                backgroundSize: '20px 20px',
                backgroundPosition: '6px 6px',
                maskImage: 'radial-gradient(130% 90% at 90% 12%,#000,transparent 72%)',
                WebkitMaskImage: 'radial-gradient(130% 90% at 90% 12%,#000,transparent 72%)',
              }}
            />
            <span className="ui-kicker relative hidden text-brand sm:block">
              {t('project.landing.agent.kicker')}
            </span>
            <div aria-hidden className="relative my-4 hidden h-[120px] flex-col justify-center gap-3.5 sm:flex">
              <div className="flex min-h-[40px] items-center gap-2.5 rounded-xl border border-border bg-muted px-3.5 py-2.5 font-mono text-[0.8rem] text-foreground">
                <span
                  className="size-[7px] shrink-0 rounded-full bg-brand"
                  style={{ boxShadow: '0 0 0 4px hsl(var(--brand)/0.2)' }}
                />
                <span className="frl-typed">{samplePrompt}</span>
              </div>
              <div className="frl-built flex items-center gap-2">
                <span className="h-[22px] w-[52px] rounded-md border border-brand/30 bg-brand/15" />
                <span className="h-[22px] w-[38px] rounded-md border border-brand/30 bg-brand/15" />
                <span className="h-[22px] w-[64px] rounded-md border border-brand/30 bg-brand/15" />
                <span className="font-mono text-[0.8rem] text-muted-foreground">→ {t('project.landing.agent.sampleResult')}</span>
              </div>
            </div>
            <h2 className="relative flex items-center justify-between gap-3 text-2xl font-semibold tracking-tight text-foreground">
              {t('project.landing.agent.title')}
              <ArrowRight aria-hidden className="size-4 shrink-0 text-primary sm:hidden" />
            </h2>
            <p className="relative mt-1 text-sm text-muted-foreground sm:mt-2 sm:max-w-[34ch]">
              {t('project.landing.agent.description')}
            </p>
            <div className="relative mt-auto flex flex-wrap items-center justify-between gap-3 pt-2 sm:pt-5">
              <span className="whitespace-nowrap rounded-full border border-brand/20 bg-accent px-2.5 py-1 font-mono text-[0.68rem] tracking-wide text-primary">
                {t('project.landing.agent.badge')}
              </span>
              <span className="hidden items-center gap-2 whitespace-nowrap text-sm font-semibold text-primary sm:inline-flex">
                {t('project.landing.agent.cta')}
                <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
              </span>
            </div>
          </button>
        </div>

        {/* ---- or a ready example ---- */}
        <div className="frl-rise frl-d6 mt-2 flex flex-wrap items-center gap-x-3 sm:mt-4 sm:gap-y-2" data-testid="landing-examples">
          <span className="text-sm text-muted-foreground">{t('project.landing.examples.label')}</span>
          {/* One group: where it does not fit next to the label, it goes below it as a whole. On a phone "See all" is on
              the label's line, and the examples are one line under it that scrolls sideways, up to the dialog's edges. */}
          <div className="contents sm:flex sm:flex-wrap sm:items-center sm:gap-2">
            <div className="order-last -mx-6 flex basis-[calc(100%+3rem)] gap-2 overflow-x-auto px-6 pb-1 [scrollbar-width:none] sm:contents">
              {EXAMPLES.map(({ type, label }) => (
                <Button
                  key={type}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-11 shrink-0 rounded-full px-4 font-normal sm:h-9"
                  disabled={examples.opening !== null}
                  onClick={() => examples.onOpen(type)}
                >
                  {examples.opening === type && <Loader2 aria-hidden className="animate-spin" />}
                  {t(label)}
                </Button>
              ))}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-mr-3 ml-auto h-11 rounded-full px-3 font-normal text-muted-foreground sm:mx-0 sm:h-9"
              disabled={examples.opening !== null}
              onClick={examples.onSeeAll}
            >
              {t('project.landing.examples.seeAll')}
            </Button>
          </div>
        </div>

        {/* ---- GitHub as the projects' home ---- */}
        <div
          className="frl-rise frl-d6 mt-4 rounded-xl border border-border/70 bg-muted/30 px-4 py-2.5"
          data-testid="landing-github"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p className="flex min-w-0 items-center gap-2.5 text-sm text-muted-foreground">
              <Github aria-hidden className="size-4 shrink-0 text-foreground/70" />
              {t('project.landing.github.pitch', { defaultValue: 'Keep your projects in your own GitHub repositories' })}
            </p>
            {github.connected ? (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-medium text-foreground">
                <Check aria-hidden className="size-4 text-brand" />
                {github.username
                  ? t('project.landing.github.connectedAs', { defaultValue: 'Connected as {{username}}', username: github.username })
                  : t('project.landing.github.connected', { defaultValue: 'Connected to GitHub' })}
              </span>
            ) : (
              <Button type="button" variant="outline" size="xs" onClick={github.onConnect}>
                {t('project.landing.github.connect', { defaultValue: 'Connect GitHub' })}
              </Button>
            )}
          </div>
          {/* Starting from existing code: a repository BESSER did not make gets a proposed class diagram. */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border/60 pt-2.5">
            <p className="min-w-0 flex-1 pl-[1.625rem] text-sm text-muted-foreground">{t('project.landing.github.fromCode')}</p>
            <Button type="button" variant="outline" size="xs" onClick={github.onOpenRepository}>
              {t('project.landing.github.openRepository')}
              <ArrowRight aria-hidden />
            </Button>
          </div>
        </div>

        {/* ---- remember + more options ---- */}
        <div className="frl-rise frl-d7 mt-5 flex flex-wrap items-center justify-between gap-3">
          <label className="flex w-fit cursor-pointer items-center gap-2.5 text-sm text-muted-foreground">
            <input
              type="checkbox"
              className="peer sr-only"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            <span
              className={cn(
                'grid size-5 place-items-center rounded-md border-[1.6px] transition peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background',
                remember ? 'border-primary bg-primary' : 'border-input bg-background',
              )}
            >
              <Check className={cn('size-3 text-primary-foreground transition-opacity', remember ? 'opacity-100' : 'opacity-0')} />
            </span>
            {t('project.landing.remember')}
          </label>
          <button
            type="button"
            onClick={onMoreOptions}
            className="text-sm font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            {t('project.landing.moreOptions')}
          </button>
        </div>
      </div>
    </div>
  );
};
