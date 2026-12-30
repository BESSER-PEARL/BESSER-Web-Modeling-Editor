/**
 * Class Diagram Modifier (v4-native)
 *
 * Walks v4 `model.nodes[]` / `model.edges[]` directly.
 *
 * v4 ClassDiagram shape (per docs/source/migrations/uml-v4-shape.md):
 *   - All classifiers (Class, AbstractClass, Interface, Enumeration) collapse
 *     into a single `node.type === 'class'` discriminated by `data.stereotype`:
 *       null/undefined → plain Class
 *       'Abstract'     → AbstractClass
 *       'Interface'    → Interface
 *       'Enumeration'  → Enumeration
 *     (the library's `ClassType` casing; compare case-insensitively, older
 *     data may carry lowercase values)
 *   - Attributes / methods are NOT separate nodes — they are inline rows on
 *     `node.data.attributes` / `node.data.methods` (ClassifierMember[]).
 *   - Edges follow `edge.source` / `edge.target` (node ids), with role &
 *     multiplicity on `edge.data.sourceRole` / `edge.data.sourceMultiplicity`
 *     etc.
 */

import type { BesserEdge, BesserNode } from '@besser/wme';
import {
  SYMBOL_TO_VISIBILITY,
  VISIBILITY_SYMBOLS,
  applyAssociationTypeChange,
  applyNewRelationMultiplicities,
} from '@besser/wme';
import { DiagramModifier, ModelModification, ModificationChanges, ModificationTarget, ModifierHelpers } from './base';
import { BESSERModel } from '../UMLModelingService';
import { normalizeType } from '../shared/typeNormalization';
import { renameTypeReferences } from '../shared/renameTypeReferences';
import { applyValueRange, patchValueRange } from '../shared/valueRange';
import { applyMaxLength, patchMaxLength } from '../shared/maxLength';
import { applyPrecisionScale, patchPrecisionScale } from '../shared/precisionScale';
import {
  CLASS_NODE_TYPE,
  CLASS_STEREOTYPE,
  buildClassNode as buildSharedClassNode,
  canonicalStereotype,
  isStereotype,
  recalculateClassNodeHeight,
} from '../shared/v4Builders';

/** v4 ClassifierMember row shape (subset; tolerant of extra fields). */
type ClassifierMember = {
  id: string;
  name: string;
  attributeType?: string;
  visibility?: 'public' | 'private' | 'protected' | 'package';
  isOptional?: boolean;
  isDerived?: boolean;
  defaultValue?: unknown;
  code?: string;
  implementationType?: string;
  isExternalId?: boolean;
  isId?: boolean;
  /** Optional value range of an int / float attribute. */
  minValue?: number;
  maxValue?: number;
  /** Optional maximum length of a str attribute. */
  maxLength?: number;
  /** Optional precision and scale of a float attribute. */
  precision?: number;
  scale?: number;
  [k: string]: unknown;
};

/** One entry of a method row's `parameters`, as the class inspector stores it. */
type MethodParameter = { id: string; name: string; parameterType?: string; defaultValue?: unknown };

import { applyAssistantRelationshipType, isWholePartType, mapAssistantRelationshipType } from '../shared/relationshipMapping';

export class ClassDiagramModifier implements DiagramModifier {
  getDiagramType() {
    return 'ClassDiagram' as const;
  }

  canHandle(action: string): boolean {
    return [
      'add_class',
      'modify_class',
      'add_attribute',
      'modify_attribute',
      'add_method',
      'modify_method',
      'add_relationship',
      'modify_relationship',
      'remove_element',
      'extract_class',
      'split_class',
      'merge_classes',
      'promote_attribute',
      'add_enum',
      'add_ocl_constraint'
    ].includes(action);
  }

  applyModification(model: BESSERModel, modification: ModelModification): BESSERModel {
    if (!modification.action) {
      throw new Error('Modification is missing required "action" field');
    }

    const refactoringActions = ['extract_class', 'split_class', 'merge_classes', 'promote_attribute', 'add_enum'];
    const isRefactoring = refactoringActions.includes(modification.action);

    if (!isRefactoring) {
      if (!modification.target || typeof modification.target !== 'object') {
        throw new Error(`Modification "${modification.action}" is missing required "target" object`);
      }
      if (modification.action !== 'remove_element' && (!modification.changes || typeof modification.changes !== 'object')) {
        if (modification.action === 'modify_relationship') {
          console.warn(`[ClassDiagramModifier] Skipping modify_relationship with no changes (no-op)`);
          return model;
        }
        throw new Error(`Modification "${modification.action}" is missing required "changes" object`);
      }
    }

    const updatedModel = ModifierHelpers.cloneModel(model);

    switch (modification.action) {
      case 'add_class':         return this.addClass(updatedModel, modification);
      case 'modify_class':      return this.modifyClass(updatedModel, modification);
      case 'add_attribute':     return this.addAttribute(updatedModel, modification);
      case 'modify_attribute':  return this.modifyAttribute(updatedModel, modification);
      case 'add_method':        return this.addMethod(updatedModel, modification);
      case 'modify_method':     return this.modifyMethod(updatedModel, modification);
      case 'add_relationship':  return this.addRelationship(updatedModel, modification);
      case 'modify_relationship': return this.modifyRelationship(updatedModel, modification);
      case 'remove_element':    return this.removeElement(updatedModel, modification);
      case 'extract_class':     return this.extractClass(updatedModel, modification);
      case 'split_class':       return this.splitClass(updatedModel, modification);
      case 'merge_classes':     return this.mergeClasses(updatedModel, modification);
      case 'promote_attribute': return this.promoteAttribute(updatedModel, modification);
      case 'add_enum':          return this.addEnum(updatedModel, modification);
      case 'add_ocl_constraint': return this.addOclConstraint(updatedModel, modification);
      default:
        throw new Error(`Unsupported action for ClassDiagram: ${modification.action}`);
    }
  }

  // ─── Helpers (v4) ────────────────────────────────────────────────────────

  /**
   * Find a node representing a class-like classifier (Class / Abstract /
   * Interface / Enumeration) by name. v4 stores them all under
   * `node.type === 'class'` with stereotype distinguishing.
   */
  private findClassNode(model: BESSERModel, className: string): BesserNode | undefined {
    if (!className) return undefined;
    const normalized = className.trim().toLowerCase();
    const classNodes = ModifierHelpers.nodes(model).filter((n) => n.type === CLASS_NODE_TYPE);
    for (const n of classNodes) {
      const data: any = n.data || {};
      if (data.name === className) return n;
    }
    for (const n of classNodes) {
      const data: any = n.data || {};
      if (typeof data.name === 'string' && data.name.trim().toLowerCase() === normalized) return n;
    }
    return undefined;
  }

  /** Find an attribute row on a class node by name (case-insensitive, name-only match). */
  private findAttributeRow(classNode: BesserNode, attributeName: string): ClassifierMember | undefined {
    return this.findRow(classNode, 'attributes', attributeName, (label) => this.normalizeAttributeName(label));
  }

  /** Find a method row on a class node by name (case-insensitive). */
  private findMethodRow(classNode: BesserNode, methodName: string): ClassifierMember | undefined {
    return this.findRow(classNode, 'methods', methodName, (label) => this.normalizeMethodName(label));
  }

