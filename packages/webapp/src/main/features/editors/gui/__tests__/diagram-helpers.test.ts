import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getAgentOptions, getClassMetadata, getClassOptions, getEndsByClassId, getInheritedEndsByClassId, getMethodsByClassId } from '../diagram-helpers';
import { setProjectWithClasses } from './projectWithClasses';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { BesserProject, createDefaultProject, ProjectDiagram } from '../../../../shared/types/project';

// react-toastify is pulled in transitively via localStorageQuota; stub it.
vi.mock('react-toastify', () => ({
  toast: { warning: vi.fn() },
}));

function makeAgentDiagram(id: string, title: string): ProjectDiagram {
  return {
    id,
    title,
    model: { version: '4.0.0', id, title, type: 'AgentDiagram', nodes: [], edges: [] } as any,
    lastUpdate: new Date().toISOString(),
  };
}

function setCurrentProject(project: BesserProject) {
  // saveProject() also writes localStorageLatestProject so getCurrentProject() resolves.
  ProjectStorageRepository.saveProject(project);
}

describe('getAgentOptions', () => {
  beforeEach(() => {
    localStorage.clear();
    ProjectStorageRepository.revision = 0;
    (ProjectStorageRepository as any).changeListeners = [];
    (ProjectStorageRepository as any).suppressDepth = 0;
  });

  it('returns an empty list when no project is loaded', () => {
    expect(getAgentOptions()).toEqual([]);
  });

  it('returns an empty list when the project has no agent diagrams', () => {
    const project = createDefaultProject('Test', '', 'user');
    project.diagrams.AgentDiagram = [];
    setCurrentProject(project);
    expect(getAgentOptions()).toEqual([]);
  });

  it('returns a single entry when the project has one agent diagram', () => {
    const project = createDefaultProject('Test', '', 'user');
    project.diagrams.AgentDiagram = [makeAgentDiagram('a1', 'Alpha')];
    setCurrentProject(project);

    expect(getAgentOptions()).toEqual([{ value: 'Alpha', label: 'Alpha' }]);
  });

  it('returns every agent diagram for multi-agent projects', () => {
    const project = createDefaultProject('Test', '', 'user');
    project.diagrams.AgentDiagram = [
      makeAgentDiagram('a1', 'Alpha'),
      makeAgentDiagram('a2', 'Beta'),
      makeAgentDiagram('a3', 'Gamma'),
    ];
    setCurrentProject(project);

    expect(getAgentOptions()).toEqual([
      { value: 'Alpha', label: 'Alpha' },
      { value: 'Beta', label: 'Beta' },
      { value: 'Gamma', label: 'Gamma' },
    ]);
  });

  it('filters out agent diagrams missing a title', () => {
    const project = createDefaultProject('Test', '', 'user');
    project.diagrams.AgentDiagram = [
      makeAgentDiagram('a1', 'Alpha'),
      { ...makeAgentDiagram('a2', ''), title: '' },
    ];
    setCurrentProject(project);

    const options = getAgentOptions();
    expect(options).toEqual([{ value: 'Alpha', label: 'Alpha' }]);
  });
});

