import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LineageView } from '../LineageView';
import { indexTrace } from '../../../shared/traceability/traceQueries';
import { emptyTraceFile } from '../../../shared/types/traceability';
import type { TraceFile } from '../../../shared/types/traceability';

const time = '2026-10-29T10:00:00.000Z';
const later = '2026-10-29T11:00:00.000Z';

/** Class Book generated into lines 2-3 of sql_alchemy.py, then renamed. */
function trace(): TraceFile {
  return {
    ...emptyTraceFile('p1'),
    actors: [{ id: 'ada', type: 'Person', name: 'Ada', timestamp: time }],
    tools: [{ id: 'gen', type: 'CodeGenerator', name: 'sqlalchemy', version: '8.5.0', timestamp: time }],
    artifacts: [
      { id: 'cd', type: 'ModelArtifact', name: 'Class Diagram', elementId: 'd1', elementType: 'DomainModel', timestamp: time },
      { id: 'book', type: 'ModelArtifact', name: 'Book', elementId: 'c1', elementType: 'Class', parentId: 'cd', timestamp: time },
      { id: 'file', type: 'CodeArtifact', name: 'sql_alchemy.py', path: 'sql_alchemy.py', contentHash: 'h', content: 'a\nclass Book:\n  pass\n', timestamp: time },
      { id: 'lines', type: 'CodeArtifact', name: 'Book (2-3)', path: 'sql_alchemy.py', contentHash: 'h2', startLine: 2, endLine: 3, parentId: 'file', timestamp: time },
    ],
    operations: [
      { id: 'run', type: 'CodeGeneration', status: 'SUCCEEDED', startedAt: time, endedAt: time, performedBy: ['ada'],
        toolCalls: [{ id: 'rc', toolId: 'gen', sequenceNumber: 0, status: 'SUCCEEDED', startedAt: time, logs: [] }],
        reads: ['cd', 'book'], writes: ['file', 'lines'] },
      { id: 'edit', type: 'ModelingSession', status: 'SUCCEEDED', startedAt: later, endedAt: later, performedBy: ['ada'], toolCalls: [],
        reads: [], writes: [],
        changes: [{ id: 'ch', kind: 'UPDATED', artifactId: 'book', feature: 'name', oldValue: 'Libro', newValue: 'Book', timestamp: later }] },
    ],
    traceLinks: [{
      id: 'link', sourceId: 'book', targetId: 'lines', operationId: 'run', timestamp: time,
      evidence: [{ id: 'ev', type: 'RuleEvidence', rule: 'sql_alchemy_template.py.j2#class', timestamp: time }],
      confidence: { id: 'cf', value: 1, timestamp: time },
    }],
  };
}

