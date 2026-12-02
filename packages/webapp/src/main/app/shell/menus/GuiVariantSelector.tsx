import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  GUI_VARIANTS_REQUEST_EVENT,
  GUI_VARIANTS_STATE_EVENT,
  GUI_VARIANT_SELECT_EVENT,
  type GuiVariantsState,
} from '../../../shared/constants/gui-personalize-event';

// Radix Select has no empty value: the base page is this sentinel.
const BASE_GUI_PAGE = '__base__';

/**
 * Variant dropdown of the GUI perspective, the counterpart of the agent model variant selector.
 * It lists Base + one variant per profile of the page selected in the GUI editor and switches that page.
 * The editor (GrapesJS) is outside React, so the state travels through window events.
 */
export const GuiVariantSelector: React.FC = () => {
  const { t } = useTranslation();
  const [state, setState] = useState<GuiVariantsState | null>(null);

  useEffect(() => {
    const onState = (event: Event) => setState((event as CustomEvent<GuiVariantsState>).detail ?? null);
    window.addEventListener(GUI_VARIANTS_STATE_EVENT, onState);
    // The editor may have published its state before this component mounted.
    window.dispatchEvent(new CustomEvent(GUI_VARIANTS_REQUEST_EVENT));
    return () => window.removeEventListener(GUI_VARIANTS_STATE_EVENT, onState);
  }, []);

  if (!state) return null;
  const baseLabel = t('topbar.baseGuiPage');
  const activeLabel = state.options.find((o) => o.id === state.activeId)?.label ?? baseLabel;

  return (
    <div className="hidden min-w-0 shrink items-center gap-1.5 xl:flex 2xl:gap-2">
      <span className="ui-kicker hidden 2xl:inline">{t('topbar.variant')}</span>
      <Select
        value={state.activeId || BASE_GUI_PAGE}
        onValueChange={(value) =>
          window.dispatchEvent(
            new CustomEvent(GUI_VARIANT_SELECT_EVENT, {
              detail: { variantId: value === BASE_GUI_PAGE ? null : value },
            }),
          )
        }
      >
        <SelectTrigger
          className="h-7 w-[180px] min-w-0 shrink px-2 text-sm transition-colors hover:border-brand/30 2xl:w-[210px] 2xl:px-3"
          aria-label={t('topbar.selectGuiVariant')}
          title={activeLabel}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={BASE_GUI_PAGE}>{baseLabel}</SelectItem>
          {state.options.map((option) => (
            <SelectItem key={option.id} value={option.id}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
};
