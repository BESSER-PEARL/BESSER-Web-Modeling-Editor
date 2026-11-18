// Startup splash shown in the editor window while the local sidecars start.
(function () {
  const desktop = window.besserDesktop;
  if (!desktop) return;
  const t = window.besserI18n.t;
  const $ = (id) => document.getElementById(id);
  const BUSY = ['idle', 'discovering', 'starting', 'restarting'];

  const step = (name, state, text) => {
    const item = $('step-' + name);
    item.hidden = false;
    item.querySelector('.dot').className = 'dot ' + (state === 'ready' ? 'ready' : state === 'failed' ? 'failed' : state === 'hosted' ? 'hosted' : 'busy');
    $('step-' + name + '-text').textContent = text;
  };

  const show = (status) => {
    if (!status) return;
    $('message').textContent =
      status.state === 'ready' || status.state === 'hosted' ? t('splash.opening') : t('splash.startingServices');
    if (status.activeBackend === 'local' || BUSY.includes(status.state)) {
      step('backend', status.state, status.message || '');
    } else {
      step('backend', 'hosted', status.message || t('splash.remoteBackend'));
    }
    const agent = status.agent;
    if (agent && agent.activeAgent === 'local' && agent.sidecar) {
      step('agent', agent.sidecar.state, agent.sidecar.message || '');
    } else if (agent) {
      step(
        'agent',
        'hosted',
        agent.activeAgent === 'custom' ? t('splash.customAssistant', { url: agent.wsUrl }) : t('splash.hostedAssistant'),
      );
    }
  };
  window.besserI18n.ready.then(() => {
    desktop
      .getBackendStatus()
      .then(show)
      .catch(() => undefined);
    desktop.onBackendStatus(show);
  });
})();
