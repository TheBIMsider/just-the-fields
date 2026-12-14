/**
 * Loaded in <head> so the saved theme is in place before the page is first
 * drawn. initTheme() in app.js takes over from here.
 */
(() => {
  'use strict';

  let choice = null;
  try {
    choice = localStorage.getItem('jtfTheme');
  } catch {
    // Storage blocked: follow the system
  }

  const useDark =
    choice === 'dark' ||
    (choice !== 'light' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  document.documentElement.setAttribute(
    'data-theme',
    useDark ? 'dark' : 'light',
  );
})();
