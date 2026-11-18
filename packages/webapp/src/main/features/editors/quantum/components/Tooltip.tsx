import React, { createContext, useContext, useState, ReactNode } from 'react';
import { Z_INDEX } from '../../../../shared/constants/z-index';

interface TooltipData {
  visible: boolean;
  x: number;
  y: number;
  title: string;
  description: string;
}

interface TooltipContextType {
  showTooltip: (x: number, y: number, title: string, description: string) => void;
  hideTooltip: () => void;
}

const TooltipContext = createContext<TooltipContextType | undefined>(undefined);

export const useTooltip = () => {
  const context = useContext(TooltipContext);
  if (!context) {
    throw new Error('useTooltip must be used within a TooltipProvider');
  }
  return context;
};

export const TooltipProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [tooltip, setTooltip] = useState<TooltipData>({
    visible: false,
    x: 0,
    y: 0,
    title: '',
    description: '',
  });

  const showTooltip = (x: number, y: number, title: string, description: string) => {
    setTooltip({ visible: true, x, y, title, description });
  };

  const hideTooltip = () => {
    setTooltip((prev) => ({ ...prev, visible: false }));
  };

  return (
    <TooltipContext.Provider value={{ showTooltip, hideTooltip }}>
      {children}
      {tooltip.visible && (
        <div
          className="fixed px-2.5 py-2 rounded-lg border border-border bg-popover text-popover-foreground shadow-popover pointer-events-none max-w-[300px] text-sm"
          style={{
            zIndex: Z_INDEX.DROPDOWN,
            left: tooltip.x + 15,
            top: tooltip.y + 15,
          }}
        >
          <div className="font-bold mb-1">{tooltip.title}</div>
          <div className="text-xs text-muted-foreground">{tooltip.description}</div>
        </div>
      )}
    </TooltipContext.Provider>
  );
};
