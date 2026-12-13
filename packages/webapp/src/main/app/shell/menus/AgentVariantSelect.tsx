import React from 'react';
import { useTranslation } from 'react-i18next';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { AgentVariantOption } from '../topbar-types';
import { EXTRA_LABEL, HEADER_NARROW_SELECT } from './headerLabels';

// Radix Select reserves '' for "no value"; the base model is a real choice.
const BASE_AGENT_VARIANT = '__base__';

interface AgentVariantSelectProps {
  agentVariantOptions?: AgentVariantOption[];
  activeAgentVariantId?: string;
  onAgentVariantChange?: (variantId: string) => void;
}

/** Top-bar choice of the agent model shown: the base model or one personalized variant. */
export const AgentVariantSelect: React.FC<AgentVariantSelectProps> = ({
  agentVariantOptions,
  activeAgentVariantId,
  onAgentVariantChange,
}) => {
  const { t } = useTranslation();
  // Nothing to choose until the agent has a personalized variant.
  if (!agentVariantOptions?.length && !activeAgentVariantId) return null;
  const activeVariantLabel = !activeAgentVariantId
    ? t('topbar.baseAgentModel')
    : (agentVariantOptions?.find((o) => o.id === activeAgentVariantId)?.label ?? t('topbar.baseAgentModel'));

  return (
    <div className="hidden shrink-0 items-center gap-1.5 md:flex">
      <span className={`ui-kicker ${EXTRA_LABEL}`}>{t('topbar.variant')}</span>
      <Select
        value={activeAgentVariantId || BASE_AGENT_VARIANT}
        onValueChange={(value) => onAgentVariantChange?.(value === BASE_AGENT_VARIANT ? '' : value)}
      >
        <SelectTrigger
          className={`h-9 w-[180px] px-2 text-sm transition-colors hover:border-brand/30 ${HEADER_NARROW_SELECT}`}
          aria-label={t('topbar.selectAgentVariant')}
          title={activeVariantLabel}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={BASE_AGENT_VARIANT}>{t('topbar.baseAgentModel')}</SelectItem>
          {(agentVariantOptions ?? []).map((option) => (
            <SelectItem key={option.id} value={option.id} title={option.description}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
};
