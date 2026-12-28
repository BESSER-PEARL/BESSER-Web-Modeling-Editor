import React from 'react';
import { toast } from 'react-toastify';
import { getProfileRepairHost } from './profileRepairHost';
import { describeRequestFailure } from '../errors/describeRequestFailure';
import { reportError } from '../errors/reportError';
import type { CSSProperties } from 'react';
import { postValidateDiagram, type ValidationResponse } from '../../api/validation';
import { ApiError } from '../../api/api-client';
import { BesserEditor } from '@besser/wme';
import { ProjectStorageRepository } from '../storage/ProjectStorageRepository';
import { withReferenceDiagramData } from './validationPayload';
import { prepareAgentModelForBackend } from '../../utils/projectExportUtils';
import i18n from '../../i18n';
import { flattenUserDiagramForBackend, readUserBoxName } from '../../utils/user-profile-graph';
import { collectPersonalizationConflicts } from '../../utils/validate-user-profile-personalization';
import { describeNetworkError, isNetworkError } from '../../utils/describeNetworkError';
import { stripStatusEmoji } from './stripStatusEmoji';
import { clearValidationFindings, setValidationFindings, type ValidationFinding } from './validationFindings';
import { ValidationFindingsToast } from './ValidationFindingsToast';


/**
 * Validate diagram using the unified backend validation endpoint.
 * This function sends the diagram to the backend which:
 * 1. Converts JSON to BUML (metamodel validation happens automatically)
 * 2. Returns any validation errors from BUML construction
 * 3. For ClassDiagram/ObjectDiagram: also runs OCL constraint checks
 * 4. Returns unified validation results with errors, warnings, and OCL results
 *
 * @param editor - BESSER WME editor instance (can be null/undefined for quantum circuits)
 * @param diagramTitle - Title of the diagram being validated
 * @param modelData - Optional: Direct model data (used for quantum circuits that don't use the BESSER WME editor)
 */
const VALIDATION_TOAST_ID = 'diagram-validation-loading';
// A fresh id per run: react-toastify ignores a new toast whose id is still active,
// and a dismiss is only applied on the next render.
let resultToastSeq = 0;
let resultToastId: string | null = null;
const replaceResultToast = (): string => {
  if (resultToastId) toast.dismiss(resultToastId);
  resultToastId = `diagram-validation-result-${++resultToastSeq}`;
  return resultToastId;
};

interface ValidationResultLike {
  isValid?: boolean;
  message?: string;
  errors?: string[];
  warnings?: string[];
  valid_constraints?: string[];
  invalid_constraints?: string[];
  ocl_message?: string;
  findings?: ValidationFinding[];
}

/**
 * One toast per validation run (errors, warnings, OCL results and the success
 * line merged), replacing the previous run's toast, auto-closing, and themed
 * by the app. Returns null when there is nothing to report.
 */
export function buildValidationResultToast(
  result: ValidationResultLike,
): { type: 'error' | 'warning' | 'success' | 'info'; message: string; autoClose: number } | null {
  const has = (list?: string[]) => Array.isArray(list) && list.length > 0;
  const sections: string[] = [];
  // The toast's own icon carries the status, so section labels and backend lines carry no emoji.
  const section = (labelKey: string, items: string[]) =>
    [i18n.t(labelKey), ...items.map(stripStatusEmoji)].join('\n\n');
  if (has(result.errors)) sections.push(section('validation.toasts.errorsLabel', result.errors!));
  if (has(result.invalid_constraints)) {
    sections.push(section('validation.toasts.invalidConstraintsLabel', result.invalid_constraints!));
  }
  if (has(result.warnings)) sections.push(section('validation.toasts.warningsLabel', result.warnings!));
  if (has(result.valid_constraints)) {
    sections.push(section('validation.toasts.validConstraintsLabel', result.valid_constraints!));
  } else if (result.ocl_message && !has(result.invalid_constraints)) {
    sections.push(stripStatusEmoji(result.ocl_message));
  }

  const failed = has(result.errors) || has(result.invalid_constraints);
  const warned = has(result.warnings);
  if (result.isValid && !failed && !warned) {
    sections.unshift(stripStatusEmoji(result.message || i18n.t('validation.toasts.diagramValid')));
  }
  if (sections.length === 0) return null;

  const type = failed ? 'error' : warned ? 'warning' : result.isValid ? 'success' : 'info';
  const autoClose = type === 'error' ? 12000 : type === 'warning' ? 8000 : 5000;
  return { type, message: sections.join('\n\n'), autoClose };
}

