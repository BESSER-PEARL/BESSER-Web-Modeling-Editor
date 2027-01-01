import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Every LLM-using part of a bundled agent must resolve to an LLM the model defines: a named
// reference must match an AgentLLM, an empty one falls back to the agent's default (first)
// LLM. Without one the generated agent has `default_llm = None` and fails at first use.
const templates = import.meta.glob('../pattern/**/*.json', { eager: true, import: 'default' }) as Record<
  string,
  unknown
>;

const LLM_ACTION_TYPES = new Set(['LLMReplyAction', 'LLMChatAction', 'WebCrawlLLMAction']);
const LLM_REPLY_TYPES = new Set(['llm', 'llm_chat', 'web_crawl_llm', 'db_reply']);

interface AgentModelEntry {
  where: string;
  model: any;
  config: any;
}

function collectAgentModels(node: unknown, where: string, config: any, out: AgentModelEntry[]): AgentModelEntry[] {
  if (Array.isArray(node)) {
    node.forEach((child, i) => collectAgentModels(child, `${where}[${i}]`, config, out));
  } else if (node && typeof node === 'object') {
    const obj = node as any;
    const scopeConfig = obj.config && typeof obj.config === 'object' ? obj.config : config;
    if (obj.type === 'AgentDiagram' && Array.isArray(obj.nodes)) {
      out.push({ where, model: obj, config: scopeConfig });
    }
    for (const [key, child] of Object.entries(obj)) collectAgentModels(child, `${where}/${key}`, scopeConfig, out);
  }
  return out;
}

// v4 shape: LLM and RAG definitions live in the off-canvas `model.components` map; states are
// canvas nodes whose action rows sit inline in `data.bodies` / `data.fallbackBodies`.
function agentEntries(model: any): any[] {
  const entries: any[] = Object.values(model.components ?? {});
  for (const node of model.nodes) {
    const data = node.data ?? {};
    entries.push({ ...data, type: node.type });
    for (const body of data.bodies ?? []) entries.push({ ...body, type: 'AgentStateBody' });
    for (const body of data.fallbackBodies ?? []) entries.push({ ...body, type: 'AgentStateFallbackBody' });
  }
  return entries;
}

function llmUsers(model: any): { label: string; llmName: string }[] {
  return agentEntries(model)
    .filter(
      (e) =>
        LLM_ACTION_TYPES.has(e.actionType) ||
        LLM_REPLY_TYPES.has(e.replyType) ||
        e.type === 'AgentRagElement' ||
        (e.type === 'AgentState' && e.stateType === 'reasoning'),
    )
    .map((e) => ({ label: `${e.type} "${e.name}"`, llmName: String(e.llm_name ?? e.llmName ?? e.llm ?? '').trim() }));
}

function definedLlms(model: any): string[] {
  return agentEntries(model)
    .filter((e) => e.type === 'AgentLLM' && e.name)
    .map((e) => e.name);
}

describe('agent template LLMs', () => {
  const models = Object.entries(templates).flatMap(([path, json]) => collectAgentModels(json, path, undefined, []));

  it('finds agent templates', () => {
    expect(models.length).toBeGreaterThan(0);
  });

  it.each(models.map((m) => [m.where, m] as const))('%s references only defined LLMs', (_where, { model, config }) => {
    const llms = definedLlms(model);
    const unresolved = llmUsers(model)
      .filter(({ llmName }) => (llmName ? !llms.includes(llmName) : llms.length === 0))
      .map(({ label, llmName }) => `${label} -> ${llmName || '<default>'}`);
    if (config?.intentRecognitionTechnology === 'llm-based' && llms.length === 0) {
      unresolved.push('LLM intent classifier -> <default>');
    }
    expect(unresolved).toEqual([]);
  });
});

