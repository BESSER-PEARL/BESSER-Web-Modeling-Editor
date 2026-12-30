/**
 * Reverse engineering: a database schema to a model (BESSER `routers/reverse_router.py`).
 * A failure rejects with an `ApiError`.
 */
import { apiClient } from './api-client';
import type { components } from './generated/besser-openapi';

type DbImportRequest = components['schemas']['DbImportRequest'];
type DbImportResponse = components['schemas']['DbImportResponse'];

/** Reading a schema is quick; a live database may still be slow to answer. */
const DB_IMPORT_TIMEOUT_MS = 120_000;

/**
 * `POST /reverse/db-to-domain-model`: the schema of a `.sql` dump or a live database as a class diagram.
 * Each thing the model cannot hold is a `warnings` entry (`code`, `message`, `object`, `line`, `elementId`, `limit`);
 * `trace` is the trace fragment of the recovery (database item -> recovered element).
 */
export const dbToDomainModel = (body: DbImportRequest) =>
  apiClient.post<DbImportResponse>('/reverse/db-to-domain-model', body, { timeout: DB_IMPORT_TIMEOUT_MS });
