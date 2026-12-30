/**
 * Reverse engineering: a database schema to a model (BESSER `routers/reverse_router.py`).
 * A failure rejects with an `ApiError`.
 */
import { apiClient } from './api-client';
import type { components } from './generated/besser-openapi';

type DbImportRequest = components['schemas']['DbImportRequest'];
type DbImportResponse = components['schemas']['DbImportResponse'];
type DbResyncRequest = components['schemas']['DbResyncRequest'];
type DbResyncResponse = components['schemas']['DbResyncResponse'];

/** Reading a schema is quick; a live database may still be slow to answer. */
const DB_IMPORT_TIMEOUT_MS = 120_000;

/**
 * `POST /reverse/db-to-domain-model`: the schema of a `.sql` dump or a live database as a class diagram.
 * Each thing the model cannot hold is a `warnings` entry (`code`, `message`, `object`, `line`, `elementId`, `limit`);
 * `trace` is the trace fragment of the recovery (database item -> recovered element).
 */
export const dbToDomainModel = (body: DbImportRequest) =>
  apiClient.post<DbImportResponse>('/reverse/db-to-domain-model', body, { timeout: DB_IMPORT_TIMEOUT_MS });

/**
 * `POST /reverse/resync`: the source read again and merged, by element id, into the class diagram being edited.
 * `base` is the diagram the last import left, `ours` the one in the editor; `recovery` is the source as just read
 * (the next `base`), `changes` what the source changed, `conflicts` what both sides changed (the user's is kept).
 */
export const dbResync = (body: DbResyncRequest) =>
  apiClient.post<DbResyncResponse>('/reverse/resync', body, { timeout: DB_IMPORT_TIMEOUT_MS });
