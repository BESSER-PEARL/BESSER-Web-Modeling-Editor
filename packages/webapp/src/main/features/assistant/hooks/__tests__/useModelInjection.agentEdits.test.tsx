/**
 * "Make welcome say 'Good morning'" answered "Updated **welcome**." while the state still said "Hi":
 * a reply or a training phrase could not be changed, and an edit that changed nothing was called done.
 */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useModelInjection } from '../useModelInjection';

vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }));

vi.mock('../../../../app/store/workspaceSlice', () => ({
  updateDiagramModelThunk: Object.assign((payload: unknown) => ({ type: 'updateDiagramModel', payload }), {
    rejected: { match: () => false },
  }),
  bumpEditorRevision: () => ({ type: 'bumpEditorRevision' }),
}));

/** Sends the changes as the assistant does; `model` is undefined when nothing was written. */
const send = async (model: any, modifications: unknown[], message = 'Updated **welcome**.') => {
  const dispatched: any[] = [];
  const setMessages = vi.fn();
  const { result } = renderHook(() =>
    useModelInjection({
      dispatch: vi.fn((action: unknown) => {
        dispatched.push(action);
        return { unwrap: () => Promise.resolve(action) };
      }) as any,
      editor: null,
      modelingServiceRef: { current: null },
      currentModelRef: { current: model },
      currentProjectRef: { current: null },
      currentDiagramTypeRef: { current: model.type },
      switchDiagramRef: { current: () => Promise.resolve(true) },
      setMessages,
      setMessageMeta: vi.fn(),
      setProgressMessage: vi.fn(),
    }),
  );
  await act(async () => {
    await result.current.handleInjection({ action: 'modify_model', diagramType: model.type, message, modifications } as any);
  });
  return {
    model: dispatched.find((a) => a.type === 'updateDiagramModel')?.payload.model,
    message: setMessages.mock.calls.flatMap(([update]) => (typeof update === 'function' ? update([]) : update))[0].content as string,
  };
};

const text = (id: string, name: string, more = {}) => ({ id, name, replyType: 'text', actionType: 'TextReplyAction', useSessionVars: false, ...more });
const llm = (id: string, more = {}) => ({
  id, name: '', replyType: 'llm', actionType: 'LLMReplyAction', system_message: 'Be brief', llm_name: 'gpt', storeInSession: 'answer', sendReply: false, ...more,
});
const phrase = (id: string, name: string) => ({ id, name, type: 'AgentIntentBody', owner: 'greeting' });
const agent = (bodies: unknown[], phrases: string[] = []) => ({
  version: '4.0.0', id: 'm', title: '', type: 'AgentDiagram', edges: [], assessments: {},
  nodes: [{ id: 's', type: 'AgentState', position: { x: 0, y: 0 }, width: 210, height: 100, data: { name: 'welcome', bodies, fallbackBodies: [] } }],
  components: {
    greeting: { id: 'greeting', name: 'Greeting', type: 'AgentIntent', owner: null, intent_description: '', bodies: phrases.map((_, i) => `p${i}`) },
    ...Object.fromEntries(phrases.map((name, i) => [`p${i}`, phrase(`p${i}`, name)])),
  },
});
const modifyState = (changes: object) => ({ action: 'modify_state', target: { stateName: 'welcome', intentName: null }, changes: { name: null, ...changes } });
const modifyIntent = (changes: object) => ({ action: 'modify_intent', target: { intentName: 'Greeting' }, changes: { name: null, ...changes } });
const reply = (words: string, replyType = 'text', more = {}) => ({ text: words, replyType, system_message: null, llm_name: null, ...more });
const rowsOf = (model: any) => model.nodes[0].data.bodies;
const phrasesOf = (model: any) => model.components.greeting.bodies.map((id: string) => model.components[id].name);

beforeEach(() => vi.clearAllMocks());

