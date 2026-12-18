import React from 'react';
import Markdown from 'react-markdown';

export const GovernanceHelp = React.memo(function GovernanceHelp({ children }: { children: string }) {
  return (
    <div className="min-w-0 space-y-2 break-words text-sm leading-relaxed text-muted-foreground [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:border [&_pre]:bg-muted/30 [&_pre]:p-3 [&_pre]:text-xs [&_strong]:font-semibold [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:pl-5">
      <Markdown>{children}</Markdown>
    </div>
  );
});
