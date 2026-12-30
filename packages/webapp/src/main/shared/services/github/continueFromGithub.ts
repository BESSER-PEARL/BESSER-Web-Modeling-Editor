/**
 * Open a GitHub repo as a new project and keep working on it.
 *
 * The one path behind the Project Hub's "Continue from GitHub", the chat's
 * `trigger_github_import` action and the agentic "Start from a GitHub repo":
 * import the repo as a modify seed, load its model into a fresh project, link
 * that project to the repo at the imported commit, and (agentic entrances
 * only) prime the modify base so the next Spec-Driven request edits that repo's
 * code. The hub's import passes `primeNextRun: false`: it only imports and
 * links, and a later run starts from the linked repo (`resolveLinkedRepoBase`).
 *
 * A repo BESSER did not create has no model. BESSER reads its code instead
 * and proposes one (`analysis` + `proposed_diagram`); the project then opens
 * with that model marked as a proposal the user accepts on the canvas. With no
 * readable data classes the project opens empty and the agent works on code.
 * Before an AI model reads any of its code, the user is asked
 * (`ai_reading_offered`): an excerpt of private code would leave BESSER.
 *
 * The caller owns store dispatch and loading the project; this module stays
 * hook-free so it can be unit-tested directly.
 */
import { ApiError } from '../../api/api-client';
import i18n from '../../i18n';
import { globalConfirm } from '../confirm/globalConfirm';
import { importProjectFromJson } from '../project-import/projectImport';
import { ProjectStorageRepository } from '../storage/ProjectStorageRepository';
import {
  getProjectGitHubLink,
  hasUnsyncedModelChanges,
  legacyModelPath,
  markProjectGitHubSynced,
  setProjectGitHubLink,
  type ProjectGitHubLink,
} from '../storage/projectGitHubLink';
import { layoutModel } from '@besser/wme';
import { isUMLModel, type BesserProject, type SourceImportDeviation, type SourceImportReport } from '../../types/project';
import { emitDeliveryEvent } from '../telemetry/pilotTelemetry';
import { PROJECT_EXPORT_VERSION } from '../../utils/projectExportUtils';
import { escapeMarkdownText, markdownCode } from '../../utils/markdownText';
import { importRepoAsRun, type ImportedRun, type RepoAnalysis, type RepoRecap } from '../../api/github';
import { dbResyncRecovery } from '../../api/reverse';
import { pullRepoIntoProject } from './pullRepoIntoProject';
import { setPendingRepoResync } from './pendingRepoResync';
import { writeProjectLastRun } from '../storage/specDrivenRunRecords';
import { errorProperties, track } from '../analytics/events';

/** Where "continue from a GitHub repo" was started, for its analytics events. */
export type RepoOpenSource = 'hub' | 'start_dialog' | 'assistant';

export interface ContinueFromGithubResult {
  ok: boolean;
  projectId?: string;
  runId?: string;
  owner?: string;
  repo?: string;
  branch?: string;
  /** Set for a repo without a BESSER model: what BESSER read in its code. */
  analysis?: RepoAnalysis;
  /** True when the project opened with a model BESSER proposed from the code. */
  proposedModel?: boolean;
  /** Set when the proposed model was read from a `.sql` file of the repo: its report and trace, for the caller to keep. */
  sourceImport?: { report: SourceImportReport; trace: unknown };
  /** The server's explanation when no model could be proposed (e.g. the AI reading failed). */
  message?: string;
  /** The repo opened in the local project already linked to it, not a new one. */
  reused?: boolean;
  /** That project had unsaved model changes and the user kept them instead of pulling. */
  keptLocalChanges?: boolean;
  /** The repo holds a BESSER model of its own, so that model was loaded and no `.sql` file was read. */
  loadedRepoModel?: boolean;
  /**
   * The repo's `.sql` file was read again and merged into that project; the user reviews the merge before it is
   * applied (`RepoResyncHost`), once the project is open.
   */
  resyncPending?: boolean;
  /** Where the repo's app stands, when a Spec-Driven run was pushed to it. */
  recap?: RepoRecap | null;
  error?: string;
}