  /** The row with exactly that name, else the only row whose name contains it; throws when several do. */
  private findRow(
    classNode: BesserNode,
    list: 'attributes' | 'methods',
    requested: string,
    nameOf: (label: string) => string,
  ): ClassifierMember | undefined {
    const data: any = classNode.data || {};
    const rows: ClassifierMember[] = Array.isArray(data[list]) ? data[list] : [];
    const wanted = nameOf(requested).toLowerCase();
    if (!wanted) return undefined;
    const named = rows.map((row) => ({ row, name: nameOf(row.name || '') }));
    const exact = named.find(({ name }) => name.toLowerCase() === wanted);
    if (exact) return exact.row;
    const partial = named.filter(({ name }) => name.toLowerCase().includes(wanted));
    if (partial.length > 1) {
      throw new Error(
        `'${requested}' matches several ${list} of '${data.name}': ${partial.map(({ name }) => name).join(', ')}.`,
      );
    }
    return partial[0]?.row;
  }

  /** The row an edit or removal targets: by id, else by name; throws when the class has no such row. */
  private requireRow(
    node: BesserNode,
    list: 'attributes' | 'methods',
    id: string | undefined,
    requested: string | undefined,
  ): ClassifierMember {
    const data: any = node.data || {};
    const rows: ClassifierMember[] = Array.isArray(data[list]) ? data[list] : [];
    const row = (id && rows.find((r) => r.id === id)) ||
      (requested && (list === 'attributes' ? this.findAttributeRow(node, requested) : this.findMethodRow(node, requested)));
    if (!row) {
      throw new Error(`${list === 'attributes' ? 'Attribute' : 'Method'} '${requested || id}' not found in class '${data.name}'.`);
    }
    return row;
  }

  /** The class node named `className`, else (as develop's id lookup) the one holding row `rowId` in `list`. */
  private findClassNodeForRow(
    model: BESSERModel,
    className: string | undefined,
    list: 'attributes' | 'methods',
    rowId: string | undefined,
  ): BesserNode | undefined {
    const named = className ? this.findClassNode(model, className) : undefined;
    if (named || !rowId) return named;
    return ModifierHelpers.nodes(model).find((n) =>
      n.type === CLASS_NODE_TYPE &&
      Array.isArray((n.data as any)?.[list]) &&
      ((n.data as any)[list] as ClassifierMember[]).some((r) => r.id === rowId),
    );
  }

  /** Compute a node's height from its row counts (shared v4 builder). */
  private recalculateClassHeight(node: BesserNode): void {
    recalculateClassNodeHeight(node);
  }

  /** Build a v4 class node (shared v4 builder). */
  private buildClassNode(opts: {
    id: string;
    name: string;
    stereotype?: string | null;
    x: number;
    y: number;
    width?: number;
    height?: number;
    extraData?: Record<string, unknown>;
  }): BesserNode {
    return buildSharedClassNode(opts);
  }

  /** Find the rightmost class-node and return where to place a new class beside it. */
  private nextClassPosition(model: BESSERModel): { x: number; y: number } {
    let posX = 0;
    let posY = 0;
    for (const node of ModifierHelpers.nodes(model)) {
      if (node.type !== CLASS_NODE_TYPE) continue;
      const right = (node.position?.x ?? 0) + (node.width ?? 220);
      if (right + 80 > posX) {
        posX = right + 80;
        posY = node.position?.y ?? 0;
      }
    }
    return { x: posX, y: posY };
  }

  // ─── Action handlers ──────────────────────────────────────────────────────

  private addClass(model: BESSERModel, modification: ModelModification): BESSERModel {
    const className = modification.changes?.className || modification.target?.className;
    if (!className) {
      throw new Error('add_class requires a className in target or changes.');
    }

    if (this.findClassNode(model, className)) {
      console.warn(`[ClassDiagramModifier] addClass: class '${className}' already exists, skipping.`);
      return model;
    }

    const { x: posX, y: posY } = this.nextClassPosition(model);
    const classId = ModifierHelpers.generateUniqueId('class');

    // Precedence as on develop: interface, then enumeration, then abstract.
    let stereotype: string | null = null;
    if ((modification.changes as any)?.isInterface ?? (modification as any).isInterface) stereotype = CLASS_STEREOTYPE.Interface;
    else if ((modification.changes as any)?.isEnumeration ?? (modification as any).isEnumeration) stereotype = CLASS_STEREOTYPE.Enumeration;
    else if ((modification.changes as any)?.isAbstract ?? (modification as any).isAbstract) stereotype = CLASS_STEREOTYPE.Abstract;

    const node = this.buildClassNode({ id: classId, name: className, stereotype, x: posX, y: posY });

    // Italic flag is a render-time hint; preserve for backward compat with tests that read it.
    if (stereotype === CLASS_STEREOTYPE.Abstract || stereotype === CLASS_STEREOTYPE.Interface) {
      (node.data as any).italic = true;
    }

    // Attributes
    const classNames = new Set<string>(
      ModifierHelpers.nodes(model)
        .filter((n) => n.type === CLASS_NODE_TYPE)
        .map((n) => (n.data as any)?.name)
        .filter((n): n is string => typeof n === 'string'),
    );
    classNames.add(className);

    const attributes = modification.changes?.attributes || [];
    const attrRows: ClassifierMember[] = [];
    for (const attrSpec of attributes) {
      const attrId = ModifierHelpers.generateUniqueId('attr');
      const row: ClassifierMember = {
        id: attrId,
        name: attrSpec.name,
        attributeType: normalizeType(attrSpec.type, classNames),
        visibility: (attrSpec.visibility as any) || 'public',
      };
      if ((attrSpec as any).isDerived) row.isDerived = true;
      if ((attrSpec as any).defaultValue !== undefined && (attrSpec as any).defaultValue !== null) {
        row.defaultValue = (attrSpec as any).defaultValue;
      }
      if ((attrSpec as any).isOptional) row.isOptional = true;
      // A natural identifier ("identified by its room number"): the agent
      // marks it and the SQLAlchemy generator emits unique=True for it.
      if ((attrSpec as any).isExternalId) row.isExternalId = true;
      if ((attrSpec as any).isId) row.isId = true;
      applyValueRange(row, attrSpec as any);
      applyMaxLength(row, attrSpec as any);
      applyPrecisionScale(row, attrSpec);
      attrRows.push(row);
    }
    (node.data as any).attributes = attrRows;

    // Methods
    const methods = modification.changes?.methods || [];
    const methodRows: ClassifierMember[] = [];
    for (const methodSpec of methods) {
      const methodId = ModifierHelpers.generateUniqueId('method');
      const paramStr = methodSpec.parameters?.map((p: any) => p.type ? `${p.name}: ${normalizeType(p.type)}` : p.name).join(', ') || '';
      const returnType = normalizeType(methodSpec.returnType || 'any');
      const visSymbol = this.visibilityToSymbol(methodSpec.visibility) || '+';
      methodRows.push({
        id: methodId,
        // Return type belongs in the name — the backend parses it from there
        // (parse_method), not from attributeType. Mirror modifyMethod's format.
        name: `${visSymbol} ${methodSpec.name}(${paramStr}): ${returnType}`,
        attributeType: returnType,
        visibility: (methodSpec.visibility as any) || 'public',
      });
    }
    (node.data as any).methods = methodRows;

    this.recalculateClassHeight(node);

    ModifierHelpers.addNode(model, node);
    return model;
  }