describe('agent template intents', () => {
  const models = Object.entries(templates).flatMap(([path, json]) => collectAgentModels(json, path, undefined, []));

  // The default classifier learns an intent from its training phrases; an LLM can do with its description.
  // `Other` stands for whatever matches no other intent, so it has none.
  it.each(models.filter(({ config }) => config?.intentRecognitionTechnology !== 'llm-based').map((m) => [m.where, m] as const))(
    '%s has training phrases for every intent it waits for',
    (_where, { model }) => {
      const phrases = (name: string): string[] => {
        const intent = agentEntries(model).find((e) => e.type === 'AgentIntent' && e.name === name);
        return (intent?.bodies ?? []).map((id: string) => model.components[id]?.name).filter(Boolean);
      };
      const awaited = model.edges.map((e: any) => e.data?.predefined).filter((p: any) => p?.predefinedType === 'when_intent_matched');
      expect(awaited.map((p: any) => p.intentName).filter((name: string) => name !== 'Other' && phrases(name).length === 0)).toEqual([]);
    },
  );
});

describe('Database Agent', () => {
  it('says in the chat, before every question, where its key and its database go', () => {
    const model: any = templates['../pattern/agent/dbagent.json'];
    const stateAfter = (id: string) => model.nodes.find((n: any) => n.id === model.edges.find((e: any) => e.source === id).target);
    const first = stateAfter(model.nodes.find((n: any) => n.type === 'StateInitialNode').id);
    expect(first.data.bodies.map((b: any) => b.name).join()).toMatch(/OpenAI key.*database.*config\.yaml/);
    expect(stateAfter(stateAfter(first.id).id)).toBe(first);
  });
});

describe('Museum guide', () => {
  const { AgentDiagram, GUINoCodeDiagram } = (templates['../pattern/project/museum_agent_gui.json'] as any).project.diagrams;

  it('has a chat with its agent on its page', () => {
    const inPage = (component: any): any[] => [component, ...(component.components ?? []).flatMap(inPage)];
    const chats = inPage(GUINoCodeDiagram[0].model.pages[0].frames[0].component).filter((c) => c.type === 'agent-component');
    expect(chats.map((c) => c.attributes['agent-name'])).toEqual([AgentDiagram[0].title]);
  });

  it('starts with a defined LLM and the default settings: no database, and the chat on this computer', () => {
    expect(definedLlms(AgentDiagram[0].model)).toContain(AgentDiagram[0].config.agentLlmName);
    expect(AgentDiagram[0]).not.toHaveProperty('configYaml');
    expect(AgentDiagram[0]).not.toHaveProperty('agentConfigForm');
  });

  it('trains no two intents with the same phrase', () => {
    const phrases = agentEntries(AgentDiagram[0].model).filter((e) => e.type === 'AgentIntentBody').map((e) => e.name);
    expect(phrases.filter((phrase, i) => phrases.indexOf(phrase) !== i)).toEqual([]);
  });
});

