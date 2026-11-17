// Settings window. Talks to the main process only through window.besserSettings (pagesPreload).
(function () {
  const api = window.besserSettings;
  if (!api) return;
  const form = document.getElementById('form');
  const $ = (id) => document.getElementById(id);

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

  function renderStatus(status) {
    const dot = $('status-dot');
    dot.className =
      'dot ' +
      (status.state === 'ready'
        ? 'ready'
        : status.state === 'failed'
          ? 'failed'
          : status.state === 'hosted'
            ? 'hosted'
            : '');
    $('status-text').textContent = STATE_TEXT[status.state] || status.state;
    const details = [];
    if (status.backendUrl) details.push(status.backendUrl);
    if (status.pythonPath) details.push('Python: ' + status.pythonPath);
    if (status.besserVersion) details.push('BESSER ' + status.besserVersion);
    if (status.pid) details.push('pid ' + status.pid);
    if (status.restarts) details.push(status.restarts + ' restart(s)');
    $('status-detail').textContent = details.join(' · ');
    const fallback = status.fallbackReason;
    $('fallback').hidden = !fallback;
    $('fallback-reason').textContent = fallback || '';
  }

  function fill(settings) {
    for (const input of form.querySelectorAll('input[name=backendMode]'))
      input.checked = input.value === settings.backendMode;
    $('pythonPath').value = settings.pythonPath;
    $('besserCheckoutPath').value = settings.besserCheckoutPath;
    $('agentWsUrl').value = settings.agentWsUrl;
    $('checkForUpdatesOnStart').checked = settings.checkForUpdatesOnStart;
  }

  api.get().then(({ settings, status }) => {
    fill(settings);
    renderStatus(status);
  });
  api.onBackendStatus(renderStatus);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const mode = form.querySelector('input[name=backendMode]:checked');
    const saved = await api.save({
      backendMode: mode ? mode.value : 'auto',
      pythonPath: $('pythonPath').value,
      besserCheckoutPath: $('besserCheckoutPath').value,
      agentWsUrl: $('agentWsUrl').value,
      checkForUpdatesOnStart: $('checkForUpdatesOnStart').checked,
    });
    fill(saved);
    $('saved').textContent = 'Saved';
    setTimeout(() => ($('saved').textContent = ''), 2500);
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
