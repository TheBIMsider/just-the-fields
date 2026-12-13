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
    syncLandingScreenshot(theme);
  }

  // Update landing screenshot to match current theme
  function syncLandingScreenshot(theme) {
    const img = document.getElementById('jtfThemeShot');
    const cap = document.getElementById('jtfThemeShotCaption');
    if (!img || !cap) return;

    if (theme === 'dark') {
      img.src = 'assets/JTF_R_DM.png';
      img.alt = 'Records mode showing a car record with the record list open (dark theme)';
      cap.textContent = 'Records mode showing a car record with the record list open';
    } else {
      img.src = 'assets/JTF_D_LM.png';
      img.alt = 'Dataset mode showing a large JSON array (light theme)';
      cap.textContent = 'Dataset mode showing a large JSON array';
    }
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