  private modifyClass(model: BESSERModel, modification: ModelModification): BESSERModel {
    const { classId, className } = modification.target;
    const node = (classId ? ModifierHelpers.findNodeById(model, classId) : undefined) ||
                 this.findClassNode(model, className!);

    if (!node) {
      throw new Error(`Class '${className || classId}' not found in the model.`);
    }

    const data = node.data as any;
    const changes = modification.changes as any;

    if (changes.name) {
      const oldName = data.name;
      data.name = changes.name;
      renameTypeReferences(ModifierHelpers.nodes(model), oldName, changes.name);
    }

    if (changes.visibility) data.visibility = changes.visibility;

    // v4 keeps `node.type === 'class'` for every classifier; only the
    // `data.stereotype` discriminator (and italic render hint) changes.
    // `isAbstract: false` resets to a plain class whatever the stereotype (develop).
    if (typeof changes.isAbstract === 'boolean') {
      data.italic = changes.isAbstract;
      if (changes.isAbstract) {
        data.stereotype = CLASS_STEREOTYPE.Abstract;
      } else {
        delete data.stereotype;
      }
    }
    if (typeof changes.isEnumeration === 'boolean') {
      if (changes.isEnumeration) {
        data.stereotype = CLASS_STEREOTYPE.Enumeration;
        delete data.italic;
      } else if (isStereotype(data.stereotype, CLASS_STEREOTYPE.Enumeration)) {
        delete data.stereotype;
      }
    }
    if (typeof changes.isInterface === 'boolean') {
      if (changes.isInterface) {
        data.stereotype = CLASS_STEREOTYPE.Interface;
        data.italic = true;
      } else if (isStereotype(data.stereotype, CLASS_STEREOTYPE.Interface)) {
        delete data.stereotype;
        delete data.italic;
      }
    }
    if (changes.stereotype !== undefined) {
      data.stereotype = canonicalStereotype(changes.stereotype);
    }

    return model;
  }

  private addAttribute(model: BESSERModel, modification: ModelModification): BESSERModel {
    const { className } = modification.target;
    if (!className) {
      throw new Error('add_attribute requires a target className.');
    }

    const node = this.findClassNode(model, className);
    if (!node) {
      throw new Error(`Class '${className}' not found in the model.`);
    }

    const data = node.data as any;
    if (!Array.isArray(data.attributes)) data.attributes = [];

    const name = modification.changes.name || 'newAttribute';
    if ((data.attributes as ClassifierMember[]).some((row) =>
      row.name === name || (row.name || '').toLowerCase() === name.toLowerCase()
    )) {
      console.warn(`[ClassDiagramModifier] addAttribute: '${name}' already exists on '${className}', skipping.`);
      return model;
    }

    const visibility = (modification.changes.visibility as any) || 'public';
    const type = normalizeType(modification.changes.type) || 'str';
    const row: ClassifierMember = {
      id: ModifierHelpers.generateUniqueId('attr'),
      name,
      attributeType: type,
      visibility,
    };
    if ((modification.changes as any).isDerived) row.isDerived = true;
    if ((modification.changes as any).defaultValue !== undefined && (modification.changes as any).defaultValue !== null) {
      row.defaultValue = (modification.changes as any).defaultValue;
    }
    if ((modification.changes as any).isOptional) row.isOptional = true;
    if (modification.changes.isExternalId) row.isExternalId = true;
    if (modification.changes.isId) row.isId = true;
    applyValueRange(row, modification.changes);
    applyMaxLength(row, modification.changes);
    applyPrecisionScale(row, modification.changes);

    data.attributes.push(row);
    this.recalculateClassHeight(node);

    return model;
  }

  private addMethod(model: BESSERModel, modification: ModelModification): BESSERModel {
    const { className } = modification.target;
    if (!className) {
      throw new Error('add_method requires a target className.');
    }

    const node = this.findClassNode(model, className);
    if (!node) {
      throw new Error(`Class '${className}' not found in the model.`);
    }

    const data = node.data as any;
    if (!Array.isArray(data.methods)) data.methods = [];

    const name = modification.changes.name || 'newMethod';
    const returnType = normalizeType(modification.changes.returnType || 'any');
    const paramStr = modification.changes.parameters?.map(p => p.type ? `${p.name}: ${normalizeType(p.type)}` : p.name).join(', ') || '';
    const visibilitySymbol = this.visibilityToSymbol(modification.changes.visibility) || '+';

    // The method's return type MUST live in the name string, not just in
    // attributeType: the backend converter parses return type from the name
    // (`parse_method(method["name"])`) and ignores attributeType for methods.
    // Mirror modifyMethod's canonical UML signature so an added method carries
    // its return type into generated code exactly like an edited one does.
    const row: ClassifierMember = {
      id: ModifierHelpers.generateUniqueId('method'),
      name: `${visibilitySymbol} ${name}(${paramStr}): ${returnType}`,
      attributeType: returnType,
      visibility: (modification.changes.visibility as any) || 'public',
    };
    if (modification.changes.code) {
      row.code = modification.changes.code;
      if (!modification.changes.implementationType) {
        row.implementationType = 'code';
      }
    }
    if (modification.changes.implementationType) {
      row.implementationType = modification.changes.implementationType;
    }

    data.methods.push(row);
    this.recalculateClassHeight(node);

    return model;
  }

  private modifyAttribute(model: BESSERModel, modification: ModelModification): BESSERModel {
    const { attributeId, attributeName, className } = modification.target;
    const node = this.findClassNodeForRow(model, className, 'attributes', attributeId);
    if (!node) {
      throw new Error(`Class '${className}' not found in the model.`);
    }

    const row = this.requireRow(
      node, 'attributes', attributeId, attributeName || modification.changes.previousName || modification.changes.name,
    );

    const parsed = this.parseAttributeLabel(row.name || '');

    if (modification.changes.name) row.name = modification.changes.name;
    else if (parsed.name) row.name = parsed.name;

    if (modification.changes.visibility) row.visibility = modification.changes.visibility as any;
    if (modification.changes.type) row.attributeType = normalizeType(modification.changes.type);
    if (typeof (modification.changes as any).isDerived === 'boolean') row.isDerived = (modification.changes as any).isDerived;
    // The agent sends an unset field as null; an empty string clears the default.
    if ((modification.changes as any).defaultValue != null) row.defaultValue = (modification.changes as any).defaultValue;
    if (typeof (modification.changes as any).isOptional === 'boolean') row.isOptional = (modification.changes as any).isOptional;
    // Patched like the class inspector's ID / External ID checkboxes: this row
    // only (the agent clears a class's previous primary key with its own op).
    if (typeof modification.changes.isId === 'boolean') row.isId = modification.changes.isId;
    if (typeof modification.changes.isExternalId === 'boolean') row.isExternalId = modification.changes.isExternalId;
    // The value range: a number sets a bound, null or absent leaves it as it is; a
    // type that cannot carry a range (anything but int / float, a fractional bound on int) drops it.
    patchValueRange(row, modification.changes);
    // The maximum length: a number sets it, 0 removes it, null or absent leaves it; a type other than str drops it.
    patchMaxLength(row, modification.changes);
    // Precision and scale: numbers set them, precision 0 removes both; a type other than float drops them.
    patchPrecisionScale(row, modification.changes);

    return model;
  }

  private modifyMethod(model: BESSERModel, modification: ModelModification): BESSERModel {
    const { methodId, methodName, className } = modification.target;
    const node = this.findClassNodeForRow(model, className, 'methods', methodId);
    if (!node) {
      throw new Error(`Class '${className}' not found in the model.`);
    }

    const row = this.requireRow(
      node, 'methods', methodId, methodName || modification.changes.previousName || modification.changes.name,
    );

    this.patchMethodSignature(row, modification.changes);

    if (modification.changes.code) {
      row.code = modification.changes.code;
      if (!modification.changes.implementationType) row.implementationType = 'code';
    }
    if (modification.changes.implementationType) row.implementationType = modification.changes.implementationType;

    return model;
  }