describe('getEndsByClassId / getInheritedEndsByClassId', () => {
  beforeEach(() => {
    localStorage.clear();
    ProjectStorageRepository.revision = 0;
    (ProjectStorageRepository as any).changeListeners = [];
    (ProjectStorageRepository as any).suppressDepth = 0;
  });

  /**
   * Build a v4 ClassDiagram (`{nodes, edges}`) from compact v3-style element /
   * relationship maps: classes become `class` nodes (name on `data.name`), end
   * roles / `navigable` flags move to `edge.data.{source,target}{Role,Navigable}`
   * (docs/source/migrations/uml-v4-shape.md).
   */
  function v4ClassModel(elements: Record<string, any>, relationships: Record<string, any>) {
    return {
      version: '4.0.0',
      type: 'ClassDiagram',
      nodes: Object.values(elements).map((e: any) => ({
        id: e.id,
        type: e.type === 'Class' ? 'class' : e.type,
        position: { x: 0, y: 0 },
        width: 160,
        height: 100,
        data: e.type === 'Class'
          ? { name: e.name, attributes: [], methods: [] }
          : { name: e.name, constraint: e.constraint },
      })),
      edges: Object.values(relationships).map((r: any) => {
        // Optional at both ends: a required link is one the class can follow, whatever the flags say.
        const data: Record<string, unknown> = { points: [], sourceMultiplicity: '0..1', targetMultiplicity: '0..1' };
        if (r.source?.role !== undefined) data.sourceRole = r.source.role;
        if (r.target?.role !== undefined) data.targetRole = r.target.role;
        if (typeof r.source?.navigable === 'boolean') data.sourceNavigable = r.source.navigable;
        if (typeof r.target?.navigable === 'boolean') data.targetNavigable = r.target.navigable;
        return {
          id: r.id,
          type: r.type,
          source: r.source.element,
          target: r.target.element,
          sourceHandle: 'Right',
          targetHandle: 'Left',
          data,
        };
      }),
    };
  }

  // Mirrors the hotel-booking benchmark model: Guest and Employee inherit from
  // Person; Person has a real association to Booking, an OCL constraint attached
  // via ClassOCLLink, and a non-association ClassLinkRel.
  function setHotelLikeProject() {
    const model = v4ClassModel(
      {
        person: { id: 'person', type: 'Class', name: 'Person' },
        guest: { id: 'guest', type: 'Class', name: 'Guest' },
        employee: { id: 'employee', type: 'Class', name: 'Employee' },
        booking: { id: 'booking', type: 'Class', name: 'Booking' },
        admin: { id: 'admin', type: 'Class', name: 'Admin' },
        ocl1: { id: 'ocl1', type: 'ClassOCLConstraint', name: '', constraint: 'context Person inv: self.age >= 0' },
      },
      {
        inh1: { id: 'inh1', type: 'ClassInheritance', source: { element: 'guest' }, target: { element: 'person' } },
        inh2: { id: 'inh2', type: 'ClassInheritance', source: { element: 'employee' }, target: { element: 'person' } },
        assoc1: {
          id: 'assoc1',
          type: 'ClassBidirectional',
          source: { element: 'person', role: 'holder' },
          target: { element: 'booking', role: 'bookings' },
        },
        oclLink: { id: 'oclLink', type: 'ClassOCLLink', source: { element: 'ocl1' }, target: { element: 'person' } },
        linkRel: { id: 'linkRel', type: 'ClassLinkRel', source: { element: 'person' }, target: { element: 'admin' } },
        uni1: {
          id: 'uni1',
          type: 'ClassUnidirectional',
          source: { element: 'admin', role: '' },
          target: { element: 'person', role: 'managedPersons' },
        },
      },
    );
    const project = createDefaultProject('Test', '', 'user');
    project.diagrams.ClassDiagram = [
      { id: 'cd1', title: 'Classes', model: model as any, lastUpdate: new Date().toISOString() },
    ];
    setCurrentProject(project);
  }

  /** Where each end leads and what it is called. */
  const targets = (ends: { value: string; label: string }[]) => ends.map(({ value, label }) => ({ value, label }));

  it('returns direct association ends without OCL constraints', () => {
    setHotelLikeProject();
    const ends = getEndsByClassId('person', false);
    expect(targets(ends)).toEqual([{ value: 'booking', label: 'bookings' }]);
  });

  it('does not leak OCL links attached to a parent class into children (hotel-booking bug)', () => {
    setHotelLikeProject();
    const inherited = getInheritedEndsByClassId('guest');
    expect(inherited.map((e) => e.value)).not.toContain('ocl1');
    expect(targets(inherited)).toEqual([{ value: 'booking', label: 'bookings' }]);
  });

  it('does not leak non-association relationships of a parent into children', () => {
    setHotelLikeProject();
    const ends = getEndsByClassId('employee');
    // ClassLinkRel and the incoming ClassUnidirectional (not navigable from
    // target) must not surface; only the inherited Booking association does.
    expect(targets(ends)).toEqual([{ value: 'booking', label: 'bookings' }]);
  });

  it('keeps unidirectional navigability when the class is the source', () => {
    setHotelLikeProject();
    const ends = getEndsByClassId('admin', false);
    expect(targets(ends)).toEqual([{ value: 'person', label: 'managedPersons' }]);
  });

  // Per-end navigability: the `navigable` flags on each end decide the ends,
  // not the relationship type.
  function setNavigabilityProject() {
    const model = v4ClassModel(
      {
        order: { id: 'order', type: 'Class', name: 'Order' },
        customer: { id: 'customer', type: 'Class', name: 'Customer' },
        line: { id: 'line', type: 'Class', name: 'OrderLine' },
        product: { id: 'product', type: 'Class', name: 'Product' },
      },
      {
        // Only the target (Customer) end is navigable: Order -> Customer.
        oneWay: {
          id: 'oneWay',
          type: 'ClassBidirectional',
          source: { element: 'order', role: 'orders', navigable: false },
          target: { element: 'customer', role: 'customer', navigable: true },
        },
        // Only the source end is navigable: Product -> OrderLine, drawn the other way round.
        reversed: {
          id: 'reversed',
          type: 'ClassBidirectional',
          source: { element: 'line', role: 'lines', navigable: true },
          target: { element: 'product', role: 'product', navigable: false },
        },
        // Composition whose whole (target, Order) end is not navigable.
        parts: {
          id: 'parts',
          type: 'ClassComposition',
          source: { element: 'line', role: 'items', navigable: true },
          target: { element: 'order', role: 'order', navigable: false },
        },
      },
    );
    const project = createDefaultProject('Test', '', 'user');
    project.diagrams.ClassDiagram = [
      { id: 'cd1', title: 'Classes', model: model as any, lastUpdate: new Date().toISOString() },
    ];
    setCurrentProject(project);
  }

  it('follows explicit navigable flags on a ClassBidirectional association', () => {
    setNavigabilityProject();
    expect(targets(getEndsByClassId('order', false))).toEqual([
      { value: 'customer', label: 'customer' },
      { value: 'line', label: 'items' },
    ]);
    // Customer cannot navigate back to Order.
    expect(getEndsByClassId('customer', false)).toEqual([]);
  });

  it('navigates from the target class when only the source end is navigable', () => {
    setNavigabilityProject();
    expect(targets(getEndsByClassId('product', false))).toEqual([{ value: 'line', label: 'lines' }]);
    // OrderLine reaches neither Product nor the non-navigable whole end of the composition.
    expect(getEndsByClassId('line', false)).toEqual([]);
  });

  function setSchoolProject() {
    const model = v4ClassModel(
      {
        person: { id: 'person', type: 'Class', name: 'Person' },
        student: { id: 'student', type: 'Class', name: 'Student' },
        course: { id: 'course', type: 'Class', name: 'Course' },
      },
      {
        inh: { id: 'inh', type: 'ClassInheritance', source: { element: 'student' }, target: { element: 'person' } },
        attends: { id: 'attends', type: 'ClassBidirectional', source: { element: 'student' }, target: { element: 'course', role: 'courses' } },
        mentors: { id: 'mentors', type: 'ClassBidirectional', source: { element: 'person', role: 'mentor' }, target: { element: 'person', role: 'mentees' } },
        knows: { id: 'knows', type: 'ClassBidirectional', source: { element: 'person' }, target: { element: 'person' } },
      },
    ) as any;
    const edge = (id: string) => model.edges.find((e: any) => e.id === id).data;
    Object.assign(edge('attends'), { sourceMultiplicity: '1..30', targetMultiplicity: '0..*' });
    Object.assign(edge('mentors'), { sourceMultiplicity: '0..1', targetMultiplicity: '*' });
    const node = (id: string) => model.nodes.find((n: any) => n.id === id).data;
    node('person').attributes = [
      { id: 'a-no', name: 'number', attributeType: 'int', isId: true },
      { id: 'a-nick', name: '+ nickname', attributeType: 'str', isOptional: true, defaultValue: '' },
    ];
    node('student').attributes = [{ id: 'a-year', name: 'year', attributeType: 'int', defaultValue: 0 }];
    const project = createDefaultProject('Test', '', 'user');
    project.diagrams.ClassDiagram = [{ id: 'cd1', title: 'Classes', model, lastUpdate: new Date().toISOString() }];
    setCurrentProject(project);
  }

  it('gives the association, role and multiplicity of an end', () => {
    setSchoolProject();
    expect(getEndsByClassId('student', false)).toEqual([
      { value: 'course', label: 'courses', associationId: 'attends', role: 'courses', multiplicity: '0..*', isMany: true },
    ]);
    // No role: the end is called like the class it leads to
    expect(getEndsByClassId('course')).toEqual([
      { value: 'student', label: 'Student', associationId: 'attends', role: 'Student', multiplicity: '1..30', isMany: true },
    ]);
  });

  it('gives both ends of a class linked to itself, once when they have no roles to tell them apart', () => {
    setSchoolProject();
    const ends = getInheritedEndsByClassId('student');
    expect(ends.map(({ role, isMany }) => [role, isMany])).toEqual([['mentees', true], ['mentor', false], ['person', false]]);
  });

  // The same cases as BESSER's test_duplicate_association_ends.py
  it('names the ends of a class and of its subclass as the generated app does, in the order they are drawn', () => {
    const ends = (...drawn: string[]) => {
      setProjectWithClasses({ Person: {}, Employee: { extends: 'Person' }, Address: {} },
        drawn.map((name) => [[name, '', '1'], ['Address', '', '1']]));
      return drawn.map((name) => getEndsByClassId(name, false)[0].role);
    };
    expect(ends('Person', 'Employee')).toEqual(['address', 'address_1']);
    expect(ends('Employee', 'Person')).toEqual(['address', 'address_1']);
  });

  it('names the ends of two associations between the same classes as the generated app does', () => {
    const twice = (...ends: [string, string][]) => setProjectWithClasses({ Airport: {}, Hub: { extends: 'Airport' }, Flight: {} },
      ends.map(([airport, flight]) => [['Airport', airport, '1'], ['Flight', flight, '0..*']]));
    const roles = (classId: string) => getInheritedEndsByClassId(classId).concat(getEndsByClassId(classId, false)).map(({ role }) => role);
    twice(['', ''], ['', '']);
    expect([roles('Airport'), roles('Flight'), roles('Hub')]).toEqual([['flight', 'flight_1'], ['airport', 'airport_1'], ['flight', 'flight_1']]);
    twice(['', 'arrivals'], ['origin', '']);
    expect([roles('Airport'), roles('Flight')]).toEqual([['arrivals', 'flight'], ['airport', 'origin']]);
    twice(['', '']);
    expect([roles('Airport'), roles('Flight')]).toEqual([['Flight'], ['Airport']]);
  });

  it('gives what an own or inherited attribute requires', () => {
    setSchoolProject();
    const facts = getClassMetadata('student')?.attributes.map(({ name, isId, isOptional, defaultValue }) => [name, isId, isOptional, defaultValue]);
    expect(facts).toEqual([['year', false, false, 0], ['number', true, false, undefined], ['nickname', false, true, undefined]]);
  });
});

