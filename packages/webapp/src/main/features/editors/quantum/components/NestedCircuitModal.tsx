import React, { useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '@/lib/utils';
import { buttonVariants } from '@/components/ui/button';
import { inputBaseClass } from '@/components/ui/input';
import { Dialog, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog';
import { Circuit, Gate, InitialState } from '../types';
import { CircuitEditor } from './CircuitEditor';

interface NestedCircuitModalProps {
  gate: Gate;
  onClose: () => void;
  onSave: (circuit: Circuit, name?: string, color?: string) => void;
}

export function NestedCircuitModal({ gate, onClose, onSave }: NestedCircuitModalProps): JSX.Element {
  const { t } = useTranslation();
  const [gateName, setGateName] = useState<string>(gate.label || '');
  const [gateColor, setGateColor] = useState<string>(gate.backgroundColor || '#FFE8CC');
  const [circuit, setCircuit] = useState<Circuit>(() => {
    return (
      gate.nestedCircuit || {
        columns: [],
        qubitCount: gate.height || 2,
        initialStates: Array(gate.height || 2).fill('|0⟩'),
      }
    );
  });

  const handleCircuitChange = useCallback((newCircuit: Circuit) => {
    setCircuit(newCircuit);
  }, []);

  const handleSave = useCallback(() => {
    onSave(circuit, gateName, gateColor);
  }, [circuit, gateName, gateColor, onSave]);

  const handleAddQubit = useCallback(() => {
    setCircuit((prev) => {
      const newQubitCount = prev.qubitCount + 1;
      const newColumns = prev.columns.map((col) => ({
        gates: [...col.gates, null],
      }));
      const newInitialStates: InitialState[] = [...(prev.initialStates || []), '|0⟩'];
      return {
        ...prev,
        qubitCount: newQubitCount,
        columns: newColumns,
        initialStates: newInitialStates,
      };
    });
  }, []);

  const handleRemoveQubit = useCallback(() => {
    if (circuit.qubitCount <= 1) return;

    setCircuit((prev) => {
      const newQubitCount = prev.qubitCount - 1;
      const newColumns = prev.columns.map((col) => ({
        gates: col.gates.slice(0, -1),
      }));
      const newInitialStates: InitialState[] = (prev.initialStates || []).slice(0, -1) as InitialState[];
      return {
        ...prev,
        qubitCount: newQubitCount,
        columns: newColumns,
        initialStates: newInitialStates,
      };
    });
  }, [circuit.qubitCount]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPortal>
        <DialogOverlay />
        {/* Centered with inset-0 + m-auto, not a transform: a transformed ancestor would
            become the containing block of the fixed-position drag ghost and offset it. */}
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 m-auto bg-card text-card-foreground border border-border rounded-xl shadow-popover w-[min(95vw,1100px)] h-[min(90vh,800px)] flex flex-col overflow-hidden focus:outline-hidden data-[state=open]:animate-in data-[state=open]:fade-in-0"
        >
          <div className="px-5 py-4 border-b border-border flex flex-col gap-3">
            <div className="flex justify-between items-center">
              <DialogTitle className="m-0 text-base font-semibold leading-normal tracking-tight text-foreground">
                {t('editors.quantum.editFunctionGate')}
              </DialogTitle>
              <button
                className="bg-transparent border border-transparent text-xl cursor-pointer p-0 size-7 flex items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/70"
                onClick={onClose}
                aria-label={t('editors.quantum.closeModal')}
                title={t('common.close')}
              >
                ×
              </button>
            </div>
            <input
              type="text"
              className={cn(inputBaseClass, 'h-8')}
              placeholder={t('editors.quantum.gateNamePlaceholder')}
              aria-label={t('editors.quantum.gateName')}
              value={gateName}
              onChange={(e) => setGateName(e.target.value)}
              autoFocus
            />
            <div className="flex items-center gap-3">
              <span className="text-sm text-muted-foreground">{t('editors.quantum.gateColor')}</span>
              <div className="flex gap-1.5">
                {['#FFE8CC', '#E8F4FF', '#E8FFE8', '#FFE8E8', '#F0E8FF', '#FFF8E8', '#E8FFFF', '#FFE8F4'].map(
                  (color) => (
                    <button
                      key={color}
                      onClick={() => setGateColor(color)}
                      className={cn(
                        'size-6 p-0 rounded cursor-pointer',
                        gateColor === color ? 'border-2 border-foreground' : 'border border-input',
                      )}
                      style={{ backgroundColor: color }}
                      aria-label={t('editors.quantum.selectGateColor', { color })}
                      title={color}
                    />
                  ),
                )}
                <input
                  type="color"
                  className="size-6 p-0 border border-input rounded cursor-pointer bg-background"
                  value={gateColor}
                  onChange={(e) => setGateColor(e.target.value)}
                  title={t('editors.quantum.customColor')}
                  aria-label={t('editors.quantum.customColor')}
                />
              </div>
            </div>
          </div>

          <div className="p-5 overflow-auto flex-1 flex gap-5 bg-(--quantum-editor-bg,#ffffff)">
            <CircuitEditor
              initialCircuit={circuit}
              onCircuitChange={handleCircuitChange}
              isActive={true}
              keyboardCapturePhase={true}
              compactPalette={true}
              style={{ flex: 1, minHeight: '400px' }}
            />
          </div>

          <div className="px-5 py-3 border-t border-border flex justify-between items-center gap-3">
            <div className="flex items-center gap-2 text-sm text-foreground">
              <span>{t('editors.quantum.qubits', { count: circuit.qubitCount })}</span>
              <button
                className={buttonVariants({ variant: 'outline', size: 'icon-sm' })}
                onClick={handleRemoveQubit}
                disabled={circuit.qubitCount <= 1}
                aria-label={t('editors.quantum.removeQubit')}
                title={t('editors.quantum.removeQubit')}
              >
                −
              </button>
              <button
                className={buttonVariants({ variant: 'outline', size: 'icon-sm' })}
                onClick={handleAddQubit}
                aria-label={t('editors.quantum.addQubit')}
                title={t('editors.quantum.addQubit')}
              >
                +
              </button>
            </div>
            <div className="flex gap-3">
              <button className={buttonVariants({ variant: 'outline' })} onClick={onClose}>
                {t('common.cancel')}
              </button>
              <button className={buttonVariants({ variant: 'default' })} onClick={handleSave}>
                {t('editors.quantum.saveCircuit')}
              </button>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
