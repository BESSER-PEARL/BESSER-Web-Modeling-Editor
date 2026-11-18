// Settings window. Talks to the main process only through window.besserSettings (pagesPreload).
// The API key goes one way: from the password field to the main process. The page never
// receives it back (only whether one is set, for which provider, and how it is stored).
(function () {
  const api = window.besserSettings;
  if (!api) return;
  const i18n = window.besserI18n;
  const t = (key, vars) => i18n.t(key, vars);
  const form = document.getElementById('form');
  const keyForm = document.getElementById('key-form');
  const $ = (id) => document.getElementById(id);

  const PROVIDERS = { openai: 'OpenAI', anthropic: 'Anthropic', mistral: 'Mistral', nebius: 'Nebius' };

  const BACKEND_STATES = ['idle', 'discovering', 'starting', 'restarting', 'ready', 'stopped', 'failed', 'hosted'];
  const AGENT_STATES = ['idle', 'starting', 'restarting', 'ready', 'stopped', 'failed'];
  const stateText = (state) => (BACKEND_STATES.includes(state) ? t('settings.status.backend.' + state) : state);
  const agentText = (state) => (AGENT_STATES.includes(state) ? t('settings.status.agent.' + state) : state);

  const dotClass = (state) =>
    'dot ' + (state === 'ready' ? 'ready' : state === 'failed' ? 'failed' : state === 'hosted' ? 'hosted' : '');

  function renderStatus(status) {
    $('status-dot').className = dotClass(status.state);
    let text = stateText(status.state);
    if (status.state === 'ready' && status.runtime)
      text += ' ' + (status.runtime === 'bundled' ? t('settings.status.runtimeBundled') : t('settings.status.runtimePython'));
    $('status-text').textContent = text;
    const details = [];
    if (status.backendUrl) details.push(status.backendUrl);
    if (status.besserVersion) details.push(status.runtime === 'bundled' ? status.besserVersion : 'BESSER ' + status.besserVersion);
    if (status.pythonPath && status.runtime !== 'bundled') details.push(t('settings.status.python', { path: status.pythonPath }));
    if (status.pid) details.push(t('settings.status.pid', { pid: status.pid }));
    if (status.restarts) details.push(t('settings.status.restarts', { count: status.restarts }));
    $('status-detail').textContent = details.join(' · ');
    const fallback = status.fallbackReason;
    $('fallback').hidden = !fallback;
    $('fallback-reason').textContent = fallback || '';

    const agent = status.agent;
    if (agent) {
      if (agent.activeAgent === 'local') {
        const sidecar = agent.sidecar || { state: 'idle' };
        $('agent-dot').className = dotClass(sidecar.state);
        $('agent-text').textContent = agentText(sidecar.state);
        const d = [agent.wsUrl];
        if (sidecar.pid) d.push(t('settings.status.pid', { pid: sidecar.pid }));
        if (agent.engine === 'claude-code') d.push(t('settings.status.engineClaudeCode'));
        else if (agent.engine === 'codex') d.push(t('settings.status.engineCodex'));
        else
          d.push(
            agent.keyConfigured
              ? t('settings.status.key', { provider: PROVIDERS[agent.keyProvider] || agent.keyProvider })
              : t('settings.status.noKey'),
          );
        $('agent-detail').textContent = d.join(' · ');
      } else {
        $('agent-dot').className = 'dot hosted';
        $('agent-text').textContent =
          agent.activeAgent === 'custom' ? t('settings.status.agent.custom') : t('settings.status.agent.hosted');
        $('agent-detail').textContent = agent.wsUrl;
      }
      $('agent-notice').hidden = !agent.notice;
      $('agent-notice-text').textContent = i18n.text(agent.noticeText, agent.notice);
    }
  }

  function renderKey(info) {
    $('key-dot').className = 'dot ' + (info.configured ? 'ready' : '');
    const provider = PROVIDERS[info.provider] || info.provider;
    $('key-state-text').textContent = info.configured
      ? t(info.storage === 'encrypted' ? 'settings.key.setEncrypted' : 'settings.key.setSession', { provider })
      : t('settings.key.none');
    $('key-warning').hidden = !info.storageWarning;
    $('key-warning').textContent = i18n.text(info.storageWarningText, info.storageWarning);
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
  const ENGINE_DIR_FIELD = { 'claude-code': 'claudeConfigDir', codex: 'codexHome' };
  const ENGINE_DIR_TEXT = {
    'claude-code': ['settings.engine.configDirClaude', 'settings.engine.configDirHintClaude'],
    codex: ['settings.engine.configDirCodex', 'settings.engine.configDirHintCodex'],
  };
  const ENGINE_DOT = { ready: 'ready', unknown: 'warn', 'needs-sign-in': 'warn', 'not-installed': 'failed' };
  let currentSettings = null;

  // Text with `command` spans rendered as <code>, built with text nodes only (no HTML parsing).
  const richText = (parent, text) => i18n.rich(parent, text);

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
      const name = t('engines.' + engine.engine + '.label');
      const label = el('label', { className: 'radio' }, [
        input,
        el('span', {}, [el('strong', { text: name === 'engines.' + engine.engine + '.label' ? engine.label : name })]),
      ]);
      const message = el('div');
      richText(message, i18n.text(engine.text, engine.message));
      if (engine.path) message.appendChild(el('div', { className: 'mono muted', text: engine.path }));
      const state = el('div', { className: 'state', 'data-state': engine.state }, [
        el('span', { className: 'dot ' + (ENGINE_DOT[engine.state] || '') }),
        message,
      ]);
      const field = ENGINE_MODEL_FIELD[engine.engine];
      const model = el('input', { id: field, type: 'text', placeholder: t('settings.engine.modelPlaceholder'), spellcheck: 'false' });
      model.value = (settings && settings[field]) || '';
      const dirField = ENGINE_DIR_FIELD[engine.engine];
      const [dirLabel, dirHint] = ENGINE_DIR_TEXT[engine.engine];
      const dir = el('input', { id: dirField, type: 'text', placeholder: t('settings.engine.configDirPlaceholder'), spellcheck: 'false' });
      dir.value = (settings && settings[dirField]) || '';
      const dirHintEl = el('div', { className: 'hint' });
      richText(dirHintEl, t(dirHint));
      const extra = el('div', { className: 'extra' }, [
        el('label', { for: field, text: t('settings.engine.model') }),
        model,
        el('div', { className: 'hint', text: t('settings.engine.modelHint') }),
        el('label', { for: dirField, text: t(dirLabel) }),
        dir,
        dirHintEl,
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
    for (const field of [...Object.values(ENGINE_MODEL_FIELD), ...Object.values(ENGINE_DIR_FIELD)]) {
      const input = $(field);
      if (input) patch[field] = input.value;
    }
    currentSettings = await api.save(patch);
    flash('engine-saved', t('settings.engine.saved'));
  });

  const check = $('check-engines');
  check.addEventListener('click', async () => {
    check.disabled = true;
    try {
      renderEngines(await api.checkEngines(), currentSettings);
      flash('engine-saved', t('settings.engine.checked'));
    } finally {
      check.disabled = false;
    }
  });

  function renderBundled(bundled) {
    $('bundled-info').textContent = bundled.available
      ? t(bundled.hasAgent ? 'settings.backend.bundledInfoAgent' : 'settings.backend.bundledInfo', {
          version: bundled.pythonVersion,
        })
      : t('settings.backend.bundledMissing');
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
  i18n.ready.then(() => {
    refresh();
    api.onBackendStatus(renderStatus);
  });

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
    flash('saved', t('settings.saved'));
  });

  keyForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const field = $('llmKey');
    try {
      const info = await api.setLlmKey($('llmProvider').value, field.value);
      field.value = '';
      renderKey(info);
      flash('key-saved', info.configured ? t('settings.key.saved') : t('settings.key.removed'));
    } catch (error) {
      flash(
        'key-saved',
        t('settings.key.notSaved', {
          error: error && error.message ? error.message.replace(/^Error invoking remote method [^:]+: (Error: )?/, '') : 'error',
        }),
      );
    }
  });
  $('clear-key').addEventListener('click', async () => {
    renderKey(await api.clearLlmKey());
    flash('key-saved', t('settings.key.removed'));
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
