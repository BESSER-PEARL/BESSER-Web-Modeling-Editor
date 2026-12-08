/**
 * ModelOverviewPanel — the "app blueprint" recap inside the agentic drawer.
 *
 * A structured, readable summary of what the agent has built so far, without
 * leaving the conversation: the data model (classes, attributes, enums), the
 * relationships, the GUI screens (page names + their sections) and any OCL
 * constraints. Everything is derived live from the project store on each
 * render — no extra state, always in sync with the canvas.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Boxes, Database, GitBranch, MonitorSmartphone, ShieldCheck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useProject } from '../../../app/hooks/useProject';

/* ------------------------------------------------------------------ */
/*  Model parsing                                                      */
/* ------------------------------------------------------------------ */

interface ClassInfo {
  id: string;
  name: string;
  kind: ClassKind;
  attributes: { id: string; name: string; type: string }[];
  methods: string[];
}

type ClassKind = 'class' | 'enum' | 'interface' | 'abstract';
type RelationKind = 'association' | 'inheritance' | 'composition' | 'aggregation' | 'realization' | 'dependency';

interface RelationInfo {
  id: string;
  source: string;
  target: string;
  kind: RelationKind;
  sourceMultiplicity?: string;
  targetMultiplicity?: string;
}

interface ScreenInfo {
  name: string;
  sections: string[];
}

const REL_KINDS: Record<string, RelationKind> = {
  ClassBidirectional: 'association',
  ClassUnidirectional: 'association',
  ClassInheritance: 'inheritance',
  ClassComposition: 'composition',
  ClassAggregation: 'aggregation',
  ClassRealization: 'realization',
  ClassDependency: 'dependency',
};

function activeDiagramModel(project: any, type: string): any {
  const list = project?.diagrams?.[type];
  if (!Array.isArray(list) || list.length === 0) return undefined;
  const idx = project?.currentDiagramIndices?.[type] ?? 0;
  return (list[idx] ?? list[0])?.model;
}

interface ConstraintInfo {
  id: string;
  text: string;
}

export type ParsedClassDiagram = { classes: ClassInfo[]; relations: RelationInfo[]; constraints: ConstraintInfo[] };

/** v4 `class` node stereotype (`ClassType` casing; older data may be lowercase). */
function kindFromStereotype(stereotype: unknown): ClassKind {
  const s = typeof stereotype === 'string' ? stereotype.toLowerCase() : '';
  if (s === 'enumeration') return 'enum';
  if (s === 'interface') return 'interface';
  if (s === 'abstract') return 'abstract';
  return 'class';
}

const rows = (value: unknown): any[] => (Array.isArray(value) ? value : []);

/** Canonical v4 shape: `nodes` / `edges` arrays (React Flow editor). */
function parseClassDiagramV4(model: any): ParsedClassDiagram {
  const classes: ClassInfo[] = [];
  const constraints: ConstraintInfo[] = [];
  const nameById = new Map<string, string>();

  for (const node of rows(model?.nodes)) {
    if (!node || typeof node !== 'object') continue;
    const data = (node.data ?? {}) as Record<string, any>;
    if (node.type === 'ClassOCLConstraint') {
      const text = data.expression ?? data.constraint;
      if (text) constraints.push({ id: node.id, text: String(text) });
      continue;
    }
    if (node.type !== 'class') continue;
    const name = typeof data.name === 'string' ? data.name : '';
    nameById.set(node.id, name);
    classes.push({
      id: node.id,
      name,
      kind: kindFromStereotype(data.stereotype),
      attributes: rows(data.attributes)
        .filter((a) => a && typeof a === 'object')
        .map((a) => ({ id: String(a.id ?? ''), name: a.name ?? '', type: a.attributeType ?? '' })),
      methods: rows(data.methods)
        .map((m) => m?.name)
        .filter(Boolean),
    });
    for (const row of rows(data.oclConstraints)) {
      const text = row?.expression ?? row?.constraint;
      // A constraint row is shown on its class.
      if (text) constraints.push({ id: node.id, text: String(text) });
    }
  }

  const relations: RelationInfo[] = [];
  for (const edge of rows(model?.edges)) {
    if (!edge || typeof edge !== 'object') continue;
    const kind = REL_KINDS[edge.type];
    // OCL tethers, comment links and association-class links are not relationships.
    if (!kind) continue;
    const source = nameById.get(edge.source);
    const target = nameById.get(edge.target);
    if (source === undefined || target === undefined) continue;
    const data = (edge.data ?? {}) as Record<string, any>;
    relations.push({
      id: edge.id,
      source,
      target,
      kind,
      sourceMultiplicity: data.sourceMultiplicity || undefined,
      targetMultiplicity: data.targetMultiplicity || undefined,
    });
  }

  return { classes, relations, constraints };
}

