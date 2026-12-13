'use strict';

// Landing page theme choice
// - Light, Dark or System; defaults to System
// - Stores choice in localStorage
// - System follows the operating system, including changes while open
(function () {
  const STORAGE_KEY = 'jtfLandingTheme';
  const root = document.documentElement;

  const select = document.getElementById('themeSelect');
  if (!select) return;

  const systemLightQuery = window.matchMedia('(prefers-color-scheme: light)');

  function applyTheme(choice) {
    let theme = choice;
    if (choice === 'system') {
      theme = systemLightQuery.matches ? 'light' : 'dark';
    }
    root.setAttribute('data-theme', theme);
  }

  function getStoredTheme() {
    try {
      const v = localStorage.getItem(STORAGE_KEY);
      return v === 'light' || v === 'dark' || v === 'system' ? v : null;
    } catch {
      return null;
    }
  }

  function storeTheme(theme) {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // ignore (private mode / locked down storage)
    }
  }

  let choice = getStoredTheme() || 'system';
  select.value = choice;
  applyTheme(choice);

  select.addEventListener('change', () => {
    choice = select.value;
    applyTheme(choice);
    storeTheme(choice);
  });

  systemLightQuery.addEventListener('change', () => {
    if (choice === 'system') applyTheme(choice);
  });
})();
