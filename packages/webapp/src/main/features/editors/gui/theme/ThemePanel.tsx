import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from 'grapesjs';
import i18n from '@/main/shared/i18n';
import { cn } from '@/lib/utils';
import { inputBaseClass } from '@/components/ui/input';
import {
  THEME_FONTS, THEME_PRESETS, THEME_RADII, applyTheme, isDark, previewTheme, shownTheme, tokensForBackground, tokensForPrimary,
  type ThemeTokens,
} from './theme';

const t = (key: string) => i18n.t(`editors.gui.theme.${key}`);

/** A colour well: the canvas follows while the colour is dragged, and the choice is stored when the picker closes. */
const ColorField: React.FC<{
  label: string;
  value: string;
  onPreview: (color: string) => void;
  onCommit: (color: string) => void;
}> = ({ label, value, onPreview, onCommit }) => {
  const input = useRef<HTMLInputElement>(null);
  const commit = useRef(onCommit);
  commit.current = onCommit;
  // React's onChange is the browser's `input`; `change` comes once, at the end.
  useEffect(() => {
    const el = input.current!;
    const onChange = () => commit.current(el.value);
    el.addEventListener('change', onChange);
    return () => el.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    input.current!.value = value;
  }, [value]);

  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 max-md:flex-col max-md:items-stretch max-md:gap-1">
      <span className="text-xs font-medium max-md:text-[10.5px]">{label}</span>
      <span className="flex items-center gap-2">
        <span className="font-mono text-[11px] uppercase text-muted-foreground max-md:hidden">{value}</span>
        <input
          ref={input}
          type="color"
          defaultValue={value}
          onInput={(event) => onPreview(event.currentTarget.value)}
          className="h-8 w-11 cursor-pointer rounded-md border border-input bg-background p-0.5 max-md:w-full"
        />
      </span>
    </label>
  );
};

/** A small page in the preset's colours. */
const PresetPicture: React.FC<{ tokens: ThemeTokens }> = ({ tokens }) => (
  <span
    aria-hidden
    className="flex h-12 w-full overflow-hidden rounded-md border"
    style={{ backgroundColor: tokens['--ds-background'], borderColor: tokens['--ds-border'] }}
  >
    <span className="w-1/4" style={{ backgroundColor: tokens[isDark(tokens) ? '--ds-surface' : '--ds-primary'] }} />
    <span className="flex flex-1 flex-col justify-center gap-1.5 px-2">
      <span
        className="text-left text-[13px] font-semibold leading-none"
        style={{ color: tokens['--ds-text'], fontFamily: tokens['--ds-font-heading'] }}
      >
        Aa
      </span>
      <span className="h-2 w-9" style={{ backgroundColor: tokens['--ds-primary'], borderRadius: tokens['--ds-radius'] }} />
    </span>
  </span>
);

/** The Theme tab of the side panel: one place for the colours, the font and the corners of every page. */
export const ThemePanel: React.FC<{ editor: Editor }> = ({ editor }) => {
  const [tokens, setTokens] = useState(() => shownTheme(editor));

  // Also after undo, a language switch or a page made by the assistant.
  useEffect(() => {
    const refresh = () => setTokens((shown) => {
      const stored = shownTheme(editor);
      return JSON.stringify(stored) === JSON.stringify(shown) ? shown : stored;
    });
    editor.on('update undo redo project:load', refresh);
    return () => {
      editor.off('update undo redo project:load', refresh);
    };
  }, [editor]);

  const apply = (changes: Partial<ThemeTokens>) => {
    applyTheme(editor, changes);
    setTokens(shownTheme(editor));
  };

  const preset = THEME_PRESETS.find((p) => Object.entries(p.tokens).every(([name, value]) => tokens[name as keyof ThemeTokens] === value));
  const font = THEME_FONTS.find((f) => f.body === tokens['--ds-font'] && f.heading === tokens['--ds-font-heading']);

  return (
    // On a phone the panel is 58px wide (phonePanel.css): one thing to a line.
    <div className="flex flex-col gap-5 p-3 text-left text-foreground max-md:gap-3 max-md:px-0.5 max-md:py-2">
      <p className="text-xs leading-relaxed text-muted-foreground max-md:text-[10.5px] max-md:leading-snug">{t('intro')}</p>

      <div role="group" aria-label={t('presets')} className="grid grid-cols-2 gap-2 max-md:grid-cols-1">
        {THEME_PRESETS.map(({ id, tokens: look }) => (
          <button
            key={id}
            type="button"
            aria-pressed={preset?.id === id}
            onClick={() => apply(look)}
            className={cn(
              'flex flex-col gap-1.5 rounded-lg border p-1.5 text-left text-xs font-medium transition-colors duration-150 ease-out hover:border-brand/50 max-md:p-0.5 max-md:text-[10.5px]',
              preset?.id === id ? 'border-brand ring-1 ring-brand' : 'border-border',
            )}
          >
            <PresetPicture tokens={look} />
            {t(`presetNames.${id}`)}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-3 border-t border-border pt-4">
        <ColorField
          label={t('primary')}
          value={tokens['--ds-primary']}
          onPreview={(color) => previewTheme(editor, tokensForPrimary(color))}
          onCommit={(color) => apply(tokensForPrimary(color))}
        />
        <ColorField
          label={t('background')}
          value={tokens['--ds-background']}
          onPreview={(color) => previewTheme(editor, tokensForBackground(color, tokens))}
          onCommit={(color) => apply(tokensForBackground(color, tokens))}
        />
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium max-md:text-[10.5px]">{t('font')}</span>
        <select
          className={cn(inputBaseClass, 'h-9 py-1 text-xs max-md:px-0.5 max-md:text-[10.5px]')}
          value={font?.id ?? ''}
          onChange={(event) => {
            const chosen = THEME_FONTS.find((f) => f.id === event.target.value);
            if (chosen) apply({ '--ds-font': chosen.body, '--ds-font-heading': chosen.heading });
          }}
        >
          {!font && <option value="">{t('fontOfProject')}</option>}
          {THEME_FONTS.map(({ id }) => (
            <option key={id} value={id}>{t(`fonts.${id}`)}</option>
          ))}
        </select>
      </label>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium max-md:text-[10.5px]">{t('corners')}</span>
        <div role="group" aria-label={t('corners')} className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-1 max-md:grid-cols-2 max-md:p-0.5">
          {THEME_RADII.map(({ id, radius }) => (
            <button
              key={id}
              type="button"
              title={t(`cornerNames.${id}`)}
              aria-label={t(`cornerNames.${id}`)}
              aria-pressed={tokens['--ds-radius'] === radius}
              onClick={() => apply({ '--ds-radius': radius })}
              className={cn(
                'flex h-8 items-center justify-center rounded-md transition-colors duration-150 ease-out',
                tokens['--ds-radius'] === radius ? 'bg-background text-brand shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="size-4 border-l-2 border-t-2 border-current" style={{ borderTopLeftRadius: radius }} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