/** The import report and trace of a proposal read from the repo's `.sql` file; none for a proposal read from code. */
function sourceImportOf(response: ImportedRun): ContinueFromGithubResult['sourceImport'] {
  const source = response.source_import;
  if (!source || !response.proposed_diagram) return undefined;
  const deviations = source.warnings.map((warning): SourceImportDeviation => ({
    code: String(warning.code ?? ''),
    message: String(warning.message ?? ''),
    object: String(warning.object ?? ''),
    line: typeof warning.line === 'number' ? warning.line : null,
    limit: warning.limit === 'model' || warning.limit === 'generator' ? warning.limit : null,
  }));
  const report: SourceImportReport = {
    source: 'database',
    kind: 'ddl',
    dialect: source.dialect,
    name: source.name,
    importedAt: new Date().toISOString(),
    deviations,
    baseDiagram: response.proposed_diagram.model,
  };
  return { report, trace: source.trace };
}

/** The id of the class diagram that holds a proposed model in the new project. */
const proposalDiagramId = (response: ImportedRun): string => `class_${response.commit_sha.slice(0, 8)}`;

/** A V2 export envelope for a repo without a BESSER model: its proposed class diagram, or nothing. */
/** A proposed diagram has no layout of its own: arrange it before the project opens. */
async function withLaidOutProposal(response: ImportedRun): Promise<ImportedRun> {
  const proposal = response.proposed_diagram;
  if (!proposal || !isUMLModel(proposal.model)) return response;
  return { ...response, proposed_diagram: { ...proposal, model: await layoutModel(proposal.model) } };
}

function envelopeForCodeRepo(response: ImportedRun): unknown {
  const now = new Date().toISOString();
  const diagram = response.proposed_diagram;
  return {
    project: {
      id: `github_${response.owner}_${response.repo}`,
      type: 'Project',
      name: response.repo,
      description: `Opened from github.com/${response.owner}/${response.repo}`,
      owner: response.owner,
      createdAt: now,
      currentDiagramType: 'ClassDiagram',
      currentDiagramIndices: { ClassDiagram: 0 },
      diagrams: diagram
        ? { ClassDiagram: [{ id: proposalDiagramId(response), title: diagram.title, model: diagram.model, lastUpdate: now }] }
        : {},
      settings: {},
    },
    exportedAt: now,
    version: PROJECT_EXPORT_VERSION,
  };
}

/** The local project already linked to `owner/repo` (GitHub names ignore case), or null. Its name and id only: load it for more. */
export function findProjectLinkedTo(owner: string, repo: string): ReturnType<typeof ProjectStorageRepository.getAllProjects>[number] | null {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  for (const project of ProjectStorageRepository.getAllProjects()) {
    const link = getProjectGitHubLink(project.id);
    if (link && same(link.owner, owner) && same(link.repo, repo)) return project;
  }
  return null;
}

/** Ask before an AI model reads the repo's code: an excerpt of it goes to the server's model provider. */
export function confirmAiReading(owner: string, repo: string): Promise<boolean> {
  return globalConfirm({
    title: i18n.t('github.aiReading.title', { defaultValue: 'Read this repository with AI?' }),
    description: i18n.t('github.aiReading.description', {
      defaultValue:
        'BESSER could not read the data classes of {{repo}} directly. It can send a short excerpt of the code '
        + '(up to about 40,000 characters, with secret files and keys removed) to the AI model the BESSER server '
        + 'uses, which may be run by a third-party provider. Your code then leaves BESSER\'s server. '
        + 'Nothing is sent unless you agree.',
      repo: `${owner}/${repo}`,
    }),
    confirmLabel: i18n.t('github.aiReading.accept', { defaultValue: 'Read with AI' }),
    cancelLabel: i18n.t('github.aiReading.decline', { defaultValue: 'Not now' }),
  });
}

/** Import the repo; when only an AI reading could propose a model, import again with AI once the user agrees. */
async function importAskingForAiReading(
  githubSession: string,
  owner: string,
  repo: string,
  branch?: string,
): Promise<ImportedRun> {
  const response = await importRepoAsRun(githubSession, owner, repo, branch);
  if (!response.ai_reading_offered || !(await confirmAiReading(response.owner, response.repo))) return response;
  return importRepoAsRun(githubSession, owner, repo, response.branch, { allowAiReading: true });
}