function showValidationResultToast(result: ValidationResultLike, style: CSSProperties, onlyProblems = false): void {
  const toastId = replaceResultToast();
  const built = buildValidationResultToast(result);
  if (!built || (onlyProblems && (built.type === 'success' || built.type === 'info'))) return;
  const options = {
    toastId,
    position: 'top-right' as const,
    autoClose: built.autoClose,
    closeOnClick: true,
    pauseOnHover: true,
    draggable: true,
    style,
  };
  if (built.type === 'error') reportError(built.message, options);
  else toast[built.type](built.message, options);
}

/**
 * A result whose findings (BESSER 9.0 on) include errors or warnings: keeps them for the findings
 * panel and raises one summary toast that opens it. False for a result without findings (an older
 * backend: the full-text toast) or without problems (the success toast).
 */
function showFindingsToast(result: ValidationResultLike): boolean {
  if (!Array.isArray(result.findings)) return false;
  const errors = result.findings.filter((finding) => finding.severity === 'error').length;
  const warnings = result.findings.filter((finding) => finding.severity === 'warning').length;
  if (errors + warnings === 0) return false;
  setValidationFindings(result.findings);
  const options = {
    toastId: replaceResultToast(),
    position: 'top-right' as const,
    autoClose: errors > 0 ? 12000 : 8000,
    closeOnClick: true,
    pauseOnHover: true,
    draggable: true,
  };
  const content = React.createElement(ValidationFindingsToast, { errors, warnings });
  if (errors > 0) reportError(content, options);
  else toast.warning(content, options);
  return true;
}

/**
 * `onlyProblems`: for validation run as a precondition (e.g. before Generate),
 * whose caller reports its own success -- a passing run raises no result toast.
 *
 * `generator`: the one about to run. The backend then warns of an OCL rule that generated applications do not check
 * only when that generator's do not; without it, when none does.
 *
 * A result with `checkFailed: true` means the check itself did not run (the
 * validator was unreachable, the request failed or timed out): its `errors`
 * describe that failure, not the model, so a caller acting on model errors
 * must not treat them as such.
 */
/**
 * The backend's result, or `isValid: false` with the reason when it could not be had;
 * then `checkFailed` is set and `failure` holds the caught error (for analytics, never shown).
 * `failure` is also the backend's own code when one of its checks could not run to the end
 * (then `checkFailed` is not set), and absent when the diagram was checked. `empty` marks a
 * diagram with nothing to check, which is reported valid but was never checked.
 */
export type ValidateDiagramResult = Pick<ValidationResponse, 'isValid' | 'errors'> &
  Partial<Omit<ValidationResponse, 'failure'>> & { failure?: unknown; checkFailed?: boolean; empty?: boolean };

