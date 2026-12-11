import React from 'react';
import { useTranslation } from 'react-i18next';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { AgentVariantOption } from '../topbar-types';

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
  const activeVariantLabel = !activeAgentVariantId
    ? t('topbar.baseAgentModel')
    : (agentVariantOptions?.find((o) => o.id === activeAgentVariantId)?.label ?? t('topbar.baseAgentModel'));

  return (
    <div className="hidden min-w-0 shrink items-center gap-1.5 xl:flex 2xl:gap-2">
      <span className="ui-kicker hidden 2xl:inline">{t('topbar.variant')}</span>
      <Select
        value={activeAgentVariantId || BASE_AGENT_VARIANT}
        onValueChange={(value) => onAgentVariantChange?.(value === BASE_AGENT_VARIANT ? '' : value)}
      >
        <SelectTrigger
          className="h-9 w-[180px] min-w-0 shrink px-2 text-sm transition-colors hover:border-brand/30 2xl:w-[210px] 2xl:px-3"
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