  private addRelationship(model: BESSERModel, modification: ModelModification): BESSERModel {
    const m = model as any;
    if (!Array.isArray(m.edges)) m.edges = [];

    const changes = modification.changes;
    const target = modification.target;

    const sourceClassName = changes.sourceClass || target.sourceClass || target.className;
    const targetClassName = changes.targetClass || target.targetClass;

    if (!sourceClassName || !targetClassName) {
      throw new Error('Relationship modifications require both source and target class names.');
    }

    let sourceNode = this.findClassNode(model, sourceClassName);
    let targetNode = this.findClassNode(model, targetClassName);

    if (!sourceNode) {
      sourceNode = this.createMinimalClassNode(model, sourceClassName, targetNode);
    }
    if (!targetNode) {
      targetNode = this.createMinimalClassNode(model, targetClassName, sourceNode);
    }

    const relationshipId = ModifierHelpers.generateUniqueId('rel');
    const relType = changes.relationshipType || (changes as any).type || 'Association';
    const sourceMultiplicity = changes.sourceMultiplicity || '1';
    const targetMultiplicity = changes.targetMultiplicity || '*';
    // `name` is the relationship label, `roleName` the target end. The agent's
    // add_relationship prompt calls `name` the target end's role, so with no
    // roleName it still serves as the target role.
    const relationshipName = changes.name || changes.roleName || target.relationshipName || '';
    const targetRole = changes.roleName || relationshipName;

    const edge: BesserEdge = {
      id: relationshipId,
      source: sourceNode!.id,
      target: targetNode!.id,
      type: 'ClassBidirectional' as any,
      sourceHandle: 'left',
      targetHandle: 'right',
      data: {
        name: relationshipName,
        sourceMultiplicity,
        targetMultiplicity,
        sourceRole: '',
        targetRole,
        isManuallyLayouted: false,
        points: [],
      },
    };
    // Type + explicit per-end navigability; ClassUnidirectional is never
    // produced (a "unidirectional" spec is a one-way ClassBidirectional).
    applyAssistantRelationshipType(edge, relType);

    m.edges.push(edge);
    return model;
  }

  private modifyRelationship(model: BESSERModel, modification: ModelModification): BESSERModel {
    const edges = ModifierHelpers.edges(model);
    if (edges.length === 0) {
      throw new Error('No relationships exist in the model to modify.');
    }

    const changes = modification.changes;
    const target = modification.target;

    let matchedEdge: BesserEdge | undefined;

    if (target.relationshipId) {
      matchedEdge = ModifierHelpers.linkById(model, target.relationshipId);
    } else {
      matchedEdge = this.findRelationship(
        model,
        changes.sourceClass || target.sourceClass || target.className,
        changes.targetClass || target.targetClass,
        target.relationshipName,
      );
    }

    if (!matchedEdge) {
      throw new Error(
        'Could not find the relationship to modify. Provide relationshipId, relationshipName, or sourceClass + targetClass.',
      );
    }

    const newType = changes.relationshipType || (changes as any).type;
    if (newType) {
      // As in the relation panel: a generalization turned into an association starts like a new relation.
      Object.assign(matchedEdge, applyAssociationTypeChange(matchedEdge, mapAssistantRelationshipType(newType).type));
      // Type + explicit per-end navigability (data.sourceNavigable /
      // data.targetNavigable); stale flags are dropped for inheritance etc.
      applyAssistantRelationshipType(matchedEdge, newType);
      // Its multiplicities now, so that a change that gives one end leaves the other as the panel would.
      const { data } = applyNewRelationMultiplicities(edges)[edges.indexOf(matchedEdge)];
      matchedEdge.data = data as BesserEdge['data'];
    }
    const data = matchedEdge.data as any;
    // The agent sends an unset field as null; an empty string clears the field.
    if (changes.sourceMultiplicity != null || changes.targetMultiplicity != null) {
      // Given now: the editor keeps only the multiplicities nobody gave.
      delete data.multiplicitiesAsDrawn;
    }
    if (changes.sourceMultiplicity != null) data.sourceMultiplicity = changes.sourceMultiplicity;
    if (changes.targetMultiplicity != null) data.targetMultiplicity = changes.targetMultiplicity;
    if (changes.name != null) data.name = changes.name;
    if (changes.roleName != null) data.targetRole = changes.roleName;

    return model;
  }

  private removeElement(model: BESSERModel, modification: ModelModification): BESSERModel {
    const m = model as any;
    // An OCL constraint removal is terminal: its className is the constraint's context,
    // never a class to delete (modeling-agent#98 deleted Book for "remove book_has_title").
    if (modification.target?.constraintId || modification.target?.constraintName) {
      return this.removeOclConstraint(model, modification.target);
    }

    let { classId, className, attributeId, attributeName, methodId, methodName, relationshipId, relationshipName } =
      modification.target;

    // ---- Relationship removal, handled FIRST and always terminal ----------
    // The agent names a relationship with target.sourceClass / target.targetClass,
    // and none of the fields destructured above are set for it — so the guards
    // below fell through to "Remove entire class", whose fallback matched the
    // SOURCE class by name (e.g. "remove book copy" deleted BookCopy, Book
    // AND Loan while reporting "Applied 4 changes").
    //
    // A relationship removal must never degrade into deleting a class: if the
    // relationship cannot be resolved, do nothing.
    const endpoints = this.relationshipEndpoints(modification.target || {});
    if (endpoints && !attributeId && !attributeName && !methodId && !methodName) {
      const edgeList: BesserEdge[] = Array.isArray(m.edges) ? m.edges : [];
      const resolvedRelId =
        relationshipId
          ? ModifierHelpers.linkById(model, relationshipId).id
          : this.findRelationship(
              // An arrow label ("Book → BookCopy") gives the ends, not a name.
              model, endpoints.source, endpoints.target, modification.target.sourceClass ? relationshipName : null,
            )?.id;
      if (resolvedRelId) {
        m.edges = edgeList.filter((e) => e.id !== resolvedRelId);
      } else {
        console.warn(
          `[ClassDiagramModifier] removeElement: no relationship '${endpoints.source} → ` +
          `${endpoints.target}' found — leaving the model unchanged. A relationship ` +
          `removal never deletes a class as a fallback.`,
        );
      }
      return model;
    }

    // Defensive fallback: some LLMs misplace the class name into other fields
    // (e.g. target.name, target.element) or leave className undefined even
    // when the action is clearly removing a class. Scan the target object for
    // any string value and try to match it as a class name if we have nothing.
    //
    // Never runs when the target carries ANY relationship hint — a lone
    // sourceClass/targetClass is an unresolvable relationship, not a licence
    // to delete the class that happens to share its name.
    const hasRelationshipHint = Boolean(
      (modification.target as Record<string, unknown> | undefined)?.sourceClass ||
      (modification.target as Record<string, unknown> | undefined)?.targetClass,
    );
    if (hasRelationshipHint && !className && !classId) {
      console.warn(
        '[ClassDiagramModifier] removeElement: target names relationship endpoints but no ' +
        'relationship matched — leaving the model unchanged.',
      );
      return model;
    }
    if (!className && !classId && !relationshipId && !relationshipName && !attributeId && !attributeName && !methodId && !methodName) {
      const candidates = Object.values(modification.target || {}).filter(
        (v): v is string => typeof v === 'string' && v.trim().length > 0,
      );
      for (const cand of candidates) {
        if (this.findClassNode(model, cand)) { className = cand; break; }
      }
      if (!className && modification.changes) {
        const changeCandidates = Object.values(modification.changes).filter(
          (v): v is string => typeof v === 'string' && v.trim().length > 0,
        );
        for (const cand of changeCandidates) {
          if (this.findClassNode(model, cand)) { className = cand; break; }
        }
      }
    }

    // Remove relationship
    // Remove relationship: by id, else the one with that name
    if (relationshipId || relationshipName) {
      const edgeList: BesserEdge[] = m.edges ?? [];
      const doomed = relationshipId
        ? ModifierHelpers.linkById(model, relationshipId)
        : this.findRelationship(model, null, null, relationshipName);
      if (doomed) m.edges = edgeList.filter((e) => e !== doomed);
      return model;
    }

    // Remove one attribute row
    if ((attributeId || attributeName) && className) {
      const node = (classId && ModifierHelpers.findNodeById(model, classId)) || this.findClassNode(model, className);
      if (node) {
        const doomed = this.requireRow(node, 'attributes', attributeId, attributeName || modification.changes?.name);
        const data = node.data as any;
        data.attributes = data.attributes.filter((row: ClassifierMember) => row !== doomed);
      }
      return model;
    }

    // Remove one method row
    if ((methodId || methodName) && className) {
      const node = (classId && ModifierHelpers.findNodeById(model, classId)) || this.findClassNode(model, className);
      if (node) {
        const doomed = this.requireRow(node, 'methods', methodId, methodName || modification.changes?.name);
        const data = node.data as any;
        data.methods = data.methods.filter((row: ClassifierMember) => row !== doomed);
      }
      return model;
    }

    // Remove entire class
    const targetNode = (classId ? ModifierHelpers.findNodeById(model, classId) : undefined) ||
                       (className ? this.findClassNode(model, className) : undefined);
    if (targetNode) {
      return ModifierHelpers.removeNodeWithChildren(model, targetNode.id);
    }

    console.warn(
      `[ClassDiagramModifier] removeElement: class '${className || classId}' not found — ` +
      `treating as already removed (no-op).`,
    );
    return model;
  }