describe('agent template replies', () => {
  const models = Object.entries(templates).flatMap(([path, json]) => collectAgentModels(json, path, undefined, []));

  const sends = (body: any): boolean =>
    body.actionType === 'CustomCodeAction' || body.replyType === 'code'
      ? /session\.reply\(/.test(body.name)
      : body.sendReply !== false;
  const isAutomatic = (edge: any): boolean => edge.data?.predefined?.predefinedType === 'auto';
  /** Waits for the user to write something, and not for another agent (`a2a:in`). */
  const isUserMessage = ({ data }: any): boolean =>
    !String(data?.label ?? '').startsWith('a2a:in') &&
    (data?.custom?.event === 'ReceiveTextEvent' ||
      ['when_intent_matched', 'when_no_intent_matched'].includes(data?.predefined?.predefinedType));

  it.each(models.map((m) => [m.where, m] as const))('%s replies wherever it waits for the user', (_where, { model }) => {
    const silent = model.edges.filter(isUserMessage).map((edge: any) => {
      const passed: any[] = [];
      for (let next = edge; next && !passed.some((n) => n.id === next.target); ) {
        const state = model.nodes.find((n: any) => n.id === next.target);
        passed.push(state);
        next = model.edges.find((e: any) => e.source === state.id && isAutomatic(e));
      }
      return passed.some((state) => (state.data.bodies ?? []).some(sends))
        ? null
        : passed.map((s) => s.data.name).join(' > ');
    });
    expect(silent.filter(Boolean)).toEqual([]);
  });
});

describe('AgentReviewer', () => {
  const { AgentDiagram } = (templates['../pattern/multi-agent/bug_fixing.json'] as any).project.diagrams;
  const reviewer = AgentDiagram.find((d: any) => d.title === 'AgentReviewer').model;
  const sendsReply = (state: string): boolean =>
    reviewer.nodes.find((n: any) => n.data.name === state).data.bodies[0].sendReply;

  it('shows the user the checked answer, and not the steps before it', () => {
    expect(['Label_report', 'Check_bug_validity', 'Check_bug_validity_reflect'].map(sendsReply)).toEqual([
      false,
      false,
      true,
    ]);
  });

  it('answers every bug description the user sends, not only the first', () => {
    const nameOf = (id: string): string => reviewer.nodes.find((n: any) => n.id === id).data.name;
    const next = (state: string, triggers: (data: any) => boolean): string | undefined => {
      const edge = reviewer.edges.find((e: any) => nameOf(e.source) === state && triggers(e.data));
      return edge && nameOf(edge.target);
    };
    /** The states one message takes the agent through, up to the one where it waits again. */
    const answerFrom = (waiting: string): string[] => {
      const passed: string[] = [];
      let state = next(waiting, (d) => d.custom?.event === 'ReceiveTextEvent' && d.custom.condition.length === 0);
      for (; state && !passed.includes(state); state = next(state, (d) => d.predefined?.predefinedType === 'auto')) {
        passed.push(state);
      }
      return passed;
    };

    const steps = ['Label_report', 'Check_bug_validity', 'Check_bug_validity_reflect'];
    expect(answerFrom('AgentReviewer_greet')).toEqual(steps);
    // It waits in the last step then: the next message gets the same answer, without another greeting.
    expect(answerFrom('Check_bug_validity_reflect')).toEqual(steps);
  });

  // AgentCoder asks for this decision: what the state replies would be added to the result of the vote it gets back.
  it('keeps its own remark out of the merge decision it returns to AgentCoder', () => {
    expect(sendsReply('Address_merge_decision')).toBe(false);
  });
});

describe('Simulate Agent', () => {
  const models = Object.entries(templates).flatMap(([path, json]) => collectAgentModels(json, path, undefined, []));

  /** Examples that cannot be simulated, because a state of theirs does what no other action can. */
  const CUSTOM_CODE_ON_PURPOSE = [
    {
      example: '../pattern/multi-agent/security_library_migration.json',
      state: 'Prepare_proposal_assignments',
      reason: 'reads the JSON of the reviewed assessment and makes the assignments for the two Coder agents from it',
    },
  ];

  // What the backend refuses with its default settings (`agent_simulator_router.py` and
  // `python_code_validator.py` in BESSER): custom Python code in a state, tools with a syntax error, and tools that
  // use one of these.
  const ACTION_ROWS = ['actions', 'bodies', 'fallbackActions', 'fallbackBodies'];
  const BLOCKED_IMPORT =
    /^\s*(?:import|from)\b.*\b(?:os|subprocess|socket|sys|ctypes|importlib|shutil|urllib|http|ftplib|smtplib|pickle|marshal|builtins|pty|signal)\b/m;
  const BLOCKED_CALL = /(?<![\w.])(?:exec|eval|__import__|compile|open|breakpoint)\s*\(/;

  // Asks Python itself, as the backend does: the editor's own Python parser lets an unclosed string pass.
  const RUN_PYTHON = path.resolve(__dirname, '../../../../../../scripts/run-python.mjs');
  const PARSE = `import ast, sys
try:
    ast.parse(sys.stdin.buffer.read().decode())
    print("valid")
except SyntaxError as error:
    print(error)`;
  const hasSyntaxError = (code: string): boolean =>
    execFileSync(process.execPath, [RUN_PYTHON, '-c', PARSE], { input: code, encoding: 'utf8' }).trim() !== 'valid';

  const statesWithCustomCode = (model: any): string[] =>
    model.nodes
      .filter(
        ({ type, data }: any) =>
          type === 'AgentState' &&
          ACTION_ROWS.flatMap((key) => (Array.isArray(data[key]) ? data[key] : [])).some(
            (row: any) => row.actionType === 'CustomCodeAction' || row.replyType === 'code',
          ),
      )
      .map((n: any) => n.data.name);
  const refusedTools = (model: any): string[] =>
    agentEntries(model)
      .filter((e) => e.type === 'AgentTool' && e.code)
      .filter(({ code }) => BLOCKED_IMPORT.test(code) || BLOCKED_CALL.test(code) || hasSyntaxError(code))
      .map((e) => e.name);

  it.each(models.map((m) => [m.where, m] as const))('%s has nothing the simulator refuses, unless it is named above', (where, { model }) => {
    const onPurpose = CUSTOM_CODE_ON_PURPOSE.filter((c) => where.startsWith(c.example)).map((c) => c.state);
    expect(statesWithCustomCode(model).filter((state) => !onPurpose.includes(state))).toEqual([]);
    expect(refusedTools(model)).toEqual([]);
  });

  it('refuses a tool with a syntax error, and no other', () => {
    const tool = (name: string, code: string) => ({ type: 'AgentTool', name, code });
    const components = [
      tool('valid', 'def add(a: int, b: int) -> int:\n    return a + b\n'),
      tool('no colon', 'def add(a, b)\n    return a + b\n'),
      tool('unclosed string', 'def greet():\n    return "Hi\n'),
    ];
    expect(refusedTools({ nodes: [], components })).toEqual(['no colon', 'unclosed string']);
  });

  it.each(CUSTOM_CODE_ON_PURPOSE)('$state still has custom code: it $reason', ({ example, state }) => {
    const states = models.filter((m) => m.where.startsWith(example)).flatMap((m) => statesWithCustomCode(m.model));
    expect(states).toContain(state);
  });
});

describe('Chatbot Agent', () => {
  const model: any = templates['../pattern/agent/chatbotagent.json'];
  const states: any[] = model.nodes.filter((n: any) => n.type === 'AgentState');
  const from = (id: string, trigger: string): any[] =>
    model.edges.filter((e: any) => e.source === id && e.data.predefined?.predefinedType === trigger);
  const target = (edge: any) => states.find((n: any) => n.id === edge.target);
  const rows = (state: any): any[] => [...(state.data.bodies ?? []), ...(state.data.fallbackBodies ?? [])];

  // The agent model has no action that reads an uploaded file for one chat only. The reply is read in the simulator
  // too, which has no folder for documents: that is why it names the generated agent.
  const folder = Object.values<any>(model.components).find((c) => c.type === 'AgentRagElement').name.toLowerCase();
  const CANNOT_READ =
    "I can't read files in this chat. If you want the agent to know a document, " +
    `put it as a PDF in the ${folder} folder of the generated agent. It reads this folder each time it starts.`;

  it.each(states.map((s) => [s.data.name, s] as const))(
    'answers any file sent in %s, and the chat goes on',
    (_name, state) => {
      const [onFile, ...more] = from(state.id, 'when_file_received');
      expect(more).toEqual([]);
      expect(onFile.data.predefined.fileType).toBe('');
      expect(rows(target(onFile)).map((b) => [b.replyType, b.name])).toEqual([['text', CANNOT_READ]]);

      const [onText] = from(state.id, 'when_no_intent_matched');
      expect(target(onText).data.name).toBe('chat_state');
      // The agent tries its transitions in this order, so it answers a file and the question sent with it in turn.
      expect(model.edges.indexOf(onFile)).toBeLessThan(model.edges.indexOf(onText));
    },
  );

  it('says nothing else about files, so it never claims to have read one', () => {
    const says = states.flatMap(rows).flatMap((b: any) => [b.name, b.prompt ?? '']);
    expect(says.filter((text: string) => /upload|file|document|attach/i.test(text))).toEqual([CANNOT_READ]);
  });
});
