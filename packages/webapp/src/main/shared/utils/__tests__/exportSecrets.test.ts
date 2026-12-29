import * as jsyaml from 'js-yaml';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const info = vi.hoisted(() => vi.fn());
vi.mock('react-toastify', () => ({ toast: { info } }));

import { withoutSecrets } from '../exportSecrets';

const R = '[REDACTED]';
const yamlOf = (configYaml: string): string => withoutSecrets({ configYaml }, true).configYaml;

beforeEach(() => info.mockClear());

describe('withoutSecrets', () => {
  it("replaces an agent's keys, tokens and passwords and says so; the project itself is not changed", () => {
    const project = {
      diagrams: {
        AgentDiagram: [{
          agentConfigForm: {
            nlp: { openai_api_key: 'sk-1', mistral_api_key: 'YOUR-API-KEY', language: 'en' },
            platforms: { github: { personal_token: 'pt', webhook_token: 'YOUR-WEBHOOK-TOKEN' } },
            db: { sqlDatabases: [{ username: 'me', password: '12345' }] },
          },
          model: { components: { l: { parameters: { model: 'gpt-4o', apiKey: 'abc', max_tokens: 5, base: 'https://u:pw@host/v1' } } } },
        }],
      },
      agentConfigurations: [{ config: { llm: { api_key: 'k' } } }],
    };
    const before = structuredClone(project);
    const safe = withoutSecrets(project);

    const diagram = safe.diagrams.AgentDiagram[0];
    expect(diagram.agentConfigForm).toEqual({
      nlp: { openai_api_key: R, mistral_api_key: 'YOUR-API-KEY', language: 'en' },
      platforms: { github: { personal_token: R, webhook_token: 'YOUR-WEBHOOK-TOKEN' } },
      db: { sqlDatabases: [{ username: 'me', password: R }] },
    });
    expect(diagram.model.components.l.parameters).toEqual({ model: 'gpt-4o', apiKey: R, max_tokens: 5, base: `https://u:${R}@host/v1` });
    expect(safe.agentConfigurations[0].config.llm.api_key).toBe(R);
    expect(project).toEqual(before);
    expect(info).toHaveBeenCalledOnce();
    expect(info.mock.calls[0][0]).toContain(R);
  });

  it('leaves a project without secrets as it is, and says nothing', () => {
    const project = {
      diagrams: {
        // Outside an agent a name says nothing: this is what the user models.
        ClassDiagram: [{ model: { nodes: [{ data: { name: 'Account', password: 'text', token: 'a' } }] } }],
        GUINoCodeDiagram: [{ model: { styles: '.sk-folding-cube-container{} @import "https://x.test/css?family=Inter:wght@400"' } }],
        AgentDiagram: [{ configYaml: 'nlp:\n  openai:\n    api_key: YOUR-API-KEY', code: 'url = f"postgres://{user}:{pw}@db"' }],
      },
    };
    expect(withoutSecrets(project)).toEqual(project);
    expect(info).not.toHaveBeenCalled();
  });

  it('finds the key of a known service in code and in the chat', () => {
    const key = 'sk-proj-Abcdefgh12345678';
    const safe = withoutSecrets({ assistantConversation: [{ text: `use ${key}, please` }], diagrams: { ClassDiagram: [{ code: `k = "${key}"` }] } });
    expect(JSON.stringify(safe)).not.toContain(key);
    expect(safe.assistantConversation[0].text).toBe(`use ${R}, please`);
  });

  it.each([
    ['a plain line', 'db:\n  password: s3cret # mine\n  host: h', { db: { password: R, host: 'h' } }],
    ['a list item', 'sql:\n  - password: s3cret\n    host: h', { sql: [{ password: R, host: 'h' }] }],
    ['quotes', 'db:\n  "password": "s3cret # no"\n  host: h', { db: { password: R, host: 'h' } }],
    ['one line in braces', "db: {password: s3cret, host: h, api_key: 's3cret, 2'}", { db: { password: R, host: 'h', api_key: R } }],
    ['JSON', '{\n  "db": {\n    "password": "s3cret",\n    "host": "h"\n  }\n}', { db: { password: R, host: 'h' } }],
    ['a block', 'db:\n  api_key: |\n    s3cret\n\n    s3cret\n  host: h', { db: { api_key: R, host: 'h' } }],
    ['the next line', 'db:\n  token:\n    s3cret\n  host: h', { db: { token: R, host: 'h' } }],
    ['Windows line ends', 'db:\r\n  password: s3cret\r\n  host: h', { db: { password: R, host: 'h' } }],
    ['settings below the name', 'token:\n  password: s3cret\n  size: 3', { token: { password: R, size: 3 } }],
  ])('reads YAML: %s', (_name, text, expected) => {
    const safe = yamlOf(text);
    expect(safe).not.toContain('s3cret');
    expect(jsyaml.load(safe)).toEqual(expected);
  });

  it('reads YAML that is unfinished or commented out, and keeps the rest of the text', () => {
    expect(yamlOf('a: [1\n# password: s3cret\nb: {token: s3cret')).toBe(`a: [1\n# password: '${R}'\nb: {token: '${R}'`);
    expect(yamlOf('db: {password: s3,cret}x, host: h}')).toBe(`db: {password: '${R}', host: h}`);
    expect(yamlOf('db: {password: s3cret,host: h}')).toBe(`db: {password: '${R}',host: h}`);
  });
});