/** Whether the user agrees to replace the model changes they have not pushed with the repo's model. */
const confirmReplacingLocalChanges = (): Promise<boolean> =>
  globalConfirm({
    title: i18n.t('github.linked.pullConfirmTitle', { defaultValue: 'Replace your local changes?' }),
    description: i18n.t('github.linked.pullConfirmDescription', {
      defaultValue: 'Pulling loads the version on GitHub and discards the changes you have not pushed yet.',
    }),
    confirmLabel: i18n.t('github.linked.pullConfirmAction', { defaultValue: 'Pull and discard changes' }),
    cancelLabel: i18n.t('github.linked.keepLocalChanges', { defaultValue: 'Keep my changes' }),
    variant: 'danger',
  });

/** The user kept their changes instead of pulling the repo's model. */
class KeptLocalChanges extends Error {}

const classModelOf = (project: BesserProject): Record<string, unknown> | undefined =>
  project.diagrams?.ClassDiagram?.[project.currentDiagramIndices?.ClassDiagram ?? 0]?.model as unknown as Record<string, unknown> | undefined;

const hasNoClasses = (model: Record<string, unknown> | undefined): boolean =>
  !!model && Array.isArray(model.nodes) && model.nodes.length === 0;

/**
 * Where a re-read of the repo's `.sql` file starts from: a project made from such a file keeps what that read left,
 * and a project whose class diagram is still empty (opened before the file could be read) starts from that empty
 * diagram, so everything the file holds arrives as new.
 */
const sqlBaseOf = (project: BesserProject): Record<string, unknown> | undefined => {
  if (project.sourceImport?.kind === 'ddl') return project.sourceImport.baseDiagram as Record<string, unknown> | undefined;
  const ours = classModelOf(project);
  return hasNoClasses(ours) ? ours : undefined;
};

/**
 * The repo has no model but a `.sql` file it was read from again: merge that read into the project's class diagram
 * as a re-sync does (base = what the last read left, ours = the diagram as edited, theirs = this read), and leave the
 * result for the user to review. False when there is nothing to merge: no `.sql` read, or a project not made from one.
 */
async function resyncFromRepo(
  project: BesserProject,
  imported: ImportedRun,
  recordTrace: boolean,
): Promise<boolean> {
  const base = sqlBaseOf(project);
  const read = imported.source_import;
  if (imported.has_model || !base || !read || !imported.proposed_diagram) return false;
  const ours = classModelOf(project);
  if (!ours) return false;
  // Laid out as the first read was, so the classes it adds do not pile up at the origin (layout is not compared).
  const proposal = (await withLaidOutProposal(imported)).proposed_diagram as NonNullable<ImportedRun['proposed_diagram']>;
  const response = await dbResyncRecovery({
    base,
    ours,
    theirs: proposal.model as unknown as Record<string, unknown>,
    warnings: read.warnings,
    trace: read.trace,
    modelName: proposal.title,
  });
  setPendingRepoResync({ projectId: project.id, fileName: read.name, recordTrace, response });
  return true;
}

/**
 * Open the repo in the project already linked to it. A repo with a model replaces the project's model (unsaved
 * changes only on confirm). A repo without one, read from its `.sql` file, is merged into a project made from that
 * file the way a re-sync merges: the user's edits stay and the changes wait for review.
 */
async function continueInLinkedProject(
  project: BesserProject,
  args: { branch?: string; githubSession: string; recordTrace?: boolean },
): Promise<ContinueFromGithubResult> {
  const link = getProjectGitHubLink(project.id) as ProjectGitHubLink;
  const opened = { ok: true, projectId: project.id, owner: link.owner, repo: link.repo, reused: true };
  // A project made from the repo's `.sql` file is asked only once the repo turns out to have a model: until then
  // its edits are not at risk, they are merged.
  const mayMerge = !!sqlBaseOf(project);
  if (!mayMerge && hasUnsyncedModelChanges(project, link)) {
    if (!(await confirmReplacingLocalChanges())) return { ...opened, branch: link.branch, keptLocalChanges: true };
  }
  let imported: ImportedRun;
  try {
    imported = await pullRepoIntoProject(
      args.githubSession,
      { ...link, branch: args.branch ?? link.branch },
      project.id,
      mayMerge
        ? async (repo) => {
          if (repo.has_model && hasUnsyncedModelChanges(project, link) && !(await confirmReplacingLocalChanges())) {
            throw new KeptLocalChanges();
          }
        }
        : undefined,
    );
  } catch (error) {
    if (error instanceof KeptLocalChanges) return { ...opened, branch: link.branch, keptLocalChanges: true };
    throw error;
  }
  const resyncPending = await resyncFromRepo(project, imported, args.recordTrace === true);
  return {
    ...opened,
    ...(imported.has_code !== false ? { runId: imported.run_id } : {}),
    branch: imported.branch,
    recap: imported.recap,
    ...(resyncPending ? { resyncPending } : {}),
    ...(imported.has_model ? { loadedRepoModel: true } : {}),
  };
}