describe('changing the reply of an agent state', () => {
  it.each([
    ['as a list', { replies: [reply('Good morning')] }],
    ['as a text', { text: 'Good morning' }],
    ['as a text with its type', { text: 'Good morning', replyType: 'text' }],
  ])('changes it when the assistant sends it %s', async (_label, changes) => {
    const result = await send(agent([text('r1', 'Hi')]), [modifyState(changes)]);
    expect(rowsOf(result.model)).toEqual([text('r1', 'Good morning')]);
    expect(result.message).toBe('Updated **welcome**.');
  });

  it('changes the one that differs, and keeps the others and their settings', async () => {
    const before = agent([text('r1', 'Hi', { useSessionVars: true }), text('r2', 'Bye'), llm('r3', { name: 'Ask' })]);
    const { model } = await send(before, [modifyState({ replies: [reply('Hi'), reply('See you'), reply('Ask', 'llm')] })]);
    expect(rowsOf(model)).toEqual([text('r1', 'Hi', { useSessionVars: true }), text('r2', 'See you'), llm('r3', { name: 'Ask' })]);
  });

  it('changes the only scripted reply and leaves an LLM reply, which the assistant does not see, alone', async () => {
    const { model } = await send(agent([text('r1', 'Hi'), llm('r2')]), [modifyState({ replies: [reply('Good morning')] })]);
    expect(rowsOf(model)).toEqual([text('r1', 'Good morning'), llm('r2')]);
  });

  it('changes a setting of an LLM reply and keeps the rest of it', async () => {
    const { model } = await send(agent([text('r1', 'Hi'), llm('r2')]), [modifyState({ system_message: 'Be kind' })]);
    expect(rowsOf(model)).toEqual([text('r1', 'Hi'), llm('r2', { system_message: 'Be kind' })]);
  });

  it('keeps a formatted reply formatted, and changes the kind when asked', async () => {
    const markdown = { id: 'r1', name: '**Hi**', ws_message: '**Hi**', replyType: 'ws_markdown', actionType: 'WebSocketReplyMarkdownAction', useSessionVars: false };
    const { model } = await send(agent([markdown]), [modifyState({ replies: [reply('**Hello**')] })]);
    expect(rowsOf(model)).toEqual([{ ...markdown, name: '**Hello**', ws_message: '**Hello**' }]);
    const asLlm = await send(agent([text('r1', 'Hi')]), [modifyState({ replies: [reply('Greet', 'llm', { system_message: 'Be kind' })] })]);
    expect(rowsOf(asLlm.model)).toEqual([expect.objectContaining({ id: 'r1', replyType: 'llm', actionType: 'LLMReplyAction', name: 'Greet', system_message: 'Be kind' })]);
  });

  it('adds what is new, and grows the box for it', async () => {
    const { model } = await send(agent([text('r1', 'Hi')]), [modifyState({ replies: [reply('Hi'), reply('How are you?')] })]);
    expect(rowsOf(model).map((row: any) => row.name)).toEqual(['Hi', 'How are you?']);
    expect(model.nodes[0].height).toBe(101);
    expect((await send(agent([]), [modifyState({ text: 'Hi' })])).model.nodes[0].data.bodies).toHaveLength(1);
  });

  it('asks which one when several fit, and changes nothing', async () => {
    const result = await send(agent([text('r1', 'Hi'), text('r2', 'Bye')]), [modifyState({ replies: [reply('Good morning')] })]);
    expect(result.model).toBeUndefined();
    expect(result.message).toContain("It is not clear which of these to change in 'welcome': Hi; Bye.");
  });

  it('still renames the state, with the replies repeated or not', async () => {
    const { model } = await send(agent([text('r1', 'Hi'), llm('r2')]), [modifyState({ name: 'hello', replies: [reply('Hi')] })]);
    expect(model.nodes[0].data.name).toBe('hello');
    expect(rowsOf(model)).toEqual([text('r1', 'Hi'), llm('r2')]);
  });
});

describe('changing the training phrases of an intent', () => {
  it('replaces the one that differs, in its place', async () => {
    const { model, message } = await send(agent([], ['hi', 'hey', 'yo']), [modifyIntent({ trainingPhrases: ['hi', 'hello', 'yo'] })]);
    expect(phrasesOf(model)).toEqual(['hi', 'hello', 'yo']);
    expect(message).toBe('Updated **welcome**.');
  });

  it('takes a new list as a whole, shorter or longer', async () => {
    const shorter = (await send(agent([], ['hi', 'hey', 'yo']), [modifyIntent({ trainingPhrases: ['good morning', 'good evening'] })])).model;
    expect(phrasesOf(shorter)).toEqual(['good morning', 'good evening']);
    expect(Object.keys(shorter.components)).toEqual(['greeting', 'p0', 'p1']);
    expect(phrasesOf((await send(agent([], ['hi']), [modifyIntent({ trainingPhrases: ['hi', 'hey'] })])).model)).toEqual(['hi', 'hey']);
  });

  it('asks which one a single new phrase replaces when there are several', async () => {
    const result = await send(agent([], ['hi', 'hey']), [modifyIntent({ trainingPhrases: ['hello'] })]);
    expect(result.model).toBeUndefined();
    expect(result.message).toContain("in 'Greeting': hi; hey.");
  });

  it('changes the description', async () => {
    const { model } = await send(agent([], ['hi']), [modifyIntent({ intentDescription: 'The user says hello' })]);
    expect(model.components.greeting.intent_description).toBe('The user says hello');
  });

  it('works on an older diagram that keeps its intents on the canvas', async () => {
    const old = {
      ...agent([text('r1', 'Hi')]), components: undefined,
      nodes: [
        ...agent([text('r1', 'Hi')]).nodes,
        { id: 'greeting', type: 'AgentIntent', position: { x: 0, y: 0 }, width: 100, height: 60, data: { name: 'Greeting', training_phrases: [{ id: 'p0', name: 'hi' }] } },
      ],
    };
    expect(phrasesOf((await send(old, [modifyIntent({ trainingPhrases: ['hello'] })])).model)).toEqual(['hello']);
    expect((await send(old, [modifyIntent({ trainingPhrases: ['hi'] })])).model).toBeUndefined();
  });
});

