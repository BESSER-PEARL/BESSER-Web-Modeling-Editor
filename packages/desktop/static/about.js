// About window: version and runtime details from the main process.
(function () {
  const api = window.besserSettings;
  if (!api) return;
  const labels = {
    local: 'Local (Python sidecar on this machine)',
    hosted: 'Hosted (editor.besser-pearl.org)',
    custom: 'Custom (BESSER_DESKTOP_BACKEND_URL)',
  };
  api.getRuntimeInfo().then((info) => {
    document.getElementById('version').textContent = `Version ${info.appVersion}`;
    const rows = [
      ['Backend', labels[info.activeBackend] || info.activeBackend],
      ['Backend URL', info.backendUrl],
      ['Agent', info.agentWsUrl],
      ['Electron', info.electronVersion],
      ['Chromium', info.chromeVersion],
      ['Platform', `${info.platform} ${info.arch}`],
    ];
    const dl = document.getElementById('details');
    for (const [term, value] of rows) {
      const dt = document.createElement('dt');
      dt.textContent = term;
      const dd = document.createElement('dd');
      dd.className = 'mono';
      dd.textContent = value;
      dl.append(dt, dd);
    }
  });
})();