  private addOclConstraint(model: BESSERModel, modification: ModelModification): BESSERModel {
    const constraintText = (modification.changes?.constraint || '').trim();
    if (!constraintText) {
      throw new Error('add_ocl_constraint requires a "constraint" string in changes (full BOCL block: "context X (inv|pre|post) [name]: body").');
    }
    const className = modification.target?.className;
    if (!className) {
      throw new Error('add_ocl_constraint requires target.className (the class the constraint anchors on).');
    }
    const classNode = this.findClassNode(model, className);
    if (!classNode) {
      throw new Error(`add_ocl_constraint: class '${className}' not found in the model.`);
    }

    // A visible ClassOCLConstraint box linked to its class, as the converter
    // emits (rows on `data.oclConstraints` are not rendered or editable).
    const constraintId = ModifierHelpers.generateUniqueId('ocl');
    const width = 240;
    const height = 80;
    ModifierHelpers.addNode(model, {
      id: constraintId,
      type: 'ClassOCLConstraint' as any,
      position: {
        x: (classNode.position?.x ?? 0) + (classNode.width ?? 220) + 80,
        y: classNode.position?.y ?? 0,
      },
      width,
      height,
      measured: { width, height },
      data: {
        name: 'OCL',
        expression: constraintText,
        description: (modification.changes?.text || '').trim() || '',
      },
    });
    ModifierHelpers.addEdge(model, {
      id: ModifierHelpers.generateUniqueId('ocllink'),
      source: constraintId,
      target: classNode.id,
      type: 'ClassOCLLink' as any,
      sourceHandle: 'left',
      targetHandle: 'right',
      data: { points: [] } as any,
    });
    return model;
  }

  /**
   * Remove one OCL constraint. `constraintId` names a whole ClassOCLConstraint box;
   * `constraintName` names one `context` block inside a box, by the label the agent lists
   * (modeling-agent `ocl_constraint_blocks`): the block's own name, else `Class::op pre` /
   * `Class inv`. Only the first matching block goes: invariant names are unique in a model,
   * and two unnamed blocks sharing a label are removed by one op each. A box keeps its other
   * blocks and is deleted, with its links, once empty. Nothing matching leaves the model unchanged.
   */
  private removeOclConstraint(model: BESSERModel, target: ModificationTarget): BESSERModel {
    const m = model as unknown as { nodes: BesserNode[]; edges: BesserEdge[] };
    const deleteBox = (boxId: string) => {
      m.nodes = m.nodes.filter((node) => node.id !== boxId);
      m.edges = m.edges.filter((edge) => edge.source !== boxId && edge.target !== boxId);
    };

    // Boxes, then rows the v3 -> v4 migrator collapsed onto a class (`data.oclConstraints`) that no edit has lifted yet.
    type Row = { id?: string; expression?: unknown };
    const holders: Array<{ id: string; data: Row; remove: () => void }> = [];
    for (const node of m.nodes) {
      if (node.type === 'ClassOCLConstraint') holders.push({ id: node.id, data: node.data as Row, remove: () => deleteBox(node.id) });
    }
    for (const node of m.nodes) {
      const data = node.data as { oclConstraints?: Row[] };
      if (!Array.isArray(data?.oclConstraints)) continue;
      for (const row of data.oclConstraints) {
        const remove = () => { data.oclConstraints = data.oclConstraints!.filter((r) => r !== row); };
        holders.push({ id: String(row?.id ?? ''), data: row, remove });
      }
    }

    const { constraintId, constraintName } = target;
    if (constraintId) {
      const holder = holders.find((h) => h.id === constraintId);
      if (holder) holder.remove();
      else console.warn(`[ClassDiagramModifier] removeElement: no OCL constraint '${constraintId}' — model unchanged.`);
      return model;
    }

    const wanted = (constraintName || '').trim().toLowerCase();
    for (const holder of holders) {
      const data = holder.data;
      if (typeof data?.expression !== 'string') continue;
      const { preamble, blocks } = ClassDiagramModifier.oclBlocks(data.expression);
      const index = blocks.findIndex((block) => block.label.toLowerCase() === wanted);
      if (index < 0) continue;
      const kept = blocks.filter((_, i) => i !== index);
      if (kept.length === 0) holder.remove();
      else data.expression = [preamble, ...kept.map((block) => block.text)].filter(Boolean).join('\n\n');
      return model;
    }
    console.warn(`[ClassDiagramModifier] removeElement: no OCL constraint named '${constraintName}' — model unchanged.`);
    return model;
  }