export async function continueFromGithubRepo(args: {
  owner: string;
  repo: string;
  branch?: string;
  githubSession: string;
  /** Which button started it; callers should pass their own. */
  source?: RepoOpenSource;
  /**
   * Make the import the base of the next Spec-Driven run (default). False for a
   * plain import: no run is recorded and no `runId` returned.
   */
  primeNextRun?: boolean;
  /** The user asked for a trace of the `.sql` read: a re-read of a linked project's file turns recording on when applied. */
  recordTrace?: boolean;
}): Promise<ContinueFromGithubResult> {
  const source = args.source ?? 'hub';
  const primeNextRun = args.primeNextRun ?? true;
  try {
    // A repo a local project already links to opens in that project: a second
    // copy would diverge from it, each with its own base commit.
    const linked = findProjectLinkedTo(args.owner, args.repo);
    if (linked) {
      const project = ProjectStorageRepository.loadProject(linked.id);
      if (!project) throw new Error(`The project ${linked.name} linked to ${args.owner}/${args.repo} could not be loaded.`);
      const result = await continueInLinkedProject(project, args);
      track('github_repo_opened', {
        source,
        reused: true,
        kept_local_changes: result.keptLocalChanges === true,
      });
      return result;
    }

    const response = await withLaidOutProposal(
      await importAskingForAiReading(args.githubSession, args.owner, args.repo, args.branch),
    );
    const isBesserRepo = response.has_model && !!response.project;

    // The repo's own model, or (any other repo) a project built from what
    // BESSER read in its code — routed through the V2-aware importer either way.
    const envelope = isBesserRepo ? response.project : envelopeForCodeRepo(response);
    const file = new File([JSON.stringify(envelope)], 'diagrams.json', { type: 'application/json' });
    const imported = await importProjectFromJson(file);

    const link = {
      owner: response.owner,
      repo: response.repo,
      branch: response.branch,
      hasCode: response.has_code,
      recap: response.recap ?? undefined,
    };
    if (isBesserRepo) {
      // Linked at the imported commit, so a later push updates the SAME repo
      // and merges any commits made after this one. An older editor's model
      // file is remembered so that push replaces it.
      const legacyFilePath = legacyModelPath(response.model_path);
      markProjectGitHubSynced({ ...link, ...(legacyFilePath ? { legacyFilePath } : {}) }, imported,
        response.commit_sha, { loadedFromRepo: true });
    } else {
      // The repo holds no model yet: the project counts as unsaved until the
      // user saves its model, and a proposed one waits on the canvas for review.
      setProjectGitHubLink(imported.id, {
        ...link,
        baseCommitSha: response.commit_sha,
        ...(response.proposed_diagram && response.analysis
          ? { modelProposal: { ...response.analysis, diagramId: proposalDiagramId(response) } }
          : {}),
      });
    }

    // Prime the modify base: the next Spec-Driven request edits the repo's code.
    if (primeNextRun) writeProjectLastRun(imported.id, response.run_id, Date.now());

    // Research telemetry: a completed continue-from-repo import is a delivery
    // action. Fire-and-forget, no-op unless telemetry is active.
    emitDeliveryEvent('continue_from_repo', response.run_id);
    track('github_repo_opened', {
      source,
      reused: false,
      kept_local_changes: false,
      besser_repo: isBesserRepo,
      proposed_model: !isBesserRepo && !!response.proposed_diagram,
      ai_reading: response.analysis?.ai === true,
      entity_count: response.analysis?.entities?.length,
    });

    return {
      ok: true,
      projectId: imported.id,
      ...(primeNextRun ? { runId: response.run_id } : {}),
      owner: response.owner,
      repo: response.repo,
      branch: response.branch,
      recap: response.recap,
      ...(isBesserRepo ? {} : {
        analysis: response.analysis ?? undefined,
        proposedModel: !!response.proposed_diagram,
        message: response.message || undefined,
        sourceImport: sourceImportOf(response),
      }),
    };
  } catch (error) {
    const failure = errorProperties(error);
    track('github_repo_open_failed', {
      source,
      reason: error instanceof ApiError || failure.network_error ? 'request' : 'exception',
      ...failure,
    });
    if (error instanceof ApiError && error.status === 401) {
      return {
        ok: false,
        error: i18n.t('project.hub.github.errors.sessionExpired', {
          defaultValue: 'Your GitHub session expired. Reconnect and try again.',
        }),
      };
    }
    if (error instanceof ApiError && error.status === 404) {
      return {
        ok: false,
        error: i18n.t('project.hub.github.errors.repoNotFound', {
          defaultValue: '{{repo}} was not found, or your GitHub account has no access to it.',
          repo: `${args.owner}/${args.repo}`,
        }),
      };
    }
    const message =
      error instanceof Error && error.message
        ? error.message
        : i18n.t('project.hub.github.errors.generic', { defaultValue: 'Could not continue from this repository.' });
    return { ok: false, error: message };
  }
}

