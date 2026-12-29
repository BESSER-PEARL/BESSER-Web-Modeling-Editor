import React, { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { GeneratorOption, OptionValue, OptionValues } from '../generatorOptions';

interface OptionFieldsProps {
  generator: string;
  options: GeneratorOption[];
  values: OptionValues;
  onChange: (name: string, value: OptionValue) => void;
  /** The classes of the model, for an option that names one. */
  classNames: string[];
  /** The yes/no options the model itself switches on, and why: they show as on and cannot be changed. */
  alwaysOn?: Record<string, string>;
}

/** A Select item needs a value: this one stands for no value. */
const NONE = '__none__';

/** The options of a generator, one field each, by their declared type. */
export const OptionFields: React.FC<OptionFieldsProps> = ({ generator, options, ...rest }) => (
  <div className="flex min-w-0 flex-col gap-4">
    {options.map((option) => <OptionField key={option.name} generator={generator} option={option} {...rest} />)}
  </div>
);

type OptionFieldProps = Omit<OptionFieldsProps, 'options'> & { option: GeneratorOption };

const OptionField: React.FC<OptionFieldProps> = ({ generator, option, values, onChange, classNames, alwaysOn }) => {
  const { t } = useTranslation();
  const id = useId();
  const { name, type, choices, suggestions } = option;
  const value = values[name];
  const change = (next: OptionValue) => onChange(name, next);
  /** Its translation, under the generator's own key when the name means something else there; else the backend's text. */
  const text = (part: 'label' | 'description') =>
    t([`generation.options.fields.${generator}.${name}.${part}`, `generation.options.fields.${name}.${part}`], option[part]);
  const hint = <p id={`${id}-hint`} className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{text('description')}</p>;

  if (type === 'boolean') {
    const reason = alwaysOn?.[name];
    return (
      <div className="flex items-start gap-2">
        <Checkbox
          id={id}
          checked={value === true || Boolean(reason)}
          disabled={Boolean(reason)}
          onCheckedChange={(checked) => change(checked === true)}
          aria-describedby={`${id}-hint${reason ? ` ${id}-reason` : ''}`}
        />
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor={id} className="font-normal leading-4">{text('label')}</Label>
          {reason && <p id={`${id}-reason`} className="text-xs text-foreground">{reason}</p>}
          {hint}
        </div>
      </div>
    );
  }

  if (type === 'array' && choices.length > 0) {
    const chosen = Array.isArray(value) ? value.map(String) : [];
    return (
      <fieldset className="flex min-w-0 flex-col gap-1.5" aria-describedby={`${id}-hint`}>
        <legend className="mb-1.5 text-sm font-medium leading-none">{text('label')}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {choices.map((choice) => (
            <div key={choice.value} className="flex items-center gap-2">
              <Checkbox
                id={`${id}-${choice.value}`}
                checked={chosen.includes(choice.value)}
                // Nothing chosen would mean all of them to the generator
                disabled={chosen.length === 1 && chosen[0] === choice.value}
                onCheckedChange={(checked) =>
                  change(choices.map((c) => c.value).filter((v) => (v === choice.value ? checked === true : chosen.includes(v))))}
              />
              <Label htmlFor={`${id}-${choice.value}`} className="font-normal">{choice.label}</Label>
            </div>
          ))}
        </div>
        {hint}
      </fieldset>
    );
  }

  const items = option.names === 'class' ? classNames.map((className) => ({ value: className, label: className })) : choices;
  if (option.names === 'class' || choices.length > 0) {
    // A default that names a class this model does not have is the same as none
    const selected = items.some((item) => item.value === value) ? String(value) : NONE;
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={id}>{text('label')}</Label>
        <Select value={selected} onValueChange={(next) => next && change(next === NONE ? null : next)}>
          <SelectTrigger id={id} aria-describedby={`${id}-hint`}><SelectValue /></SelectTrigger>
          <SelectContent>
            {(option.optional || selected === NONE) && <SelectItem value={NONE}>{t('generation.options.none')}</SelectItem>}
            {items.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {hint}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{text('label')}</Label>
      <Input
        id={id}
        type={type === 'integer' ? 'number' : 'text'}
        autoComplete="off"
        spellCheck={false}
        list={suggestions.length > 0 ? `${id}-list` : undefined}
        value={value === null || value === undefined ? '' : String(value)}
        placeholder={option.default === null ? t('generation.options.none') : String(option.default)}
        onChange={(event) => change(type === 'integer' && event.target.value !== '' ? Number(event.target.value) : event.target.value)}
        aria-describedby={`${id}-hint`}
      />
      {suggestions.length > 0 && (
        <datalist id={`${id}-list`}>{suggestions.map((suggestion) => <option key={suggestion} value={suggestion} />)}</datalist>
      )}
      {hint}
    </div>
  );
};
