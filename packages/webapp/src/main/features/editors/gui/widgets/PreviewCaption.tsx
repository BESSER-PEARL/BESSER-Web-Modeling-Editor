import React from 'react';

/** What a widget is connected to; only on the canvas, never in the generated app. */
export const PreviewCaption: React.FC<{ text: string }> = ({ text }) => (
  <div
    className="preview-caption"
    title={text}
    style={{
      position: 'absolute', left: 8, right: 8, bottom: 2, fontFamily: 'var(--ds-font, Arial, sans-serif)', fontSize: 11, color: 'var(--ds-muted, #64748b)',
      textAlign: 'center', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
    }}
  >
    {text}
  </div>
);