// Plain DOM queries: role queries walk the accessibility tree and are slow on this large view.
const view = (file: TraceFile, rootId: string | null = null) => {
  const { container } = render(<LineageView index={indexTrace(file)} rootId={rootId} onRootChange={() => {}} onOpenElement={() => {}} />);
  const rowLabels = () => [...container.querySelectorAll('[aria-pressed] > span:first-child')].map((e) => e.textContent);
  const button = (text: string) => [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
  const labelled = (label: string) => container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
  return { container, rowLabels, button, labelled };
};

describe('LineageView', () => {
  beforeEach(() => {
    // jsdom has no layout, so give every row a size for the connectors to be measured.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, right: 10, top: 0, bottom: 10, width: 10, height: 10, x: 0, y: 0, toJSON: () => ({}) });
  });

  it('starts with the diagrams and generation runs, and shows their parts on demand', () => {
    const { container, rowLabels, labelled } = view(trace());
    expect(rowLabels()).toEqual(['Class Diagram', 'Generated SQLAlchemy DDL']);
    // Live: "3 diagrams, prompts and generation runs" for one diagram and two runs.
    expect(container.textContent).toContain('1 diagram and 1 generation run, joined by 1 trace link.');

    fireEvent.click(container.querySelector('[aria-pressed]')!); // clicking a card opens it
    expect(rowLabels()).toEqual(['Class Diagram', 'Book', 'Generated SQLAlchemy DDL']);
    fireEvent.click(labelled('Show the parts of Generated SQLAlchemy DDL')!);
    fireEvent.click(labelled('Show the parts of sql_alchemy.py')!);
    expect(rowLabels()).toEqual(['Class Diagram', 'Book', 'Generated SQLAlchemy DDL', 'sql_alchemy.py', 'Book · lines 2–3']);
    fireEvent.click(labelled('Hide the parts of Generated SQLAlchemy DDL')!);
    expect(rowLabels()).toEqual(['Class Diagram', 'Book', 'Generated SQLAlchemy DDL']);
  });

  it('says when a History lists only the latest edits', () => {
    // Live: the Library diagram's History listed only Book's creations, the latest 8 of its 31 edits, and did not say so.
    const file = trace();
    const edit = file.operations[1];
    if (edit.type === 'ModelingSession') {
      for (let i = 0; i < 10; i += 1) {
        edit.changes.push({ id: `more${i}`, kind: 'UPDATED', artifactId: 'book', feature: 'name', oldValue: `B${i}`, newValue: `B${i + 1}`, timestamp: later });
      }
    }
    const { container } = view(file);
    fireEvent.click(container.querySelector('[aria-pressed]')!); // the diagram
    expect(container.textContent).toContain('The latest 8 of 11 edits. Open in Diagrams for all of them.');
  });

  it('keeps the name of a closed row whole, with its count on the line under it', () => {
    // Live: "Generated Python Cla…", "Generated SQLAlche…": the "1 file" count beside the name took its room.
    const { container } = view(trace());
    const run = [...container.querySelectorAll('[aria-pressed]')].find((b) => b.textContent?.startsWith('Generated SQLAlchemy DDL'))!;
    const count = [...run.querySelectorAll('span')].find((s) => s.textContent === '1 file');
    expect(count?.parentElement?.textContent).toMatch(/2026.*1 file$/); // on the line of the run's time
  });

  it('names each end of a connector with its kind', () => {
    // Live: "Library" twice (the diagram and the class) and "books" twice (two associations) could not be told apart.
    const { container, labelled } = view(trace());
    const connectors = () => [...container.querySelectorAll('li > button')].map((b) => b.querySelector('.sr-only')?.textContent);
    expect(connectors()[0]).toMatch(/^Class Diagram \(class diagram\) → Generated SQLAlchemy DDL · /);
    fireEvent.click(labelled('Show the parts of Class Diagram')!); // its class gets its own connector
    expect(connectors()).toContainEqual(expect.stringMatching(/^Book \(class\) → Generated SQLAlchemy DDL · /));
  });

  it('opens the path to an element whose lineage was asked for, and explains its links', () => {
    const { container, rowLabels, button } = view(trace(), 'book');
    expect(rowLabels()).toEqual(['Class Diagram', 'Book', 'Generated SQLAlchemy DDL']);
    fireEvent.click(button('Lines 2–3')); // in the element's list of links
    expect(container.textContent).toContain('Deterministic rule: sql_alchemy_template.py.j2#class');
    expect(container.textContent).toContain('Out of date, source changed: the source changed after the link was made');
    expect(container.textContent).toContain('Renamed class Libro to Book');
  });

  it('shows the confidence of the selected link, on the canvas and in its detail', () => {
    const file = trace();
    file.operations = file.operations.filter((o) => o.id !== 'edit'); // up to date: no pill of its own
    const { container, button } = view(file, 'book');
    expect(button('1.00')).toBeUndefined(); // a plain rule link carries no pill
    fireEvent.click(button('Lines 2–3')); // the link, from the element's list
    expect(button('1.00')).toBeTruthy();
    expect(container.querySelector('aside')!.textContent).toContain('Confidence1.00'); // the section, once
    expect(container.querySelector('aside')!.textContent).not.toContain('Confidence 1.00'); // no badge
  });

  it('draws the link to a page the user named in sky blue, which the legend explains, and a plain rule link as before', () => {
    const file = trace();
    file.operations = file.operations.filter((o) => o.id !== 'edit'); // up to date
    const strokes = (container: HTMLElement) => [...container.querySelectorAll('svg path[stroke-opacity]')].map((p) => p.getAttribute('class'));
    const plain = view(file, 'book');
    expect(strokes(plain.container)).toEqual(['stroke-slate-400 dark:stroke-slate-500']);
    plain.container.remove();

    file.traceLinks[0].evidence = [{ id: 'ev', type: 'RuleEvidence', rule: 'Page named by the user: the class "Book" is called "Your books" in the GUI (custom name)', timestamp: time }];
    const named = view(file, 'book');
    expect(strokes(named.container)).toEqual(['stroke-sky-500']);
    // The colour and the legend say it: the connector carries no pill
    expect(named.button('Renamed')).toBeUndefined();
    expect(named.container.textContent).toContain('Renamed');
    expect(named.container.querySelector('svg title')?.textContent).toContain('is called "Your books" in the GUI');
    // A page that changed is amber, not sky blue
    file.operations.push({ id: 'again', type: 'ModelingSession', status: 'SUCCEEDED', startedAt: later, endedAt: later, performedBy: ['ada'], toolCalls: [], reads: [], writes: [],
      changes: [{ id: 'c2', kind: 'UPDATED', artifactId: 'lines', feature: 'name', oldValue: 'a', newValue: 'b', timestamp: later }] });
    named.container.remove();
    expect(strokes(view(file, 'book').container)).toEqual(['stroke-warning']);
  });

  it('fades the other links while a link is selected', () => {
    const file = trace();
    file.artifacts.push(
      { id: 'author', type: 'ModelArtifact', name: 'Author', elementId: 'c2', elementType: 'Class', parentId: 'cd', timestamp: time },
      { id: 'alines', type: 'CodeArtifact', name: 'Author (5-6)', path: 'sql_alchemy.py', contentHash: 'h3', startLine: 5, endLine: 6, parentId: 'file', timestamp: time },
    );
    file.traceLinks.push({ ...file.traceLinks[0], id: 'link2', sourceId: 'author', targetId: 'alines' });
    const { container, button } = view(file);
    fireEvent.click(button('Expand all'));
    const opacities = () => [...container.querySelectorAll('svg path[stroke-opacity]')].map((p) => Number(p.getAttribute('stroke-opacity')));
    expect(opacities().every((o) => o > 0.3)).toBe(true);
    fireEvent.click(container.querySelectorAll('svg path.cursor-pointer')[0]); // a line
    expect(opacities().filter((o) => o <= 0.15)).toHaveLength(1); // the other link
  });

  it('shows the log records an AI evidence rests on, though another operation holds them', () => {
    const file = trace();
    // As with the assistant: the messages are the conversation's, the link is the edits'.
    file.tools.push({ id: 'llm', type: 'LLM', name: 'gpt-6-luna', provider: 'openai', timestamp: time });
    file.operations.push({
      id: 'chat', type: 'Conversation', status: 'SUCCEEDED', startedAt: time, endedAt: time, performedBy: ['ada'],
      reads: [], writes: [],
      toolCalls: [{ id: 'call', toolId: 'llm', sequenceNumber: 0, status: 'SUCCEEDED', startedAt: time, logs: [
        { id: 'l1', content: 'Add a Book class', sequenceNumber: 0, logType: 'INPUT_REQUEST', timestamp: time },
        { id: 'l2', content: 'Added the class Book.', sequenceNumber: 1, logType: 'OUTPUT_RESPONSE', timestamp: time },
      ] }],
    });
    file.traceLinks[0].evidence = [{ id: 'ev', type: 'AIEvidence', algorithm: 'gpt-6-luna', logIds: ['l1', 'l2'], timestamp: time }];
    const { container, button } = view(file, 'book');
    fireEvent.click(button('Lines 2–3'));
    const detail = container.querySelector('aside')!.textContent;
    expect(detail).toContain('AI (gpt-6-luna), based on 2 log records');
    expect(detail).toContain('UserAdd a Book class');
    expect(detail).toContain('AssistantAdded the class Book.');
  });

  it('says so when a link has no confidence', () => {
    const file = trace();
    delete file.traceLinks[0].confidence;
    const { container, button } = view(file, 'book');
    fireEvent.click(button('Lines 2–3'));
    expect(container.textContent).toContain('the operation that made this link reported no confidence');
    expect(button('–')).toBeTruthy(); // on the canvas too
  });

  it('opens a bundle of links down to their ends', () => {
    const file = trace();
    file.artifacts.push(
      { id: 'author', type: 'ModelArtifact', name: 'Author', elementId: 'c2', elementType: 'Class', parentId: 'cd', timestamp: time },
      { id: 'alines', type: 'CodeArtifact', name: 'Author (5-6)', path: 'sql_alchemy.py', contentHash: 'h3', startLine: 5, endLine: 6, parentId: 'file', timestamp: time },
    );
    file.traceLinks.push({ ...file.traceLinks[0], id: 'link2', sourceId: 'author', targetId: 'alines' });
    const { rowLabels, button } = view(file);
    fireEvent.click(button('×2'));
    expect(rowLabels()).toEqual(['Class Diagram', 'Author', 'Book', 'Generated SQLAlchemy DDL', 'sql_alchemy.py', 'Book · lines 2–3', 'Author · lines 5–6']);
    expect(button('×2')).toBeUndefined();
  });

  it('tells, on a bundle, how many of its links may be out of date apart from how many it holds', () => {
    // Book was renamed after its link was made; Author's link still holds: one of the two may be out of date.
    const file = trace();
    file.artifacts.push(
      { id: 'author', type: 'ModelArtifact', name: 'Author', elementId: 'c2', elementType: 'Class', parentId: 'cd', timestamp: time },
      { id: 'alines', type: 'CodeArtifact', name: 'Author (5-6)', path: 'sql_alchemy.py', contentHash: 'h3', startLine: 5, endLine: 6, parentId: 'file', timestamp: time },
    );
    file.traceLinks.push({ ...file.traceLinks[0], id: 'link2', sourceId: 'author', targetId: 'alines' });
    const { container } = view(file);
    const pills = [...container.querySelectorAll('button.absolute')].map((b) => b.textContent);
    expect(pills).toEqual(['×2 (1 out of date)']);
    // The overview's list of connectors says the same.
    expect(container.querySelector('aside')!.textContent).toContain('×2(1 out of date)');
  });

  it('marks a single out-of-date link without a count', () => {
    const { container } = view(trace(), 'book');
    const pills = [...container.querySelectorAll('button.absolute')].map((b) => b.textContent);
    expect(pills).toEqual(['1.00Out of date']);
  });

  it('explains the history option and every legend entry in a tooltip', async () => {
    view(trace());
    fireEvent.focus(screen.getByRole('img', { name: /^Off: only the project as it is now/ }));
    expect((await screen.findByRole('tooltip')).textContent).toMatch(/On: also older generations and deleted elements/);
    fireEvent.blur(screen.getByRole('img', { name: /^Off: only the project as it is now/ }));

    const legend = (text: string) => [...document.body.querySelectorAll<HTMLElement>('span[tabindex="0"]')].find((e) => e.textContent === text)!;
    fireEvent.focus(legend('Upstream changed'));
    expect((await screen.findByRole('tooltip')).textContent).toMatch(/^Neither end changed, but something the source was derived from did/);
    for (const entry of ['Rule', 'AI decision (its pill says “AI”)', 'Out of date', 'Thicker: more confident']) {
      expect(legend(entry)).toBeTruthy();
    }
  });

  it('expands and collapses everything, and goes full screen', () => {
    const { rowLabels, button } = view(trace());
    fireEvent.click(button('Expand all'));
    expect(rowLabels()).toContain('Book · lines 2–3');
    fireEvent.click(button('Collapse all'));
    expect(rowLabels()).toEqual(['Class Diagram', 'Generated SQLAlchemy DDL']);

    fireEvent.click(button('Full screen'));
    expect(document.body.querySelector('.fixed.inset-0')).toBeTruthy(); // a portal: full screen leaves the page
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.body.querySelector('.fixed.inset-0')).toBeNull();
  });

  it('keeps full screen when the lineage starts from another element', () => {
    // The page keeps the starting point, as TraceabilityPage does.
    const Page = () => {
      const [root, setRoot] = React.useState<string | null>(null);
      return <LineageView index={indexTrace(trace())} rootId={root} onRootChange={setRoot} onOpenElement={() => {}} />;
    };
    render(<Page />);
    const find = (selector: string, text: string) =>
      [...document.body.querySelectorAll<HTMLElement>(selector)].find((e) => e.textContent?.startsWith(text))!;
    fireEvent.click(find('button', 'Full screen'));
    fireEvent.click(find('[aria-pressed]', 'Class Diagram')); // opens it
    fireEvent.click(find('[aria-pressed]', 'Book'));
    fireEvent.click(find('button', 'Show its lineage'));
    expect(document.body.textContent).toContain('Exit full screen');
    expect(document.body.querySelector('.fixed.inset-0')).toBeTruthy();
  });

  it('zooms the canvas', () => {
    const { labelled, button } = view(trace());
    fireEvent.click(labelled('Zoom in')!);
    expect(button('125%')).toBeTruthy();
    fireEvent.click(button('125%')); // resets
    expect(button('100%')).toBeTruthy();
  });
});
