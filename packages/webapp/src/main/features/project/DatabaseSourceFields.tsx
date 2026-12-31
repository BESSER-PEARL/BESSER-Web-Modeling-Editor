import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { SecretInput } from '@/components/ui/secret-input';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/components/ui/form-field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ApiError } from '../../shared/api/api-client';
import { dbResync, dbToDomainModel } from '../../shared/api/reverse';
import type { components } from '../../shared/api/generated/besser-openapi';
import type { DeviationLimit, SourceImportDeviation } from '../../shared/types/project';
import { COMPONENT_VIEW } from '../../shared/utils/applicationViewRequest';

type DbImportRequest = components['schemas']['DbImportRequest'];
type DiagramExportResponse = components['schemas']['DbImportResponse'];

export type DatabaseSourceKind = DbImportRequest['kind'];
export type DatabaseDialect = NonNullable<DbImportRequest['dialect']>;

/** What the "Database / SQL" source of the "From Data" step collects. */
export interface DatabaseSourceValue {
  kind: DatabaseSourceKind;
  dialect: DatabaseDialect;
  /** The SQL text of a dump, or the connection URL of a live database. */
  source: string;
  /** The name of the uploaded `.sql` file (what the trace records), absent when the SQL was pasted. */
  fileName?: string;
}

export const DEFAULT_DATABASE_SOURCE: DatabaseSourceValue = { kind: 'ddl', dialect: 'mysql', source: '' };

/** Names the dump in the model's trace; the backend's own default. */
const DUMP_NAME = 'dump.sql';
/** What the backend reads of a dump (`MAX_DUMP_CHARS`); a bigger file is refused here, with the way out. */
const MAX_DUMP_MB = 5;
const MAX_DUMP_BYTES = MAX_DUMP_MB * 1_000_000;
const MAX_NAME_CHARS = 200;

/**
 * The text of a `.sql` file. Windows PowerShell's `mysqldump > file` writes UTF-16, so the byte-order mark
 * decides the encoding; anything else is read as UTF-8 (which drops its own mark).
 */
export function decodeSqlFile(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  return new TextDecoder('utf-8').decode(bytes);
}
const DIALECTS: DatabaseDialect[] = ['mysql', 'sqlite', 'postgresql'];

export type DatabaseDeviation = SourceImportDeviation;

export const isDatabaseSourceComplete = (value: DatabaseSourceValue): boolean => value.source.trim().length > 0;

/** The deviations of a database import response, in the backend's order. */
export const deviationsOf = (response: DiagramExportResponse): DatabaseDeviation[] =>
  (response.warnings ?? []).map((warning) => ({
    code: String(warning.code ?? ''),
    message: String(warning.message ?? ''),
    object: String(warning.object ?? ''),
    line: typeof warning.line === 'number' ? warning.line : null,
    limit: (warning.limit === 'model' || warning.limit === 'generator' ? warning.limit : null) as DeviationLimit,
  }));

/**
 * Ask the backend for the class diagram of a database schema.
 *
 * Throws an `Error` whose message is the backend's own explanation (not SQL, live import switched off,
 * connection failed), or `fallbackMessage` when the backend gave none.
 */
export async function requestDatabaseDiagram(value: DatabaseSourceValue, fallbackMessage: string) {
  try {
    return await dbToDomainModel({ kind: value.kind, dialect: value.dialect, source: value.source.trim(), name: (value.fileName ?? DUMP_NAME).slice(0, MAX_NAME_CHARS), ...COMPONENT_VIEW });
  } catch (error) {
    throw new Error((error instanceof ApiError ? error.detail : undefined) ?? fallbackMessage);
  }
}

/** Read the source again and merge what changed into the open class diagram (`base` is the last import's). */
export async function requestDatabaseResync(
  value: DatabaseSourceValue,
  base: Record<string, unknown>,
  ours: Record<string, unknown>,
  fallbackMessage: string,
) {
  try {
    return await dbResync({
      kind: value.kind, dialect: value.dialect, source: value.source.trim(),
      name: (value.fileName ?? DUMP_NAME).slice(0, MAX_NAME_CHARS), base, ours, ...COMPONENT_VIEW,
    });
  } catch (error) {
    throw new Error((error instanceof ApiError ? error.detail : undefined) ?? fallbackMessage);
  }
}

interface DatabaseSourceFieldsProps {
  value: DatabaseSourceValue;
  onChange: (value: DatabaseSourceValue) => void;
  disabled?: boolean;
}