const RECAP_LINES_SHOWN = 3;

const andMore = (hidden: number): string =>
  `- ${i18n.t('github.recap.more', { defaultValue: 'and {{hidden}} more', hidden })}`;

function openItemLine(item: RepoRecap['open_items'][number]): string {
  const text = escapeMarkdownText(item.text);
  switch (item.kind) {
    case 'missing':
      return i18n.t('github.recap.missing', { defaultValue: 'Not in the code: {{text}}', text });
    case 'not_checked':
      return i18n.t('github.recap.notChecked', { defaultValue: 'Not checked: {{text}}', text });
    case 'left_out':
      return i18n.t('github.recap.leftOut', { defaultValue: 'Left out: {{text}}', text });
    default:
      return text;
  }
}

/**
 * Where a repo's app stands, in the chat's markdown: empty without a recap. All
 * of it is text from the repository, so all of it is escaped.
 */
export function describeRepoRecap(recap: RepoRecap | null | undefined): string {
  if (!recap) return '';
  const sections: string[] = [];
  const runs = recap.runs.filter((run) => run.request).slice(-RECAP_LINES_SHOWN).reverse();
  if (runs.length) {
    sections.push([
      `**${i18n.t('github.recap.recentWork', { defaultValue: 'Recent work' })}**`,
      ...runs.map((run) => `- ${run.date ? `${escapeMarkdownText(run.date)}: ` : ''}${markdownCode(run.request)}`),
    ].join('\n'));
  }
  if (recap.open_items.length) {
    const hidden = recap.open_item_count - Math.min(recap.open_items.length, RECAP_LINES_SHOWN);
    sections.push([
      `**${i18n.t('github.recap.stillOpen', { defaultValue: 'Still open when the last run ended' })}**`,
      ...recap.open_items.slice(0, RECAP_LINES_SHOWN).map((item) => `- ${openItemLine(item)}`),
      ...(hidden > 0 ? [andMore(hidden)] : []),
    ].join('\n'));
  }
  if (recap.commits_since_run.length) {
    const shown = recap.commits_since_run.slice(-RECAP_LINES_SHOWN);
    const hidden = recap.commit_count - shown.length;
    sections.push([
      `**${i18n.t('github.recap.newOnGitHub', { defaultValue: 'New on GitHub since then' })}**`,
      ...shown.map((commit) => `- ${markdownCode(commit.sha)} ${escapeMarkdownText(commit.message)} (${escapeMarkdownText(commit.author)})`),
      ...(hidden > 0 ? [andMore(hidden)] : []),
    ].join('\n'));
  }
  return sections.join('\n\n');
}

/** What the modeling agent is told about the project's repo with every message. */
export function githubRepoContext(projectId: string | undefined) {
  const link = projectId ? getProjectGitHubLink(projectId) : null;
  if (!link) return undefined;
  // Unknown is not an app: the agent would promise to update one. A run still finds out, and says so in the chat.
  return { fullName: `${link.owner}/${link.repo}`, hasCode: link.hasCode === true, recap: describeRepoRecap(link.recap) };
}

const withRecap = (text: string, recap: RepoRecap | null | undefined): string => {
  const described = describeRepoRecap(recap);
  return described ? `${text}\n\n${described}` : text;
};