export async function validateDiagram(
  editor: BesserEditor | null | undefined,
  diagramTitle: string,
  modelData?: any,
  { onlyProblems = false, generator }: { onlyProblems?: boolean; generator?: string } = {},
): Promise<ValidateDiagramResult> {
  // Optionally suppress toasts for programmatic validation (e.g. GUI pre-validation)
  const suppressToasts = modelData && modelData._suppressToasts;

  if (!suppressToasts) {
    toast.dismiss(VALIDATION_TOAST_ID);
    clearValidationFindings();
  }

  try {
    const longToastStyle: CSSProperties = {
      fontSize: "16px",
      padding: "20px",
      width: "100%",
      boxSizing: "border-box",
      whiteSpace: "pre-line",
      maxHeight: "600px",
      overflow: "auto",
      overflowWrap: "anywhere",
      wordBreak: "break-word"
    };

    // Get model data from editor or use provided modelData (for quantum circuits)
    let model = modelData && modelData._suppressToasts ? { ...modelData } : modelData || editor?.model;
    if (model && model._suppressToasts) delete model._suppressToasts;

    // Send an unmodified diagram when a profile is unnamed so the backend can
    // identify the original boxes that need a name field.
    const unnamedUser = model?.type === 'UserDiagram' && Array.isArray(model.nodes) && model.nodes.some(
      (node: any) => node?.type === 'UserModelName' && node.data?.className === 'User' && !readUserBoxName(node, model.nodes),
    );
    const originalModel = model;
    const repairHost = getProfileRepairHost();
    const activeAtRequest = repairHost?.currentDiagramKey();

    // Check personalization conflicts on the raw model (before backend reshaping).
    // Conflicts are purely a frontend concern — specs are extra fields the backend
    // ignores — so we validate them here and fail-fast before calling the server.
    const personalizationErrors = collectPersonalizationConflicts(model);
    if (personalizationErrors.length > 0) {
      if (!suppressToasts) {
        const errorMessage = `❌ ${i18n.t('validation.toasts.errorsLabel')}\n\n` + personalizationErrors.join('\n\n');
        reportError(errorMessage, {
          position: 'top-right',
          autoClose: false,
          hideProgressBar: false,
          closeOnClick: true,
          pauseOnHover: true,
          draggable: true,
          theme: 'dark',
          style: {
            fontSize: '16px',
            padding: '20px',
            width: '100%',
            boxSizing: 'border-box' as const,
            whiteSpace: 'pre-line' as const,
            maxHeight: '600px',
            overflow: 'auto',
            overflowWrap: 'anywhere' as const,
            wordBreak: 'break-word' as const,
          },
        });
      }
      return { isValid: false, errors: personalizationErrors };
    }

    // A UserDiagram must be reshaped for the backend's object-model conversion:
    // give each `User` its own private copy of every reachable box (one owner
    // per object), fuse the `single`-cardinality granular chips (age+nationality
    // → one Personal_Information), and make all object names diagram-wide-unique.
    // No-op for other diagram types.
    if (!unnamedUser) model = flattenUserDiagramForBackend(model);

    if (!model) {
      if (!suppressToasts) reportError(i18n.t('validation.toasts.noDiagramToValidate'));
      return { isValid: false, errors: ['No diagram available'] };
    }

    // Object diagrams must carry their linked ClassDiagram as
    // `model.referenceDiagramData` — the backend builds the domain model from
    // it before validating the object instances against it.
    model = withReferenceDiagramData(model, ProjectStorageRepository.getCurrentProject());

    const hasNodes = Array.isArray(model.nodes) && model.nodes.length > 0;
    const hasEdges = Array.isArray(model.edges) && model.edges.length > 0;
    if (!hasNodes && !hasEdges) {
      if (!suppressToasts) {
        toast.info(i18n.t('validation.toasts.diagramEmpty'), {
          position: 'top-right',
          autoClose: 4000,
        });
      }
      return { isValid: true, errors: [], empty: true };
    }

    // Show loading state
    if (!suppressToasts) {
      toast.loading(i18n.t('validation.toasts.validating'), {
        toastId: VALIDATION_TOAST_ID,
        position: "top-right",
        autoClose: false,
        closeOnClick: false,
        closeButton: false,
        draggable: false
      });
    }

    // Agent models leave the editor through the single shared helper (components + transitions).
    const modelToSend = model?.type === 'AgentDiagram' ? prepareAgentModelForBackend(model) : model;

    // Call unified validation endpoint (the API module sets the timeout)
    let result: ValidationResponse;
    try {
      result = await postValidateDiagram({ title: diagramTitle, model: modelToSend, ...(generator ? { generator } : {}) });
    } catch (fetchError) {
      if (fetchError instanceof DOMException && (fetchError.name === 'TimeoutError' || fetchError.name === 'AbortError')) {
        toast.dismiss(VALIDATION_TOAST_ID);
        if (!suppressToasts) reportError(describeRequestFailure(fetchError), { error: fetchError });
        return { isValid: false, errors: ['Validation timed out'], checkFailed: true, failure: fetchError };
      }
      if (!(fetchError instanceof ApiError)) throw fetchError;
      // A failed request carries a `detail`; only a validation result has `errors`.
      if (!suppressToasts) {
        toast.dismiss(VALIDATION_TOAST_ID);
        reportError(describeRequestFailure(fetchError), { toastId: replaceResultToast() });
      }
      // The backend reports model errors with a 200, so any non-2xx is the check failing.
      return { isValid: false, errors: ['Validation failed'], checkFailed: true, failure: fetchError };
    }

    // Apply only the targeted repair to the current editor state: never replace
    // the canvas with the backend's flattened validation copy.
    const sameDiagram = repairHost && activeAtRequest != null && repairHost.currentDiagramKey() === activeAtRequest;
    if (editor && sameDiagram && (!modelData || modelData === originalModel) && result.missing_user_name_fields?.length) {
      const current: any = editor.model;
      if (current?.type === 'UserDiagram' && Array.isArray(current.nodes)) {
        const missing = new Set<string>(result.missing_user_name_fields);
        let changed = false;
        const nodes = current.nodes.map((node: any) => {
          if (!missing.has(node?.id) || node.type !== 'UserModelName' || node.data?.className !== 'User') return node;
          const rows: any[] = Array.isArray(node.data?.attributes) ? node.data.attributes : [];
          if (rows.some((row) => /^\s*name\s*(?:<=|>=|==|=|<|>|$)/.test(row?.name ?? ''))) return node;
          changed = true;
          const height = Math.max(node.height ?? 50, 80 + rows.length * 30);
          return {
            ...node,
            height,
            measured: { ...(node.measured ?? {}), width: node.width, height },
            data: {
              ...node.data,
              attributes: [...rows, { id: crypto.randomUUID(), name: 'name', attributeOperator: '==', value: '' }],
            },
          };
        });
        if (changed) {
          const repaired = { ...current, nodes };
          await repairHost.saveModel(repaired);
          editor.model = repaired;
        }
      }
    }

    // Small delay to ensure smooth transition
    if (!suppressToasts) {
      await new Promise(resolve => setTimeout(resolve, 100));
      toast.dismiss(VALIDATION_TOAST_ID);
    }

    if (!suppressToasts && !showFindingsToast(result)) {
      showValidationResultToast(result, longToastStyle, onlyProblems);
    }

    // The backend sends `failure: null` for a diagram it checked; callers test `failure !== undefined`.
    const { failure, ...checked } = result;
    return failure ? { ...checked, failure } : checked;

  } catch (error: unknown) {
    console.error('Error during validation:', error);
    if (!suppressToasts) {
      toast.dismiss(VALIDATION_TOAST_ID);
      const message = isNetworkError(error)
        ? describeNetworkError(error)
        : i18n.t('validation.toasts.validationErrorGeneric', { error: error instanceof Error ? error.message : i18n.t('validation.toasts.unknownError') });
      reportError(message, {
        position: "top-right",
        autoClose: 5000,
        error,
      });
    }
    return {
      isValid: false,
      errors: [error instanceof Error ? error.message : 'Unknown error'],
      checkFailed: true,
      failure: error,
    };
  }
}

// Export the old function name for backwards compatibility
export const checkOclConstraints = validateDiagram;
