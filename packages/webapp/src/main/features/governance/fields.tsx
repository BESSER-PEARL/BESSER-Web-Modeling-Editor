import React from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { FormControl, FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { GovernanceHelp } from './GovernanceHelp';
import type { EntrySection } from './model';

interface TextFieldProps {
  label: string;
  value?: string;
  onChange: (value: string) => void;
  required?: boolean;
  readOnly?: boolean;
  placeholder?: string;
  helperText?: string;
  suggestions?: readonly string[];
}

export function TextField({
  label,
  value = '',
  onChange,
  required,
  readOnly,
  placeholder,
  helperText,
  suggestions,
}: TextFieldProps) {
  const listId = React.useId();
  return (
    <FormField label={label} required={required} helperText={helperText}>
      <FormControl>
        <Input
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
          placeholder={placeholder}
          list={suggestions ? listId : undefined}
          required={required}
          readOnly={readOnly}
        />
      </FormControl>
      {suggestions && (
        <datalist id={listId}>
          {suggestions.map((suggestion) => (
            <option value={suggestion} key={suggestion} />
          ))}
        </datalist>
      )}
    </FormField>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  placeholder,
  helperText,
}: {
  label: string;
  value?: number;
  onChange: (value: number | undefined) => void;
  min?: number;
  max?: number;
  placeholder?: string;
  helperText?: string;
}) {
  return (
    <FormField label={label} helperText={helperText}>
      <FormControl>
        <Input
          type="number"
          step="any"
          min={min}
          max={max}
          placeholder={placeholder}
          value={value ?? ''}
          onChange={(event) => {
            const number = event.currentTarget.valueAsNumber;
            onChange(Number.isNaN(number) ? undefined : number);
          }}
        />
      </FormControl>
    </FormField>
  );
}

const selectClass =
  'w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function SelectField<T extends string>({
  label,
  value,
  onChange,
  options,
  optional,
  optionLabel,
  helperText,
}: {
  label: string;
  value: T | '';
  onChange: (value: T | '') => void;
  options: readonly T[];
  optional?: boolean;
  optionLabel?: (option: T) => string;
  helperText?: ReactNode;
}) {
  const { t } = useTranslation();
  const missing = value !== '' && !options.includes(value);
  return (
    <FormField label={label} helperText={helperText}>
      <FormControl>
        <select
          className={`${selectClass} h-10`}
          value={value}
          onChange={(event) => {
            const match = options.find((option) => option === event.currentTarget.value);
            onChange(match ?? '');
          }}
        >
          {(optional || !value || missing) && <option value="">{t('governance.none')}</option>}
          {missing && (
            <option value={value} disabled>
              {value}
            </option>
          )}
          {options.map((option) => (
            <option key={option} value={option}>
              {optionLabel?.(option) ?? option}
            </option>
          ))}
        </select>
      </FormControl>
    </FormField>
  );
}

