import React, { useEffect, useRef, useState } from 'react';

const SCROLLBAR_CSS = `
.side-scroll { width: 100%; overflow-x: auto; }
.side-scroll::-webkit-scrollbar { height: 10px; }
.side-scroll::-webkit-scrollbar-thumb { border-radius: 9999px; background-color: var(--ds-muted, #94a3b8); }`;

/**
 * A box that scrolls sideways when its content is wider, and says so: phones and Macs hide the scrollbar. As in the
 * generated app (SideScroll.tsx in BESSER), but the hint is above, where it is seen without scrolling down the canvas.
 * At the last column it hides but keeps its place, so that the table does not jump.
 */
export const SideScroll: React.FC<{ hint: string; children: React.ReactNode }> = ({ hint, children }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const [wider, setWider] = useState(false);
  const [atEnd, setAtEnd] = useState(false);

  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      setWider(box.scrollWidth > box.clientWidth + 1);
      setAtEnd(box.scrollLeft + box.clientWidth >= box.scrollWidth - 1);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    Array.from(box.children).forEach((child) => observer.observe(child));
    box.addEventListener('scroll', measure);
    return () => {
      observer.disconnect();
      box.removeEventListener('scroll', measure);
    };
  }, []);

  return (
    <div>
      <style>{SCROLLBAR_CSS}</style>
      {wider && (
        <div
          style={{
            marginBottom: '6px', color: 'var(--ds-muted, #64748b)', fontSize: '13px', textAlign: 'right',
            visibility: atEnd ? 'hidden' : 'visible',
          }}
        >
          {hint} <span aria-hidden="true">→</span>
        </div>
      )}
      <div ref={boxRef} className="side-scroll" tabIndex={wider ? 0 : undefined}>{children}</div>
    </div>
  );
};