/** What the assistant says when a run continues from the linked repo instead of an expired one. */
export function describeContinuedRepo(link: ProjectGitHubLink, imported: ImportedRun, pulled: boolean): string {
  const repo = `**${escapeMarkdownText(`${link.owner}/${link.repo}`)}**`;
  const branch = markdownCode(imported.branch);
  return withRecap(
    pulled
      ? i18n.t('github.recap.continuingPulled', {
        defaultValue: 'Continuing from {{repo}} on {{branch}}. It had a newer model, so I brought it into this project first.',
        repo,
        branch,
      })
      : i18n.t('github.recap.continuing', { defaultValue: 'Continuing from {{repo}} on {{branch}}.', repo, branch }),
    imported.recap,
  );
}

/** What the code says and the proposed model does not, as a list under the message; '' when nothing is missing. */
function describeLeftOut({ skipped_relationships: skipped = [], left_out: leftOut = [] }: RepoAnalysis): string {
  const missing = [...(skipped.length ? [`relationships could not be read: ${skipped.join(', ')}`] : []), ...leftOut];
  if (!missing.length) return '';
  return `\n\nThe code says more than the model holds:\n\n${missing.map((line) => `- ${escapeMarkdownText(line)}`).join('\n')}`;
}

/**
 * What the assistant says after a repo opened, in the chat's markdown. Every
 * value read from the repo (names, files, classes) or sent by the server is
 * escaped, so a crafted file name cannot render a link in the chat.
 */
export function describeOpenedRepo(result: ContinueFromGithubResult): string {
  const repo = `**${escapeMarkdownText(`${result.owner}/${result.repo}`)}**`;
  if (result.reused) {
    if (result.resyncPending) {
      return withRecap(
        `Opened your project linked to ${repo}. Its .sql file was read again: review what changed in the dialog, ` +
          'then apply it. Your own edits to the diagram stay.',
        result.recap,
      );
    }
    return result.keptLocalChanges
      ? `Opened your project linked to ${repo}, with your unsaved changes. ` +
          'Use **Get latest** in the GitHub menu when you want the version on GitHub.'
      : withRecap(
          `Opened your project linked to ${repo}, updated to the latest commit on ${markdownCode(result.branch ?? '')}. ` +
            'Ask for any change and save it back to GitHub when you are happy.',
          result.recap,
        );
  }
  if (!result.analysis) {
    return withRecap(
      `Opened ${repo}. Its model is on the canvas, and I will work on top of its code. ` +
        'Ask for any change, for example *"add a search bar"*, and save it back to GitHub when you are happy.',
      result.recap,
    );
  }
  const { stack, model_source: source, source_files: files, entities } = result.analysis;
  const stackText = stack.length ? ` (${stack.map(escapeMarkdownText).join(' + ')})` : '';
  if (!result.proposedModel) {
    // The server says why (no readable classes, AI reading unavailable, declined or failed).
    const why = result.message
      ? `${escapeMarkdownText(result.message.replace(/;\s*you can still work on its code\.?$/i, '').replace(/[.!?\s]+$/, ''))}.`
      : 'It has no BESSER model, and I found no data classes I can read into one.';
    return (
      `Opened ${repo}${stackText}. ${why} The canvas is empty, but I can still work on its code: ` +
      'tell me what to change.'
    );
  }
  const where = files.length
    ? ` in ${files.slice(0, 3).map(markdownCode).join(', ')}${files.length > 3 ? ' and more' : ''}`
    : '';
  const classes = `${entities.length} class${entities.length === 1 ? '' : 'es'}: ${entities.map(markdownCode).join(', ')}`;
  if (result.analysis.ai) {
    return (
      `Opened ${repo}${stackText}. It has no data classes I can read exactly, so an AI model read its code${where} ` +
      `and proposed ${classes}. This is a reading, not a transcription: check names, types and links on the ` +
      'canvas, edit what is off, then click **Accept model**. Then ask for changes to the model or the code.'
    );
  }
  return (
    `Opened ${repo}${stackText}. It has no BESSER model yet, so I read its ${escapeMarkdownText(source ?? 'code')}${where} ` +
    `and drew ${classes}. ` +
    'Check them on the canvas and click **Accept model**, or edit them first. ' +
    `Then ask for changes to the model or the code.${describeLeftOut(result.analysis)}`
  );
}