/** Legacy v3 shape (`elements` / `relationships` records), kept for tolerance. */
function parseClassDiagramV3(model: any): ParsedClassDiagram {
  const elements: Record<string, any> = model?.elements ?? {};
  const classes: ClassInfo[] = [];
  const constraints: ConstraintInfo[] = [];

  for (const el of Object.values(elements)) {
    if (!el || typeof el !== 'object') continue;
    if (el.type === 'ClassOCLConstraint' && (el.constraint || el.expression)) {
      constraints.push({ id: el.id, text: String(el.constraint ?? el.expression) });
      continue;
    }
    if (!['Class', 'AbstractClass', 'Interface', 'Enumeration'].includes(el.type)) continue;
    const attributes = (el.attributes ?? [])
      .map((id: string) => elements[id])
      .filter(Boolean)
      .map((a: any) => ({ id: a.id, name: a.name ?? '', type: a.attributeType ?? '' }));
    const methods = (el.methods ?? []).map((id: string) => elements[id]?.name).filter(Boolean);
    classes.push({
      id: el.id,
      name: el.name ?? '',
      kind:
        el.type === 'Enumeration'
          ? 'enum'
          : el.type === 'Interface'
            ? 'interface'
            : el.type === 'AbstractClass'
              ? 'abstract'
              : 'class',
      attributes,
      methods,
    });
  }

  const relations: RelationInfo[] = [];
  for (const rel of Object.values((model?.relationships ?? {}) as Record<string, any>)) {
    if (!rel || typeof rel !== 'object') continue;
    const kind = REL_KINDS[rel.type];
    if (!kind) continue;
    const source = elements[rel.source?.element]?.name;
    const target = elements[rel.target?.element]?.name;
    if (!source || !target) continue;
    relations.push({
      id: rel.id,
      source,
      target,
      kind,
      sourceMultiplicity: rel.source?.multiplicity || undefined,
      targetMultiplicity: rel.target?.multiplicity || undefined,
    });
  }

  return { classes, relations, constraints };
}

/** Summarize the active class diagram (v4 `nodes`/`edges`; v3 tolerated). */
export function parseClassDiagram(model: any): ParsedClassDiagram {
  if (model && typeof model === 'object' && Array.isArray(model.nodes)) {
    return parseClassDiagramV4(model);
  }
  return parseClassDiagramV3(model);
}

function collectHeadings(node: any, out: string[]): void {
  if (!node || typeof node !== 'object' || out.length >= 6) return;
  if (['h1', 'h2', 'h3'].includes(node.tagName) && typeof node.content === 'string' && node.content.trim()) {
    out.push(node.content.trim());
  }
  for (const child of node.components ?? []) collectHeadings(child, out);
}

function parseScreens(model: any): ScreenInfo[] {
  const pages = Array.isArray(model?.pages) ? model.pages : [];
  return pages
    .filter((p: any) => p && typeof p === 'object')
    .map((page: any) => {
      const sections: string[] = [];
      collectHeadings(page.frames?.[0]?.component, sections);
      return { name: page.name ?? '', sections };
    });
}

/* ------------------------------------------------------------------ */
/*  Presentation                                                       */
/* ------------------------------------------------------------------ */

