import React from 'react';
import { Checkbox } from '@/components/ui/checkbox';

interface RecordImportTraceOptionProps {
  id: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  hint: string;
  disabled?: boolean;
}

/** A box of the imports that read a database schema (live, a .sql file, a repo): record a trace, draw the component diagrams. */
export const RecordImportTraceOption: React.FC<RecordImportTraceOptionProps> = ({
  id, checked, onCheckedChange, label, hint, disabled,
}) => (
  <label
    htmlFor={id}
    className="flex cursor-pointer items-start gap-3 rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5"
  >
    <Checkbox
      id={id}
      className="mt-0.5"
      checked={checked}
      disabled={disabled}
      onCheckedChange={(next) => onCheckedChange(next === true)}
      data-testid={id}
    />
    <span className="min-w-0 text-sm">
      {label}
      <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>
    </span>
  </label>
);
