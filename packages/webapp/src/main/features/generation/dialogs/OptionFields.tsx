import React, { useId, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { changesWith, lacksMethods, same, type GeneratorOption, type OptionValue, type OptionValues } from '../generatorOptions';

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

/** The options of a generator, one field each, by their declared type; the rarely needed ones are folded. */
export const OptionFields: React.FC<OptionFieldsProps> = ({ options, onChange, ...rest }) => {
  const { t } = useTranslation();
  const folded = options.filter((option) => option.more);
  // What the project already changed is not hidden
  const [isOpen, setIsOpen] = useState(() => folded.some(({ name, default: usual }) => !same(rest.values[name] ?? null, usual)));
  const change = (name: string, value: OptionValue) => {
    const changes = changesWith(rest.values, name, value);
    // Nor is one that changes along with another
    if (folded.some((option) => option.name !== name && option.name in changes)) setIsOpen(true);
    Object.entries(changes).forEach(([changed, next]) => onChange(changed, next));
  };
  const fields = (shown: GeneratorOption[]) =>
    shown.map((option) => <OptionField key={option.name} option={option} onChange={change} {...rest} />);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {fields(options.filter((option) => !option.more))}
      {folded.length > 0 && (
        <Collapsible open={isOpen} onOpenChange={setIsOpen}>
          <CollapsibleTrigger className="group flex w-full items-center gap-1.5 rounded-sm py-1 text-left text-sm font-medium ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            <ChevronRight className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-90" aria-hidden="true" />
            {t('generation.options.more')}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="flex min-w-0 flex-col gap-4 pt-3">{fields(folded)}</div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
};

type OptionFieldProps = Omit<OptionFieldsProps, 'options'> & { option: GeneratorOption };

const OptionField: React.FC<OptionFieldProps> = ({ generator, option, values, onChange, classNames, alwaysOn }) => {
  const { t } = useTranslation();
  const id = useId();
  const { name, type, choices, suggestions } = option;
  const value = values[name];
  const change = (next: OptionValue) => onChange(name, next);
  /** Its translation, under the generator's own key when the name means something else there; else the backend's text. */
  const text = (part: string, fallback: string) =>
    t([`generation.options.fields.${generator}.${name}.${part}`, `generation.options.fields.${name}.${part}`], fallback);
  const label = text('label', option.label);
  const hint = <p id={`${id}-hint`} className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{text('description', option.description)}</p>;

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
          <Label htmlFor={id} className="font-normal leading-4">{label}</Label>
          {reason && <p id={`${id}-reason`} className="text-xs text-foreground">{reason}</p>}
          {hint}
        </div>
      </div>
    );
  }

  if (type === 'array' && choices.length > 0) {
    const alone = option.alone ?? [];
    const given = Array.isArray(value) ? value.map(String) : [String(value)];
    const chosen = choices.map((choice) => choice.value).filter((choice) => given.includes(choice));
    /** What is chosen after a click on `choice`: one that stands by itself clears the others, and they clear it. */
    const after = (choice: string): string[] => {
      if (chosen.includes(choice)) return chosen.filter((v) => v !== choice);
      if (alone.includes(choice)) return [choice]; // e.g. "auto" of extra_routes
      return choices.map((c) => c.value).filter((v) => v === choice || (chosen.includes(v) && !alone.includes(v)));
    };
    const isUnusable = (choice: string) => !chosen.includes(choice) && lacksMethods(values, name, choice);
    return (
      <fieldset className="flex min-w-0 flex-col gap-1.5" aria-describedby={`${id}-hint`}>
        <legend className="mb-1.5 text-sm font-medium leading-none">{label}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {choices.map((choice) => (
            <div key={choice.value} className="flex items-center gap-2">
              <Checkbox
                id={`${id}-${choice.value}`}
                checked={chosen.includes(choice.value)}
                // Nothing chosen would mean all of them to the generator
                disabled={after(choice.value).length === 0 || isUnusable(choice.value)}
                onCheckedChange={() => change(after(choice.value))}
              />
              <Label htmlFor={`${id}-${choice.value}`} className="font-normal">{text(`choices.${choice.value}`, choice.label)}</Label>
            </div>
          ))}
        </div>
        {choices.some((choice) => isUnusable(choice.value)) && (
          <p className="text-xs text-foreground">{t('generation.options.needsMethod')}</p>
        )}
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
        <Label htmlFor={id}>{label}</Label>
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

  // A list without fixed choices is typed as names with commas; chosenValues makes the list
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type === 'integer' ? 'number' : 'text'}
        autoComplete="off"
        spellCheck={false}
        list={suggestions.length > 0 ? `${id}-list` : undefined}
        value={Array.isArray(value) ? value.join(', ') : String(value ?? '')}
        placeholder={option.default === null ? t('generation.options.none') : String(option.default)}
        onChange={(event) => change(type === 'integer' && event.target.value !== '' ? Number(event.target.value) : event.target.value)}
        aria-describedby={`${id}-hint${type === 'array' ? ` ${id}-separate` : ''}`}
      />
      {suggestions.length > 0 && (
        <datalist id={`${id}-list`}>{suggestions.map((suggestion) => <option key={suggestion} value={suggestion} />)}</datalist>
      )}
      {hint}
      {type === 'array' && <p id={`${id}-separate`} className="text-xs text-muted-foreground">{t('generation.options.commas')}</p>}
    </div>
  );
};
