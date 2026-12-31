/**
 * The request of `POST /reverse/application-view` for an imported project once a generator has run: the class
 * diagram, what the import found (dialect, source, the features the pipeline lost or changed, read from the database
 * box of the application view) and the generators that have run so far.
 */
import type { components } from '../api/generated/besser-openapi';
import { getActiveDiagram, type BesserProject } from '../types/project';

type ApplicationViewRequest = components['schemas']['ApplicationViewRequest'];

/** Generators of the editor that read another diagram than the class diagram: they add nothing to the application. */
const NOT_FROM_THE_CLASS_DIAGRAM: ReadonlySet<string> = new Set([
  'qiskit', 'pytorch', 'tensorflow', 'forecaster', 'bpmn', 'kg_to_class', 'smartdata',
]);

/** How much of the application the component diagrams show: the backend's own defaults (the generated request type asks for them). */
export const COMPONENT_VIEW = { componentDetail: 'overview', clusterSplit: 8 } as const;

const DIALECTS: ReadonlySet<string> = new Set(['mysql', 'sqlite', 'postgresql']);

interface Tagged {
  data?: { stereotype?: string; tags?: Record<string, unknown> };
}

const listOf = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

/** How many of `kind` the database box counts among the constructs the import skipped (`VIEW x1`); a class model cannot say it. */
const skippedCount = (tags: Record<string, unknown>, kind: string): number => {
  const entry = listOf(tags.skipped_constructs).find((item) => item.startsWith(`${kind} x`));
  return entry ? Number(entry.slice(kind.length + 2)) || 0 : 0;
};

/** The database box of the application view: the one the importer made, stereotyped ``imported``. */
const databaseTags = (project: BesserProject): Record<string, unknown> => {
  const nodes = ((project.diagrams.ComponentDiagram?.[0]?.model as { nodes?: Tagged[] } | undefined)?.nodes) ?? [];
  const database = nodes.find((node) => node.data?.stereotype?.startsWith('imported'));
  return database?.data?.tags ?? {};
};

/**
 * The request, or undefined when the project was not imported or the generator adds nothing to the application.
 * ``generator`` null asks for the imported database alone (every earlier run forgotten).
 */
export function applicationViewRequest(project: BesserProject, generator: string | null, pipelineTitle: string): ApplicationViewRequest | undefined {
  const report = project.sourceImport;
  const classDiagram = getActiveDiagram(project, 'ClassDiagram');
  if (!report || !classDiagram || (generator !== null && NOT_FROM_THE_CLASS_DIAGRAM.has(generator))) return undefined;
  const tags = databaseTags(project);
  const pipeline = project.diagrams.ComponentDiagram?.find((diagram) => diagram.title === pipelineTitle);
  return {
    diagram: classDiagram.model as unknown as Record<string, unknown>,
    title: classDiagram.title,
    dialect: DIALECTS.has(report.dialect) ? (report.dialect as ApplicationViewRequest['dialect']) : 'mysql',
    source: report.kind === 'live' ? 'live_db' : 'sql_file',
    vendorFeatures: listOf(tags.vendor_features),
    lostFeatures: listOf(tags.lost_features),
    transformedFeatures: listOf(tags.transformed_features),
    views: skippedCount(tags, 'VIEW'),
    triggers: skippedCount(tags, 'TRIGGER'),
    procedures: skippedCount(tags, 'PROCEDURE'),
    generated: generator === null ? [] : [...(report.generatedWith ?? []).filter((id) => id !== generator), generator], // oldest first: the newest writes a part
    ...COMPONENT_VIEW,
    pipelineDiagram: pipeline ? (pipeline.model as unknown as Record<string, unknown>) : undefined,
  };
}