// The library writes ClassType casing ('Abstract'); an exact lowercase compare
// dropped every editor-authored abstract class from the GUI binding pickers.
describe('getClassOptions', () => {
  beforeEach(() => {
    localStorage.clear();
    ProjectStorageRepository.revision = 0;
    (ProjectStorageRepository as any).changeListeners = [];
    (ProjectStorageRepository as any).suppressDepth = 0;
  });

  it('lists plain and abstract classes (any casing) but not interfaces or enumerations', () => {
    const project = createDefaultProject('Test', '', 'user');
    const node = (id: string, stereotype?: string) => ({
      id,
      type: 'class',
      position: { x: 0, y: 0 },
      data: { name: id, attributes: [], methods: [], ...(stereotype && { stereotype }) },
    });
    project.diagrams.ClassDiagram[0].model = {
      version: '4.0.0',
      id: 'cd',
      title: 'cd',
      type: 'ClassDiagram',
      nodes: [
        node('Plain'),
        node('Shape', 'Abstract'),
        node('Legacy', 'abstract'),
        node('Named', 'Interface'),
        node('Color', 'Enumeration'),
      ],
      edges: [],
    } as any;
    setCurrentProject(project);

    expect(getClassOptions().map((o) => o.label)).toEqual(['Plain', 'Shape', 'Legacy']);
  });
});

