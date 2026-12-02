import React from 'react';
import { useTranslation } from 'react-i18next';
import { X, User, HelpCircle } from 'lucide-react';
import { attributeIconService } from '../../../shared/services/attribute-icons/attributeIconService';

interface AttributeChipProps {
  containerClass: string;
  attribute: string;
  value?: string;
  enumValues?: string[];
  onValueChange: (value: string) => void;
  onRemove: () => void;
  displayName?: string;
}

// Map icon names to Lucide components
const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  User,
  HelpCircle,
};

export const AttributeChip: React.FC<AttributeChipProps> = ({
  containerClass,
  attribute,
  value,
  enumValues = [],
  onValueChange,
  onRemove,
  displayName = attribute,
}) => {
  const { t } = useTranslation();
  const iconName = attributeIconService.getIconName(containerClass, attribute, value);
  const IconComponent = ICON_MAP[iconName] || HelpCircle;

  const isEnum = enumValues.length > 0;

  return (
    <div className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-brand/5 px-2.5 text-sm transition-colors hover:bg-brand/10">
      <div className="flex items-center gap-1.5">
        <IconComponent className="size-3.5 text-brand" />
        <span className="font-medium text-foreground">{displayName}</span>
      </div>

      {value ? (
        <span className="text-muted-foreground">{value}</span>
      ) : (
        <span className="text-muted-foreground">{t('userProfileForm.chip.notSet')}</span>
      )}

      {isEnum ? (
        <select
          className="ml-1 h-5 rounded-sm border-0 bg-transparent text-xs text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring/70"
          value={value || ''}
          onChange={(e) => onValueChange(e.target.value)}
          onClick={(e) => e.stopPropagation()}
          title={t('userProfileForm.chip.change', { name: displayName })}
          aria-label={t('userProfileForm.chip.change', { name: displayName })}
        >
          <option value="">—</option>
          {enumValues.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      ) : (
        <input
          type="text"
          className="ml-1 h-5 w-20 rounded-sm border-0 bg-transparent text-xs text-foreground outline-hidden placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/70"
          value={value || ''}
          placeholder={t('userProfileForm.chip.valuePlaceholder')}
          onChange={(e) => onValueChange(e.target.value)}
          onClick={(e) => e.stopPropagation()}
          title={t('userProfileForm.chip.set', { name: displayName })}
          aria-label={t('userProfileForm.chip.set', { name: displayName })}
        />
      )}

      <button
        className="ml-1 rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
        title={t('userProfileForm.chip.remove', { name: displayName })}
        aria-label={t('userProfileForm.chip.remove', { name: displayName })}
      >
        <X className="size-3" />
      </button>
    </div>
  );
};