describe('the intent of a new transition', () => {
  const two = () => {
    const model = agent([]);
    return { ...model, nodes: [...model.nodes, { ...model.nodes[0], id: 's2', data: { name: 'help', bodies: [], fallbackBodies: [] } }] };
  };
  const connect = (target: object, changes: object) => ({
    action: 'add_transition', target: { sourceStateName: 'welcome', targetStateName: 'help', ...target }, changes: { condition: 'when_intent_matched', ...changes },
  });

  it.each([
    ['on the target', connect({ intentName: 'Greeting' }, { intentName: null })],
    ['in the changes', connect({ intentName: 'Other' }, { intentName: 'Greeting' })],
  ])('is drawn when it is named %s', async (_label, change) => {
    const { model } = await send(two(), [change]);
    expect(model.edges[0].data.predefined).toEqual({ predefinedType: 'when_intent_matched', intentName: 'Greeting' });
  });
});

describe('an edit that changes nothing', () => {
  const box = (type: string, nodeType: string, data: object) => ({
    version: '4.0.0', id: 'm', title: '', type, edges: [], assessments: {},
    nodes: [{ id: 'n', type: nodeType, position: { x: 0, y: 0 }, width: 200, height: 100, data }],
  });

  it.each([
    ['an agent state', agent([text('r1', 'Hi')]), modifyState({ replies: [reply('Hi')] })],
    ['an agent state with a field no state has', agent([text('r1', 'Hi')]), modifyState({ trainingPhrases: ['hello'] })],
    ['an intent', agent([], ['hi']), modifyIntent({ trainingPhrases: ['hi'] })],
    ['a class', box('ClassDiagram', 'class', { name: 'Book', attributes: [], methods: [] }), { action: 'modify_class', target: { className: 'Book' }, changes: { name: 'Book' } }],
    ['a state', box('StateMachineDiagram', 'State', { name: 'Red' }), { action: 'modify_state', target: { stateName: 'Red' }, changes: {} }],
    ['a BPMN task', box('BPMN', 'bpmnTask', { name: 'Check' }), { action: 'modify_node', target: { nodeName: 'Check' }, changes: { name: 'Check' } }],
  ])('is not called done for %s', async (_label, model, change) => {
    const result = await send(model, [change]);
    expect(result.model).toBeUndefined();
    expect(result.message).toContain('nothing changed');
    expect(result.message).not.toContain('Updated');
  });

  it('is named next to the change that was made', async () => {
    const result = await send(
      agent([text('r1', 'Hi')], ['hi']),
      [modifyState({ text: 'Good morning' }), modifyIntent({ trainingPhrases: ['hi'] })],
      'Applied 2 changes:\n- Updated **welcome**.\n- Updated **Greeting**.',
    );
    expect(rowsOf(result.model)[0].name).toBe('Good morning');
    expect(result.message).toContain('Done:\n- Updated **welcome**.');
    expect(result.message).toMatch(/Not done:\n- Updated \*\*Greeting\*\*: nothing changed/);
  });

  it('is done when an earlier change of the same request already did it', async () => {
    const book = { id: 'b', type: 'class', position: { x: 0, y: 0 }, width: 200, height: 100, data: { name: 'Book', attributes: [], methods: [] } };
    const shop = { ...book, id: 's', data: { name: 'Shop', attributes: [{ id: 'a', name: 'item', attributeType: 'Book', visibility: 'public' }], methods: [] } };
    const model = { ...box('ClassDiagram', 'class', {}), nodes: [book, shop] };
    const result = await send(model, [
      { action: 'modify_class', target: { className: 'Book' }, changes: { name: 'Novel' } },
      { action: 'modify_attribute', target: { className: 'Shop', attributeName: 'item' }, changes: { type: 'Novel' } },
    ], 'Done.');
    expect(result.model.nodes[1].data.attributes[0].attributeType).toBe('Novel');
    expect(result.message).toBe('Done.');
  });
});