  /** The `context` blocks of an OCL box, split at each header the way BESSER's ocl_parser reads them,
   *  and the text before the first one. */
  private static oclBlocks(text: string): { preamble: string; blocks: Array<{ label: string; text: string }> } {
    // Python's Unicode \w and \b (the agent labels blocks with them); JS's are ASCII-only.
    const header =
      /(?<![\p{L}\p{N}_])context\s+([\p{L}\p{N}_]+)(?:::([\p{L}\p{N}_]+)\s*\([^)]*\))?\s+(inv|pre|post)(?![\p{L}\p{N}_])(?:\s+([\p{L}\p{N}_]+))?\s*:/giu;
    const matches = [...text.matchAll(header)];
    const blocks = matches.map((match, i) => {
      const [, cls, op, kw, name] = match;
      const end = i + 1 < matches.length ? matches[i + 1].index ?? text.length : text.length;
      return {
        label: name || `${op ? `${cls}::${op}` : cls} ${kw.toLowerCase()}`,
        text: text.slice(match.index ?? 0, end).trim(),
      };
    });
    const preamble = matches.length ? text.slice(0, matches[0].index ?? 0).trim() : text.trim();
    return { preamble, blocks };
  }

  // ─── Refactoring action handlers ───────────────────────────────────────────

  private extractClass(model: BESSERModel, modification: ModelModification): BESSERModel {
    const sourceClassName = modification.sourceClass;
    const newClassName = modification.newClass;
    const attributeNames = modification.attributes || [];
    const relType = modification.relationshipType || 'ClassComposition';

    if (!sourceClassName) throw new Error('extract_class requires a "sourceClass" field.');
    if (!newClassName) throw new Error('extract_class requires a "newClass" field.');
    if (attributeNames.length === 0) throw new Error('extract_class requires a non-empty "attributes" array.');

    const sourceNode = this.findClassNode(model, sourceClassName);
    if (!sourceNode) throw new Error(`Source class '${sourceClassName}' not found in the model.`);

    const sourceData = sourceNode.data as any;
    const sourceRows: ClassifierMember[] = Array.isArray(sourceData.attributes) ? sourceData.attributes : [];

    const extracted: ClassifierMember[] = [];
    const remaining: ClassifierMember[] = [];
    for (const row of sourceRows) {
      const normalized = this.normalizeAttributeName(row.name || '');
      if (attributeNames.some((n) => n.toLowerCase() === normalized.toLowerCase())) {
        extracted.push(row);
      } else {
        remaining.push(row);
      }
    }
    sourceData.attributes = remaining;
    this.recalculateClassHeight(sourceNode);

    const newClassId = ModifierHelpers.generateUniqueId('class');
    const newNode = this.buildClassNode({
      id: newClassId,
      name: newClassName,
      x: sourceNode.position.x + (sourceNode.width || 220) + 400,
      y: sourceNode.position.y,
    });
    (newNode.data as any).attributes = extracted.map((r) => ({ ...r, id: ModifierHelpers.generateUniqueId('attr') }));
    this.recalculateClassHeight(newNode);
    ModifierHelpers.addNode(model, newNode);

    // For a composition or aggregation, the original class is the whole and the new class the part.
    this.linkExtractedClass(model, sourceNode.id, newClassId, relType);
    return model;
  }

  private splitClass(model: BESSERModel, modification: ModelModification): BESSERModel {
    const sourceClassName = modification.sourceClass;
    const newClassSpecs = modification.newClasses || [];
    const inheritFrom = modification.inheritFrom;

    if (!sourceClassName) throw new Error('split_class requires a "sourceClass" field.');
    if (newClassSpecs.length === 0) throw new Error('split_class requires a non-empty "newClasses" array.');

    const sourceNode = this.findClassNode(model, sourceClassName);
    if (!sourceNode) throw new Error(`Source class '${sourceClassName}' not found in the model.`);

    const sourcePos = sourceNode.position;
    const sourceWidth = sourceNode.width || 220;

    // Collect existing edges involving the source class (for reconnection)
    const existingEdges: Array<{ edge: BesserEdge; direction: 'source' | 'target' }> = [];
    for (const edge of ModifierHelpers.edges(model)) {
      if (edge.source === sourceNode.id) existingEdges.push({ edge, direction: 'source' });
      else if (edge.target === sourceNode.id) existingEdges.push({ edge, direction: 'target' });
    }

    const newClassIds: string[] = [];
    for (let ci = 0; ci < newClassSpecs.length; ci++) {
      const spec = newClassSpecs[ci];
      const newClassId = ModifierHelpers.generateUniqueId('class');
      const offsetX = (ci - (newClassSpecs.length - 1) / 2) * 300;
      const newX = sourcePos.x + offsetX;
      const newY = inheritFrom ? sourcePos.y + 250 : sourcePos.y;

      const node = this.buildClassNode({ id: newClassId, name: spec.name, x: newX, y: newY });

      if (spec.attributes) {
        (node.data as any).attributes = spec.attributes.map((a) => ({
          id: ModifierHelpers.generateUniqueId('attr'),
          name: a.name,
          attributeType: normalizeType(a.type),
          visibility: (a.visibility as any) || 'public',
        }));
      }
      if (spec.methods) {
        (node.data as any).methods = spec.methods.map((m) => {
          const paramStr = m.parameters?.map((p: any) => p.type ? `${p.name}: ${normalizeType(p.type)}` : p.name).join(', ') || '';
          const returnType = normalizeType(m.returnType || 'any');
          const visSymbol = this.visibilityToSymbol(m.visibility) || '+';
          return {
            id: ModifierHelpers.generateUniqueId('method'),
            // Return type belongs in the name (backend parses it from there).
            name: `${visSymbol} ${m.name}(${paramStr}): ${returnType}`,
            attributeType: returnType,
            visibility: (m.visibility as any) || 'public',
          };
        });
      }
      this.recalculateClassHeight(node);
      ModifierHelpers.addNode(model, node);
      newClassIds.push(newClassId);
    }

    if (inheritFrom) {
      for (const newClassId of newClassIds) {
        this.createRelationshipEdge(model, newClassId, sourceNode.id, 'ClassInheritance');
      }
    } else {
      // Reconnect existing edges to the first new class, then drop the source
      for (const { edge, direction } of existingEdges) {
        if (direction === 'source') edge.source = newClassIds[0];
        else edge.target = newClassIds[0];
      }
      const m = model as any;
      m.nodes = (m.nodes ?? []).filter((n: BesserNode) => n.id !== sourceNode.id);
      // edges that referenced the source were already redirected; no need to filter
      renameTypeReferences(m.nodes, (sourceNode.data as any).name, newClassSpecs[0].name);
    }

    return model;
  }

  private mergeClasses(model: BESSERModel, modification: ModelModification): BESSERModel {
    const classNames = modification.classes || [];
    const targetName = modification.targetName;

    if (classNames.length < 2) throw new Error('merge_classes requires at least two class names in "classes".');
    if (!targetName) throw new Error('merge_classes requires a "targetName" field.');

    const nodes: BesserNode[] = [];
    for (const name of classNames) {
      const n = this.findClassNode(model, name);
      if (!n) throw new Error(`Class '${name}' not found in the model.`);
      nodes.push(n);
    }

    let sumX = 0, sumY = 0;
    for (const n of nodes) {
      sumX += n.position.x;
      sumY += n.position.y;
    }
    const mergedX = Math.round(sumX / nodes.length);
    const mergedY = Math.round(sumY / nodes.length);

    const seenAttrs = new Set<string>();
    const collectedAttrs: ClassifierMember[] = [];
    const seenMethods = new Set<string>();
    const collectedMethods: ClassifierMember[] = [];
    for (const n of nodes) {
      const data: any = n.data || {};
      const attrs: ClassifierMember[] = Array.isArray(data.attributes) ? data.attributes : [];
      for (const a of attrs) {
        const key = this.normalizeAttributeName(a.name || '').toLowerCase();
        if (!seenAttrs.has(key)) {
          seenAttrs.add(key);
          collectedAttrs.push({ ...a, id: ModifierHelpers.generateUniqueId('attr') });
        }
      }
      const methods: ClassifierMember[] = Array.isArray(data.methods) ? data.methods : [];
      for (const meth of methods) {
        const key = this.normalizeMethodName(meth.name || '').toLowerCase();
        if (!seenMethods.has(key)) {
          seenMethods.add(key);
          collectedMethods.push({ ...meth, id: ModifierHelpers.generateUniqueId('method') });
        }
      }
    }

    const mergedClassIds = new Set(nodes.map((n) => n.id));
    const affectedEdges: BesserEdge[] = [];
    for (const edge of ModifierHelpers.edges(model)) {
      if (mergedClassIds.has(edge.source) && mergedClassIds.has(edge.target)) continue;
      if (mergedClassIds.has(edge.source) || mergedClassIds.has(edge.target)) affectedEdges.push(edge);
    }

    // Drop merged class nodes and their incident edges (between merged peers)
    const m = model as any;
    m.nodes = (m.nodes ?? []).filter((n: BesserNode) => !mergedClassIds.has(n.id));
    m.edges = (m.edges ?? []).filter((e: BesserEdge) => {
      if (mergedClassIds.has(e.source) && mergedClassIds.has(e.target)) return false;
      return true;
    });

    const mergedClassId = ModifierHelpers.generateUniqueId('class');
    const node = this.buildClassNode({ id: mergedClassId, name: targetName, x: mergedX, y: mergedY });
    (node.data as any).attributes = collectedAttrs;
    (node.data as any).methods = collectedMethods;
    this.recalculateClassHeight(node);
    ModifierHelpers.addNode(model, node);

    // Reconnect affected edges to the merged class
    for (const edge of affectedEdges) {
      if (mergedClassIds.has(edge.source)) edge.source = mergedClassId;
      if (mergedClassIds.has(edge.target)) edge.target = mergedClassId;
    }

    for (const merged of nodes) renameTypeReferences(m.nodes, (merged.data as any).name, targetName);

    return model;
  }

  private promoteAttribute(model: BESSERModel, modification: ModelModification): BESSERModel {
    const sourceClassName = modification.sourceClass;
    const attributeName = modification.attribute;
    const newClassName = modification.newClass;
    const newAttributes = modification.newAttributes || [];

    if (!sourceClassName) throw new Error('promote_attribute requires a "sourceClass" field.');
    if (!attributeName) throw new Error('promote_attribute requires an "attribute" field.');
    if (!newClassName) throw new Error('promote_attribute requires a "newClass" field.');

    const sourceNode = this.findClassNode(model, sourceClassName);
    if (!sourceNode) throw new Error(`Source class '${sourceClassName}' not found in the model.`);

    const sourceData = sourceNode.data as any;
    const sourceAttrs: ClassifierMember[] = Array.isArray(sourceData.attributes) ? sourceData.attributes : [];
    const promoted = this.requireRow(sourceNode, 'attributes', undefined, attributeName);
    sourceData.attributes = sourceAttrs.filter((a) => a !== promoted);
    this.recalculateClassHeight(sourceNode);

    const newClassId = ModifierHelpers.generateUniqueId('class');
    const newClassNode = this.buildClassNode({
      id: newClassId,
      name: newClassName,
      x: sourceNode.position.x + (sourceNode.width || 220) + 400,
      y: sourceNode.position.y,
    });
    (newClassNode.data as any).attributes = newAttributes.map((a) => ({
      id: ModifierHelpers.generateUniqueId('attr'),
      name: a.name,
      attributeType: normalizeType(a.type),
      visibility: (a.visibility as any) || 'public',
    }));
    this.recalculateClassHeight(newClassNode);
    ModifierHelpers.addNode(model, newClassNode);

    // The original class is the whole, the promoted class its part.
    this.linkExtractedClass(model, sourceNode.id, newClassId, 'ClassComposition');
    return model;
  }

  private addEnum(model: BESSERModel, modification: ModelModification): BESSERModel {
    const enumName = modification.enumName;
    const values = modification.values || [];
    const usedBy = modification.usedBy || [];

    if (!enumName) throw new Error('add_enum requires an "enumName" field.');
    if (values.length === 0) throw new Error('add_enum requires a non-empty "values" array.');

    let posX = 0, posY = 0;
    if (usedBy.length > 0) {
      let count = 0;
      for (const usage of usedBy) {
        const node = this.findClassNode(model, usage.className);
        if (node) {
          posX += node.position.x;
          posY += node.position.y;
          count++;
        }
      }
      if (count > 0) {
        posX = Math.round(posX / count) + 400;
        posY = Math.round(posY / count) - 100;
      }
    } else {
      const next = this.nextClassPosition(model);
      posX = next.x;
      posY = next.y;
    }

    const enumId = ModifierHelpers.generateUniqueId('enum');
    const node = this.buildClassNode({ id: enumId, name: enumName, stereotype: CLASS_STEREOTYPE.Enumeration, x: posX, y: posY });
    (node.data as any).attributes = values.map((v) => ({
      id: ModifierHelpers.generateUniqueId('literal'),
      name: v,
      attributeType: 'str',
      visibility: 'public',
    }));
    this.recalculateClassHeight(node);
    ModifierHelpers.addNode(model, node);

    // Update attribute types in classes that reference this enum
    for (const usage of usedBy) {
      const refNode = this.findClassNode(model, usage.className);
      if (!refNode) continue;
      const data = refNode.data as any;
      const rows: ClassifierMember[] = Array.isArray(data.attributes) ? data.attributes : [];
      for (const row of rows) {
        if (this.normalizeAttributeName(row.name || '').toLowerCase() === usage.attributeName.toLowerCase()) {
          row.attributeType = enumName;
        }
      }
    }
    return model;
  }

  // ─── Shared helpers ──────────────────────────────────────────────────────

  /**
   * Link a class to the class just extracted from it. For a composition or
   * aggregation the original class is the whole and the new class the part. The
   * editor draws the diamond at the TARGET end and the backend makes the target
   * end the composite one, so the part is the source and the whole the target;
   * each whole has one part (the attributes came from one instance) and each
   * part belongs to one whole. Any other type keeps the original class as the
   * source.
   */
  private linkExtractedClass(
    model: BESSERModel,
    originalClassId: string,
    newClassId: string,
    relationshipType: string,
  ): string {
    const wholePart = isWholePartType(relationshipType);
    const edgeId = wholePart
      ? this.createRelationshipEdge(model, newClassId, originalClassId, relationshipType)
      : this.createRelationshipEdge(model, originalClassId, newClassId, relationshipType);
    if (wholePart) {
      const edge = model.edges.find((e) => e.id === edgeId);
      if (edge?.data) {
        (edge.data as any).sourceMultiplicity = '1';
        (edge.data as any).targetMultiplicity = '1';
      }
    }
    return edgeId;
  }

  private createMinimalClassNode(
    model: BESSERModel,
    className: string,
    neighbour?: BesserNode,
  ): BesserNode {
    let x = 0, y = 0;
    if (neighbour) {
      x = neighbour.position.x + (neighbour.width || 250) + 80;
      y = neighbour.position.y;
    } else {
      const next = this.nextClassPosition(model);
      x = next.x; y = next.y;
    }
    const node = this.buildClassNode({ id: ModifierHelpers.generateUniqueId('class'), name: className, x, y });
    ModifierHelpers.addNode(model, node);
    return node;
  }

  private createRelationshipEdge(
    model: BESSERModel,
    sourceId: string,
    targetId: string,
    relationshipType: string,
    name: string = '',
  ): string {
    const edgeId = ModifierHelpers.generateUniqueId('rel');
    const edge: BesserEdge = {
      id: edgeId,
      source: sourceId,
      target: targetId,
      type: relationshipType as any,
      sourceHandle: 'left',
      targetHandle: 'right',
      data: {
        name,
        sourceMultiplicity: '1',
        targetMultiplicity: '*',
        sourceRole: '',
        targetRole: name,
        isManuallyLayouted: false,
        points: [],
      },
    };
    applyAssistantRelationshipType(edge, relationshipType);
    ModifierHelpers.addEdge(model, edge);
    return edgeId;
  }

  /**
   * The endpoint pair naming a relationship, or null if the target names none.
   *
   * Two shapes are accepted, because the agent produces the first and LLMs
   * sometimes collapse it into the second:
   *   - `{ sourceClass: 'Book', targetClass: 'BookCopy' }`  (what the agent sends)
   *   - `{ relationshipName: 'Book → BookCopy' }`           (the rendered label)
   */
  private relationshipEndpoints(
    target: Record<string, any>,
  ): { source: string; target: string } | null {
    const src = target.sourceClass;
    const dst = target.targetClass;
    if (typeof src === 'string' && typeof dst === 'string' && src.trim() && dst.trim()) {
      return { source: src.trim(), target: dst.trim() };
    }

    const label = target.relationshipName;
    if (typeof label === 'string') {
      const arrow = label.match(/^\s*(.+?)\s*(?:→|-+>|—>)\s*(.+?)\s*$/);
      if (arrow) {
        return { source: arrow[1].trim(), target: arrow[2].trim() };
      }
    }
    return null;
  }

  /**
   * The relationship between two classes, told apart by `name` when there are several, or
   * the one called `name` when no classes are given. Throws when it stays open which one.
   *
   * Matching by `data.name` alone is not enough: the agent's label is the arrow
   * form ("Book → BookCopy") while the stored name is the role ("copies"), so
   * a name comparison never matches and the caller is left with nothing to do.
   */
  private findRelationship(
    model: BESSERModel,
    sourceName?: string | null,
    targetName?: string | null,
    name?: string | null,
  ): BesserEdge | undefined {
    const edges = ModifierHelpers.edges(model);
    if (!sourceName || !targetName) {
      const wanted = name?.trim().toLowerCase();
      const called = wanted ? edges.filter((e) => String(e.data?.name ?? '').trim().toLowerCase() === wanted) : [];
      if (called.length === 0) return undefined;
      const className = (id: string) => ModifierHelpers.findNodeById(model, id)?.data.name ?? id;
      return ModifierHelpers.pickLink(called, {}, null, (e) => [`${name} (${className(e.source)} → ${className(e.target)})`]);
    }
    const sourceId = this.findClassNode(model, sourceName)?.id;
    const targetId = this.findClassNode(model, targetName)?.id;
    if (!sourceId || !targetId) return undefined;
    // An association is drawn one way but reads either way, and the LLM names
    // the endpoints in whichever order it described them.
    const links = edges.filter(
      (e) => (e.source === sourceId && e.target === targetId) || (e.source === targetId && e.target === sourceId),
    );
    if (links.length === 0) return undefined;
    // Without a name, the only one drawn the way it is described is meant.
    const drawnSo = links.filter((e) => e.source === sourceId);
    if (!name && drawnSo.length === 1) return drawnSo[0];
    return ModifierHelpers.pickLink(links, { source: sourceName, target: targetName }, name, (link) =>
      // An unnamed one goes by its kind, e.g. "Inheritance".
      [String(link.data?.name || '') || String(link.type).replace(/^Class/, '')],
    );
  }

  private normalizeAttributeName(label: string): string {
    if (!label) return '';
    return label.replace(/^([+#~-])\s*/, '').split(':')[0].trim();
  }

  private normalizeMethodName(label: string): string {
    if (!label) return '';
    return label.replace(/^([+#~-])\s*/, '').split(/[(:]/)[0].trim();
  }

  private parseAttributeLabel(label: string) {
    const trimmed = label || '';
    const visibilitySymbol = trimmed.trim().startsWith('+') ? '+' :
      trimmed.trim().startsWith('-') ? '-' :
      trimmed.trim().startsWith('#') ? '#' :
      trimmed.trim().startsWith('~') ? '~' : '+';
    const withoutVisibility = trimmed.replace(/^([+#~-])\s*/, '');
    const [namePart, typePart] = withoutVisibility.split(':').map(part => part?.trim() || '');
    return { visibilitySymbol, name: namePart || '', type: typePart || '' };
  }

  /**
   * Change name, visibility, parameters or return type of a method row; what `changes`
   * leaves out keeps its value. A row the inspector saved holds the signature in fields
   * (bare name, `parameters`, `returnType`), any other row holds it in the name.
   */
  private patchMethodSignature(row: ClassifierMember, changes: ModificationChanges): void {
    const label = this.parseMethodLabel(row.name || '');
    const name = changes.name || label.name;
    const visibility = (changes.visibility as ClassifierMember['visibility']) || row.visibility || label.visibility;
    const stored = (row.returnType as string | undefined) || label.returnType ||
      // The backend's order; a type left of a broken split (`int): any`) is not one.
      (/[()]/.test(row.attributeType || '') ? '' : row.attributeType) || '';
    const returnType = normalizeType(changes.returnType || stored);
    if (visibility) row.visibility = visibility;

    if (Array.isArray(row.parameters) || row.returnType !== undefined) {
      const existing = (Array.isArray(row.parameters) ? row.parameters : []) as MethodParameter[];
      row.name = existing.length || changes.parameters || !label.parameters ? name : `${name}(${label.parameters})`;
      if (changes.parameters) {
        row.parameters = changes.parameters.map((p) => {
          const kept = existing.find((e) => e.name === p.name);
          return {
            ...(kept ?? { id: ModifierHelpers.generateUniqueId('param'), name: p.name }),
            ...(p.type && { parameterType: normalizeType(p.type) }),
          };
        });
      }
      row.returnType = returnType;
      row.attributeType = returnType;
      return;
    }

    const parameters = changes.parameters
      ? changes.parameters.map((p) => (p.type ? `${p.name}: ${normalizeType(p.type)}` : p.name)).join(', ')
      : label.parameters;
    row.name = `${this.visibilityToSymbol(visibility) || '+'} ${name}(${parameters}): ${returnType || 'any'}`;
    row.attributeType = returnType || 'any';
  }

  /** Split `+ name(p: t = d): ret` like the backend: at the first `(` and the last `)`. */
  private parseMethodLabel(label: string) {
    const [, symbol = '', rest] = /^\s*([+#~-]?)\s*(.*)$/s.exec(label)!;
    const open = rest.indexOf('(');
    const close = rest.lastIndexOf(')');
    const hasParameters = open >= 0 && close > open;
    const suffix = rest.slice(hasParameters ? close + 1 : rest.indexOf(':'));
    return {
      visibility: symbol ? (SYMBOL_TO_VISIBILITY[symbol] as ClassifierMember['visibility']) : undefined,
      name: this.normalizeMethodName(label),
      parameters: hasParameters ? rest.slice(open + 1, close).trim() : '',
      returnType: /^\s*:/.test(suffix) ? suffix.replace(/^\s*:/, '').trim() : '',
    };
  }

  private visibilityToSymbol(visibility?: string): string {
    // Same symbols as the library's member rows ('~' for package).
    return (visibility && (VISIBILITY_SYMBOLS as Record<string, string>)[visibility]) || '';
  }
}
