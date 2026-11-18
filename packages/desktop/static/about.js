// About window: version and runtime details from the main process.
(function () {
  const api = window.besserSettings;
  if (!api) return;
  const t = window.besserI18n.t;
  const modes = { local: 'about.modeLocal', hosted: 'about.modeHosted', custom: 'about.modeCustom' };
  Promise.all([api.getRuntimeInfo(), window.besserI18n.ready]).then(([info]) => {
    document.getElementById('version').textContent = t('about.version', { version: info.appVersion });
    const rows = [
      [t('about.backend'), modes[info.activeBackend] ? t(modes[info.activeBackend]) : info.activeBackend],
      [t('about.backendUrl'), info.backendUrl],
      [t('about.agent'), info.agentWsUrl],
      ['Electron', info.electronVersion],
      ['Chromium', info.chromeVersion],
      [t('about.platform'), `${info.platform} ${info.arch}`],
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