/** Kind (SQL dump or live database), dialect and source fields of the "Database / SQL" source. */
export const DatabaseSourceFields: React.FC<DatabaseSourceFieldsProps> = ({ value, onChange, disabled = false }) => {
  const { t } = useTranslation();
  const isLive = value.kind === 'live';
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const loadFile = async (file: File) => {
    setFileError(null);
    if (file.size > MAX_DUMP_BYTES) {
      setFileError(t('project.hub.spreadsheet.dbFileTooBig', { limit: MAX_DUMP_MB }));
      return;
    }
    try {
      onChange({ ...value, source: decodeSqlFile(await file.arrayBuffer()), fileName: file.name });
    } catch {
      setFileError(t('project.hub.spreadsheet.dbFileUnreadable'));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div role="radiogroup" aria-label={t('project.hub.spreadsheet.dbKind')} className="grid grid-cols-2 gap-2">
        {(['ddl', 'live'] as const).map((kind) => (
          <Button
            key={kind}
            type="button"
            variant={value.kind === kind ? 'default' : 'outline'}
            size="sm"
            role="radio"
            aria-checked={value.kind === kind}
            onClick={() => onChange({ ...value, kind, source: '', fileName: undefined })}
            disabled={disabled}
            data-testid={`db-kind-${kind}`}
          >
            {t(kind === 'ddl' ? 'project.hub.spreadsheet.dbKindDump' : 'project.hub.spreadsheet.dbKindLive')}
          </Button>
        ))}
      </div>

      <FormField label={t('project.hub.spreadsheet.dbDialect')} htmlFor="db-dialect">
        <Select
          value={value.dialect}
          onValueChange={(dialect) => dialect && onChange({ ...value, dialect: dialect as DatabaseDialect })}
          disabled={disabled || isLive}
        >
          <SelectTrigger id="db-dialect" data-testid="db-dialect">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DIALECTS.map((dialect) => (
              <SelectItem key={dialect} value={dialect}>
                {dialect}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>

      {isLive ? (
        <FormField
          label={t('project.hub.spreadsheet.dbUrl')}
          htmlFor="db-source"
          helperText={t('project.hub.spreadsheet.dbUrlHint')}
          required
        >
          <SecretInput
            id="db-source"
            name="db-source"
            autoComplete="off"
            spellCheck={false}
            value={value.source}
            onChange={(event) => onChange({ ...value, source: event.target.value })}
            placeholder="mysql+pymysql://user:password@host:3306/database"
            disabled={disabled}
          />
        </FormField>
      ) : (
        <FormField
          label={t('project.hub.spreadsheet.dbSql')}
          htmlFor="db-source"
          helperText={fileError ?? t('project.hub.spreadsheet.dbSqlHint')}
          error={fileError ?? undefined}
          required
        >
          <input
            ref={fileInput}
            type="file"
            accept=".sql,.txt,text/plain"
            className="hidden"
            data-testid="db-file"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void loadFile(file);
            }}
          />
          {value.fileName ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border/40 bg-background/80 px-3 py-2 text-xs">
              <span className="font-mono" data-testid="db-file-name">
                {t('project.hub.spreadsheet.dbFileLoaded', { name: value.fileName, kb: Math.ceil(value.source.length / 1000) })}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onChange({ ...value, source: '', fileName: undefined })}
                disabled={disabled}
              >
                {t('project.hub.spreadsheet.dbFileRemove')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()} disabled={disabled}>
                {t('project.hub.spreadsheet.dbFileChoose')}
              </Button>
              <p className="text-xs text-muted-foreground">{t('project.hub.spreadsheet.dbFileOrPaste')}</p>
              <Textarea
                id="db-source"
                name="db-source"
                spellCheck={false}
                value={value.source}
                onChange={(event) => onChange({ ...value, source: event.target.value })}
                placeholder="CREATE TABLE customer (id INT PRIMARY KEY, …);"
                className="min-h-32 font-mono text-xs"
                disabled={disabled}
              />
            </div>
          )}
        </FormField>
      )}
    </div>
  );
};

interface DatabaseDeviationsProps {
  deviations: DatabaseDeviation[];
  /** The import tab, where the list is a first look: it stays available on the Settings page. */
  mentionSettings?: boolean;
}

/** The deviations of an import, with which part of BESSER lacks each. */
export const DatabaseDeviations: React.FC<DatabaseDeviationsProps> = ({ deviations, mentionSettings = false }) => {
  const { t } = useTranslation();
  if (deviations.length === 0) {
    return <p className="text-xs text-muted-foreground">{t('project.hub.spreadsheet.dbNoDeviations')}</p>;
  }
  return (
    <div className="flex flex-col gap-2" data-testid="db-deviations">
      <p className="text-sm font-semibold tracking-tight">
        {t('project.hub.spreadsheet.dbDeviationsTitle', { count: deviations.length })}
      </p>
      <p className="text-sm font-normal">{t('project.hub.spreadsheet.dbDeviationsSubtitle')}</p>
      <p className="text-xs text-muted-foreground">{t('project.hub.spreadsheet.dbDeviationsHint')}</p>
      {mentionSettings && <p className="text-xs text-muted-foreground">{t('project.hub.spreadsheet.dbDeviationsSettings')}</p>}
      <ul className="max-h-56 overflow-y-auto rounded-lg border border-border/40 bg-background/80 text-xs">
        {deviations.map((deviation, index) => (
          <li key={`${deviation.code}-${deviation.object}-${index}`} className="border-b border-border/30 px-3 py-2 last:border-b-0">
            <span className="font-mono text-[10px] text-brand">[{deviation.code}]</span>{' '}
            <span className="font-medium">{deviation.object}</span>
            {deviation.line !== null && <span className="text-muted-foreground"> ({t('project.hub.spreadsheet.dbLine', { line: deviation.line })})</span>}
            {deviation.limit && (
              <span className="ml-1 rounded-full bg-muted px-1.5 py-0.5 text-[10px]">
                {t(`project.hub.spreadsheet.dbLimit_${deviation.limit}`)}
              </span>
            )}
            <p className="text-muted-foreground">{deviation.message}</p>
          </li>
        ))}
      </ul>
    </div>
  );
};
