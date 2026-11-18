import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { inputBaseClass } from '@/components/ui/input';
import { Gate } from './Gate';
import { TOOLBOX_GROUPS, GATES } from '../constants';
import { GateType } from '../types';

interface GatePaletteProps {
  onDragStart?: (gate: GateType, e: React.MouseEvent) => void;
  /** Gate armed for click-to-place, if any. */
  armedGate?: GateType | null;
  onArmGate?: (gate: GateType | null) => void;
}

export const GatePalette: React.FC<GatePaletteProps> = ({ onDragStart, armedGate, onArmGate }) => {
  const { t } = useTranslation();
  const [selectedToolbox, setSelectedToolbox] = useState('Toolbox');
  const getGate = (type: string) => GATES.find((g) => g.type === type);

  const filteredGroups = TOOLBOX_GROUPS.filter((group) => group.toolbox === selectedToolbox);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className={cn('p-3 relative z-10', 'border-b border-border')}>
        {/* Toolbox Select */}
        <div className="relative w-full">
          <select
            id="toolbox-select"
            aria-label={t('editors.quantum.toolboxLabel')}
            value={selectedToolbox}
            onChange={(e) => setSelectedToolbox(e.target.value)}
            className={cn(inputBaseClass, 'h-8 pr-8 font-medium cursor-pointer appearance-none')}
          >
            <option value="Toolbox">{t('editors.quantum.toolbox1')}</option>
            <option value="Toolbox2">{t('editors.quantum.toolbox2')}</option>
          </select>
          <ChevronDown
            aria-hidden
            className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
        </div>
        {armedGate && (
          <p role="status" className="mt-2 text-xs text-muted-foreground">
            {t('editors.quantum.armedHint', { gate: getGate(armedGate)?.label || armedGate })}
          </p>
        )}
      </div>

      <div className="quantum-editor-palette-content flex-1 overflow-y-auto p-3">
        {filteredGroups.map((group, index) => (
          <div key={group.name} className={cn('mb-4', index === filteredGroups.length - 1 && 'mb-0')}>
            <div className="mb-1.5 text-2xs font-medium text-muted-foreground">{group.name}</div>
            <div className="flex flex-wrap gap-[5px]">
              {group.gates.map((gateType) => {
                const gate = getGate(gateType);
                if (!gate) return null;
                const isArmed = armedGate === gate.type;
                return (
                  <button
                    key={gate.id}
                    type="button"
                    aria-label={t('editors.quantum.placeGateLabel', { gate: gate.label || gate.type })}
                    aria-pressed={isArmed}
                    onClick={() => onArmGate?.(isArmed ? null : gate.type)}
                    className={cn(
                      'rounded-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-(--quantum-editor-primary,#0284c7) focus-visible:ring-offset-1',
                      isArmed && 'ring-2 ring-(--quantum-editor-primary,#0284c7) ring-offset-1',
                    )}
                  >
                    <Gate gate={gate} onMouseDown={(e) => onDragStart && onDragStart(gate.type, e)} />
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