const SectionHeader: React.FC<{ icon: React.ReactNode; title: string; count: number }> = ({ icon, title, count }) => (
  <div className="mb-2 flex items-center gap-2">
    <span className="flex size-6 items-center justify-center rounded-md bg-brand/10 text-brand ring-1 ring-brand/15">
      {icon}
    </span>
    <span className="text-xs font-medium text-muted-foreground">{title}</span>
    <span className="ml-auto rounded-full bg-muted/60 px-2 py-0.5 font-mono text-3xs text-muted-foreground">
      {count}
    </span>
  </div>
);

// Rows that open the element on the canvas.
const FOCUSABLE_ROW =
  'w-full cursor-pointer text-left transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/70';

export const ModelOverviewPanel: React.FC<{
  onClose: () => void;
  /** Show this class-diagram element (class, attribute, relationship, constraint) on the canvas. */
  onFocusElement: (elementId: string) => void;
}> = ({ onClose, onFocusElement }) => {
  const { t } = useTranslation();
  const { currentProject } = useProject();

  // Escape closes this panel first; the drawer's own Escape listener (on
  // window, so after this document listener) skips handled events.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      event.preventDefault();
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const { classes, relations, constraints, screens } = useMemo(() => {
    const classModel = activeDiagramModel(currentProject, 'ClassDiagram');
    const guiModel = activeDiagramModel(currentProject, 'GUINoCodeDiagram');
    const parsed = parseClassDiagram(classModel);
    return { ...parsed, screens: parseScreens(guiModel) };
  }, [currentProject]);

  const empty = classes.length === 0 && screens.length === 0;

  return (
    <div className="absolute inset-y-0 right-0 z-20 flex w-[380px] max-w-[92vw] flex-col border-l border-border bg-background/97 shadow-[-8px_0_24px_-12px_color-mix(in_srgb,var(--shadow-color)_calc(var(--shadow-strength)*18%),transparent)] backdrop-blur-md animate-in slide-in-from-right-4 fade-in-0 duration-200">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Boxes className="size-4 text-brand" />
          <span className="text-sm font-semibold tracking-tight">{t('assistant.modelOverview.title')}</span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground"
          onClick={onClose}
          aria-label={t('assistant.modelOverview.close')}
        >
          <X className="size-4" />
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4">
        {empty && (
          <p className="rounded-lg border border-dashed border-border bg-muted/15 px-3 py-6 text-center text-xs text-muted-foreground">
            {t('assistant.modelOverview.empty')}
          </p>
        )}

        {/* Data model */}
        {classes.length > 0 && (
          <section>
            <SectionHeader
              icon={<Database className="size-3.5" />}
              title={t('assistant.modelOverview.dataModel')}
              count={classes.length}
            />
            <div className="space-y-2">
              {classes.map((cls, ci) => (
                <div
                  key={cls.id || `${cls.name}-${ci}`}
                  className="rounded-lg border border-border bg-card/60 px-1.5 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() => onFocusElement(cls.id)}
                    title={t('assistant.modelOverview.showInDiagram', { name: cls.name })}
                    className={cn('flex min-w-0 items-center gap-2 rounded-md px-1.5 py-0.5', FOCUSABLE_ROW)}
                  >
                    <span className="min-w-0 truncate text-xs font-semibold tracking-tight">
                      {cls.name || t('assistant.modelOverview.unnamed')}
                    </span>
                    {cls.kind !== 'class' && (
                      <span className="shrink-0 rounded-full bg-brand/10 px-1.5 py-px font-mono text-[9px] text-brand">
                        {t(`assistant.modelOverview.kinds.${cls.kind}`)}
                      </span>
                    )}
                  </button>
                  {cls.kind === 'enum' ? (
                    <div className="mt-1 flex flex-wrap gap-1 px-1.5">
                      {cls.attributes.map((a, ai) => (
                        <button
                          key={a.id || `${a.name}-${ai}`}
                          type="button"
                          onClick={() => onFocusElement(a.id)}
                          title={t('assistant.modelOverview.showInDiagram', { name: a.name })}
                          className={cn(
                            FOCUSABLE_ROW,
                            'w-auto rounded-full border border-border bg-muted/30 px-1.5 py-px font-mono text-3xs text-muted-foreground',
                          )}
                        >
                          {a.name}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <>
                      {cls.attributes.length > 0 && (
                        <ul className="mt-0.5">
                          {cls.attributes.map((a, ai) => (
                            <li key={a.id || `${a.name}-${ai}`}>
                              <button
                                type="button"
                                onClick={() => onFocusElement(a.id)}
                                title={t('assistant.modelOverview.showInDiagram', { name: `${cls.name}.${a.name}` })}
                                className={cn(
                                  'flex items-baseline justify-between gap-2 rounded-md px-1.5 py-0.5 text-2xs',
                                  FOCUSABLE_ROW,
                                )}
                              >
                                <span className="min-w-0 truncate text-foreground/85">{a.name}</span>
                                <span className="shrink-0 font-mono text-3xs text-muted-foreground/80">{a.type}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      {cls.methods.length > 0 && (
                        <p className="mt-1 truncate px-1.5 font-mono text-3xs text-muted-foreground/60">
                          {cls.methods.join(' · ')}
                        </p>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Relationships */}
        {relations.length > 0 && (
          <section>
            <SectionHeader
              icon={<GitBranch className="size-3.5" />}
              title={t('assistant.modelOverview.relationships')}
              count={relations.length}
            />
            <ul className="space-y-1">
              {relations.map((rel, i) => (
                <li key={rel.id || i}>
                  <button
                    type="button"
                    onClick={() => onFocusElement(rel.id)}
                    className={cn(
                      'flex min-w-0 flex-wrap items-center gap-1.5 break-all rounded-md border border-border bg-card/40 px-2.5 py-1.5 text-2xs',
                      FOCUSABLE_ROW,
                    )}
                  >
                    <span className="font-medium">{rel.source || t('assistant.modelOverview.unnamed')}</span>
                    {rel.sourceMultiplicity && (
                      <span className="font-mono text-[9px] text-muted-foreground">{rel.sourceMultiplicity}</span>
                    )}
                    <span className="text-muted-foreground/70">
                      —{t(`assistant.modelOverview.relationKinds.${rel.kind}`)}→
                    </span>
                    {rel.targetMultiplicity && (
                      <span className="font-mono text-[9px] text-muted-foreground">{rel.targetMultiplicity}</span>
                    )}
                    <span className="font-medium">{rel.target || t('assistant.modelOverview.unnamed')}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Screens */}
        {screens.length > 0 && (
          <section>
            <SectionHeader
              icon={<MonitorSmartphone className="size-3.5" />}
              title={t('assistant.modelOverview.screens')}
              count={screens.length}
            />
            <div className="space-y-2">
              {screens.map((screen, si) => (
                <div key={`${screen.name}-${si}`} className="rounded-lg border border-border bg-card/60 px-3 py-2">
                  <span className="block truncate text-xs font-semibold tracking-tight" title={screen.name}>
                    {screen.name || t('assistant.modelOverview.page')}
                  </span>
                  {screen.sections.length > 0 && (
                    <ul className="mt-1 space-y-0.5">
                      {screen.sections.map((s, i) => (
                        <li key={i} className="truncate text-2xs text-muted-foreground">
                          • {s}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Constraints */}
        {constraints.length > 0 && (
          <section>
            <SectionHeader
              icon={<ShieldCheck className="size-3.5" />}
              title={t('assistant.modelOverview.constraints')}
              count={constraints.length}
            />
            <ul className="space-y-1">
              {constraints.map((c, i) => (
                <li key={`${c.id}-${i}`}>
                  <button
                    type="button"
                    onClick={() => onFocusElement(c.id)}
                    className={cn(
                      'rounded-md border border-border bg-muted/20 px-2.5 py-1.5 font-mono text-3xs leading-relaxed text-muted-foreground',
                      FOCUSABLE_ROW,
                    )}
                  >
                    {c.text}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
};
