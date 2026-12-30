import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SourceCodePanel } from '../lineage/SourceCodePanel';
import type { SourceView } from '../../../shared/traceability/sourceClasses';
import type { CodeArtifact } from '../../../shared/types/traceability';
import type { SourceImportDeviation } from '../../../shared/types/project';

const artifact = (extra: Partial<CodeArtifact>): CodeArtifact =>
  ({ id: 'a', type: 'CodeArtifact', name: 'shop', path: 'shop.sql', contentHash: 'a'.repeat(64), timestamp: '2026-01-01T00:00:00.000Z', ...extra }) as CodeArtifact;

const file = artifact({ id: 'file' });
const block = artifact({ id: 'table', name: 'customer', parentId: 'file', startLine: 10, endLine: 12 });
const view: SourceView = { file, block, focus: block, lines: ['CREATE TABLE customer (', '  id INT,', '  KEY (id)', ');'] };

const deviation = (line: number | null): SourceImportDeviation => ({
  code: 'index', message: 'Index (id) is not held by the model.', object: 'customer', line, limit: 'model',
});

describe('SourceCodePanel', () => {
  it('asks for a table when nothing is picked', () => {
    render(<SourceCodePanel view={null} />);
    expect(screen.getByText(/Pick a table in the source file/)).toBeTruthy();
  });

  it('lists the features not covered yet that sit on the shown lines, and only those', () => {
    render(<SourceCodePanel view={view} deviations={[deviation(12), deviation(40), deviation(null)]} />);
    expect(screen.getByText('Features not covered yet')).toBeTruthy();
    expect(screen.getAllByText(/Index \(id\) is not held by the model\./)).toHaveLength(1);
  });

  it('shows no heading for a table without any', () => {
    render(<SourceCodePanel view={view} deviations={[deviation(40)]} />);
    expect(screen.queryByText('Features not covered yet')).toBeNull();
  });

  it('says so when the source text was not kept', () => {
    render(<SourceCodePanel view={{ ...view, lines: null }} />);
    expect(screen.getByText(/source text was not kept/)).toBeTruthy();
  });
});
