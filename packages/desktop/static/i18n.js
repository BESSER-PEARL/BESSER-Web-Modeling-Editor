// Translations for the desktop's own pages (Settings, About, splash). The strings come from the
// main process (packages/i18n/<lang>/desktop.json, in the language the editor uses).
//
//   data-i18n="key"              the element's text
//   data-i18n-rich="key"         the element's text, with `command` spans as <code> (no HTML parsing)
//   data-i18n-placeholder="key"  the placeholder attribute
// Pages call window.besserI18n.ready.then(...) before rendering dynamic text with t(key, vars).
(function () {
  let strings = {};

  function t(key, vars) {
    const text = Object.prototype.hasOwnProperty.call(strings, key) ? strings[key] : key;
    return text.replace(/\{\{(\w+)\}\}/g, (match, name) =>
      vars && Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
    );
  }

  // Text with `command` spans rendered as <code>, built with text nodes only.
  function rich(parent, text) {
    parent.textContent = '';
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

  function apply(root) {
    (root || document).querySelectorAll('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n)));
    (root || document).querySelectorAll('[data-i18n-rich]').forEach((el) => rich(el, t(el.dataset.i18nRich)));
    (root || document)
      .querySelectorAll('[data-i18n-placeholder]')
      .forEach((el) => el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder)));
  }

  const source =
    (window.besserSettings && window.besserSettings.strings && window.besserSettings.strings()) ||
    (window.besserDesktop && window.besserDesktop.pageStrings && window.besserDesktop.pageStrings()) ||
    Promise.resolve({ language: 'en', strings: {} });

  const ready = Promise.resolve(source)
    .catch(() => ({ language: 'en', strings: {} }))
    .then((page) => {
      strings = (page && page.strings) || {};
      document.documentElement.lang = (page && page.language) || 'en';
      apply(document);
      const title = document.querySelector('title[data-i18n]');
      if (title) document.title = title.textContent;
    });

  window.besserI18n = { ready, t, rich, apply };
})();
