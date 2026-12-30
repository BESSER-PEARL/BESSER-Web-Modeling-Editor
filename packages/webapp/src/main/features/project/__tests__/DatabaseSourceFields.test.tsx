import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../shared/api/api-client';
import { decodeSqlFile, isDatabaseSourceComplete, deviationsOf, requestDatabaseDiagram } from '../DatabaseSourceFields';

const dbToDomainModel = vi.hoisted(() => vi.fn());
vi.mock('../../../shared/api/reverse', () => ({ dbToDomainModel }));

const response = (warnings: Array<Record<string, unknown>> | null) =>
  ({ title: 'shop', model: {}, diagramType: 'ClassDiagram', exportedAt: '', version: '1', warnings }) as never;

describe('database source', () => {
  it('decodes a dump as UTF-8, or as UTF-16 when its byte-order mark says so (PowerShell redirects)', () => {
    const utf8 = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('CREATE TABLE é')]);
    expect(decodeSqlFile(utf8.buffer)).toBe('CREATE TABLE é');
    const utf16 = new Uint8Array([0xff, 0xfe, ...[...'CREATE TABLE é'].flatMap((c) => [c.charCodeAt(0), 0])]);
    expect(decodeSqlFile(utf16.buffer)).toBe('CREATE TABLE é');
  });

  it('is complete once there is some SQL or a URL', () => {
    expect(isDatabaseSourceComplete({ kind: 'ddl', dialect: 'mysql', source: '  ' })).toBe(false);
    expect(isDatabaseSourceComplete({ kind: 'live', dialect: 'mysql', source: 'mysql+pymysql://u:p@h/d' })).toBe(true);
  });

  it('reads each warning as a deviation, with the part of BESSER that lacks it', () => {
    const deviations = deviationsOf(
      response([
        { code: 'view', message: 'not mapped', object: 'vip', line: 58, limit: 'model' },
        { code: 'unique', message: 'not held', object: 'customer.unique(email)', line: null, limit: null },
        { code: 'comment', message: 'x', object: 'customer.name', limit: 'something else' },
      ]),
    );
    expect(deviations.map((deviation) => [deviation.code, deviation.line, deviation.limit])).toEqual([
      ['view', 58, 'model'],
      ['unique', null, null],
      ['comment', null, null],
    ]);
    expect(deviationsOf(response(null))).toEqual([]);
  });

  it('sends the trimmed source and explains a failure with the backend message', async () => {
    dbToDomainModel.mockResolvedValueOnce(response([]));
    await requestDatabaseDiagram({ kind: 'ddl', dialect: 'mysql', source: ' CREATE TABLE t (id INT); ' }, 'fallback');
    expect(dbToDomainModel).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ddl', source: 'CREATE TABLE t (id INT);' }));

    dbToDomainModel.mockRejectedValueOnce(new ApiError(400, 'bad', 'The SQL could not be parsed.'));
    await expect(requestDatabaseDiagram({ kind: 'ddl', dialect: 'mysql', source: 'x' }, 'fallback')).rejects.toThrow(
      'The SQL could not be parsed.',
    );
  });
});