// Methods are now stored as a bare name plus structured `parameters[]`
// (imported v3 methods included); reading the name string alone gave the GUI
// editor no parameters and never flagged instance methods.
describe('getMethodsByClassId', () => {
  beforeEach(() => {
    localStorage.clear();
    ProjectStorageRepository.revision = 0;
    (ProjectStorageRepository as any).changeListeners = [];
    (ProjectStorageRepository as any).suppressDepth = 0;
  });

  const withMethods = (methods: any[]) => {
    const project = createDefaultProject('Test', '', 'user');
    project.diagrams.ClassDiagram[0].model = {
      version: '4.0.0',
      id: 'cd',
      title: 'cd',
      type: 'ClassDiagram',
      nodes: [{ id: 'Book', type: 'class', position: { x: 0, y: 0 }, data: { name: 'Book', attributes: [], methods } }],
      edges: [],
    } as any;
    setCurrentProject(project);
    return getMethodsByClassId('Book');
  };

  it('reads structured parameters and detects a structured self as an instance method', () => {
    const [method] = withMethods([
      {
        id: 'm1',
        name: 'borrow',
        returnType: 'bool',
        parameters: [
          { id: 'p0', name: 'self' },
          { id: 'p1', name: 'days', parameterType: 'int', defaultValue: 14 },
          { id: 'p2', name: 'member' },
        ],
      },
    ]);
    expect(method.name).toBe('borrow');
    expect(method.isInstanceMethod).toBe(true);
    expect(method.parameters).toEqual([
      { name: 'days', type: 'int', hasDefault: true, defaultValue: 14 },
      { name: 'member', type: 'str', hasDefault: false, defaultValue: undefined },
    ]);
  });

  it('treats a structured method without self as a class-level method', () => {
    const [method] = withMethods([{ id: 'm2', name: 'count', parameters: [{ id: 'p', name: 'x', parameterType: 'int' }] }]);
    expect(method.isInstanceMethod).toBe(false);
    expect(method.parameters.map((p) => p.name)).toEqual(['x']);
  });

  it('still parses older signature-in-name methods', () => {
    const [method] = withMethods([{ id: 'm3', name: 'renew(self, weeks: int = 2)' }]);
    expect(method.name).toBe('renew');
    expect(method.isInstanceMethod).toBe(true);
    expect(method.parameters).toEqual([{ name: 'weeks', type: 'int', hasDefault: true, defaultValue: '2' }]);
  });
});
