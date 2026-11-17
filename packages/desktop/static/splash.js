// Startup splash shown in the editor window while the local backend starts.
(function () {
  const message = document.getElementById('message');
  const desktop = window.besserDesktop;
  if (!desktop) return;
  const show = (status) => {
    if (status && status.message) message.textContent = status.message;
  };
  desktop
    .getBackendStatus()
    .then(show)
    .catch(() => undefined);
  desktop.onBackendStatus(show);
})();
