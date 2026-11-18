// Settings window. Talks to the main process only through window.besserSettings (pagesPreload).
// The API key goes one way: from the password field to the main process. The page never
// receives it back (only whether one is set, for which provider, and how it is stored).
(function () {
  const api = window.besserSettings;
  if (!api) return;
  const form = document.getElementById('form');
  const keyForm = document.getElementById('key-form');
  const $ = (id) => document.getElementById(id);

  const PROVIDERS = { openai: 'OpenAI', anthropic: 'Anthropic', mistral: 'Mistral', nebius: 'Nebius' };

  const STATE_TEXT = {
    idle: 'Not started',
    discovering: 'Looking for Python with BESSER…',
    starting: 'Starting the local backend…',
    restarting: 'Restarting the local backend…',
    ready: 'Local backend running',
    stopped: 'Local backend stopped',
    failed: 'Local backend failed',
    hosted: 'Using a remote backend',
  };
  const AGENT_TEXT = {
    idle: 'Local assistant not started',
    starting: 'Starting the local assistant…',
    restarting: 'Restarting the local assistant…',
    ready: 'Local assistant running',
    stopped: 'Local assistant stopped',
    failed: 'Local assistant failed',
  };

  const dotClass = (state) =>
    'dot ' + (state === 'ready' ? 'ready' : state === 'failed' ? 'failed' : state === 'hosted' ? 'hosted' : '');

  function renderStatus(status) {
    $('status-dot').className = dotClass(status.state);
    let text = STATE_TEXT[status.state] || status.state;
    if (status.state === 'ready' && status.runtime) text += status.runtime === 'bundled' ? ' (bundled runtime)' : ' (your Python)';
    $('status-text').textContent = text;
    const details = [];
    if (status.backendUrl) details.push(status.backendUrl);
    if (status.besserVersion) details.push(status.runtime === 'bundled' ? status.besserVersion : 'BESSER ' + status.besserVersion);
    if (status.pythonPath && status.runtime !== 'bundled') details.push('Python: ' + status.pythonPath);
    if (status.pid) details.push('pid ' + status.pid);
    if (status.restarts) details.push(status.restarts + ' restart(s)');
    $('status-detail').textContent = details.join(' · ');
    const fallback = status.fallbackReason;
    $('fallback').hidden = !fallback;
    $('fallback-reason').textContent = fallback || '';

    const agent = status.agent;
    if (agent) {
      if (agent.activeAgent === 'local') {
        const sidecar = agent.sidecar || { state: 'idle' };
        $('agent-dot').className = dotClass(sidecar.state);
        $('agent-text').textContent = AGENT_TEXT[sidecar.state] || sidecar.state;
        const d = [agent.wsUrl];
        if (sidecar.pid) d.push('pid ' + sidecar.pid);
        if (agent.engine === 'claude-code') d.push('engine: Claude Code (your installed CLI)');
        else if (agent.engine === 'codex') d.push('engine: Codex (your installed CLI)');
        else d.push(agent.keyConfigured ? 'key: ' + (PROVIDERS[agent.keyProvider] || agent.keyProvider) : 'no API key');
        $('agent-detail').textContent = d.join(' · ');
      } else {
        $('agent-dot').className = 'dot hosted';
        $('agent-text').textContent = agent.activeAgent === 'custom' ? 'Assistant at a custom URL' : 'Hosted assistant';
        $('agent-detail').textContent = agent.wsUrl;
      }
      $('agent-notice').hidden = !agent.notice;
      $('agent-notice-text').textContent = agent.notice || '';
    }
  }

  function renderKey(info) {
    $('key-dot').className = 'dot ' + (info.configured ? 'ready' : '');
    $('key-state-text').textContent = info.configured
      ? (PROVIDERS[info.provider] || info.provider) +
        ' key set' +
        (info.storage === 'encrypted' ? ', stored encrypted' : ', kept for this session only')
      : 'No key set';
    $('key-warning').hidden = !info.storageWarning;
    $('key-warning').textContent = info.storageWarning || '';
    $('clear-key').disabled = !info.configured;
    if (info.provider) $('llmProvider').value = info.provider;
  }

  function fill(settings) {
    for (const input of form.querySelectorAll('input[name=backendMode]')) input.checked = input.value === settings.backendMode;
    for (const input of form.querySelectorAll('input[name=assistantMode]')) input.checked = input.value === settings.assistantMode;
    $('pythonPath').value = settings.pythonPath;
    $('besserCheckoutPath').value = settings.besserCheckoutPath;
    $('agentWsUrl').value = settings.agentWsUrl;
    $('checkForUpdatesOnStart').checked = settings.checkForUpdatesOnStart;
    $('llmProvider').value = settings.llmProvider;
  }

  // --- Assistant engine -------------------------------------------------------------------
  const ENGINE_MODEL_FIELD = { 'claude-code': 'claudeCodeModel', codex: 'codexModel' };
  const ENGINE_DOT = { ready: 'ready', unknown: 'warn', 'needs-sign-in': 'warn', 'not-installed': 'failed' };
  let currentSettings = null;

  // Text with `command` spans rendered as <code>, built with text nodes only (no HTML parsing).
  function richText(parent, text) {
    String(text)
      .split(/(`[^`]+`)/)
      .forEach((part) => {
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
          const code = document.createElement('code');
          code.textContent = part.slice(1, -1);
          parent.appendChild(code);
        } else if (part) {
          parent.appendChild(document.createTextNode(part));
        }
      });
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (k === 'text') node.textContent = v;
      else if (k === 'className') node.className = v;
      else node.setAttribute(k, v);
    });
    (children || []).forEach((child) => node.appendChild(child));
    return node;
  }

  function renderEngines(engines, settings) {
    const card = $('engine-card');
    const offered = engines.filter((e) => e.state !== 'disabled');
    card.hidden = offered.length === 0;
    const box = $('engine-options');
    box.textContent = '';
    for (const engine of offered) {
      const input = el('input', { type: 'radio', name: 'assistantEngine', value: engine.engine });
      const label = el('label', { className: 'radio' }, [input, el('span', {}, [el('strong', { text: engine.label })])]);
      const message = el('div');
      richText(message, engine.message);
      if (engine.path) message.appendChild(el('div', { className: 'mono muted', text: engine.path }));
      const state = el('div', { className: 'state', 'data-state': engine.state }, [
        el('span', { className: 'dot ' + (ENGINE_DOT[engine.state] || '') }),
        message,
      ]);
      const field = ENGINE_MODEL_FIELD[engine.engine];
      const model = el('input', { id: field, type: 'text', placeholder: 'The CLI\'s default', spellcheck: 'false' });
      model.value = (settings && settings[field]) || '';
      const extra = el('div', { className: 'extra' }, [
        el('label', { for: field, text: 'Model (optional)' }),
        model,
        el('div', { className: 'hint', text: 'Passed to the tool as --model; usage counts against the plan or key you signed in with.' }),
      ]);
      box.appendChild(el('div', { className: 'engine', 'data-engine': engine.engine }, [label, state, extra]));
    }
    const chosen = (settings && settings.assistantEngine) || 'api-key';
    const radios = document.querySelectorAll('input[name=assistantEngine]');
    let any = false;
    for (const radio of radios) {
      radio.checked = radio.value === chosen;
      any = any || radio.checked;
    }
    if (!any && radios[0]) radios[0].checked = true;
  }

  $('engine-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const picked = document.querySelector('input[name=assistantEngine]:checked');
    const patch = { assistantEngine: picked ? picked.value : 'api-key' };
    for (const field of Object.values(ENGINE_MODEL_FIELD)) {
      const input = $(field);
      if (input) patch[field] = input.value;
    }
    currentSettings = await api.save(patch);
    flash('engine-saved', 'Saved; restarting the assistant');
  });

  const check = $('check-engines');
  check.addEventListener('click', async () => {
    check.disabled = true;
    try {
      renderEngines(await api.checkEngines(), currentSettings);
      flash('engine-saved', 'Checked');
    } finally {
      check.disabled = false;
    }
  });

  function renderBundled(bundled) {
    $('bundled-info').textContent = bundled.available
      ? '(Python ' + bundled.pythonVersion + (bundled.hasAgent ? ', with the assistant' : '') + ')'
      : '(not included in this build)';
  }

  function refresh() {
    return api.get().then(({ settings, status, llmKey, bundled, engines }) => {
      currentSettings = settings;
      fill(settings);
      renderEngines(engines || [], settings);
      renderStatus(status);
      renderKey(llmKey);
      renderBundled(bundled);
    });
  }
  refresh();
  api.onBackendStatus(renderStatus);

  const flash = (id, text) => {
    $(id).textContent = text;
    setTimeout(() => ($(id).textContent = ''), 2500);
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const mode = form.querySelector('input[name=backendMode]:checked');
    const assistant = form.querySelector('input[name=assistantMode]:checked');
    const saved = await api.save({
      backendMode: mode ? mode.value : 'auto',
      assistantMode: assistant ? assistant.value : 'auto',
      pythonPath: $('pythonPath').value,
      besserCheckoutPath: $('besserCheckoutPath').value,
      agentWsUrl: $('agentWsUrl').value,
      checkForUpdatesOnStart: $('checkForUpdatesOnStart').checked,
    });
    fill(saved);
    flash('saved', 'Saved');
  });

  keyForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const field = $('llmKey');
    try {
      const info = await api.setLlmKey($('llmProvider').value, field.value);
      field.value = '';
      renderKey(info);
      flash('key-saved', info.configured ? 'Key saved; restarting the assistant' : 'Key removed');
    } catch (error) {
      flash('key-saved', 'Not saved: ' + (error && error.message ? error.message.replace(/^Error invoking remote method [^:]+: (Error: )?/, '') : 'error'));
    }
  });
  $('clear-key').addEventListener('click', async () => {
    renderKey(await api.clearLlmKey());
    flash('key-saved', 'Key removed');
  });

  $('pick-python').addEventListener('click', async () => {
    const picked = await api.pickPython();
    if (picked) $('pythonPath').value = picked;
  });
  $('pick-checkout').addEventListener('click', async () => {
    const picked = await api.pickCheckout();
    if (picked) $('besserCheckoutPath').value = picked;
  });
  const restart = $('restart');
  restart.addEventListener('click', async () => {
    restart.disabled = true;
    try {
      await api.restartBackend();
    } finally {
      restart.disabled = false;
    }
  });
  $('open-logs').addEventListener('click', () => api.openLogs());
})();
