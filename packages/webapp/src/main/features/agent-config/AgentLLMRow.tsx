import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AGENT_LLM_PROVIDER_OPTIONS, type AgentLLMElement, type AgentLLMElementProvider } from './agentLlmModel';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { globalConfirm } from '../../shared/services/confirm/globalConfirm';
import { formatAgentLLMParameters } from './agentLlmUtils';
import { OptionSelect } from './runtime/runtimeFields';

export type AgentLLMRowProps = {
  element: AgentLLMElement;
  expanded: boolean;
  isDefault: boolean;
  onToggleExpanded: (id: string) => void;
  onChange: (id: string, patch: Partial<AgentLLMElement>) => void;
  onRemove: (id: string) => void;
  onSetDefault: (id: string) => void;
};

export const AgentLLMRow: React.FC<AgentLLMRowProps> = ({
  element,
  expanded,
  isDefault,
  onToggleExpanded,
  onChange,
  onRemove,
  onSetDefault,
}) => {
  const { t } = useTranslation();
  const [parametersText, setParametersText] = useState<string>(formatAgentLLMParameters(element.parameters));
  const [parametersError, setParametersError] = useState<string>('');

  useEffect(() => {
    setParametersText(formatAgentLLMParameters(element.parameters));
    setParametersError('');
  }, [element.id]);

  const updateOllamaParam = (key: string, value: string) => {
    const updated = { ...element.parameters, [key]: value };
    onChange(element.id, { parameters: updated });
    setParametersText(formatAgentLLMParameters(updated));
    setParametersError('');
  };

  const commitParameters = (raw: string) => {
    if (!raw.trim()) {
      setParametersError('');
      onChange(element.id, { parameters: {} });
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setParametersError(t('agentConfig.row.errors.notObject'));
        return;
      }
      setParametersError('');
      onChange(element.id, { parameters: parsed as Record<string, unknown> });
    } catch {
      setParametersError(t('agentConfig.row.errors.invalidJson'));
    }
  };

  const displayName = element.name?.trim() || t('agentConfig.row.unnamedLlm');

  return (
    <div className="rounded-lg border border-border bg-background">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left"
        onClick={() => onToggleExpanded(element.id)}
        aria-expanded={expanded}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium">{displayName}</span>
          {isDefault && (
            <Badge variant="secondary" size="sm">
              {t('agentConfig.row.default')}
            </Badge>
          )}
        </div>
        <span className="shrink-0 text-xs text-muted-foreground">
          {expanded ? t('agentConfig.section.hide') : t('agentConfig.section.show')}
        </span>
      </button>
      {expanded && (
        <div className="space-y-3 border-t border-border px-4 py-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`agent-llm-name-${element.id}`}>{t('agentConfig.row.name')}</Label>
              <Input
                id={`agent-llm-name-${element.id}`}
                value={element.name}
                placeholder={t('agentConfig.row.namePlaceholder')}
                onChange={(event) => onChange(element.id, { name: event.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`agent-llm-provider-${element.id}`}>{t('agentConfig.row.provider')}</Label>
              <OptionSelect
                id={`agent-llm-provider-${element.id}`}
                className="transition-colors hover:border-brand/30"
                value={element.provider}
                options={AGENT_LLM_PROVIDER_OPTIONS}
                onValueChange={(value) => {
                  const newProvider = value as AgentLLMElementProvider;
                  const updates: Partial<AgentLLMElement> = { provider: newProvider };
                  if (newProvider === 'ollama') {
                    const seeded = {
                      ...element.parameters,
                      base_url: (element.parameters.base_url as string) || 'http://localhost:11434',
                      model: (element.parameters.model as string) || '',
                    };
                    updates.parameters = seeded;
                    setParametersText(formatAgentLLMParameters(seeded));
                    setParametersError('');
                  }
                  onChange(element.id, updates);
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`agent-llm-num-prev-${element.id}`}>{t('agentConfig.row.numPrevMessages')}</Label>
              <Input
                id={`agent-llm-num-prev-${element.id}`}
                type="number"
                min={0}
                step={1}
                value={element.num_previous_messages}
                onChange={(event) => {
                  const parsed = Number(event.target.value);
                  onChange(element.id, {
                    num_previous_messages: Number.isFinite(parsed) ? parsed : 0,
                  });
                }}
              />
            </div>
          </div>
          {element.provider === 'ollama' && (
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`agent-llm-ollama-url-${element.id}`}>{t('agentConfig.row.ollamaBaseUrl')}</Label>
                <Input
                  id={`agent-llm-ollama-url-${element.id}`}
                  value={(element.parameters.base_url as string) ?? 'http://localhost:11434'}
                  placeholder="http://localhost:11434"
                  onChange={(event) => updateOllamaParam('base_url', event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`agent-llm-ollama-model-${element.id}`}>{t('agentConfig.row.ollamaModel')}</Label>
                <Input
                  id={`agent-llm-ollama-model-${element.id}`}
                  value={(element.parameters.model as string) ?? ''}
                  placeholder={t('agentConfig.row.ollamaModelPlaceholder')}
                  onChange={(event) => updateOllamaParam('model', event.target.value)}
                />
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor={`agent-llm-parameters-${element.id}`}>{t('agentConfig.row.parameters')}</Label>
            <Textarea
              id={`agent-llm-parameters-${element.id}`}
              className="min-h-[96px] font-mono text-xs"
              spellCheck={false}
              placeholder={'{\n  "temperature": 0.7\n}'}
              value={parametersText}
              onChange={(event) => setParametersText(event.target.value)}
              onBlur={(event) => commitParameters(event.target.value)}
            />
            {parametersError ? <p className="text-xs text-destructive">{parametersError}</p> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`agent-llm-global-context-${element.id}`}>{t('agentConfig.row.globalContext')}</Label>
            <Textarea
              id={`agent-llm-global-context-${element.id}`}
              className="min-h-[64px]"
              placeholder={t('agentConfig.row.globalContextPlaceholder')}
              value={element.global_context ?? ''}
              onChange={(event) => onChange(element.id, { global_context: event.target.value })}
            />
          </div>
          <div className="flex items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-2 text-sm" htmlFor={`agent-llm-default-${element.id}`}>
              <input
                id={`agent-llm-default-${element.id}`}
                type="radio"
                name="agent-llm-default-radio"
                className="h-4 w-4 cursor-pointer accent-brand"
                checked={isDefault}
                onChange={() => onSetDefault(element.id)}
              />
              {t('agentConfig.row.setDefault')}
            </label>
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                const confirmed = await globalConfirm({
                  title: t('agentConfig.confirm.removeLlm.title'),
                  description: t('agentConfig.confirm.removeLlm.description', { name: displayName }),
                  confirmLabel: t('agentConfig.row.remove'),
                  cancelLabel: t('common.cancel'),
                  variant: 'danger',
                });
                if (confirmed) onRemove(element.id);
              }}
              className="text-destructive hover:text-destructive"
            >
              {t('agentConfig.row.remove')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