export function MultiField({
  label,
  value,
  onChange,
  options,
  helperText,
}: {
  label: string;
  value: readonly string[];
  onChange: (value: string[]) => void;
  options: readonly string[];
  helperText?: string;
}) {
  const { t } = useTranslation();
  const id = React.useId();
  return (
    <fieldset className="space-y-1" aria-describedby={helperText ? id : undefined}>
      <legend className="text-xs font-medium text-muted-foreground">{label}</legend>
      {options.length ? (
        <div className="flex max-h-36 flex-wrap gap-2 overflow-auto rounded-md border border-input p-2">
          {options.map((option) => (
            <label key={option} className="inline-flex items-center gap-1.5 rounded bg-muted px-2 py-1 text-sm">
              <input
                type="checkbox"
                className="accent-primary"
                checked={value.includes(option)}
                onChange={(event) =>
                  onChange(
                    event.currentTarget.checked
                      ? [...value.filter((item) => options.includes(item)), option]
                      : value.filter((item) => item !== option),
                  )
                }
              />
              {option}
            </label>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('governance.noOptions')}</p>
      )}
      {helperText && (
        <p id={id} className="text-xs leading-snug text-muted-foreground">
          {helperText}
        </p>
      )}
    </fieldset>
  );
}

export function ToggleField({
  label,
  value,
  onChange,
  helperText,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
  helperText?: string;
}) {
  const id = React.useId();
  return (
    <div className="space-y-1">
      <label className="inline-flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={value}
          aria-describedby={helperText ? id : undefined}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
        {label}
      </label>
      {helperText && (
        <p id={id} className="text-xs leading-snug text-muted-foreground">
          {helperText}
        </p>
      )}
    </div>
  );
}

export function AddedEntries({
  section,
  entries,
  onEdit,
}: {
  section: EntrySection | 'conditions' | 'phaseConditions';
  entries: readonly string[];
  onEdit?: (index: number) => void;
}) {
  const { t, i18n } = useTranslation();
  const entryKey = `governance.help.entries.${section}`;
  const empty = i18n.exists(`${entryKey}.empty`) ? t(`${entryKey}.empty`) : undefined;
  const info = i18n.exists(`${entryKey}.info`) ? t(`${entryKey}.info`) : undefined;
  if (!entries.length && !empty && !info) return null;

  return (
    <div className="space-y-1 rounded-md border bg-muted/30 p-3">
      <p className="text-xs font-medium text-foreground">{t(`${entryKey}.label`)}</p>
      {entries.length > 0 ? (
        <ul className="divide-y text-sm">
          {entries.map((entry, index) => (
            <li key={index} className="flex items-center justify-between gap-2 break-words py-1.5">
              <span className="min-w-0">{entry}</span>
              {onEdit && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={t('governance.editEntry', { entry })}
                  onClick={() => onEdit(index)}
                >
                  {t('governance.edit')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : empty ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : null}
      {info && <p className="text-xs text-muted-foreground">{info}</p>}
    </div>
  );
}

export function EntryForm({
  section,
  addLabel,
  entries,
  onAdd,
  onClear,
  editing,
  children,
}: {
  section: EntrySection;
  addLabel: string;
  entries: readonly string[];
  onAdd: () => string | undefined;
  onClear: () => void;
  editing?: { index?: number; onEdit: (index: number) => void; onCancel: () => void };
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const id = React.useId();
  const [error, setError] = React.useState<string>();
  const fields = React.useRef<HTMLDivElement>(null);
  const isEditing = editing?.index !== undefined;
  const showListFirst = Boolean(editing && entries.length);
  const entryList = (
    <AddedEntries
      section={section}
      entries={entries}
      onEdit={editing && !isEditing ? (index) => {
        editing.onEdit(index);
        setError(undefined);
        fields.current?.querySelector<HTMLElement>('input, select')?.focus();
      } : undefined}
    />
  );
  return (
    <Collapsible asChild>
      <section aria-labelledby={id} className="rounded-lg border bg-card shadow-sm">
        <h2 id={id} className="font-semibold text-foreground">
          <CollapsibleTrigger
            type="button"
            className="group flex w-full items-center justify-between gap-3 rounded-lg p-4 text-left hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[state=open]:rounded-b-none"
          >
            {t(`governance.sections.${section}`)}
            <ChevronDown
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground group-data-[state=open]:rotate-180"
            />
          </CollapsibleTrigger>
        </h2>
        <CollapsibleContent className="space-y-4 border-t p-4">
          {showListFirst && entryList}
          <GovernanceHelp>{t(`governance.help.sections.${section}`)}</GovernanceHelp>
          <div ref={fields} className="space-y-4">{children}</div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {t(`governance.errors.${error}`)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => setError(onAdd())}>
              {isEditing ? t('governance.saveEntry') : addLabel}
            </Button>
            {isEditing && (
              <Button type="button" size="sm" variant="outline" onClick={() => {
                editing?.onCancel();
                setError(undefined);
              }}>
                {t('governance.cancelEdit')}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                onClear();
                setError(undefined);
              }}
              disabled={entries.length === 0}
            >
              {t('governance.clearAll')}
            </Button>
          </div>
          {!showListFirst && entryList}
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}
