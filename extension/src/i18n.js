/*
 * Localization helper.
 *
 * Chrome's i18n API is available in content scripts, extension pages and the
 * service worker, but not in the page's MAIN world or in Node (tests). When it
 * is missing, `t` returns the fallback or the key itself so callers can keep a
 * readable English source string.
 *
 * Loaded as a classic script before content.js, as a side-effect import in the
 * service worker, and with a <script> tag in the extension pages.
 */
(() => {
  const api = typeof chrome !== 'undefined' && chrome.i18n ? chrome.i18n : null;

  function t(key, substitutions, fallback) {
    if (api && typeof api.getMessage === 'function') {
      try {
        const message = api.getMessage(key, substitutions);
        if (message) return message;
      } catch {
        /* malformed key or substitutions */
      }
    }
    return fallback !== undefined ? fallback : key;
  }

  function apply(root) {
    if (typeof document === 'undefined') return;
    const scope = root && root.querySelectorAll ? root : document;

    for (const el of scope.querySelectorAll('[data-i18n]')) {
      el.textContent = t(el.dataset.i18n, undefined, el.textContent);
    }
    for (const el of scope.querySelectorAll('[data-i18n-placeholder]')) {
      el.placeholder = t(el.dataset.i18nPlaceholder, undefined, el.placeholder);
    }
    for (const el of scope.querySelectorAll('[data-i18n-title]')) {
      el.title = t(el.dataset.i18nTitle, undefined, el.title);
    }
  }

  const locale = (() => {
    if (api && typeof api.getUILanguage === 'function') {
      try {
        return api.getUILanguage();
      } catch {
        /* ignore */
      }
    }
    return typeof navigator !== 'undefined' ? navigator.language : 'en';
  })();

  globalThis.tsxI18n = { t, apply, locale };
})();
