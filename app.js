/* Just the Fields (JTF)
  Viewer-only, offline-friendly JSON viewer.
  No backend. No installs. GitHub Pages compatible.

  Core capabilities:
  - Drag/drop + file picker
  - Safe JSON parsing with per-file errors
  - Dataset vs Records mode
  - Record selection + search
  - Templates (download/upload, Auto best match, record labels)
  - Collapsible objects/arrays + compact rendering
  - Raw JSON view
  - Light/Dark/System theme choice
*/

'use strict';

/* ------------------------------------------------------------
    Constants
------------------------------------------------------------ */

// Special template-select value for “Auto (best match)”
const TEMPLATE_AUTO_ID = '__auto__';

// The operating system's light/dark setting, used when the theme is System
const systemDarkQuery = window.matchMedia('(prefers-color-scheme: dark)');

// Most results Global Search lists. It says so when there are more.
const GLOBAL_SEARCH_MAX_RESULTS = 200;

// Largest file, in characters, that Raw JSON view highlights. Highlighting
// wraps every key and value in its own element, which freezes the page on
// large files.
const RAW_HIGHLIGHT_MAX_CHARS = 500 * 1024;

// Badge styles a template may ask for. The value becomes part of a class
// attribute, so anything not listed here is ignored.
const BADGE_STYLES = new Set([
  'neutral',
  'meta',
  'info',
  'location',
  'money',
  'status',
]);

/** @typedef {"Issue"|"RFI"|"Submittal"|"Generic"} RecordType */

/**
 * Represents a loaded file and its parsed content (or error).
 */
class LoadedFile {
  /**
   * @param {File} file
   * @param {number} id
   */
  constructor(file, id) {
    this.id = id;
    this.file = file;
    this.name = file.name;
    this.size = file.size;
    this.lastModified = file.lastModified;
    this.text = '';
    this.json = null;
    /** @type {string|null} */
    this.error = null;
    /** @type {RecordType} */
    this.recordType = 'Generic';
  }
}

/* ------------------------------------------------------------
    DOM references + App state
------------------------------------------------------------ */

const els = {
  app: document.querySelector('.app'),
  leftPanel: document.getElementById('leftPanel'),
  panelToggleBtn: document.getElementById('panelToggleBtn'),
  dropZone: document.getElementById('dropZone'),
  fileInput: document.getElementById('fileInput'),
  fileList: document.getElementById('fileList'),
  viewer: document.getElementById('viewer'),
  viewerTitle: document.getElementById('viewerTitle'),
  viewerMeta: document.getElementById('viewerMeta'),
  modeSelect: document.getElementById('modeSelect'),
  recordSelect: document.getElementById('recordSelect'),
  recordPicker: document.getElementById('recordPicker'),
  recordFilter: document.getElementById('recordFilter'),
  recordFilterGroup: document.getElementById('recordFilterGroup'),
  recordFilterStatus: document.getElementById('recordFilterStatus'),
  pathLabel: document.getElementById('pathLabel'),
  searchInput: document.getElementById('searchInput'),
  recordSearchGroup: document.getElementById('recordSearchGroup'),
  searchStatus: document.getElementById('searchStatus'),
  includeCollapsedToggle: document.getElementById('includeCollapsedToggle'),
  includeCollapsedLabel: document.getElementById('includeCollapsedLabel'),
  rawToggle: document.getElementById('rawToggle'),
  themeSelect: document.getElementById('themeSelect'),
  pathToggle: document.getElementById('pathToggle'),
  datasetBar: document.getElementById('datasetBar'),
  datasetFilter: document.getElementById('datasetFilter'),
  datasetJump: document.getElementById('datasetJump'),
  datasetGoBtn: document.getElementById('datasetGoBtn'),
  datasetResetBtn: document.getElementById('datasetResetBtn'),

  // Templates
  templateInput: document.getElementById('templateInput'),
  uploadTemplateBtn: document.getElementById('uploadTemplateBtn'),
  templateErrors: document.getElementById('templateErrors'),
  templateErrorList: document.getElementById('templateErrorList'),
  dismissTemplateErrorsBtn: document.getElementById('dismissTemplateErrorsBtn'),
  fileErrors: document.getElementById('fileErrors'),
  fileErrorList: document.getElementById('fileErrorList'),
  dismissFileErrorsBtn: document.getElementById('dismissFileErrorsBtn'),
  templateSelect: document.getElementById('templateSelect'),

  clearBtn: document.getElementById('clearBtn'),
  clearFilesBtn: document.getElementById('clearFilesBtn'),
  fileListActions: document.getElementById('fileListActions'),

  // Global Search (left panel)
  globalSearchToggle: document.getElementById('globalSearchToggle'),
  globalSearchPanel: document.getElementById('globalSearchPanel'),
  globalSearchInput: document.getElementById('globalSearchInput'),
  globalSearchResults: document.getElementById('globalSearchResults'),
  globalSearchMeta: document.getElementById('globalSearchMeta'),
  globalSearchStatus: document.getElementById('globalSearchStatus'),
  fileStatus: document.getElementById('fileStatus'),
  globalSearchAction: document.getElementById('globalSearchAction'),
  globalSearchClearBtn: document.getElementById('globalSearchClearBtn'),

  // The two copies of the And/Or toggle (viewer toolbar and Global search)
  matchModeViewer: document.getElementById('matchModeViewer'),
  matchModeGlobal: document.getElementById('matchModeGlobal'),
};

// The "no file loaded" message is written once, in index.html. It is kept here
// so the viewer can show it again after the first render replaces it
const NO_FILE_HTML = document.getElementById('viewer').innerHTML;

/*
  App state map (high level)
  - files: loaded JSON files (each with extracted records + metadata)
  - activeFileId: which file is currently selected
  - selectedRecordIndexByFileId: record dropdown selection per file (Records mode)
  - recordFilterByFileId: "All records" filter text per file (Records mode)
  - viewModeByFileId: per-file mode override (auto | dataset | records | table)
  - tableUiByFileId: page, sort, filter and column choices per file (Table mode)
  - templates + activeTemplateId: uploaded templates and current selection (None | Auto | explicit)
  - UI toggles: theme, showPaths, collapse behavior, search behavior (And/Or)
*/
const state = {
  /** @type {LoadedFile[]} */
  files: [],
  /** @type {number|null} */
  activeFileId: null,

  // Per-file selected record index (for multi-record files)
  /** @type {Record<number, number>} */
  selectedRecordIndexByFileId: {},

  // Per-file text that narrows the record dropdown (Records mode)
  /** @type {Record<number, string>} */
  recordFilterByFileId: {},

  // Per-file viewer mode override: 'auto' | 'dataset' | 'records' | 'table'
  /** @type {Record<number, 'auto'|'dataset'|'records'|'table'>} */
  viewModeByFileId: {},

  searchQuery: '',
  // "All records" terms to highlight in the record on screen. Set when the view
  // is drawn, and empty when the filter matches no record.
  recordFilterTerms: [],
  // How a search with several terms matches: 'or' (any) or 'and' (every)
  searchMatchMode: 'or',
  includeCollapsedInSearch: false,
  showPaths: false,
  showRaw: false,

  // Theme choice: 'light', 'dark' or 'system'
  theme: 'system',

  // Dataset mode UI state per file
  /** @type {Record<number, { filter: string, jumpIndex: number|null, lastJumpInput: string, carryToRecords?: boolean }>} */
  datasetUiByFileId: {},

  // Table mode UI state per file. `boxes` holds only the column boxes the user
  // changed, so the others keep their default.
  /** @type {Record<number, { page: number, sort: { id: string, dir: 'asc'|'desc' }|null, filter: string, boxes: Map<string, boolean>, source: string }>} */
  tableUiByFileId: {},

  // Templates
  /** @type {{ id: string, name: string, rawText: string, template: any, sourceFileName: string }[]} */
  templates: [],
  /** @type {string|null} */
  activeTemplateId: null,

  // Global Search (left panel)
  globalSearch: {
    isOpen: false,
    query: '',
    results: [],
  },
};

/* ------------------------------------------------------------
    Utilities
------------------------------------------------------------ */

function looksLikeUrl(s) {
  if (typeof s !== 'string') return false;
  return /^https?:\/\/\S+/i.test(s);
}

function clamp(n, min, max) {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

/**
 * Debounce: run a function only after the user stops typing for a moment.
 * Great for search so we do not scan everything on every single keystroke.
 * @param {(value: string) => void} fn
 * @param {number} waitMs
 */
function makeDebouncedInputHandler(fn, waitMs) {
  let t = 0;
  return (value) => {
    window.clearTimeout(t);
    t = window.setTimeout(() => fn(value), waitMs);
  };
}

/**
 * The terms in a search or filter box: split on commas, trimmed, lower case,
 * with empty and repeated ones left out.
 * @param {string} text
 * @returns {string[]}
 */
function parseSearchTerms(text) {
  const terms = String(text || '')
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(terms)];
}

/**
 * Whether texts, taken together, satisfy the terms: any term in "Or" mode,
 * every term in "And" mode. Each term may be found in a different text.
 * @param {string[]} texts lower case
 * @param {string[]} terms from parseSearchTerms
 */
function textsMatch(texts, terms) {
  const found = (term) => texts.some((t) => t.includes(term));
  return state.searchMatchMode === 'and'
    ? terms.every(found)
    : terms.some(found);
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  const value = i === 0 ? String(Math.round(n)) : n.toFixed(1);
  return `${value} ${units[i]}`;
}

/**
 * Apply Prism highlighting to any JSON code blocks under a root element.
 * Safe no-op if Prism is not loaded.
 * @param {HTMLElement} root
 */
function highlightJsonIn(root) {
  if (!root) return;
  if (window.Prism && typeof window.Prism.highlightAllUnder === 'function') {
    window.Prism.highlightAllUnder(root);
  }
}

/**
 * A value as text. A loaded object with its own "toString" or "valueOf" key
 * cannot be converted by String(), so it gets the text other objects get.
 * @param {any} value
 */
function toText(value) {
  try {
    return String(value);
  } catch {
    return '[object Object]';
  }
}

function escapeHtml(str) {
  return toText(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

/**
 * Normalize a value to a single readable line.
 * Used for labels, badges, and compact previews.
 */
function safeOneLine(s, maxLen) {
  const str = toText(s == null ? '' : s)
    .replace(/\s+/g, ' ')
    .trim();
  if (!str) return '';
  return str.length > maxLen ? `${str.slice(0, maxLen)}…` : str;
}

/**
 * Normalize "maybe-array" values:
 * - array => same array
 * - single object => [object]
 * - null/undefined/other => []
 */
function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') return [value];
  return [];
}

/**
 * Set up the theme dropdown and follow the operating system while the
 * choice is System.
 */
function initTheme() {
  state.theme = readThemePreference() || 'system';
  applyTheme(state.theme);

  if (els.themeSelect) {
    els.themeSelect.value = state.theme;
    els.themeSelect.addEventListener('change', () => {
      state.theme = els.themeSelect.value;
      applyTheme(state.theme);
      writeThemePreference(state.theme);
    });
  }

  systemDarkQuery.addEventListener('change', () => {
    if (state.theme === 'system') applyTheme(state.theme);
  });
}

/**
 * Apply theme to the app and to Prism CSS links.
 * @param {'light'|'dark'|'system'} choice
 */
function applyTheme(choice) {
  const useDark =
    choice === 'dark' || (choice === 'system' && systemDarkQuery.matches);

  document.documentElement.setAttribute(
    'data-theme',
    useDark ? 'dark' : 'light',
  );

  // Prism theme links
  const prismLight = document.getElementById('prismLight');
  const prismDark = document.getElementById('prismDark');

  if (prismLight && prismDark) {
    prismLight.disabled = useDark;
    prismDark.disabled = !useDark;
  }
}

function readThemePreference() {
  try {
    const v = localStorage.getItem('jtfTheme');
    if (v === 'light' || v === 'dark' || v === 'system') return v;
    return null;
  } catch {
    return null;
  }
}

/** @param {'light'|'dark'|'system'} theme */
function writeThemePreference(theme) {
  try {
    localStorage.setItem('jtfTheme', theme);
  } catch {
    // Ignore storage failures (private mode, blocked storage, etc.)
  }
}

const RECORD_SEARCH_PLACEHOLDER = 'Search this record… e.g. open, high';
const DATASET_SEARCH_PLACEHOLDER =
  'Dataset: use the filter box above (templates do not apply)';

/* ------------------------------------------------------------
    Event wiring + init
------------------------------------------------------------ */

function init() {
  // Drag and drop events
  els.dropZone.addEventListener('dragenter', onDragEnter);
  els.dropZone.addEventListener('dragover', onDragOver);
  els.dropZone.addEventListener('dragleave', onDragLeave);
  els.dropZone.addEventListener('drop', onDrop);
  window.addEventListener('dragover', blockStrayFileDrop);
  window.addEventListener('drop', blockStrayFileDrop);

  // Click-to-select (input is invisible but clickable)
  els.fileInput.addEventListener('change', async (e) => {
    const input = /** @type {HTMLInputElement} */ (e.currentTarget);
    if (!input.files) return;
    await addFiles(Array.from(input.files));
    // Reset input so selecting the same file again still triggers change
    input.value = '';
  });

  // Keyboard: Enter/Space on drop zone triggers file picker
  els.dropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      els.fileInput.click();
    }
  });

  els.recordSelect.addEventListener('change', () => {
    const lf = getActiveFile();
    if (!lf) return;

    const idx = Number(els.recordSelect.value);
    state.selectedRecordIndexByFileId[lf.id] = Number.isFinite(idx) ? idx : 0;
    renderViewer();
  });

  if (els.modeSelect) {
    els.modeSelect.addEventListener('change', () => {
      const lf = getActiveFile();
      if (!lf) return;

      const v = els.modeSelect.value;
      state.viewModeByFileId[lf.id] =
        v === 'dataset' || v === 'records' || v === 'table' ? v : 'auto';

      renderViewer();
    });
  }

  els.rawToggle.addEventListener('change', () => {
    state.showRaw = els.rawToggle.checked;
    renderViewer();
  });

  // The all-records filter changes which records the dropdown lists, so the
  // viewer is redrawn. It reads the box when it runs, so a pause in typing is
  // enough and a file switched in the meantime is not filtered by mistake.
  const applyRecordFilterDebounced = makeDebouncedInputHandler(() => {
    const lf = getActiveFile();
    if (!lf) return;
    state.recordFilterByFileId[lf.id] = els.recordFilter.value.trim();
    renderViewer();
  }, 200);
  els.recordFilter.addEventListener('input', applyRecordFilterDebounced);

  // Record search only moves the highlights, so open sections stay open. The
  // query is set at once, so a search still waiting when the viewer is redrawn
  // or cleared reads the current one.
  const applySearchDebounced = makeDebouncedInputHandler(
    () => applySearchToViewer(),
    200,
  );
  els.searchInput.addEventListener('input', () => {
    state.searchQuery = els.searchInput.value.trim();
    applySearchDebounced();
  });

  // Global Search (left panel)
  const runGlobalSearchDebounced = makeDebouncedInputHandler((val) => {
    state.globalSearch.query = (val || '').trim();
    state.globalSearch.results = globalSearchAll(state.globalSearch.query);
    renderGlobalSearch();
  }, 200);

  els.globalSearchToggle?.addEventListener('click', () => {
    state.globalSearch.isOpen = !state.globalSearch.isOpen;
    renderGlobalSearch();
  });

  els.globalSearchInput?.addEventListener('input', () => {
    runGlobalSearchDebounced(els.globalSearchInput.value);
  });

  els.globalSearchClearBtn?.addEventListener('click', () => {
    state.globalSearch.query = '';
    state.globalSearch.results = [];
    if (els.globalSearchInput) els.globalSearchInput.value = '';
    renderGlobalSearch();
  });

  [els.matchModeViewer, els.matchModeGlobal].forEach((group) => {
    group.addEventListener('change', (e) => {
      setSearchMatchMode(e.target.value);
      refreshGlobalSearch();
      rerunViewerSearch();
    });
  });

  els.includeCollapsedToggle.addEventListener('change', () => {
    state.includeCollapsedInSearch = els.includeCollapsedToggle.checked;
    applySearchToViewer();
  });

  els.pathToggle.addEventListener('change', () => {
    state.showPaths = els.pathToggle.checked;
    renderViewer();
  });

  // Clear drops the template selection only; "Clear files" removes the files.
  // Both buttons become unavailable once used, so focus moves on.
  els.clearBtn.addEventListener('click', () => {
    state.activeTemplateId = null;
    renderTemplateSelect();
    renderViewer();
    refreshGlobalSearch();
    els.templateSelect.focus();
  });

  els.panelToggleBtn.addEventListener('click', () => {
    setLeftPanelOpen(els.leftPanel.hidden);
  });

  els.clearFilesBtn.addEventListener('click', () => {
    clearAll();
    els.dropZone.focus();
  });

  els.dismissTemplateErrorsBtn.addEventListener('click', () => {
    showErrorList(els.templateErrors, els.templateErrorList, []);
    els.uploadTemplateBtn.focus();
  });

  els.dismissFileErrorsBtn.addEventListener('click', () => {
    showErrorList(els.fileErrors, els.fileErrorList, []);
    els.dropZone.focus();
  });

  // Templates
  if (els.uploadTemplateBtn && els.templateInput) {
    els.uploadTemplateBtn.addEventListener('click', () => {
      els.templateInput.click();
    });

    els.templateInput.addEventListener('change', async (e) => {
      const input = /** @type {HTMLInputElement} */ (e.currentTarget);
      if (!input.files) return;

      await addTemplateFiles(Array.from(input.files));

      // Reset so picking the same file again still fires change
      input.value = '';
    });
  }

  if (els.templateSelect) {
    els.templateSelect.addEventListener('change', () => {
      const raw = String(els.templateSelect.value || '');

      // Values:
      // - ""              => None
      // - "__auto__"      => Auto (best match)
      // - "tpl_..."       => Explicit template ID
      state.activeTemplateId = raw ? raw : null;

      renderTemplateSelect();
      renderViewer();
      refreshGlobalSearch();
    });
  }

  // Dataset bar listeners
  if (els.datasetFilter) {
    els.datasetFilter.addEventListener('input', () => {
      const lf = getActiveFile();
      if (!lf) return;

      const entry = state.datasetUiByFileId[lf.id] || {
        filter: '',
        jumpIndex: null,
        lastJumpInput: '',
      };

      entry.filter = els.datasetFilter.value.trim();
      entry.jumpIndex = null; // typing filter cancels jump mode
      state.datasetUiByFileId[lf.id] = entry;

      if (els.datasetJump) els.datasetJump.value = '';
      renderViewer();
    });
  }

  // Persist dataset row input as the user types (even before Jump)
  if (els.datasetJump) {
    els.datasetJump.addEventListener('input', () => {
      const lf = getActiveFile();
      if (!lf) return;

      if (!state.datasetUiByFileId[lf.id]) {
        state.datasetUiByFileId[lf.id] = {
          filter: '',
          jumpIndex: null,
          lastJumpInput: '',
        };
      }

      state.datasetUiByFileId[lf.id].lastJumpInput = String(
        els.datasetJump.value || '',
      );
    });
  }

  function runDatasetGo() {
    const lf = getActiveFile();
    if (!lf) return;

    const rawStr = String(els.datasetJump.value || '').trim();

    // Empty input means "exit jump mode"
    if (!rawStr) {
      const entry = state.datasetUiByFileId[lf.id] || {
        filter: '',
        jumpIndex: null,
        lastJumpInput: '',
      };
      entry.jumpIndex = null;
      entry.lastJumpInput = '';
      state.datasetUiByFileId[lf.id] = entry;
      renderViewer();
      return;
    }

    const raw = Number(rawStr);
    const idx1 = Number.isFinite(raw) ? Math.max(1, Math.floor(raw)) : 1;

    const entry = state.datasetUiByFileId[lf.id] || {
      filter: '',
      jumpIndex: null,
      lastJumpInput: '',
    };
    entry.jumpIndex = idx1 - 1; // store as 0-based
    entry.lastJumpInput = rawStr; // keep what the user typed visible
    entry.carryToRecords = true;
    state.datasetUiByFileId[lf.id] = entry;

    // Keep the value stable (esp. after we re-render)
    els.datasetJump.value = String(rawStr);

    renderViewer();
  }

  if (els.datasetJump) {
    els.datasetJump.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        runDatasetGo();
      }
    });
  }

  if (els.datasetGoBtn) {
    els.datasetGoBtn.addEventListener('click', () => {
      runDatasetGo();
    });
  }

  if (els.datasetResetBtn) {
    els.datasetResetBtn.addEventListener('click', () => {
      const lf = getActiveFile();
      if (!lf) return;

      state.datasetUiByFileId[lf.id] = {
        filter: '',
        jumpIndex: null,
        lastJumpInput: '',
      };
      els.datasetFilter.value = '';
      els.datasetJump.value = '';
      renderViewer();
    });
  }

  initTheme();

  // Also undoes a choice the browser restored after a reload
  setSearchMatchMode(state.searchMatchMode);

  renderFileList();
  renderViewer();
  syncViewerControlsEnabled();

  // Global Search (left panel) initial state
  syncGlobalSearchEnabled();
  renderGlobalSearch();
}

/**
 * Set the And/Or choice and show it on both copies of the toggle.
 * @param {string} mode 'or' or 'and'
 */
function setSearchMatchMode(mode) {
  state.searchMatchMode = mode === 'and' ? 'and' : 'or';
  [els.matchModeViewer, els.matchModeGlobal].forEach((group) => {
    group.querySelectorAll('input').forEach((input) => {
      input.checked = input.value === state.searchMatchMode;
    });
  });
}

/**
 * Apply a changed And/Or choice to the viewer. The record search only moves its
 * highlights, so open sections stay open. The view is redrawn only when a filter
 * holds several terms, as nothing else can change what a filter lists.
 */
function rerunViewerSearch() {
  if (!getActiveFile() || state.showRaw) return;

  const tableFilter = els.viewer.querySelector('.table-filter');
  const filtering = [els.recordFilter, els.datasetFilter, tableFilter].some(
    (box) => box && !box.disabled && parseSearchTerms(box.value).length > 1,
  );
  if (!filtering) {
    applySearchToViewer();
    return;
  }

  // A changed table filter starts again at the first page
  if (tableFilter) getTableUi(state.activeFileId).page = 0;
  renderViewer();
}

/**
 * Show or hide the left panel. The panel stays in the page, so its contents are
 * unchanged when it comes back. The choice is not saved.
 * @param {boolean} isOpen
 */
function setLeftPanelOpen(isOpen) {
  els.leftPanel.hidden = !isOpen;
  els.app.classList.toggle('is-panel-closed', !isOpen);
  els.panelToggleBtn.setAttribute('aria-expanded', String(isOpen));
  const label = isOpen ? 'Hide sidebar' : 'Show sidebar';
  els.panelToggleBtn.setAttribute('aria-label', label);
  els.panelToggleBtn.title = label;
}

/**
 * A file dropped outside the drop zone would be opened by the browser in place
 * of the app, losing everything loaded. Dragging text is left alone.
 */
function blockStrayFileDrop(e) {
  if (!e.dataTransfer?.types.includes('Files')) return;
  if (els.dropZone.contains(e.target)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'none';
}

/** Drag events */
function onDragEnter(e) {
  e.preventDefault();
  els.dropZone.classList.add('dragover');
}
function onDragOver(e) {
  e.preventDefault();
  els.dropZone.classList.add('dragover');
}
function onDragLeave(e) {
  e.preventDefault();
  els.dropZone.classList.remove('dragover');
}
async function onDrop(e) {
  e.preventDefault();
  els.dropZone.classList.remove('dragover');

  const dt = e.dataTransfer;
  if (!dt) return;

  const files = Array.from(dt.files || []);
  await addFiles(files);
}

/**
 * Add files to state (JSON only), parse them, update UI. Other files are listed
 * on screen with the reason they were skipped.
 * @param {File[]} files
 */
async function addFiles(files) {
  const jsonFiles = files.filter((f) => isProbablyJsonFile(f));
  const skipped = files
    .filter((f) => !isProbablyJsonFile(f))
    .map((f) => ({
      name: f.name,
      reason: f.name.toLowerCase().endsWith('.jsonc')
        ? 'Not a .json file. Templates are loaded with the Load templates button.'
        : 'Not a .json file.',
    }));
  showErrorList(els.fileErrors, els.fileErrorList, skipped);
  if (jsonFiles.length === 0) return;

  const startId = state.files.length
    ? Math.max(...state.files.map((f) => f.id)) + 1
    : 1;

  const loaded = jsonFiles.map((file, i) => new LoadedFile(file, startId + i));

  // Parse sequentially to keep it simple and predictable
  for (const lf of loaded) {
    await readAndParse(lf);
    state.files.push(lf);
  }

  // Auto-select the most recently added file that parsed successfully,
  // otherwise select the newest error (so users see what happened).
  const newestGood = [...loaded].reverse().find((f) => !f.error);
  const newestAny = loaded[loaded.length - 1];
  setActiveFile((newestGood || newestAny).id);

  renderFileList();
  renderViewer();
  renderTemplateSelect();

  // Keep global search usable and refresh its results for the new files
  syncGlobalSearchEnabled();
  refreshGlobalSearch();
}

/**
 * Search again and redraw the results. Needed when the files change, and when
 * the templates do, because result labels come from the template.
 */
function refreshGlobalSearch() {
  if ((state.globalSearch.query || '').trim()) {
    state.globalSearch.results = globalSearchAll(state.globalSearch.query);
  }
  renderGlobalSearch();
}

/**
 * Basic filter for JSON-ish files.
 * Accepts:
 * - .json file extension
 * - application/json mimetype (when provided)
 * @param {File} file
 */
function isProbablyJsonFile(file) {
  const nameOk = file.name.toLowerCase().endsWith('.json');
  const typeOk = file.type === 'application/json';
  return nameOk || typeOk;
}

/**
 * Read file text and parse JSON safely.
 * @param {LoadedFile} lf
 */
async function readAndParse(lf) {
  try {
    lf.text = await lf.file.text();

    // Guard: empty file
    if (!lf.text.trim()) {
      lf.error = 'File is empty. Please provide a JSON file with content.';
      lf.json = null;
      return;
    }

    lf.json = JSON.parse(lf.text);
    lf.error = null;

    // Detect type...
    lf.recordType = detectRecordType(lf.json);
  } catch (err) {
    lf.json = null;
    lf.recordType = 'Generic';
    lf.error = buildJsonErrorMessage(err);
  }
}

/**
 * Create a friendlier JSON parse error message.
 * @param {unknown} err
 */
function buildJsonErrorMessage(err) {
  if (err instanceof SyntaxError) {
    // Browsers often include position info in the message.
    return `Invalid JSON: ${err.message}`;
  }
  return 'Could not read or parse this file as JSON.';
}

/**
 * Set the active file by id.
 * @param {number} id
 */
function setActiveFile(id) {
  state.activeFileId = id;

  // Default record selection for this file
  if (state.selectedRecordIndexByFileId[id] == null) {
    state.selectedRecordIndexByFileId[id] = 0;
  }

  // Default mode for this file
  if (state.viewModeByFileId[id] == null) {
    state.viewModeByFileId[id] = 'auto';
  }

  syncViewerControlsEnabled();

  // Keep toggle UI in sync with state
  els.includeCollapsedToggle.checked = Boolean(state.includeCollapsedInSearch);
}

/**
 * Show the controls that belong to the current mode. Dataset and Table mode have
 * no record to pick or search, and the dataset controls work only in Dataset
 * mode, with Raw JSON off.
 * @param {boolean} datasetMode
 * @param {boolean} [tableMode]
 */
function applyViewerMode(datasetMode, tableMode = false) {
  const noRecordSearch = datasetMode || tableMode;
  if (els.recordSearchGroup) els.recordSearchGroup.hidden = noRecordSearch;
  if (els.includeCollapsedLabel) {
    els.includeCollapsedLabel.hidden = noRecordSearch;
  }
  els.matchModeViewer.hidden = state.showRaw; // Raw JSON has nothing to search
  if (els.recordPicker) els.recordPicker.hidden = noRecordSearch;
  if (els.recordFilterGroup) els.recordFilterGroup.hidden = noRecordSearch;
  if (els.pathLabel) els.pathLabel.hidden = tableMode;
  if (els.datasetBar) els.datasetBar.hidden = !datasetMode;
  [
    els.datasetFilter,
    els.datasetJump,
    els.datasetGoBtn,
    els.datasetResetBtn,
  ].forEach((control) => {
    if (control) control.disabled = !datasetMode || state.showRaw;
  });
}

/** Enable or disable viewer controls based on active file availability. */
function syncViewerControlsEnabled() {
  const lf = getActiveFile();
  const hasFile = Boolean(lf);
  if (els.modeSelect) els.modeSelect.disabled = !hasFile;

  els.searchInput.disabled = !hasFile;
  els.includeCollapsedToggle.disabled = !hasFile;
  els.pathToggle.disabled = !hasFile;
  els.rawToggle.disabled = !hasFile;
  els.matchModeViewer.disabled = !hasFile;

  // recordSelect will be enabled in renderViewer if there are multiple records
  els.recordSelect.disabled = true;

  // Global Search enable/disable
  syncGlobalSearchEnabled();
}

/** @returns {LoadedFile|null} */
function getActiveFile() {
  if (state.activeFileId == null) return null;
  return state.files.find((f) => f.id === state.activeFileId) || null;
}

/** Clear all loaded files and reset UI. */
function clearAll() {
  state.files = [];
  state.activeFileId = null;
  state.selectedRecordIndexByFileId = {};
  state.recordFilterByFileId = {};
  state.viewModeByFileId = {};
  state.datasetUiByFileId = {};
  state.tableUiByFileId = {};

  state.searchQuery = '';
  setSearchMatchMode('or');
  state.includeCollapsedInSearch = false;
  state.showPaths = false;
  state.showRaw = false;

  state.globalSearch.query = '';
  state.globalSearch.results = [];
  state.globalSearch.isOpen = false;

  // Clear Global Search UI inputs and close the panel
  if (els.globalSearchInput) els.globalSearchInput.value = '';
  if (els.globalSearchResults) els.globalSearchResults.innerHTML = '';
  renderGlobalSearch();

  // Put the viewer controls back to how they look on a fresh load
  els.includeCollapsedToggle.checked = false;
  els.pathToggle.checked = false;
  els.rawToggle.checked = false;
  els.searchInput.value = '';
  els.recordFilter.value = '';
  if (els.modeSelect) els.modeSelect.value = 'auto';
  // Dataset view relabels the record search
  els.searchInput.placeholder = RECORD_SEARCH_PLACEHOLDER;
  applyViewerMode(false);
  if (els.datasetFilter) els.datasetFilter.value = '';
  if (els.datasetJump) els.datasetJump.value = '';
  showErrorList(els.fileErrors, els.fileErrorList, []);

  els.recordSelect.innerHTML = `<option value="0">1</option>`;
  recordOptionsSource = null;

  els.recordSelect.disabled = true;

  renderFileList();
  renderViewer();
  syncViewerControlsEnabled();
}

/** Render file list panel. */
function renderFileList() {
  els.fileListActions.hidden = state.files.length === 0;

  // Announce the count, not the list. Selecting a file leaves it unchanged, and
  // the first, empty, page has nothing to announce.
  const count = state.files.length;
  let status = `${count} file${count === 1 ? '' : 's'} loaded`;
  if (!count) status = els.fileStatus.textContent ? 'No files loaded' : '';
  if (els.fileStatus.textContent !== status) {
    els.fileStatus.textContent = status;
  }

  if (state.files.length === 0) {
    els.fileList.innerHTML = `<div class="empty-state">No files loaded yet.</div>`;
    return;
  }

  // The list is rebuilt below, so note which item holds keyboard focus
  const focusedId = document.activeElement
    ?.closest('#fileList .file-item')
    ?.getAttribute('data-file-id');

  const html = state.files
    .map((f) => {
      const isActive = f.id === state.activeFileId;
      const modified = f.lastModified
        ? new Date(f.lastModified).toLocaleString()
        : 'Unknown';
      const size = formatBytes(f.size);

      return `
        <div class="file-item ${isActive ? 'active' : ''}" data-file-id="${
          f.id
        }" role="button" tabindex="0"${isActive ? ' aria-current="true"' : ''}>
          <div class="file-name" title="${escapeHtml(f.name)}">${escapeHtml(
            f.name,
          )}</div>
          <div class="file-meta">
            <span class="file-badge">Size: ${size}</span>
            <span class="file-badge">Modified: ${escapeHtml(modified)}</span>
            <span class="file-badge">Type: ${escapeHtml(f.recordType)}</span>
          </div>
          ${
            f.error
              ? `<div class="file-error">${escapeHtml(f.error)}</div>`
              : ''
          }
        </div>
      `;
    })
    .join('');

  els.fileList.innerHTML = html;
  if (focusedId) {
    els.fileList.querySelector(`[data-file-id="${focusedId}"]`)?.focus();
  }

  // Click/keyboard handlers for selecting a file
  els.fileList.querySelectorAll('.file-item').forEach((node) => {
    node.addEventListener('click', () => {
      const id = Number(node.getAttribute('data-file-id'));
      setActiveFile(id);
      renderFileList();
      renderViewer();
    });

    node.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const id = Number(node.getAttribute('data-file-id'));
        setActiveFile(id);
        renderFileList();
        renderViewer();
      }
    });
  });
}

// ===============================
// Global Search (left panel)
// ===============================

/**
 * Keep Global Search UI enabled/disabled based on whether we have any files.
 * Call this after addFiles(), clearAll(), and setActiveFile() when needed.
 */
function syncGlobalSearchEnabled() {
  const hasFiles = state.files.length > 0;
  if (els.globalSearchInput) els.globalSearchInput.disabled = !hasFiles;
  if (els.globalSearchClearBtn) els.globalSearchClearBtn.disabled = !hasFiles;
  els.matchModeGlobal.disabled = !hasFiles;
}

/**
 * Render the Global Search panel (open/closed) and results.
 */
function renderGlobalSearch() {
  if (
    !els.globalSearchPanel ||
    !els.globalSearchToggle ||
    !els.globalSearchMeta ||
    !els.globalSearchAction
  )
    return;

  const open = Boolean(state.globalSearch.isOpen);
  els.globalSearchToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  els.globalSearchPanel.hidden = !open;
  els.globalSearchAction.textContent = open ? 'Close' : 'Open';

  // Meta text. Commas alone are not a search.
  const q = parseSearchTerms(state.globalSearch.query).length > 0;
  const results = Array.isArray(state.globalSearch.results)
    ? state.globalSearch.results
    : [];
  const count = results.length;
  const cutOff = count > GLOBAL_SEARCH_MAX_RESULTS;

  if (!open) {
    els.globalSearchMeta.textContent = '';
    els.globalSearchStatus.textContent = '';
    return;
  }

  if (!q) {
    els.globalSearchMeta.textContent = 'Type to search';
  } else if (cutOff) {
    els.globalSearchMeta.textContent = `First ${GLOBAL_SEARCH_MAX_RESULTS} results`;
  } else {
    els.globalSearchMeta.textContent = `${count} result${
      count === 1 ? '' : 's'
    }`;
  }

  // Announce a short count rather than the whole result list
  let status = '';
  if (q) {
    status = count
      ? els.globalSearchMeta.textContent
      : 'No matches found';
  }
  els.globalSearchStatus.textContent = status;

  // Render results list
  if (!els.globalSearchResults) return;

  if (!q) {
    els.globalSearchResults.innerHTML =
      '<div class="global-hit-empty">Searches across all uploaded JSON files, including Dataset rows.</div>';
    return;
  }

  if (!count) {
    els.globalSearchResults.innerHTML =
      '<div class="global-hit-empty">No matches found.</div>';
    return;
  }

  const notice = cutOff
    ? `<div class="global-hit-empty">Showing the first ${GLOBAL_SEARCH_MAX_RESULTS} matching records and rows. Later files may not appear. Make the search more specific.</div>`
    : '';

  const html = results
    .slice(0, GLOBAL_SEARCH_MAX_RESULTS)
    .map((r) => {
      const kind = r.kind === 'dataset' ? 'Dataset row' : 'Record';
      const preview = r.hitPreview ? escapeHtml(r.hitPreview) : '';
      const path = r.hitPath ? escapeHtml(r.hitPath) : '';

      return `
        <div class="global-hit" role="button" tabindex="0"
             data-global-hit="true"
             data-file-id="${r.fileId}"
             data-kind="${escapeHtml(r.kind)}"
             data-record-index="${r.recordIndex ?? ''}"
             data-row-index="${r.rowIndex ?? ''}">
          <div class="global-hit-top">
            <div class="global-hit-file" title="${escapeHtml(
              r.fileName,
            )}">${escapeHtml(r.fileName)}</div>
            <div class="global-hit-kind">${kind}</div>
          </div>
          <div class="global-hit-label">${escapeHtml(r.label || '')}</div>
          <div class="global-hit-preview">${
            path ? `<span>${path}:</span> ` : ''
          }${preview}</div>
        </div>
      `;
    })
    .join('');

  els.globalSearchResults.innerHTML = notice + html;

  // Click + keyboard open
  els.globalSearchResults
    .querySelectorAll('[data-global-hit="true"]')
    .forEach((el) => {
      el.addEventListener('click', () => onGlobalHitActivate(el));
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onGlobalHitActivate(el);
        }
      });
    });
}

/**
 * Open a clicked global search hit and jump to the right record/row.
 * @param {Element} el
 */
function onGlobalHitActivate(el) {
  const fileId = Number(el.getAttribute('data-file-id'));
  if (!Number.isFinite(fileId)) return;

  const kind = el.getAttribute('data-kind');
  const recordIndex = Number(el.getAttribute('data-record-index'));
  const rowIndex = Number(el.getAttribute('data-row-index'));

  setActiveFile(fileId);

  // A result points into the formatted view, not the raw file
  state.showRaw = false;
  els.rawToggle.checked = false;

  if (kind === 'dataset' && Number.isFinite(rowIndex)) {
    // Force Dataset mode for this file and jump to that row
    state.viewModeByFileId[fileId] = 'dataset';

    if (!state.datasetUiByFileId[fileId]) {
      state.datasetUiByFileId[fileId] = {
        filter: '',
        jumpIndex: null,
        lastJumpInput: '',
      };
    }

    state.datasetUiByFileId[fileId].jumpIndex = rowIndex;
    state.datasetUiByFileId[fileId].lastJumpInput = String(rowIndex + 1);
    state.datasetUiByFileId[fileId].carryToRecords = true;
  } else {
    // Records mode and record selection
    state.viewModeByFileId[fileId] = 'records';
    state.selectedRecordIndexByFileId[fileId] = Number.isFinite(recordIndex)
      ? recordIndex
      : 0;
    // The record must be in the dropdown, so no filter may leave it out
    state.recordFilterByFileId[fileId] = '';

    // The clicked record wins over a jump not yet carried over
    const dsEntry = state.datasetUiByFileId[fileId];
    if (dsEntry) dsEntry.carryToRecords = false;
  }

  // The record search takes over the query. Dataset mode clears it again, as it
  // has no record search.
  const query = state.globalSearch.query || '';
  state.searchQuery = query;
  els.searchInput.value = query;

  renderFileList();
  renderViewer();

  const rows = revealMatch(query);
  if (kind !== 'dataset') return;

  rows.forEach((row) => {
    row.classList.add('is-hit');
    highlightTextInElement(
      row.querySelector(':scope > .v'),
      parseSearchTerms(query),
      false,
    );
  });
}

/**
 * Open whatever is closed around the first value that holds a term, and scroll
 * to it. In "And" mode this is done for every term, so that the record search
 * finds them all on screen.
 * @param {string} query
 * @returns {Element[]} the rows whose value holds a term
 */
function revealMatch(query) {
  const terms = parseSearchTerms(query);
  if (!terms.length) return [];
  buildAllLazy(els.viewer);

  const valueHolds = (row, term) =>
    Array.from(row.querySelector(':scope > .v').childNodes)
      .filter((node) => !node.classList?.contains('path-hint'))
      .some((node) => node.textContent.toLowerCase().includes(term));

  // Only rows holding a value of their own, not the rows around nested ones
  const rows = Array.from(els.viewer.querySelectorAll('.kv')).filter((row) => {
    const value = row.querySelector(':scope > .v');
    if (!value || value.querySelector('.kv, [data-value-collapsible]')) {
      return false;
    }
    return terms.some((term) => valueHolds(row, term));
  });
  if (!rows.length) return rows;

  const targets =
    state.searchMatchMode === 'and'
      ? terms.map((term) => rows.find((row) => valueHolds(row, term)))
      : [rows[0]];
  targets.filter(Boolean).forEach(openAround);
  rows[0].scrollIntoView({ block: 'center' });
  return rows;
}

/**
 * Open every closed section and value around an element, itself included.
 * @param {Element} target inside the viewer
 */
function openAround(target) {
  for (let el = target; el !== els.viewer; el = el.parentElement) {
    if (el.dataset.open !== 'false') continue;
    el.querySelector('.card-header-button, [data-toggle-value]')?.click();
  }
}

/**
 * Open whatever hides a term found in the labels and values of the given rows.
 * @param {Element[]} rows
 * @param {string[]} terms from parseSearchTerms
 */
function openMatches(rows, terms) {
  rows.forEach((row) => {
    getTextNodes(row, false).forEach((node) => {
      const parent = node.parentElement;
      // Not the words on the Show/Hide buttons themselves
      if (parent.closest('button')) return;
      const text = node.nodeValue.toLowerCase();
      if (terms.some((term) => text.includes(term))) openAround(parent);
    });
  });
}

/**
 * Global search across all uploaded files.
 * Includes Dataset rows (large flat arrays) and Records (everything else).
 * Returns at most one result past GLOBAL_SEARCH_MAX_RESULTS, so the caller
 * can tell that there are more.
 * @param {string} query
 */
function globalSearchAll(query) {
  const terms = parseSearchTerms(query);
  if (!terms.length) return [];

  const results = [];

  for (const lf of state.files) {
    if (!lf || lf.error || lf.json == null) continue;

    const json = lf.json;

    // If it looks like a dataset, search rows as dataset hits
    if (isLargeFlatArrayDataset(json)) {
      const arr = /** @type {any[]} */ (json);
      for (let rowIndex = 0; rowIndex < arr.length; rowIndex++) {
        const row = arr[rowIndex];
        const hit = findFirstHit(row, terms);
        if (!hit) continue;

        results.push({
          kind: 'dataset',
          fileId: lf.id,
          fileName: lf.name,
          rowIndex,
          label: `Row ${rowIndex + 1}`,
          hitPath: hit.path,
          hitPreview: hit.preview,
        });

        if (results.length > GLOBAL_SEARCH_MAX_RESULTS) return results;
      }
      continue;
    }

    // Otherwise treat it as Records (extractRecords handles arrays, containers, and single objects)
    const pack = extractRecords(json);
    const records = (pack && pack.records) || [];
    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      const hit = findFirstHit(rec, terms);
      if (!hit) continue;

      results.push({
        kind: 'record',
        fileId: lf.id,
        fileName: lf.name,
        recordIndex: i,
        label: safeBuildLabel(lf.recordType, rec, i),
        hitPath: hit.path,
        hitPreview: hit.preview,
      });

      if (results.length > GLOBAL_SEARCH_MAX_RESULTS) return results;
    }
  }

  return results;
}

/**
 * Build a record label safely (never crash global search).
 * @param {RecordType} recordType
 * @param {any} rec
 * @param {number} idx
 */
function safeBuildLabel(recordType, rec, idx) {
  try {
    const template = getTemplateForRecord(rec)?.templateObj ?? null;
    return buildRecordLabel(recordType, rec, idx, template);
  } catch {
    return `Record ${idx + 1}`;
  }
}

/**
 * Find the first value in an object/array tree that holds a term, if the tree
 * as a whole matches: any term in "Or" mode, every term (in any values) in
 * "And" mode. Stops reading as soon as the answer is known.
 * @param {any} obj
 * @param {string[]} terms from parseSearchTerms
 * @returns {{ path: string, preview: string } | null}
 */
function findFirstHit(obj, terms) {
  function clip(s, max = 90) {
    const str = String(s);
    return str.length > max ? str.slice(0, max - 1) + '…' : str;
  }

  const needAll = state.searchMatchMode === 'and';
  const missing = new Set(terms);
  let first = null;

  // A list of values still to read instead of recursion, which very deeply
  // nested data would overflow. Children go on in reverse to be read in order.
  const pending = [[obj, '']];

  while (pending.length) {
    const [v, path] = pending.pop();
    if (v == null) continue;

    const t = typeof v;

    if (t === 'string' || t === 'number' || t === 'boolean') {
      const lower = String(v).toLowerCase();
      for (const term of missing) {
        if (!lower.includes(term)) continue;
        first ??= { path, preview: t === 'string' ? clip(v) : String(v) };
        if (!needAll) return first;
        missing.delete(term);
      }
      if (!missing.size) return first;
    } else if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) {
        pending.push([v[i], `${path}[${i}]`]);
      }
    } else if (t === 'object') {
      const keys = Object.keys(v);
      for (let i = keys.length - 1; i >= 0; i--) {
        const k = keys[i];
        pending.push([v[k], path ? `${path}.${k}` : k]);
      }
    }
  }

  return null;
}

/**
 * Positions of the records whose values match the terms, in order. Reads
 * values only, like Global search, so the two agree.
 * @param {any[]} records
 * @param {string[]} terms from parseSearchTerms
 * @returns {number[]}
 */
function findMatchingRecordIndexes(records, terms) {
  const found = [];
  records.forEach((rec, i) => {
    if (findFirstHit(rec, terms)) found.push(i);
  });
  return found;
}

/**
 * What the multi-record dropdown was built from, or null when it lists
 * something else. Labels depend on the file, the templates and the
 * all-records filter, and building them takes a while for a file with many
 * records.
 * @type {{ file: LoadedFile, templateId: string|null, templateCount: number, filter: string } | null}
 */
let recordOptionsSource = null;

/** Render main viewer based on active file and toggle state. */
function renderViewer() {
  state.recordFilterTerms = [];
  // A redraw replaces every body that was waiting to be built
  lazyBuilders.clear();
  els.searchStatus.textContent = '';
  // Before the no-file return: clearing files also leaves Raw JSON view
  syncTemplateControlsEnabled();

  const lf = getActiveFile();

  if (!lf) {
    els.viewerTitle.textContent = 'No file selected';
    els.viewerMeta.textContent = '';
    els.viewer.innerHTML = NO_FILE_HTML;
    return;
  }

  els.viewerTitle.textContent = lf.name;
  if (els.modeSelect) {
    const userMode = state.viewModeByFileId?.[lf.id] || 'auto';
    els.modeSelect.value = userMode;

    // Dataset mode reads a top-level array, so it cannot be chosen otherwise
    const datasetOption = els.modeSelect.querySelector('option[value="dataset"]');
    if (datasetOption) datasetOption.disabled = !Array.isArray(lf.json);
  }

  // Build record list and populate record selector if needed
  const parsedOk = !lf.error && lf.json != null;
  const userMode = state.viewModeByFileId?.[lf.id] || 'auto';
  const autoDataset = parsedOk && isLargeFlatArrayDataset(lf.json);

  const datasetMode =
    parsedOk &&
    Array.isArray(lf.json) &&
    (userMode === 'dataset'
      ? true
      : userMode === 'records' || userMode === 'table'
        ? false
        : autoDataset);

  // Records search is not applicable in Dataset Mode (dataset has its own filter)
  if (els.searchInput) {
    els.searchInput.disabled = datasetMode || state.showRaw;

    if (datasetMode) {
      // Clear any record-search state so we don't show stale highlights
      state.searchQuery = '';
      els.searchInput.value = '';
      els.searchInput.placeholder = DATASET_SEARCH_PLACEHOLDER;
    } else {
      els.searchInput.placeholder = RECORD_SEARCH_PLACEHOLDER;
    }
  }

  // Include-collapsed is only relevant for record searching
  if (els.includeCollapsedToggle) {
    els.includeCollapsedToggle.disabled = datasetMode || state.showRaw;

    if (datasetMode) {
      state.includeCollapsedInSearch = false;
      els.includeCollapsedToggle.checked = false;
    }
  }

  // Table mode is only ever the user's choice, and suits arrays and objects
  const tableMode = !lf.error && userMode === 'table';

  applyViewerMode(datasetMode, tableMode);

  if (lf.error) {
    els.viewerMeta.textContent =
      'This file has errors. Raw view may still show what was read.';
  } else {
    const mode = tableMode ? 'Table' : datasetMode ? 'Dataset' : 'Records';
    const autoText = userMode === 'auto' ? ' (auto)' : '';
    const templateText = datasetMode ? ' · templates not applied' : '';
    const { records, sourcePath } = extractRecords(lf.json);
    const countText =
      records && records.length > 1 ? ` • Records: ${records.length}` : '';
    const fromText =
      sourcePath && sourcePath !== '$' ? ` • From: ${sourcePath}` : '';
    els.viewerMeta.textContent = `Mode: ${mode}${autoText}${templateText} • Type: ${lf.recordType}${countText}${fromText}`;
  }

  // Raw JSON has no field paths to show, and no mode or template changes it
  els.pathToggle.disabled = state.showRaw;
  if (els.modeSelect) els.modeSelect.disabled = state.showRaw;

  // Only the multi-record branch below turns the all-records filter on
  els.recordFilter.disabled = true;
  els.recordFilterStatus.textContent = '';

  // If raw toggle is on, always show raw (even if parse failed).
  if (state.showRaw) {
    els.recordSelect.disabled = true;
    const raw = lf.text || '';
    const highlight = raw.length <= RAW_HIGHLIGHT_MAX_CHARS;
    const note = highlight
      ? ''
      : `<p class="raw-note">Syntax highlighting is off for files over ${RAW_HIGHLIGHT_MAX_CHARS / 1024} KB.</p>`;

    els.viewer.innerHTML = `
  ${note}
  <pre class="raw-json language-json"><code class="language-json">${escapeHtml(
    raw,
  )}</code></pre>
`;

    if (highlight) highlightJsonIn(els.viewer);
    return;
  }

  // The table shows every record at once, so the record dropdown, templates and
  // record search below do not apply to it
  if (tableMode) {
    els.recordSelect.disabled = true;
    showTableView(lf.id, extractRecords(lf.json).records);
    return;
  }

  let records = [];

  if (parsedOk) {
    const extracted = extractRecords(lf.json);
    records = extracted.records || [];

    if (datasetMode) {
      // Dataset mode: record picker is not used
      els.recordSelect.disabled = true;

      // Treat the dataset as a single "record" for internal flow
      records = [lf.json];
    } else {
      // A row jumped to in Dataset mode becomes the selected record. This
      // happens once, so that later picks in the dropdown are kept.
      const dsEntry = state.datasetUiByFileId[lf.id];
      if (
        dsEntry?.carryToRecords &&
        Number.isFinite(dsEntry.jumpIndex) &&
        records.length
      ) {
        state.selectedRecordIndexByFileId[lf.id] = clamp(
          dsEntry.jumpIndex,
          0,
          records.length - 1,
        );
        state.recordFilterByFileId[lf.id] = '';
        dsEntry.carryToRecords = false;
      }

      const hasMany = records.length > 1;
      els.recordSelect.disabled = !hasMany;

      if (hasMany) {
        // The all-records filter narrows the list. With no text, or no match,
        // every record is listed.
        const filterText = state.recordFilterByFileId[lf.id] || '';
        const terms = parseSearchTerms(filterText);
        const matches = terms.length
          ? findMatchingRecordIndexes(records, terms)
          : [];
        // What the list depends on, for the rebuild check below
        const filterKey = `${state.searchMatchMode}:${terms.join(',')}`;
        const listed = matches.length ? matches : records.map((_, i) => i);
        state.recordFilterTerms = matches.length ? terms : [];

        els.recordFilter.disabled = false;
        if (els.recordFilter.value.trim() !== filterText) {
          els.recordFilter.value = filterText;
        }
        if (!terms.length) {
          els.recordFilterStatus.textContent = '';
        } else if (matches.length) {
          els.recordFilterStatus.textContent = `${matches.length} of ${records.length} records`;
        } else {
          els.recordFilterStatus.textContent = 'No records match';
        }

        const currentIdx = state.selectedRecordIndexByFileId[lf.id] ?? 0;
        let safeIdx = clamp(currentIdx, 0, records.length - 1);
        // A record the filter leaves out cannot stay selected
        if (!listed.includes(safeIdx)) safeIdx = listed[0];
        state.selectedRecordIndexByFileId[lf.id] = safeIdx;

        // The file is compared as an object, since ids restart after Clear
        // files. The template count is there because loading a template does
        // not redraw the viewer.
        const built = recordOptionsSource;
        if (
          built?.file !== lf ||
          built.templateId !== state.activeTemplateId ||
          built.templateCount !== state.templates.length ||
          built.filter !== filterKey
        ) {
          // Multi-record labels: template-aware + match-aware. Each keeps its
          // number in the whole file, not its place in the filtered list.
          els.recordSelect.innerHTML = listed
            .map((i) => {
              const rec = records[i];
              const resolved = getTemplateForRecord(rec);
              const tplForThisRecord = resolved ? resolved.templateObj : null;

              const label = buildRecordLabel(
                lf.recordType,
                rec,
                i,
                tplForThisRecord,
              );
              return `<option value="${i}">${escapeHtml(label)}</option>`;
            })
            .join('');

          recordOptionsSource = {
            file: lf,
            templateId: state.activeTemplateId,
            templateCount: state.templates.length,
            filter: filterKey,
          };
        }

        els.recordSelect.value = String(safeIdx);
      } else {
        // Single-record label: template-aware + match-aware
        const firstRecord = records[0] || lf.json;

        const resolved = getTemplateForRecord(firstRecord);
        const tplForThisRecord = resolved ? resolved.templateObj : null;

        const label = buildRecordLabel(
          lf.recordType,
          firstRecord,
          0,
          tplForThisRecord,
        );

        els.recordFilter.value = '';
        els.recordSelect.innerHTML = `<option value="0">${escapeHtml(
          label,
        )}</option>`;
        recordOptionsSource = null;
      }
    }
  } else {
    els.recordSelect.disabled = true;
    els.recordFilter.value = '';
    els.recordSelect.innerHTML = `<option value="0">Record 1</option>`;
    recordOptionsSource = null;
  }

  if (lf.error) {
    els.viewer.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Error</h3>
          <div class="chevron">!</div>
        </div>
        <div class="card-body">
          <div class="field">
            <div class="field-label">Problem</div>
            <div class="field-value">${escapeHtml(lf.error)}</div>
          </div>
          <div class="field">
            <div class="field-label">Tip</div>
            <div class="field-value">Flip on "Raw JSON" to see the file contents.</div>
          </div>
        </div>
      </div>
    `;
    return;
  }

  if (datasetMode && Array.isArray(lf.json)) {
    // Ensure state exists
    if (!state.datasetUiByFileId[lf.id]) {
      state.datasetUiByFileId[lf.id] = {
        filter: '',
        jumpIndex: null,
        lastJumpInput: '',
      };
    }

    // Restore UI values (so switching modes doesn't wipe what the user typed)
    const dsEntry = state.datasetUiByFileId[lf.id];
    // Written only when it differs, so a space typed between words stays
    if (
      els.datasetFilter &&
      els.datasetFilter.value.trim() !== (dsEntry.filter || '')
    ) {
      els.datasetFilter.value = dsEntry.filter || '';
    }
    if (els.datasetJump) {
      els.datasetJump.value =
        dsEntry.lastJumpInput ||
        (Number.isFinite(dsEntry.jumpIndex)
          ? String(dsEntry.jumpIndex + 1)
          : '');
    }

    els.viewer.innerHTML = renderDatasetView(lf.json, lf.id);
  } else {
    // Read the selection after it has been synced above
    const recordIndex = state.selectedRecordIndexByFileId[lf.id] ?? 0;
    const activeRecord = records.length
      ? records[clamp(recordIndex, 0, records.length - 1)]
      : lf.json;

    // Null when no template is selected or none matches this record
    const resolved = getTemplateForRecord(activeRecord, datasetMode);
    const tplForThisRecord = resolved ? resolved.templateObj : null;

    const note = recordTemplateNote(activeRecord, resolved);

    els.viewer.innerHTML =
      (note ? `<p class="template-source">${escapeHtml(note)}</p>` : '') +
      renderRecordView(lf.recordType, activeRecord, tplForThisRecord);
  }

  // Wire collapsible handlers inside the viewer
  wireViewerInteractions();

  // Syntax highlight any JSON blocks (expanded arrays/objects, etc.)
  highlightJsonIn(els.viewer);

  // Re-apply the record search to the new content
  applySearchToViewer();
}

/**
 * Try to detect the record type for a loaded JSON payload.
 * Handles:
 * - single object
 * - array of objects
 * - wrapper object with an array inside (Issues, Items, Results, Data, etc.)
 * @param {any} json
 * @returns {RecordType}
 */
function detectRecordType(json) {
  const { records } = extractRecords(json);

  // No records found (or record is not an object we can inspect)
  if (!records || records.length === 0) return 'Generic';

  // Mixed types are labeled Generic
  const types = new Set(records.map((r) => detectRecordTypeFromObject(r)));
  if (types.size === 1)
    return /** @type {RecordType} */ (types.values().next().value);

  return 'Generic';
}

/**
 * Extract a list of “records” from common API response shapes.
 *
 * Supported shapes:
 * - Array payload: records = array (objects only)
 * - Object payload: tries to find an inner array under common keys (data/items/results/records)
 *   otherwise treats the object itself as a single record: records = [object]
 *
 * Returns:
 * - records: array of objects (best effort)
 * - sourcePath: a simple JSONPath-ish hint (best effort), used for UI messaging/debugging
 *
 * @param {any} json
 * @returns {{ records: any[], sourcePath: string|null }}
 */
function extractRecords(json) {
  // Array payload: most common for list endpoints
  if (Array.isArray(json)) {
    return {
      records: json.filter((x) => x && typeof x === 'object'),
      sourcePath: '$',
    };
  }

  // Single object payload
  if (json && typeof json === 'object') {
    // Look for likely array containers first.
    // Add to this list anytime you see new API shapes.
    const candidateKeys = [
      'items',
      'results',
      'data',
      'value',
      'records',
      'issues',
      'rfis',
      'submittals',
      'Issues',
      'RFIs',
      'Submittals',
      'Items',
      'Results',
      'Data',
      'Value',
      'Records',
    ];

    for (const key of candidateKeys) {
      if (Array.isArray(json[key])) {
        const arr = json[key].filter((x) => x && typeof x === 'object');
        return { records: arr, sourcePath: `$.${key}` };
      }
    }

    // If no obvious array container, treat the object itself as a single record.
    return { records: [json], sourcePath: '$' };
  }

  // Anything else (string, number, null, etc.)
  return { records: [], sourcePath: null };
}

// ===============================
// Dataset helpers
// ===============================

function isLargeFlatArrayDataset(json) {
  if (!Array.isArray(json)) return false;

  // Only treat bigger arrays as “dataset candidates”
  if (json.length < 80) return false;

  // Sample some objects
  const sample = json
    .filter((x) => x && typeof x === 'object' && !Array.isArray(x))
    .slice(0, 25);

  if (sample.length < 10) return false;

  // How consistent are keys?
  const keySets = sample.map((o) => new Set(Object.keys(o)));
  const allKeys = new Set();
  keySets.forEach((s) => s.forEach((k) => allKeys.add(k)));

  if (allKeys.size === 0) return false;

  let commonCount = 0;
  for (const k of allKeys) {
    let hits = 0;
    for (const s of keySets) if (s.has(k)) hits++;
    if (hits / keySets.length >= 0.6) commonCount++;
  }

  const commonRatio = commonCount / allKeys.size;

  // How “flat” are the values? (primitive-heavy)
  let totalVals = 0;
  let nestedVals = 0;

  for (const o of sample) {
    for (const k of Object.keys(o)) {
      totalVals++;
      const v = o[k];
      if (v && typeof v === 'object') nestedVals++;
    }
  }

  const nestedRatio = totalVals ? nestedVals / totalVals : 1;

  return commonRatio >= 0.25 && nestedRatio <= 0.25;
}

function rowMatchesFilter(row, filter) {
  const terms = parseSearchTerms(filter);
  if (!terms.length) return true;
  if (!row || typeof row !== 'object') return false;

  // Identity fields, which are searched even when they are not plain values
  const texts = [
    pickFirst(row, ['Id', 'id', 'ID']),
    pickFirst(row, ['Number', 'number', 'No', 'no', 'code', 'Code']),
    pickFirst(row, ['Title', 'title', 'Name', 'name', 'Subject', 'subject']),
    pickFirst(row, ['Status', 'status']),
    pickFirst(row, ['Type', 'type']),
  ]
    .filter((v) => v != null)
    .map((v) => toText(v).toLowerCase());

  // Plus primitive fields only (avoid stringify the whole thing)
  for (const v of Object.values(row)) {
    const t = typeof v;
    if (t === 'string' || t === 'number' || t === 'boolean') {
      texts.push(String(v).toLowerCase());
    }
  }

  return textsMatch(texts, terms);
}

function buildDatasetSummary(arr) {
  if (!Array.isArray(arr)) return null;

  const total = arr.length;
  const sample = arr
    .filter((x) => x && typeof x === 'object' && !Array.isArray(x))
    .slice(0, 30);

  const objectRows = sample.length;

  // Common keys hint (reuses existing helper)
  const commonKeys = commonKeysFromArrayOfObjects(sample, 6);

  // Lightweight nesting hint (sample only)
  let totalFields = 0;
  let nestedFields = 0;

  for (const row of sample) {
    for (const k of Object.keys(row)) {
      totalFields++;
      const v = row[k];
      if (v && typeof v === 'object') nestedFields++;
    }
  }

  const nestedRatio = totalFields ? nestedFields / totalFields : 0;
  const shapeHint =
    nestedRatio <= 0.15
      ? 'Mostly flat (table-like)'
      : nestedRatio <= 0.35
        ? 'Some nested fields'
        : 'Nested-heavy rows';

  return {
    total,
    objectRows,
    sampleSize: sample.length,
    commonKeys,
    nestedRatio,
    shapeHint,
  };
}

function renderDatasetSummaryCard(arr) {
  const s = buildDatasetSummary(arr);
  if (!s) return '';

  const keyHint = s.commonKeys.length
    ? s.commonKeys.join(', ')
    : '(none found)';
  const nestedPct = `${Math.round(s.nestedRatio * 100)}%`;

  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Dataset summary</h3>
        <div class="chevron">Hint</div>
      </div>
      <div class="card-body">
        ${renderKV('Rows', s.total)}
        ${renderKV(
          'Sampled rows',
          `${s.sampleSize} (object rows: ${s.objectRows})`,
        )}
        ${renderKV(
          'Shape',
          `${s.shapeHint} • Nested fields (sample): ${nestedPct}`,
        )}
        ${renderKV('Common keys (sample)', keyHint)}
      </div>
    </div>
  `;
}

function renderDatasetView(arr, lfId) {
  const entry = state.datasetUiByFileId[lfId] || {
    filter: '',
    jumpIndex: null,
  };
  const filter = entry.filter || '';
  const jumpIndex = Number.isFinite(entry.jumpIndex) ? entry.jumpIndex : null;

  // Jump mode: show a single row (no paging, no drama)
  if (jumpIndex != null) {
    const safe = clamp(jumpIndex, 0, arr.length - 1);
    const item = arr[safe];

    const requestedLabel = entry.lastJumpInput
      ? entry.lastJumpInput
      : String(jumpIndex + 1);
    const outOfRange = jumpIndex < 0 || jumpIndex > arr.length - 1;

    const jumpNote = outOfRange
      ? `<div class="array-note">Row ${escapeHtml(
          requestedLabel,
        )} is out of range (valid: 1–${arr.length}). Showing Row ${
          safe + 1
        } instead.</div>`
      : '';

    const summaryCard = renderDatasetSummaryCard(arr);

    return `
    ${summaryCard}
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Row ${safe + 1} of ${arr.length}</h3>
        <div class="chevron">Dataset</div>
      </div>
      <div class="card-body">
        ${jumpNote}
        ${renderObjectAsKv(item, `$[${safe}]`)}
      </div>
    </div>
  `;
  }

  // Filtered list mode (capped)
  const indexed = arr.map((row, idx) => ({ row, idx }));
  const matches = filter
    ? indexed.filter(({ row }) => rowMatchesFilter(row, filter))
    : indexed;

  const HARD_MAX = 80; // list cap for dataset mode (separate from generic arrays)
  const show = matches.slice(0, HARD_MAX);

  const meta =
    matches.length > show.length
      ? `Showing ${show.length} of ${matches.length} ${filter ? 'matching rows' : 'rows'} (dataset has ${arr.length})`
      : `Showing ${show.length} rows (dataset has ${arr.length})`;

  const note =
    matches.length > HARD_MAX
      ? `<div class="array-note">
         Showing the first ${HARD_MAX} rows for performance.
         Use the filter or jump to a specific row to explore the rest.
       </div>`
      : '';

  const cards = show.map(({ row, idx }) => {
    return renderArrayItem(arr, row, idx);
  });

  const summaryCard = renderDatasetSummaryCard(arr);

  const none =
    filter && !matches.length
      ? `<p class="table-no-match">No rows match</p>`
      : '';

  return `
    ${summaryCard}
    <div class="array-meta-row">
      <div class="array-meta">${escapeHtml(meta)}</div>
    </div>
    ${note}
    ${none}
    <div class="array-list">
      ${cards.join('')}
    </div>
  `;
}

/**
 * Detect record type for a single object record.
 * Uses:
 * - explicit "type/entity/resource" string hints if present
 * - otherwise key-based heuristics
 * @param {any} obj
 * @returns {RecordType}
 */
function detectRecordTypeFromObject(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return 'Generic';

  // 1) Explicit hint fields (string values)
  const hint = firstString(obj, [
    'type',
    'Type',
    'entity',
    'Entity',
    'resource',
    'Resource',
    'recordType',
    'RecordType',
  ]);
  if (hint) {
    const norm = hint.toLowerCase();
    if (norm.includes('issue')) return 'Issue';
    if (norm === 'rfi' || norm.includes('request for information'))
      return 'RFI';
    if (norm.includes('submittal')) return 'Submittal';
  }

  // 2) Shape sniffing (heuristics)
  const has = (k) => Object.prototype.hasOwnProperty.call(obj, k);

  // Issue signals
  const issueSignals =
    (has('Title') || has('title')) &&
    (has('Status') || has('status')) &&
    (has('Priority') || has('priority')) &&
    (has('AssignedTo') || has('assignedTo') || has('Author') || has('author'));

  const issueExtraSignals =
    has('Viewpoints') ||
    has('viewpoints') ||
    has('Disciplines') ||
    has('disciplines') ||
    has('History') ||
    has('history');

  if (issueSignals && issueExtraSignals) return 'Issue';

  // RFI signals (common-ish naming patterns across systems)
  // We keep this broad, because RFI schemas vary wildly.
  const rfiSignals =
    hasAny(obj, ['Question', 'question', 'RfiQuestion', 'rfiQuestion']) ||
    hasAny(obj, ['Answer', 'answer', 'Response', 'response']) ||
    (hasAny(obj, ['BallInCourt', 'ballInCourt', 'DueDate', 'dueDate']) &&
      hasAny(obj, ['RfiNumber', 'rfiNumber', 'RfiId', 'rfiId']));

  if (rfiSignals) return 'RFI';

  // Submittal signals
  const submittalSignals =
    hasAny(obj, ['SpecSection', 'specSection', 'SpecificationSection']) ||
    hasAny(obj, ['Revision', 'revision', 'RevisionNumber']) ||
    hasAny(obj, [
      'SubmittalNumber',
      'submittalNumber',
      'SubmittalId',
      'submittalId',
    ]) ||
    // Procore/imported submittals often have these even when specSection is missing
    hasAny(obj, ['senderNumber', 'SenderNumber']) ||
    (hasAny(obj, ['originId', 'OriginId']) &&
      hasAny(obj, ['receivedVia', 'ReceivedVia'])) ||
    (hasAny(obj, [
      'ReviewStatus',
      'reviewStatus',
      'ReviewDate',
      'reviewDate',
    ]) &&
      hasAny(obj, ['DueDate', 'dueDate']));

  if (submittalSignals) return 'Submittal';

  return 'Generic';
}

/**
 * Return the first non-empty string found in obj for the given keys.
 * @param {any} obj
 * @param {string[]} keys
 * @returns {string|null}
 */
function firstString(obj, keys) {
  for (const k of keys) {
    if (
      obj &&
      typeof obj === 'object' &&
      typeof obj[k] === 'string' &&
      obj[k].trim()
    ) {
      return obj[k].trim();
    }
  }
  return null;
}

/**
 * True if any key exists on obj.
 * @param {any} obj
 * @param {string[]} keys
 */
function hasAny(obj, keys) {
  return keys.some((k) => Object.prototype.hasOwnProperty.call(obj, k));
}

function isUsablePrimitive(v) {
  if (v == null) return false;
  const t = typeof v;
  return t === 'string' || t === 'number' || t === 'boolean';
}

function pickFirstPrimitive(obj, keys) {
  const v = pickFirst(obj, keys);
  return isUsablePrimitive(v) ? v : null;
}

function pickIdLike(obj) {
  return pickFirstPrimitive(obj, [
    'Id',
    'id',
    'ID',
    'uid',
    'Uid',
    'GUID',
    'guid',
    'uuid',
    'UUID',
    'key',
    'Key',
  ]);
}

function pickCodeLike(obj) {
  return pickFirstPrimitive(obj, [
    'Number',
    'number',
    'No',
    'no',
    'code',
    'Code',
    'ref',
    'Ref',
    'reference',
    'Reference',
  ]);
}

function pickNameLike(obj) {
  return pickFirstPrimitive(obj, [
    'Title',
    'title',
    'Name',
    'name',
    'Subject',
    'subject',
    'Summary',
    'summary',
    'DisplayName',
    'displayName',
  ]);
}

function pickEmailLike(obj) {
  return pickFirstPrimitive(obj, ['Email', 'email', 'mail', 'Mail']);
}

function pickStatusLike(obj) {
  const v = pickFirst(obj, ['Status', 'status', 'State', 'state']);
  if (typeof v === 'string' && v.trim()) return v.trim();
  if (v && typeof v === 'object') {
    const n = pickFirstPrimitive(v, ['Name', 'name', 'Label', 'label']);
    if (n != null) return toText(n).trim();
  }
  return null;
}

function buildGenericIdentityLabel(obj, base) {
  if (!obj || typeof obj !== 'object') return base;

  const name = pickNameLike(obj);
  const email = pickEmailLike(obj);
  const code = pickCodeLike(obj);
  const id = pickIdLike(obj);
  const status = pickStatusLike(obj);

  // Deterministic: always build in the same order.
  // Goal: show something humans recognize first (name/email), then identifiers.
  let main = '';

  if (name) main = safeOneLine(name, 70);
  else if (email) main = safeOneLine(email, 70);
  else if (code != null) main = `#${safeOneLine(code, 40)}`;
  else if (id != null) main = `Id ${safeOneLine(id, 40)}`;
  else main = base;

  const bits = [main];

  // Add a second bit only if it adds real value and isn’t duplicative noise
  if (name && code != null) bits.push(`#${safeOneLine(code, 30)}`);
  else if (name && id != null) bits.push(`Id ${safeOneLine(id, 30)}`);
  else if (email && name) bits.push(safeOneLine(name, 40));
  else if (email && id != null) bits.push(`Id ${safeOneLine(id, 30)}`);
  else if (code != null && id != null) bits.push(`Id ${safeOneLine(id, 30)}`);

  // Status is useful, but keep it short
  if (status) bits.push(`(${safeOneLine(status, 22)})`);

  // Always include base at the end if main isn't already the base
  if (main !== base) bits.push(base);

  // Dedupe exact repeats
  const seen = new Set();
  const out = [];
  for (const b of bits) {
    const t = toText(b || '').trim();
    if (!t) continue;
    if (seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }

  return out.join(' • ');
}

/**
 * Build a human-friendly label for the record dropdown.
 * Template-aware:
 * - If a template with recordLabel.fields is active, use it first.
 * - Otherwise fall back to Issue/Generic heuristics.
 *
 * @param {RecordType} recordType
 * @param {any} record
 * @param {number} index
 * @param {any|null} activeTemplateObj  // pass template.template here
 */
function buildRecordLabel(recordType, record, index, activeTemplateObj) {
  const base = `Record ${index + 1}`;
  if (!record || typeof record !== 'object') return base;

  // 1) Template-driven labels (highest priority)
  const tplLabel = buildTemplateRecordLabel(activeTemplateObj, record, index);
  if (tplLabel) return tplLabel;

  // 2) Built-in Issue labels (v1 special-case)
  if (recordType === 'Issue') {
    const num = pickFirstPrimitive(record, ['Number', 'number']);
    const title = pickFirstPrimitive(record, [
      'Title',
      'title',
      'Name',
      'name',
    ]);
    const id = pickIdLike(record);
    const status = pickStatusLike(record);

    const t = title ? safeOneLine(title, 70) : '';
    const s = status ? safeOneLine(status, 22) : '';

    if (num != null && t) {
      return [`#${num}`, t, s ? `(${s})` : '', base]
        .filter(Boolean)
        .join(' • ');
    }
    if (num != null) {
      return [`#${num}`, s ? `(${s})` : '', base].filter(Boolean).join(' • ');
    }
    if (t && id != null) {
      return [t, `Id ${safeOneLine(id, 30)}`, s ? `(${s})` : '', base]
        .filter(Boolean)
        .join(' • ');
    }
    if (t) return [t, s ? `(${s})` : '', base].filter(Boolean).join(' • ');
    if (id != null)
      return [`Id ${safeOneLine(id, 30)}`, s ? `(${s})` : '', base]
        .filter(Boolean)
        .join(' • ');

    return base;
  }

  // 3) Generic fallback
  return buildGenericIdentityLabel(record, base);
}

/**
 * Build a label using template.recordLabel.fields.
 * Missing fields are skipped silently.
 *
 * @param {any|null} tpl
 * @param {any} record
 * @param {number} index
 * @returns {string}
 */
function buildTemplateRecordLabel(tpl, record, index) {
  if (!tpl || typeof tpl !== 'object') return '';

  const rl = tpl.recordLabel;
  if (!rl || typeof rl !== 'object') return '';

  const fields = Array.isArray(rl.fields) ? rl.fields : [];
  const fallback =
    typeof rl.fallback === 'string' && rl.fallback.trim()
      ? rl.fallback
      : `Record {n}`;

  const parts = [];

  for (const f of fields) {
    if (!f || typeof f !== 'object') continue;

    const path = toText(f.path || '').trim();
    if (!path) continue;

    const raw = getValueAtPath(record, path);
    if (raw == null) continue;

    // Only use primitives for labels (keeps dropdown readable)
    const t = typeof raw;
    if (t !== 'string' && t !== 'number' && t !== 'boolean') continue;

    let text = toText(raw).trim();
    if (!text) continue;

    // Optional: show only the last N characters (useful for VINs, GUIDs, long ids)
    if (Number.isFinite(f.lastChars)) {
      const n = Math.max(1, Math.floor(f.lastChars));
      if (text.length > n) text = text.slice(text.length - n);
    }

    const maxLen = Number.isFinite(f.maxLen)
      ? Math.max(1, Math.floor(f.maxLen))
      : 80;

    if (text.length > maxLen) text = `${text.slice(0, maxLen)}…`;

    const prefix = typeof f.prefix === 'string' ? f.prefix : '';
    const suffix = typeof f.suffix === 'string' ? f.suffix : '';

    parts.push(`${prefix}${text}${suffix}`);
  }

  if (parts.length) return parts.join('');

  // Fallback supports {n}
  return fallback.replaceAll('{n}', String(index + 1));
}

/**
 * ===============================
 * Templates (Apply + Render)
 * Records and Table mode (Dataset Mode must not use templates).
 * ===============================
 */

/**
 * Get a nested value from an object using a simple path.
 * Supported:
 * - Dot paths: "Status.Name"
 * - Bracket indexes: "Items[0].Title"
 * - Mixed: "Foo.Bar[2].Baz"
 *
 * Guardrails:
 * - No execution
 * - No wildcards
 * - No filters
 * - Missing path returns undefined
 *
 * @param {any} obj
 * @param {string} path
 * @returns {any}
 */
function getValueAtPath(obj, path) {
  if (!path || typeof path !== 'string') return undefined;
  if (obj == null) return undefined;

  // Tokenize: words between dots, and [number] indexes
  const tokens = [];
  const re = /[^.[\]]+|\[(\d+)\]/g;

  let m;
  while ((m = re.exec(path))) {
    if (m[0][0] === '[') {
      tokens.push(Number(m[1]));
    } else {
      tokens.push(m[0]);
    }
  }

  let cur = obj;
  for (const t of tokens) {
    if (cur == null) return undefined;

    if (typeof t === 'number') {
      if (!Array.isArray(cur)) return undefined;
      cur = cur[t];
      continue;
    }

    if (typeof cur !== 'object') return undefined;
    cur = cur[t];
  }

  return cur;
}

/* ------------------------------------------------------------
    Rendering (viewer, cards, formatting)
------------------------------------------------------------ */

/*
  Collapsed content is built the first time it is opened. Until then its body
  carries data-lazy="<id>", and the id leads to a function returning its HTML.
*/
const lazyBuilders = new Map();
let nextLazyId = 0;

// Each level of open panels makes the page slower to lay out and search
const MAX_NEST_LEVELS = 100;
const NEST_BODY_SELECTOR = '[data-collapsible-body], [data-value-body]';

/** How many panel bodies an element sits inside. */
function nestingLevel(el) {
  let level = 0;
  let body = el.parentElement?.closest(NEST_BODY_SELECTOR);
  while (body) {
    level++;
    body = body.parentElement?.closest(NEST_BODY_SELECTOR);
  }
  return level;
}

/**
 * Register a body to build later.
 * @param {() => string} buildHtml
 * @returns {string} the attribute to put on the empty body element
 */
function deferBody(buildHtml) {
  const id = String(++nextLazyId);
  lazyBuilders.set(id, buildHtml);
  return `data-lazy="${id}"`;
}

/**
 * Build a deferred body. Does nothing if the element is already built.
 * @param {Element} el
 */
function buildLazy(el) {
  const id = el.getAttribute('data-lazy');
  if (id == null) return;

  const buildHtml = lazyBuilders.get(id);
  el.removeAttribute('data-lazy');
  lazyBuilders.delete(id);
  if (!buildHtml) return;

  el.innerHTML =
    nestingLevel(el) < MAX_NEST_LEVELS
      ? buildHtml()
      : `<div class="empty-state">Nested more than ${MAX_NEST_LEVELS} levels deep. Turn on Raw JSON to see the rest.</div>`;
  wireViewerInteractions(el);
}

/**
 * Build everything still waiting under a root element. Built content can hold
 * more deferred bodies, so repeat until none are left.
 * @param {Element} root
 */
function buildAllLazy(root) {
  let pending = root.querySelectorAll('[data-lazy]');
  while (pending.length) {
    pending.forEach(buildLazy);
    pending = root.querySelectorAll('[data-lazy]');
  }
}

/**
 * The extra classes for a badge: the template's style, and for "status" a color
 * picked from the value.
 */
function badgeClasses(field, badgeText) {
  let styleClass = '';
  if (BADGE_STYLES.has(field.style)) {
    styleClass = ` badge-${field.style}`;
  }

  if (field && field.style === 'status') {
    const v = badgeText.toLowerCase();

    if (['open', 'active', 'available'].includes(v))
      styleClass += ' badge-status-open';
    else if (['in progress', 'working', 'processing', 'running'].includes(v))
      styleClass += ' badge-status-progress';
    else if (['pending', 'waiting', 'review'].includes(v))
      styleClass += ' badge-status-pending';
    else if (['closed', 'complete', 'done', 'resolved'].includes(v))
      styleClass += ' badge-status-closed';
    else if (['cancelled', 'rejected', 'failed'].includes(v))
      styleClass += ' badge-status-closed';
    else if (['critical', 'urgent', 'blocker'].includes(v))
      styleClass += ' badge-status-critical';
    else if (['high'].includes(v)) styleClass += ' badge-status-high';
    else if (['medium', 'normal'].includes(v))
      styleClass += ' badge-status-medium';
    else if (['low', 'minor'].includes(v)) styleClass += ' badge-status-low';
  }

  return styleClass;
}

/**
 * The names shown for a "chips" value: text as it is, objects by file name,
 * person name or email.
 *
 * @param {any} value An array or a single object
 * @returns {string[]}
 */
function chipNames(value) {
  return asArray(value)
    .map((x) => {
      if (x == null) return null;
      if (typeof x === 'string' || typeof x === 'number') return String(x);

      if (typeof x === 'object') {
        // Files
        if (x.fileName) return x.fileName;

        // Prefer explicit contact object when present
        if (x.contact?.fullName && x.contact?.email) {
          return `${toText(x.contact.fullName)} <${toText(x.contact.email)}>`;
        }

        // Generic name + email (covers Workflow 'to' objects)
        const name =
          x.name ??
          x.Name ??
          x.fullName ??
          x.FullName ??
          x.displayName ??
          x.DisplayName ??
          x.contact?.fullName ??
          x.contact?.name ??
          null;

        const email =
          x.email ?? x.Email ?? x.mail ?? x.Mail ?? x.contact?.email ?? null;

        if (name && email) return `${toText(name)} <${toText(email)}>`;
        if (name) return toText(name);
        if (email) return `<${toText(email)}>`;

        return null;
      }

      return null;
    })
    .filter(Boolean)
    .map((s) => safeOneLine(toText(s), 80))
    .filter(Boolean);
}

/**
 * Decode HTML entities (e.g. &nbsp; &#8221; &quot;) that some exporters bake
 * into stored text, for display only: the result still needs escaping. Uses a
 * textarea as a safe browser-native decoder -- no innerHTML is written to the
 * page.
 */
function decodeEntities(value) {
  const txt = document.createElement('textarea');
  txt.innerHTML = value;
  return txt.value;
}

/**
 * Template field renderer.
 * Missing values return '' (silent, no warnings).
 *
 * Template formats (v1):
 * - text (default)
 * - multiline (string with line breaks)
 * - badge (small pill)
 * - link (URL-ish string)
 * - date (ISO-like string -> local time)
 * - json (shows value with collapsible rendering)
 * - chips (array of values as badges)
 * - kvlist (array of objects as key/value rows)
 *
 * @param {any} record
 * @param {{ path: string, label: string, format?: string }} field
 * @param {string=} basePath Path of `record` itself, for "Paths"
 * @returns {string}
 */
function renderTemplateField(record, field, basePath = '$') {
  if (field.hidden === true) return '';

  const path = toText(field.path || '').trim();
  const label = toText(field.label || '').trim();
  const format = toText(field.format || 'text')
    .trim()
    .toLowerCase();

  if (!path || !label) return '';

  const fullPath = `${basePath}.${path}`;
  const value = getValueAtPath(record, path);

  // Missing path renders empty (silent)
  if (value === undefined) return '';

  // Issues History: flatten Changes[] into readable lines (no nested cards)
  if (path === 'Changes' && Array.isArray(value)) {
    const rows = value
      .map((c) => {
        if (!c || typeof c !== 'object') return null;

        const prop = c.Property || 'Change';
        const oldVal = c.OldValue ?? '';
        const newVal = c.NewValue ?? '';

        if (oldVal && newVal) return `${prop}: ${oldVal} → ${newVal}`;
        if (newVal) return `${prop}: ${newVal}`;
        return null;
      })
      .filter(Boolean);

    // Hide the whole row when there are no changes
    if (!rows.length) return '';

    const html = rows
      .map((r) => `<div>${escapeHtml(toText(r))}</div>`)
      .join('');

    return renderKVHtml('Changes', html, { path: fullPath });
  }

  // Template-driven array rendering (array cards) when a field defines sub-fields.
  // This is how arrays such as comments or attachments render as readable cards.
  const cardItems =
    Array.isArray(field.fields) && field.fields.length ? asArray(value) : [];

  if (cardItems.length && Array.isArray(field.fields) && field.fields.length) {
    const maxItems = Number.isFinite(field.maxItems)
      ? Math.max(1, Math.floor(field.maxItems))
      : cardItems.length;

    const items = cardItems.slice(0, maxItems);

    const cardsHtml = items
      .map((item, i) => {
        // Title comes from buildItemSummary(), which also handles workflow actions
        const title = buildItemSummary(item, i);

        // A single object shows as one card and has no index in its path
        const itemPath = Array.isArray(value) ? `${fullPath}[${i}]` : fullPath;

        const buildBodyParts = () =>
          field.fields.map((sf) => {
            if (!sf || typeof sf !== 'object') return '';
            // Reuse the same renderer for each sub-field, but against the array item.
            return renderTemplateField(item, sf, itemPath);
          });

        // Default closed, like other arrays
        return renderCollapsibleCard(title, false, buildBodyParts);
      })
      .join('');

    if (!cardsHtml) return '';
    return renderKVHtml(label, cardsHtml, { path: fullPath });
  }

  if (format === 'badge') {
    const badgeText = value == null ? '' : safeOneLine(toText(value), 60) || '';
    if (!badgeText) return '';

    const styleClass = badgeClasses(field, badgeText);

    return renderKVHtml(
      label,
      `<span class="badge${styleClass}">${escapeHtml(badgeText)}</span>`,
    );
  }

  if (format === 'chips') {
    const names = chipNames(value);

    if (!names.length) return '';

    const html = names
      .map((t) => `<span class="badge">${escapeHtml(t)}</span>`)
      .join(' ');

    return renderKVHtml(label, html);
  }

  if (format === 'date') {
    const dt = formatDateTime(value);
    if (!dt) return '';
    return renderKV(label, dt);
  }

  if (format === 'link') {
    // Let renderValue create a real <a> when it looks like a URL
    if (typeof value !== 'string') return '';
    return renderKV(label, value, { link: true });
  }

  if (format === 'multiline') {
    if (typeof value !== 'string') return '';
    return renderKV(label, decodeEntities(value), { rich: true });
  }

  if (format === 'kvlist') {
    const html = renderKvListValue(value, field);
    if (!html) return '';
    return renderKVHtml(label, html, { path: fullPath });
  }

  if (format === 'json') {
    const isHeavy = value && typeof value === 'object';
    return renderKV(label, value, {
      collapsible: Boolean(isHeavy),
      path: fullPath,
      link: false,
      rich: false,
    });
  }

  // Default: text
  return renderKV(label, value);
}

/**
 * Count how many template fields actually exist on the record.
 * We treat "exists" as getValueAtPath(record, path) !== undefined.
 * This helps us show a friendly message when a template doesn't fit.
 *
 * @param {any} template
 * @param {any} record
 * @returns {number}
 */
function countTemplateFieldHits(template, record) {
  if (!template || typeof template !== 'object') return 0;
  if (!record || typeof record !== 'object') return 0;
  if (!Array.isArray(template.layout)) return 0;

  let hits = 0;

  for (const sec of template.layout) {
    if (!sec || typeof sec !== 'object') continue;
    const fields = Array.isArray(sec.fields) ? sec.fields : [];
    for (const f of fields) {
      if (!f || typeof f !== 'object' || f.hidden === true) continue;
      const p = toText(f.path || '').trim();
      if (!p) continue;

      const v = getValueAtPath(record, p);
      if (v === undefined) continue;

      const fmt = toText(f.format || 'text')
        .trim()
        .toLowerCase();
      if (fmt === 'kvlist') {
        // Count as a hit if the list renders anything.
        // If showEmpty is true, this will still count even when values are blank,
        // as long as the attribute Name exists.
        const html = renderKvListValue(v, f);
        if (html) hits++;
        continue;
      }

      hits++;
    }
  }

  return hits;
}

/**
 * Render a template-driven record view (Records Mode).
 * Respects section order and field order.
 * Missing fields simply don't render.
 *
 * If the template doesn't "hit" any paths for this record,
 * show a friendly hint card and a collapsed full record as fallback.
 *
 * @param {any} template
 * @param {any} record
 * @returns {string}
 */
function renderTemplateRecordView(template, record) {
  if (!template || typeof template !== 'object')
    return renderGenericPrettyView(record);
  if (!Array.isArray(template.layout)) return renderGenericPrettyView(record);

  const hitCount = countTemplateFieldHits(template, record);

  // If no fields exist on this record, show a clear hint and a safe fallback.
  if (hitCount === 0) {
    const tplName =
      typeof template.templateName === 'string' && template.templateName.trim()
        ? template.templateName.trim()
        : 'Selected template';

    return `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">No fields from this template were found</h3>
          <div class="chevron">Hint</div>
        </div>
        <div class="card-body">
          ${renderKV('Template', tplName)}
          ${renderKV(
            'What happened',
            'This record does not contain any of the fields defined in the template.',
          )}
          ${renderKV(
            'What to do',
            'Check your template paths, or adjust match.requiredKeys so the template only applies to the right records.',
          )}
          ${renderKV('Fallback', 'Showing the full record below (collapsed).')}
          ${renderKV('Record', record, { collapsible: true })}
        </div>
      </div>
    `;
  }

  const sections = template.layout.map((sec, i) => {
    const title = toText(sec.section || '').trim() || `Section ${i + 1}`;
    const fields = Array.isArray(sec.fields) ? sec.fields : [];

    const buildBodyParts = () =>
      fields.map((f) => renderTemplateField(record, f));

    // First section open by default, others closed
    const open = i === 0;

    return renderCollapsibleCard(title, open, buildBodyParts);
  });

  return sections.join('');
}

/**
 * Render a record view based on detected type.
 * Template has priority if active (Records Mode will decide whether templates apply).
 *
 * @param {RecordType} recordType
 * @param {any} record
 * @param {any|null} activeTemplate
 */
function renderRecordView(recordType, record, activeTemplate) {
  if (activeTemplate) {
    return renderTemplateRecordView(activeTemplate, record);
  }
  if (recordType === 'Issue') return renderIssueTemplate(record);
  return renderGenericPrettyView(record);
}

/**
 * The line above a record that says which template laid it out, or why none
 * did. Empty when the Template dropdown is set to None, as in Table mode.
 *
 * @param {any} record
 * @param {{ entry: any, templateObj: any } | null} resolved
 * @returns {string}
 */
function recordTemplateNote(record, resolved) {
  if (resolved) {
    const { entry, templateObj } = resolved;
    return countTemplateFieldHits(templateObj, record)
      ? `Fields from: ${entry.name}`
      : `${entry.name} has none of its fields on this record.`;
  }
  if (state.activeTemplateId === TEMPLATE_AUTO_ID) {
    return 'No template matches. Showing the default view.';
  }
  const explicit = getExplicitActiveTemplate();
  return explicit
    ? `${explicit.name} does not match this record. Showing the default view.`
    : '';
}

/**
 * Issue Template (v1)
 * Focus on the fields that usually matter first.
 * Everything else can be explored later via Raw JSON.
 * @param {any} issue
 */
function renderIssueTemplate(issue) {
  if (!issue || typeof issue !== 'object')
    return renderGenericPrettyView(issue);

  // Summary picks
  const id = pickFirst(issue, ['Id', 'id']);
  const number = pickFirst(issue, ['Number', 'number']);
  const title = pickFirst(issue, ['Title', 'title']);
  const desc = pickFirst(issue, ['Description', 'description']);

  // People
  const author = pickPerson(issue, ['Author', 'author']);
  const assigned = pickPerson(issue, ['AssignedTo', 'assignedTo']);
  const lastModBy = pickPerson(issue, [
    'LastModificationAuthor',
    'lastModificationAuthor',
  ]);

  // Dates
  const created = pickFirst(issue, ['CreationDate', 'creationDate']);
  const modified = pickFirst(issue, [
    'LastModificationDate',
    'lastModificationDate',
  ]);
  const due = pickFirst(issue, ['DueDate', 'dueDate']);
  const closed = pickFirst(issue, ['ClosingDate', 'closingDate']);

  // Classification values are plain values or objects with Name/Color/Id
  const status = pickNamed(issue, ['Status', 'status']);
  const priority = pickNamed(issue, ['Priority', 'priority']);
  const type = pickNamed(issue, ['Type', 'type']);
  const phase = pickNamed(issue, ['ProjectPhase', 'projectPhase']);
  const zone = pickNamed(issue, ['ProjectZone', 'projectZone']);

  // Missing fields render nothing, so skip them instead of showing "null"
  const row = (label, value, opts) =>
    value == null ? '' : renderKV(label, value, opts);

  // Arrays and other heavy stuff
  const heavyRow = (label, keys) => {
    const key = findKey(issue, keys);
    if (!key) return '';
    return row(label, issue[key], { collapsible: true, path: `$.${key}` });
  };

  const headerTitle = title ? escapeHtml(toText(title)) : 'Issue';
  const headerBadge =
    number != null
      ? `<span class="badge">#${escapeHtml(toText(number))}</span>`
      : '';

  return `
    <div class="card">
      <div class="card-header">
        <div class="card-heading">
          <h3 class="card-title">${headerTitle}</h3>
          ${headerBadge}
        </div>
        <div class="chevron">Issue</div>
      </div>
      <div class="card-body">
        ${row('Id', id)}
        ${row('Number', number)}
        ${row('Title', title)}
        ${row('Status', status)}
        ${row('Priority', priority)}
        ${row('Type', type)}
      </div>
    </div>

    ${renderCollapsibleCard('Summary', true, [
      row('Description', desc, { rich: true }),
      row('Group', pickFirst(issue, ['Group', 'group'])),
      row(
        'Creation Source',
        pickFirst(issue, ['CreationSource', 'creationSource']),
      ),
      row(
        'Restricted',
        pickFirst(issue, ['IsRestricted', 'isRestricted']),
      ),
      row('Viewer URL', pickFirst(issue, ['ViewerUrl', 'viewerUrl']), {
        link: true,
      }),
    ])}

    ${renderCollapsibleCard('People', false, [
      row('Author', formatPerson(author)),
      row('Assigned To', formatPerson(assigned)),
      row('Last Modified By', formatPerson(lastModBy)),
    ])}

    ${renderCollapsibleCard('Dates', false, [
      row('Created', formatDateTime(created)),
      row('Last Modified', formatDateTime(modified)),
      row('Due', formatDateTime(due)),
      row('Closed', formatDateTime(closed)),
    ])}

    ${renderCollapsibleCard('Classification', false, [
      heavyRow('Disciplines', ['Disciplines', 'disciplines']),
      row('Phase', phase),
      row('Zone', zone),
    ])}

    ${renderCollapsibleCard('Custom Attributes', false, [
      heavyRow('Custom Attributes', ['CustomAttributes', 'customAttributes']),
    ])}

    ${renderCollapsibleCard('Comments', false, [
      heavyRow('Comments', ['Comments', 'comments']),
    ])}

    ${renderCollapsibleCard('Attachments', false, [
      heavyRow('Attachments', ['Attachments', 'attachments']),
    ])}

    ${renderCollapsibleCard('Viewpoints', false, [
      heavyRow('Viewpoints', ['Viewpoints', 'viewpoints']),
    ])}

    ${renderCollapsibleCard('History', false, [
      heavyRow('History', ['History', 'history']),
    ])}
  `;
}

/**
 * Generic pretty view: shows top-level keys and lets user expand arrays/objects.
 * Keeps v1 safe for unknown shapes.
 * @param {any} record
 */
function renderGenericPrettyView(record) {
  const summary = buildGenericSummary(record);

  return `
    ${renderCollapsibleCard('Record details', true, [
      renderKV('Top-level type', summary.topType),
      summary.topSummary
        ? renderKV('Top-level summary', summary.topSummary)
        : '',
      summary.highValue.length
        ? renderCollapsibleCard(
            'Key fields',
            true,
            summary.highValue,
          )
        : '',
      renderKV('Record', record, { collapsible: true }),
    ])}
  `;
}

/**
 * Render a collapsible card. Body starts open or closed.
 * A closed card given a function builds its body when first opened.
 * @param {string} title
 * @param {boolean} open
 * @param {string[] | (() => string[])} bodyParts
 */
function renderCollapsibleCard(title, open, bodyParts) {
  const buildBody = () => {
    const parts = typeof bodyParts === 'function' ? bodyParts() : bodyParts;
    return (
      parts.filter(Boolean).join('') ||
      `<div class="empty-state">Nothing here.</div>`
    );
  };
  const deferred = !open && typeof bodyParts === 'function';
  const lazyAttr = deferred ? deferBody(buildBody) : '';
  const isOpen = open ? 'true' : 'false';
  const bodyHidden = open ? '' : 'hidden';
  const chevron = open ? 'v' : '>';

  return `
    <div class="card" data-collapsible="true" data-open="${isOpen}">
      <div class="card-header">
        <h3 class="card-title">
          <button class="card-header-button" type="button" aria-expanded="${isOpen}">
            <span class="card-title-text">${escapeHtml(title)}</span>
            <span class="card-actions">
              <span class="chevron" data-chevron="true" aria-hidden="true">${chevron}</span>
            </span>
          </button>
        </h3>
      </div>
      <div class="card-body" data-collapsible-body="true" ${bodyHidden} ${lazyAttr}>
        ${deferred ? '' : buildBody()}
      </div>
    </div>
  `;
}

function buildGenericSummary(value) {
  const topType = Array.isArray(value) ? 'array' : typeof value;

  // Summary line (short, stable, readable)
  const topSummary = summarizeTopLevel(value);

  // "Key fields" (only for objects, and arrays of objects)
  const highValue = buildHighValueFieldRows(value);

  return { topType, topSummary, highValue };
}

function summarizeTopLevel(value) {
  if (value == null) return 'null';
  if (typeof value !== 'object') return String(value);

  if (Array.isArray(value)) {
    const len = value.length;
    const dist = arrayTypeDistribution(value);
    const distText = Object.entries(dist)
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${k}: ${n}`)
      .join(', ');

    // If it is an array of objects, show a tiny key hint
    const objKeys = commonKeysFromArrayOfObjects(value, 8);
    const keyHint = objKeys.length
      ? ` • Common keys: ${objKeys.join(', ')}`
      : '';

    return `Length: ${len}${
      distText ? ` • Contents: ${distText}` : ''
    }${keyHint}`;
  }

  function topLevelValueStats(obj) {
    const stats = {
      string: 0,
      number: 0,
      boolean: 0,
      null: 0,
      array: 0,
      object: 0,
      other: 0,
    };

    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return stats;

    for (const k of Object.keys(obj)) {
      const v = obj[k];
      if (v == null) {
        stats.null++;
      } else if (Array.isArray(v)) {
        stats.array++;
      } else {
        const t = typeof v;
        if (t === 'string') stats.string++;
        else if (t === 'number') stats.number++;
        else if (t === 'boolean') stats.boolean++;
        else if (t === 'object') stats.object++;
        else stats.other++;
      }
    }

    return stats;
  }

  // Plain object
  const keys = Object.keys(value);
  if (!keys.length) return '(no keys)';

  const stats = topLevelValueStats(value);
  const statsText = Object.entries(stats)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${k}: ${n}`)
    .join(', ');

  const preview = keys.slice(0, 18).join(', ');
  const more = keys.length > 18 ? `, … (+${keys.length - 18})` : '';

  return `Keys: ${keys.length}${
    statsText ? ` • Top-level: ${statsText}` : ''
  } • Preview: ${preview}${more}`;
}

function buildHighValueFieldRows(value, basePath = '$') {
  // If it is an array of objects, try the first object as a "representative"
  if (Array.isArray(value)) {
    const first = value.findIndex(
      (x) => x && typeof x === 'object' && !Array.isArray(x),
    );
    if (first === -1) return [];
    return buildHighValueFieldRows(value[first], `${basePath}[${first}]`);
  }

  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];

  const candidates = [
    { label: 'Id', keys: ['Id', 'id', 'ID', 'uid', 'guid', 'uuid'] },
    { label: 'Number', keys: ['Number', 'number', 'No', 'no', 'code', 'Code'] },
    {
      label: 'Title',
      keys: ['Title', 'title', 'Subject', 'subject', 'Summary', 'summary'],
    },
    { label: 'Name', keys: ['Name', 'name', 'DisplayName', 'displayName'] },
    { label: 'Status', keys: ['Status', 'status', 'State', 'state'] },
    { label: 'Type', keys: ['Type', 'type', 'Category', 'category'] },
    { label: 'Priority', keys: ['Priority', 'priority'] },
    {
      label: 'Created',
      keys: [
        'CreationDate',
        'creationDate',
        'createdAt',
        'CreatedAt',
        'created',
      ],
    },
    {
      label: 'Updated',
      keys: [
        'LastModificationDate',
        'lastModificationDate',
        'updatedAt',
        'UpdatedAt',
        'modified',
      ],
    },
    { label: 'Due', keys: ['DueDate', 'dueDate', 'due'] },
    {
      label: 'URL',
      keys: ['Url', 'url', 'Link', 'link', 'ViewerUrl', 'viewerUrl'],
    },
  ];

  const rows = [];

  for (const c of candidates) {
    const key = findKey(value, c.keys);
    const v = key ? value[key] : null;
    if (v == null) continue;

    // Keep it readable. If the value is a big object/array, render it collapsed.
    const isHeavy = typeof v === 'object';
    rows.push(
      renderKV(c.label, v, {
        collapsible: isHeavy,
        link: c.label === 'URL',
        path: isHeavy ? `${basePath}.${key}` : undefined,
      }),
    );
  }

  // Add one extra: an owner, author or creator, if present
  const ownerKey = findKey(value, [
    'Owner',
    'owner',
    'Author',
    'author',
    'CreatedBy',
    'createdBy',
  ]);
  const owner = ownerKey ? value[ownerKey] : null;
  if (owner != null) {
    const isHeavy = typeof owner === 'object';
    rows.push(
      renderKV('Owner', owner, {
        collapsible: isHeavy,
        path: isHeavy ? `${basePath}.${ownerKey}` : undefined,
      }),
    );
  }

  return rows;
}

function arrayTypeDistribution(arr) {
  const dist = {};
  for (const item of arr) {
    const t =
      item == null ? 'null' : Array.isArray(item) ? 'array' : typeof item;
    dist[t] = (dist[t] || 0) + 1;
  }
  return dist;
}

function commonKeysFromArrayOfObjects(arr, limit) {
  const counts = new Map();

  for (const item of arr) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;

    for (const k of Object.keys(item)) {
      counts.set(k, (counts.get(k) || 0) + 1);
    }
  }

  const sorted = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, Math.max(0, limit));

  return sorted.map(([k]) => k);
}

/**
 * Render a key-value row with smart value rendering.
 * @param {string} key
 * @param {any} value
 * @param {{ collapsible?: boolean, link?: boolean, rich?: boolean, path?: string }=} opts
 */
function renderKV(key, value, opts) {
  const o = opts || {};
  const v = renderValue(value, o);
  if (v === '') return '';

  const pathHtml =
    state.showPaths && o.path
      ? `<div class="path-hint" title="${escapeHtml(o.path)}">${escapeHtml(
          o.path,
        )}</div>`
      : '';

  // Build without template-literal indentation/newlines.
  // This prevents extra blank lines when the parent uses white-space: pre-wrap.
  return [
    `<div class="kv">`,
    `<div class="k" title="${escapeHtml(key)}">${escapeHtml(key)}</div>`,
    `<div class="v">`,
    pathHtml,
    v,
    `</div>`,
    `</div>`,
  ].join('');
}

/**
 * Render a KV row where the value is already-built HTML.
 * Use this ONLY when the HTML is generated by our code (not user JSON).
 *
 * @param {string} key
 * @param {string} htmlValue
 * @param {{ path?: string }=} opts
 */
function renderKVHtml(key, htmlValue, opts) {
  const o = opts || {};
  const v = String(htmlValue || '');
  if (!v) return '';

  const pathHtml =
    state.showPaths && o.path
      ? `<div class="path-hint" title="${escapeHtml(o.path)}">${escapeHtml(
          o.path,
        )}</div>`
      : '';

  // Same no-whitespace strategy as renderKV().
  return [
    `<div class="kv">`,
    `<div class="k" title="${escapeHtml(key)}">${escapeHtml(key)}</div>`,
    `<div class="v">`,
    pathHtml,
    v,
    `</div>`,
    `</div>`,
  ].join('');
}

/**
 * Render an array-of-objects as key/value rows inside a single template field.
 * Designed for custom attribute arrays where each item has Name + (TextValue or PredefinedValues).
 *
 * @param {any} arrValue
 * @param {{
 *   itemKeyPath?: string,
 *   valuePaths?: string[],
 *   maxItems?: number,
 *   showEmpty?: boolean,
 *   emptyText?: string
 * }=} cfg
 * @returns {string} HTML (safe, generated by us)
 */
function renderKvListValue(arrValue, cfg) {
  if (!Array.isArray(arrValue) || arrValue.length === 0) return '';

  const c = cfg || {};
  const itemKeyPath = toText(c.itemKeyPath || 'Name').trim() || 'Name';

  const valuePaths =
    Array.isArray(c.valuePaths) && c.valuePaths.length
      ? c.valuePaths.map((p) => toText(p || '').trim()).filter(Boolean)
      : ['TextValue', 'PredefinedValues.Name', 'PredefinedValues[0].Name'];

  const maxItems = Number.isFinite(c.maxItems)
    ? Math.max(1, Math.floor(c.maxItems))
    : 6;

  const showEmpty = Boolean(c.showEmpty);
  const emptyText =
    typeof c.emptyText === 'string' && c.emptyText.trim()
      ? c.emptyText.trim()
      : '(empty)';

  const rows = [];

  for (const item of arrValue) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;

    const kRaw = getValueAtPath(item, itemKeyPath);
    const key = kRaw == null ? '' : toText(kRaw).trim();
    if (!key) continue;

    let val = null;

    for (const vp of valuePaths) {
      const v = getValueAtPath(item, vp);

      // If path returns an array (e.g., PredefinedValues), join names.
      if (Array.isArray(v)) {
        const names = v
          .map((x) => (x && typeof x === 'object' ? (x.Name ?? x.name) : x))
          .filter((x) => x != null)
          .map((x) => toText(x).trim())
          .filter(Boolean);

        if (names.length) {
          val = names.join(', ');
          break;
        }
        continue;
      }

      if (v != null && toText(v).trim() !== '') {
        val = v;
        break;
      }
    }

    const finalText =
      val == null || toText(val).trim() === ''
        ? showEmpty
          ? emptyText
          : ''
        : toText(val);

    if (!finalText) continue;

    rows.push(
      `<div class="kvlist-row">` +
        `<div class="kvlist-k" title="${escapeHtml(key)}">${escapeHtml(
          key,
        )}</div>` +
        `<div class="kvlist-v${
          finalText === emptyText ? ' is-empty' : ''
        }">${escapeHtml(finalText)}</div>` +
        `</div>`,
    );

    if (rows.length >= maxItems) break;
  }

  if (!rows.length) return '';
  return `<div class="kvlist">${rows.join('')}</div>`;
}

/**
 * Render values safely. Arrays and objects are collapsed by default if collapsible is true.
 * @param {any} value
 * @param {{ collapsible?: boolean, link?: boolean, rich?: boolean }=} opts
 */
function renderValue(value, opts) {
  const o = opts || {};

  if (value == null) return `<span class="badge">null</span>`;

  // If link option is set and it looks like a URL, make it clickable
  if (o.link && typeof value === 'string' && looksLikeUrl(value)) {
    return `<a href="${escapeHtml(
      value,
    )}" target="_blank" rel="noreferrer">${escapeHtml(value)}</a>`;
  }

  // Rich text: preserve line breaks, but still escape HTML
  if (o.rich && typeof value === 'string') {
    return escapeHtml(value);
  }

  // Primitive types
  if (typeof value === 'string') return escapeHtml(value);
  if (typeof value === 'number' || typeof value === 'boolean')
    return escapeHtml(String(value));

  // Arrays
  if (Array.isArray(value)) {
    const isEmpty = value.length === 0;
    const emptyClass = isEmpty ? ' is-empty-array' : '';

    // Non-collapsible arrays are printed as JSON text
    if (!o.collapsible) {
      return escapeHtml(JSON.stringify(value, null, 2));
    }

    // Keep preview short and optional
    const previewCount = Math.min(3, value.length);
    const preview = previewCount ? buildArrayPreview(value, previewCount) : '';

    // Build markup with string joining so we do NOT emit newline/indent whitespace nodes.
    // This matters because .kv .v uses white-space: pre-wrap, which will preserve those.
    const parts = [
      `<div data-value-collapsible="true" data-open="false" class="value-array${emptyClass}">`,
      `<button class="mini-btn" type="button" data-toggle-value="true" aria-expanded="false">`,
      isEmpty ? `Expand array (0)` : `Expand array (${value.length})`,
      `</button>`,
    ];

    // Only show preview for non-empty arrays (empty previews add visual noise)
    if (!isEmpty) {
      parts.push(
        `<span class="array-preview">`,
        `Preview: ${escapeHtml(preview)}${
          value.length > previewCount ? ', …' : ''
        }`,
        `</span>`,
      );
    }

    const lazyAttr = deferBody(() => renderArrayAsList(value, o.path || '$'));
    parts.push(
      `<div class="value-body" data-value-body="true" hidden ${lazyAttr}>`,
      `</div>`,
      `</div>`,
    );

    return parts.join('');
  }

  // Objects
  if (typeof value === 'object') {
    if (!o.collapsible) {
      return escapeHtml(JSON.stringify(value, null, 2));
    }

    const keys = Object.keys(value);
    const preview = buildObjectPreview(value, 3);
    const lazyAttr = deferBody(() => renderObjectAsKv(value, o.path || '$'));

    // Same strategy as arrays: no newline/indent whitespace nodes.
    return [
      `<div data-value-collapsible="true" data-open="false" class="value-object">`,
      `<button class="mini-btn" type="button" data-toggle-value="true" aria-expanded="false">Expand object (${keys.length} keys)</button>`,
      `<span class="object-preview">Preview: ${escapeHtml(preview)}</span>`,
      `<div class="value-body" data-value-body="true" hidden ${lazyAttr}>`,
      `</div>`,
      `</div>`,
    ].join('');
  }

  // Anything else
  return escapeHtml(String(value));
}

function buildArrayPreview(arr, previewCount) {
  if (!Array.isArray(arr) || arr.length === 0) return '(empty)';

  const parts = arr.slice(0, previewCount).map((x) => {
    if (x == null) return 'null';
    if (Array.isArray(x)) return `Array(${x.length})`;
    if (typeof x !== 'object') return String(x);

    // Object item: show a couple of useful pairs
    const pairs = pickPreviewPairs(x, 2);
    if (!pairs.length) return '{…}';
    return `{ ${pairs.map(([k, v]) => `${k}: ${v}`).join(', ')} }`;
  });

  return parts.join(', ');
}

function buildObjectPreview(obj, maxPairs) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return String(obj);

  const pairs = pickPreviewPairs(obj, maxPairs);
  const nested = countNestedTopLevel(obj);

  const pairText = pairs.length
    ? pairs.map(([k, v]) => `${k}: ${v}`).join(', ')
    : '(no simple fields)';

  const nestedBits = [];
  if (nested.objects) nestedBits.push(`obj: ${nested.objects}`);
  if (nested.arrays) nestedBits.push(`arr: ${nested.arrays}`);
  const nestedText = nestedBits.length
    ? ` • Nested: ${nestedBits.join(', ')}`
    : '';

  return `${pairText}${nestedText}`;
}

function pickPreviewPairs(obj, maxPairs) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [];

  // Prefer human-friendly keys first
  const preferred = [
    'Title',
    'title',
    'Name',
    'name',
    'Subject',
    'subject',
    'Number',
    'number',
    'Id',
    'id',
    'Status',
    'status',
    'Type',
    'type',
  ];

  const out = [];
  const used = new Set();

  // 1) preferred keys
  for (const k of preferred) {
    if (out.length >= maxPairs) break;
    if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;

    const v = obj[k];
    const sv = simplePreviewValue(v);
    if (sv == null) continue;

    out.push([k, sv]);
    used.add(k);
  }

  // 2) fill from remaining keys
  for (const k of Object.keys(obj)) {
    if (out.length >= maxPairs) break;
    if (used.has(k)) continue;

    const v = obj[k];
    const sv = simplePreviewValue(v);
    if (sv == null) continue;

    out.push([k, sv]);
  }

  return out;
}

function simplePreviewValue(v) {
  if (v == null) return 'null';
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s) return null;
    return s.length > 40 ? `${s.slice(0, 40)}…` : s;
  }
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);

  // If it is an array/object, keep it short
  if (Array.isArray(v)) return `Array(${v.length})`;
  if (typeof v === 'object') return 'Object';
  return null;
}

function countNestedTopLevel(obj) {
  let arrays = 0;
  let objects = 0;

  for (const k of Object.keys(obj || {})) {
    const v = obj[k];
    if (Array.isArray(v)) arrays++;
    else if (v && typeof v === 'object') objects++;
  }

  return { arrays, objects };
}

function renderObjectAsKv(obj, basePath) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return '';

  const base = basePath || '$';

  const keys = Object.keys(obj);
  if (!keys.length) return `<div class="empty-state">(no keys)</div>`;

  // Sort keys so the "human" ones appear first, then the rest alphabetically.
  const preferred = [
    'Id',
    'id',
    'Number',
    'number',
    'Title',
    'title',
    'Name',
    'name',
    'Subject',
    'subject',
    'Status',
    'status',
    'Type',
    'type',
    'Priority',
    'priority',
    'CreationDate',
    'creationDate',
    'LastModificationDate',
    'lastModificationDate',
    'DueDate',
    'dueDate',
    'Url',
    'url',
    'ViewerUrl',
    'viewerUrl',
  ];

  const preferredSet = new Set(preferred);

  const sorted = [
    ...keys.filter((k) => preferredSet.has(k)),
    ...keys
      .filter((k) => !preferredSet.has(k))
      .sort((a, b) => a.localeCompare(b)),
  ];

  return sorted
    .map((k) => {
      const v = obj[k];

      // Keep nesting safe:
      // - objects and arrays remain collapsible (so no runaway render)
      const isHeavy = v && typeof v === 'object';
      const isUrlKey =
        String(k).toLowerCase().includes('url') ||
        String(k).toLowerCase().includes('link');

      const nextPath = `${base}.${k}`;

      return renderKV(k, v, {
        collapsible: isHeavy,
        link: isUrlKey && typeof v === 'string',
        rich: typeof v === 'string' && v.includes('\n'),
        path: nextPath,
      });
    })
    .join('');
}

function renderArrayAsList(arr, arrayPath) {
  if (!Array.isArray(arr)) return '';

  if (arr.length === 0) {
    return `<div class="empty-state">(empty array)</div>`;
  }

  const HARD_MAX = 50; // guardrail against huge arrays freezing the UI
  const showCount = Math.min(arr.length, HARD_MAX);

  const metaLeft =
    arr.length > showCount
      ? `Showing 1–${showCount} of ${arr.length}`
      : `Items: ${arr.length}`;

  const hardMaxNote =
    arr.length > HARD_MAX
      ? `<div class="array-note">Note: showing the first ${HARD_MAX} items for performance.</div>`
      : '';

  const itemsHtml = arr
    .slice(0, showCount)
    .map((item, idx) => renderArrayItem(arr, item, idx, arrayPath))
    .join('');

  // Important: build without template-literal indentation/newlines.
  // This prevents extra vertical whitespace because the parent uses white-space: pre-wrap.
  return [
    `<div class="array-meta-row">`,
    `<div class="array-meta">${escapeHtml(metaLeft)}</div>`,
    `</div>`,
    hardMaxNote,
    `<div class="array-list">`,
    itemsHtml,
    `</div>`,
  ].join('');
}

function renderArrayItem(parentArr, item, idx, arrayPath = '$') {
  const itemPath = `${arrayPath}[${idx}]`;

  // Primitives: show as a single KV row
  if (item == null || typeof item !== 'object') {
    return [
      `<div class="array-item">`,
      renderKV(`[${idx}]`, item),
      `</div>`,
    ].join('');
  }

  // Arrays inside arrays: keep it collapsible
  if (Array.isArray(item)) {
    return [
      `<div class="array-item">`,
      renderKV(`[${idx}]`, item, { collapsible: true, path: itemPath }),
      `</div>`,
    ].join('');
  }

  // Object item: collapsible block with a compact title
  const summary = buildItemSummary(item, idx);
  const lazyAttr = deferBody(() => renderObjectAsKv(item, itemPath));

  // Important: add array-item-card so compact CSS applies.
  // Also build with join('') to avoid whitespace nodes.
  return [
    `<div class="card array-item-card" data-collapsible="true" data-open="false">`,
    `<div class="card-header">`,
    `<h3 class="card-title">`,
    `<button class="card-header-button" type="button" aria-expanded="false">`,
    `<span class="card-title-text">${escapeHtml(summary)}</span>`,
    `<span class="card-actions"><span class="chevron" data-chevron="true" aria-hidden="true">&gt;</span></span>`,
    `</button>`,
    `</h3>`,
    `</div>`,
    `<div class="card-body" data-collapsible-body="true" hidden ${lazyAttr}>`,
    `</div>`,
    `</div>`,
  ].join('');
}

function buildItemSummary(obj, idx) {
  // Use same “human” keys we already favor
  const id = pickFirst(obj, ['Id', 'id', 'ID', 'uid', 'guid', 'uuid']);
  const num = pickFirst(obj, ['Number', 'number', 'No', 'no', 'code', 'Code']);
  const title = pickFirst(obj, [
    'Title',
    'title',
    'Subject',
    'subject',
    'Name',
    'name',
    'Summary',
    'summary',
  ]);
  const status = pickFirst(obj, [
    'Status',
    'status',
    'State',
    'state',
    'ReviewStatus',
    'reviewStatus',
  ]);

  const wfAction = obj?.actionType?.name;
  const wfPurpose = obj?.purpose?.name;
  const wfTitle =
    wfAction && wfPurpose
      ? `${toText(wfAction)} - ${toText(wfPurpose)}`
      : wfAction || wfPurpose || null;
  const wfDate = obj?.actionDate;

  const bits = [];

  bits.push(`[${idx}]`);

  // Issue history: show Author + date + change type in the card title
  if (
    obj &&
    typeof obj === 'object' &&
    obj.ChangeType &&
    obj.CreationDate &&
    obj.Author &&
    typeof obj.Author === 'object'
  ) {
    const fn = obj.Author.FirstName || '';
    const ln = obj.Author.LastName || '';
    const who = `${toText(fn)} ${toText(ln)}`.trim() || obj.Author.Email || 'History';
    const when = formatDateTime(obj.CreationDate) || '';
    const what = toText(obj.ChangeType || '').trim();

    if (who) bits.push(who);
    if (when) bits.push(when);
    if (what) bits.push(what);

    return bits.map(toText).join(' • ');
  }

  // Issue comments: show author + date instead of generic object preview
  if (
    obj.Author &&
    typeof obj.Author === 'object' &&
    obj.CreationDate &&
    typeof obj.Comment === 'string'
  ) {
    const fn = obj.Author.FirstName || '';
    const ln = obj.Author.LastName || '';
    const who = `${toText(fn)} ${toText(ln)}`.trim() || obj.Author.Email || 'Comment';

    const when = formatDateTime(obj.CreationDate);

    bits.push(who);
    if (when) bits.push(when);

    return bits.map(toText).join(' • ');
  }

  // Workflow actions: show a human title and date, not the internal Id
  if (wfDate && wfTitle) {
    bits.shift(); // Workflow actions show no [idx]

    const t = toText(wfTitle).trim();
    if (t) bits.push(t.length > 60 ? `${t.slice(0, 60)}…` : t);

    const d = formatDateTime(wfDate);
    if (d) bits.push(d);
  } else {
    // Event/audit objects (payloads.events.items): never show Id as the summary
    const isEvent =
      obj &&
      typeof obj === 'object' &&
      typeof obj.type === 'string' &&
      (obj.performedOn || obj.performedAt) &&
      (obj.performedBy || obj.actor || obj.user);

    if (isEvent) {
      // 1) Type
      const t = toText(obj.type).trim();
      if (t) bits.push(t);

      // 2) Who
      const who =
        obj.performedBy?.fullName ||
        obj.performedBy?.name ||
        obj.actor?.fullName ||
        obj.actor?.name ||
        obj.user?.fullName ||
        obj.user?.name ||
        obj.performedBy?.email ||
        obj.actor?.email ||
        obj.user?.email ||
        null;
      if (who) bits.push(toText(who));

      // 3) Best “detail” from data payload
      const d = obj.data || {};
      const detail =
        d.workflowActionFileName ||
        d.fileName ||
        d.filename ||
        d.itemDisplayName ||
        d.subject ||
        d.title ||
        d.number ||
        null;
      if (detail) {
        const s = toText(detail).trim();
        if (s) bits.push(s.length > 60 ? `${s.slice(0, 60)}…` : s);
      }

      // 4) Date (nice to have)
      const when = formatDateTime(obj.performedOn || obj.performedAt);
      if (when) bits.push(when);
    } else {
      // Normal objects
      if (num != null) bits.push(`#${toText(num)}`);

      if (title && typeof title === 'string' && title.trim()) {
        const t = title.trim();
        bits.push(t.length > 60 ? `${t.slice(0, 60)}…` : t);
      }

      // Only show Id if we have nothing better
      if (id != null && bits.length === 1) bits.push(`Id ${toText(id)}`);
    }
  }

  if (status && typeof status === 'string' && status.trim()) {
    bits.push(`(${status.trim()})`);
  } else if (status && typeof status === 'object') {
    const sName = pickFirst(status, ['Name', 'name']);
    if (typeof sName === 'string' && sName.trim())
      bits.push(`(${sName.trim()})`);
  }

  // Fallback: if it has no obvious identifiers, show key count
  if (bits.length === 1) {
    bits.push(`Object (${Object.keys(obj).length} keys)`);
  }

  return bits.map(toText).join(' • ');
}

/**
 * Wire up collapsible cards and value expanders inside an element.
 * Runs after els.viewer.innerHTML is set, and on each body built later.
 * @param {Element} [root]
 */
function wireViewerInteractions(root = els.viewer) {
  // With "Include collapsed" off, search marks only what is on screen, so it
  // runs again when something opens or closes
  const refreshSearch = () => {
    if (recordSearchTerms().length && !state.includeCollapsedInSearch) {
      applySearchToViewer();
    }
  };

  // Collapsible cards
  root.querySelectorAll('[data-collapsible="true"]').forEach((card) => {
    const btn = card.querySelector('.card-header-button');
    const body = card.querySelector('[data-collapsible-body="true"]');
    const chev = card.querySelector('[data-chevron="true"]');
    if (!btn || !body || !chev) return;

    btn.addEventListener('click', () => {
      const open = card.getAttribute('data-open') === 'true';
      const next = !open;
      card.setAttribute('data-open', next ? 'true' : 'false');
      btn.setAttribute('aria-expanded', next ? 'true' : 'false');
      if (next) buildLazy(body);
      body.hidden = !next;
      chev.textContent = next ? 'v' : '>';
      refreshSearch();
    });
  });

  // Collapsible values (arrays/objects)
  root
    .querySelectorAll('[data-value-collapsible="true"]')
    .forEach((wrap) => {
      const btn = wrap.querySelector('[data-toggle-value="true"]');
      const body = wrap.querySelector('[data-value-body="true"]');
      if (!btn || !body) return;

      const expandLabel = btn.textContent;
      const collapseLabel = expandLabel.replace(/^Expand\b/, 'Collapse');

      btn.addEventListener('click', () => {
        const open = wrap.getAttribute('data-open') === 'true';
        const next = !open;
        wrap.setAttribute('data-open', next ? 'true' : 'false');
        if (next) buildLazy(body);
        body.hidden = !next;
        btn.textContent = next ? collapseLabel : expandLabel;
        btn.setAttribute('aria-expanded', String(next));

        // If we just opened it, highlight any JSON inside
        if (next) highlightJsonIn(wrap);
        refreshSearch();
      });
    });
}

/**
 * The terms to highlight in the record on screen: those in "This record", or
 * while that is empty, those in "All records".
 * @returns {string[]}
 */
function recordSearchTerms() {
  const own = parseSearchTerms(state.searchQuery);
  return own.length ? own : state.recordFilterTerms;
}

/**
 * Apply search styling to the currently rendered viewer.
 * Works for any template that renders .kv rows (Issue + Generic today).
 * - Matches label OR value text (case-insensitive) against any search term
 * - "And" mode with several terms: marks nothing unless every term is found
 * - Highlights hits, dims non-hits
 * - "Include collapsed" on: builds everything, searches all of it, and opens
 *   whatever holds a match
 * - "Include collapsed" off: searches only the text that is on screen
 * - Marks section headers when matches exist inside (when include collapsed is on)
 */
function applySearchToViewer() {
  els.searchStatus.textContent = '';

  // Raw view is just a <pre>, do not try to mark it up
  if (state.showRaw) {
    clearSearchMarks();
    clearTextHighlights();
    clearSectionMarks();
    return;
  }

  const terms = recordSearchTerms();
  if (!terms.length) {
    clearSearchMarks();
    clearTextHighlights();
    clearSectionMarks();
    return;
  }

  const includeCollapsed = Boolean(state.includeCollapsedInSearch);

  // Start clean each time to avoid stacking <mark> tags
  clearSearchMarks();
  clearTextHighlights();
  clearSectionMarks();

  if (includeCollapsed) buildAllLazy(els.viewer);

  /** @type {NodeListOf<HTMLElement>} */
  const rows = els.viewer.querySelectorAll('.kv');

  const textOf = (el) => {
    if (!el) return '';
    if (includeCollapsed) return el.textContent || '';
    return getTextNodes(el, true)
      .map((node) => node.nodeValue)
      .join('');
  };

  // If we are NOT including collapsed content, skip rows not currently visible
  const searched = Array.from(rows)
    .filter((row) => includeCollapsed || isElementVisible(row))
    .map((row) => {
      const k = row.querySelector('.k');
      const v = row.querySelector('.v');
      const texts = [textOf(k).toLowerCase(), textOf(v).toLowerCase()];
      return { row, k, v, texts };
    });

  // With one term, rows that miss it are dimmed as usual
  const recordMisses =
    terms.length > 1 &&
    !textsMatch(
      searched.flatMap((s) => s.texts),
      terms,
    );

  if (!recordMisses) {
    const hits = searched.filter(({ row, texts }) => {
      const hit = terms.some((term) => texts.some((t) => t.includes(term)));
      row.classList.toggle('is-hit', hit);
      row.classList.toggle('is-dim', !hit);
      return hit;
    });

    // Opened before highlighting: opening JSON redraws it, which drops marks
    if (includeCollapsed) {
      openMatches(
        hits.map(({ row }) => row),
        terms,
      );
    }

    // Highlight matched fragments in label/value text (but only for hits)
    hits.forEach(({ k, v }) => {
      if (k) highlightTextInElement(k, terms, !includeCollapsed);
      if (v) highlightTextInElement(v, terms, !includeCollapsed);
    });
  }

  // If include-collapsed is on, mark section headers that contain hits
  if (includeCollapsed) {
    markSectionsWithHits();
  }

  showMatchCount(includeCollapsed);
}

/**
 * Say how many rows matched. A row around other matching rows is not counted.
 * @param {boolean} includeCollapsed
 */
function showMatchCount(includeCollapsed) {
  const count = Array.from(els.viewer.querySelectorAll('.kv.is-hit')).filter(
    (row) => !row.querySelector('.kv.is-hit'),
  ).length;

  if (count) {
    els.searchStatus.textContent = `${count} match${count === 1 ? '' : 'es'}`;
    return;
  }

  const skipped =
    !includeCollapsed && els.viewer.querySelector('[data-open="false"]');
  els.searchStatus.textContent = skipped
    ? 'No matches in open sections. Tick Include collapsed to search everything.'
    : 'No matches';
}

/**
 * True if element is visible (not display:none up the tree).
 * This is cheap and avoids searching inside collapsed sections unless enabled.
 * @param {HTMLElement} el
 */
function isElementVisible(el) {
  // offsetParent is null for display:none (and for some fixed elements),
  // so we add a computed-style fallback.
  if (el.offsetParent !== null) return true;

  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;

  // Walk up for a parent with display:none
  let p = el.parentElement;
  while (p) {
    const s = window.getComputedStyle(p);
    if (s.display === 'none' || s.visibility === 'hidden') return false;
    p = p.parentElement;
  }
  return true;
}

/** Clear any prior search styling in the viewer. */
function clearSearchMarks() {
  els.viewer
    .querySelectorAll('.kv.is-hit, .kv.is-dim')
    .forEach((el) => el.classList.remove('is-hit', 'is-dim'));
}

/** Remove any existing <mark> highlights we previously added. */
function clearTextHighlights() {
  els.viewer.querySelectorAll('mark.jtf-mark').forEach((m) => {
    const parent = m.parentNode;
    if (!parent) return;

    // Replace the <mark> with its text content
    parent.replaceChild(document.createTextNode(m.textContent || ''), m);

    // Merge adjacent text nodes to keep DOM tidy
    parent.normalize();
  });
}

/**
 * The text nodes inside an element. With visibleOnly, anything collapsed
 * (under a hidden element) is left out.
 * @param {Element} el
 * @param {boolean} visibleOnly
 * @returns {Node[]}
 */
function getTextNodes(el, visibleOnly) {
  const walker = document.createTreeWalker(
    el,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    {
      acceptNode(node) {
        if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        // Rejecting an element skips everything inside it
        return visibleOnly && node.hidden
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP;
      },
    },
  );

  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  return nodes;
}

/**
 * Highlight occurrences of the terms inside an element, without touching nested
 * elements like links and buttons. This avoids breaking controls.
 * @param {Element} el
 * @param {string[]} terms from parseSearchTerms
 * @param {boolean} visibleOnly
 */
function highlightTextInElement(el, terms, visibleOnly) {
  if (!terms.length) return;

  // Do not highlight inside these, it can break behavior or semantics
  const blockedTags = new Set([
    'A',
    'BUTTON',
    'INPUT',
    'SELECT',
    'TEXTAREA',
    'PRE',
    'CODE',
  ]);
  if (blockedTags.has(el.tagName)) return;

  // Skip empty/whitespace-only nodes
  // Text already marked, by a row around this one, is left alone
  const nodes = getTextNodes(el, visibleOnly).filter(
    (node) =>
      node.nodeValue?.trim() &&
      !node.parentElement.classList.contains('jtf-mark'),
  );

  if (!nodes.length) return;

  // One pass for all terms, longest first, so that a term inside another does
  // not split it. Escaped: what the user typed is never a pattern.
  const pattern = new RegExp(
    [...terms]
      .sort((a, b) => b.length - a.length)
      .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|'),
    'gi',
  );

  nodes.forEach((textNode) => {
    const text = textNode.nodeValue || '';
    const matches = Array.from(text.matchAll(pattern));
    if (!matches.length) return;

    // Split and wrap all matches (not just the first)
    const frag = document.createDocumentFragment();
    let start = 0;

    for (const match of matches) {
      // Text before match
      if (match.index > start) {
        frag.appendChild(
          document.createTextNode(text.slice(start, match.index)),
        );
      }

      // Matched text wrapped in <mark>
      const mark = document.createElement('mark');
      mark.className = 'jtf-mark';
      mark.textContent = match[0];
      frag.appendChild(mark);

      start = match.index + match[0].length;
    }

    // Remaining text after last match
    if (start < text.length) {
      frag.appendChild(document.createTextNode(text.slice(start)));
    }

    // Replace original text node
    const parent = textNode.parentNode;
    if (!parent) return;
    parent.replaceChild(frag, textNode);
  });
}

/** Clear section header marks and counts. */
function clearSectionMarks() {
  els.viewer.querySelectorAll('.card.search-hit').forEach((card) => {
    card.classList.remove('search-hit');
  });
  els.viewer.querySelectorAll('.search-count').forEach((n) => n.remove());
}

/**
 * Mark collapsible cards that contain any hits and add a match count badge.
 * Looks for .kv.is-hit inside each card body.
 */
function markSectionsWithHits() {
  els.viewer
    .querySelectorAll('.card[data-collapsible="true"]')
    .forEach((card) => {
      const body = card.querySelector('[data-collapsible-body="true"]');
      const headerTitle = card.querySelector('.card-title-text');
      if (!body || !headerTitle) return;

      const hits = body.querySelectorAll('.kv.is-hit');
      if (!hits.length) return;

      card.classList.add('search-hit');

      // Add a count badge to the title
      const badge = document.createElement('span');
      badge.className = 'search-count';
      badge.textContent = `${hits.length}`;
      headerTitle.appendChild(badge);
    });
}

/**
 * Pick first matching value from a list of keys.
 * @param {any} obj
 * @param {string[]} keys
 */
function pickFirst(obj, keys) {
  const key = findKey(obj, keys);
  return key === null ? null : obj[key];
}

/**
 * The first of `keys` that `obj` has, or null
 * @param {any} obj
 * @param {string[]} keys
 */
function findKey(obj, keys) {
  if (!obj || typeof obj !== 'object') return null;
  return keys.find((k) => Object.prototype.hasOwnProperty.call(obj, k)) ?? null;
}

/**
 * Pick the display value of a field like Status/Priority/Type, which is either
 * a plain value or an object with Name/Color/Id
 * @param {any} obj
 * @param {string[]} keys
 * @returns {any} null when there is nothing to show
 */
function pickNamed(obj, keys) {
  const v = pickFirst(obj, keys);
  if (v && typeof v === 'object') return v.Name ?? v.name ?? null;
  return v;
}

/**
 * Pick a person object and return a normalized shape.
 * @param {any} obj
 * @param {string[]} keys
 */
function pickPerson(obj, keys) {
  const p = pickFirst(obj, keys);
  if (!p || typeof p !== 'object') return null;
  return {
    firstName: pickFirst(p, ['FirstName', 'firstName']) || '',
    lastName: pickFirst(p, ['LastName', 'lastName']) || '',
    email: pickFirst(p, ['Email', 'email']) || '',
    userName: pickFirst(p, ['UserName', 'userName']) || '',
    id: pickFirst(p, ['Id', 'id']),
  };
}

function formatPerson(p) {
  if (!p) return '';
  const name = `${toText(p.firstName || '')} ${toText(p.lastName || '')}`.trim();
  if (name && p.email) return `${name} <${toText(p.email)}>`;
  if (name) return name;
  if (p.email) return p.email;
  if (p.userName) return p.userName;
  if (p.id != null) return `Id ${toText(p.id)}`;
  return '';
}

// A date with no time, such as "2025-02-01"
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function formatDateTime(value) {
  if (!value) return '';
  if (typeof value !== 'string') return toText(value);

  // Handles "2023-01-05T23:21:29.59" and ISO-like strings
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  // A date alone is read as midnight UTC, so it is shown in UTC too: in local
  // time it would be the day before, west of Greenwich
  if (DATE_ONLY.test(value)) {
    return d.toLocaleDateString(undefined, { timeZone: 'UTC' });
  }
  return d.toLocaleString();
}

/* ------------------------------------------------------------
    Table view
------------------------------------------------------------- */

const TABLE_DEFAULT_COLUMNS = 12;
const TABLE_CELL_MAX_CHARS = 120;
const TABLE_PAGE_SIZE = 100;
// How many records "Auto" looks at to pick the one template for a table
const TABLE_AUTO_SAMPLE = 100;
// The sort id of the "#" column. Data column ids are JSON arrays, so never "#".
const TABLE_NUMBER_ID = '#';
// Ignores case, and reads digits as numbers: "Item 2" before "Item 10"
const TABLE_COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'accent',
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Default columns: every key found in any record, in the order first seen. A
 * nested object is split one level. A plain column is kept beside the split
 * ones when a record holds some other value, or when there is nothing to split.
 *
 * A column keeps its key parts as a list, so a real key "user.name" is never
 * read as "name" inside "user".
 *
 * @param {any[]} records
 * @returns {{ parts: string[], label: string, hidden: boolean }[]}
 */
function buildTableColumns(records) {
  /** @type {Map<string, { plain: boolean, subKeys: Set<string> }>} */
  const keys = new Map();

  for (const record of records) {
    for (const key of Object.keys(record)) {
      let info = keys.get(key);
      if (!info) {
        info = { plain: false, subKeys: new Set() };
        keys.set(key, info);
      }

      const value = record[key];
      if (isPlainObject(value)) {
        for (const subKey of Object.keys(value)) info.subKeys.add(subKey);
      } else if (value != null) {
        info.plain = true;
      }
    }
  }

  const columnParts = [];
  for (const [key, info] of keys) {
    if (info.plain || info.subKeys.size === 0) columnParts.push([key]);
    for (const subKey of info.subKeys) columnParts.push([key, subKey]);
  }

  return columnParts.map((parts, i) => ({
    parts,
    label: parts.map((part) => (part === '' ? '(empty key)' : part)).join('.'),
    hidden: i >= TABLE_DEFAULT_COLUMNS,
  }));
}

/**
 * The value behind one cell. Only the record's own keys are read, so a column
 * such as "constructor" stays empty for a record that does not have it.
 *
 * @param {any} record
 * @param {string[]} parts
 */
function tableCellValue(record, parts) {
  let value = record;
  for (const part of parts) {
    if (!value || !Object.prototype.hasOwnProperty.call(value, part)) return;
    // A split column reads inside an object only, never an array or a string
    if (value !== record && !isPlainObject(value)) return;
    value = value[part];
  }
  return value;
}

/** The full text of one value: a count for an array or object. */
function tableValueText(value) {
  if (value == null) return '';
  if (Array.isArray(value)) {
    return value.length === 1 ? '1 item' : `${value.length} items`;
  }
  if (typeof value === 'object') {
    const count = Object.keys(value).length;
    return count === 1 ? '1 key' : `${count} keys`;
  }
  return safeOneLine(value, Infinity);
}

/**
 * What one value sorts by: null when empty, a number for numbers and for the
 * count of an array or object, otherwise the text.
 *
 * @returns {number|string|null}
 */
function tableValueSort(value, text) {
  if (!text) return null;
  if (typeof value === 'number') return value;
  if (Array.isArray(value)) return value.length;
  if (typeof value === 'object') return Object.keys(value).length;
  return text;
}

function tableCellHtml(text) {
  return escapeHtml(safeOneLine(text, TABLE_CELL_MAX_CHARS));
}

/**
 * A column as the table uses it, whether it comes from the data or a template.
 * `text` is the full text the filter matches, `html` what the cell shows.
 *
 * @typedef {Object} TableColumn
 * @property {string} id
 * @property {string} label
 * @property {boolean} hidden Off until the user turns it on
 * @property {(record: any) => string} text
 * @property {(record: any) => number|string|null} sortValue
 * @property {(record: any) => string} html
 */

/**
 * A default column. A nested object in a column that is split is shown by the
 * split columns, not here.
 *
 * @param {{ parts: string[], label: string, hidden: boolean }} column
 * @param {Set<string>} splitKeys
 * @returns {TableColumn}
 */
function defaultTableColumn({ parts, label, hidden }, splitKeys) {
  const read = (record) => {
    const value = tableCellValue(record, parts);
    const shownElsewhere =
      parts.length === 1 && splitKeys.has(parts[0]) && isPlainObject(value);
    return shownElsewhere ? undefined : value;
  };
  const text = (record) => tableValueText(read(record));

  return {
    id: JSON.stringify(parts),
    label,
    hidden,
    text,
    sortValue: (record) => tableValueSort(read(record), text(record)),
    html: (record) => tableCellHtml(text(record)),
  };
}

/** Badges for chip names, up to about the length of a text cell. */
function tableChipsHtml(names) {
  const badges = [];
  let length = 0;
  for (const name of names) {
    if (length >= TABLE_CELL_MAX_CHARS) {
      badges.push('…');
      break;
    }
    length += name.length;
    badges.push(`<span class="badge">${escapeHtml(name)}</span>`);
  }
  return badges.join(' ');
}

/**
 * A column from a template field, formatted as in Records mode, on one line.
 *
 * @param {any} field
 * @returns {TableColumn}
 */
function templateTableColumn(field) {
  const path = field.path.trim();
  const label = field.label.trim();
  const format = toText(field.format || 'text')
    .trim()
    .toLowerCase();
  const read = (record) => getValueAtPath(record, path);

  let text = (record) => tableValueText(read(record));
  let sortValue = (record) => tableValueSort(read(record), text(record));
  let html = (record) => tableCellHtml(text(record));

  if (format === 'badge') {
    html = (record) => {
      const value = read(record);
      const shown = text(record);
      if (!shown || typeof value === 'object') return tableCellHtml(shown);
      const badgeText = safeOneLine(value, 60);
      return `<span class="badge${badgeClasses(field, badgeText)}">${escapeHtml(badgeText)}</span>`;
    };
  } else if (format === 'date') {
    text = (record) => safeOneLine(formatDateTime(read(record)), Infinity);
    // By time, not by how the date is written. Text that is not a date sorts
    // as text.
    sortValue = (record) => {
      const value = read(record);
      // A date alone sorts as the start of that day in local time, the same
      // day it shows
      const time =
        typeof value === 'string'
          ? Date.parse(DATE_ONLY.test(value) ? `${value}T00:00` : value)
          : NaN;
      return Number.isNaN(time)
        ? tableValueSort(value, text(record))
        : time;
    };
  } else if (format === 'link') {
    text = (record) => {
      const value = read(record);
      return typeof value === 'string' ? safeOneLine(value, Infinity) : '';
    };
    html = (record) => {
      const value = read(record);
      if (!looksLikeUrl(value)) return tableCellHtml(text(record));
      return `<a href="${escapeHtml(value)}" target="_blank" rel="noreferrer">${tableCellHtml(text(record))}</a>`;
    };
  } else if (format === 'chips') {
    const names = (record) => chipNames(read(record));
    text = (record) => names(record).join(' ');
    sortValue = (record) => names(record).length || null;
    html = (record) => tableChipsHtml(names(record));
  } else if (format === 'multiline') {
    text = (record) => {
      const value = read(record);
      return typeof value === 'string'
        ? safeOneLine(decodeEntities(value), Infinity)
        : '';
    };
  }

  // The "t:" keeps these apart from the ids of default columns
  const id = `t:${JSON.stringify([path, label])}`;
  return { id, label, hidden: false, text, sortValue, html };
}

/**
 * The columns a template gives a table: its "table.columns", or else its layout
 * fields, without the ones that only make sense as blocks.
 *
 * @param {any} tpl A validated template
 * @returns {TableColumn[]}
 */
function templateTableColumns(tpl) {
  const fields =
    tpl.table?.columns ??
    tpl.layout
      .flatMap((section) => section.fields)
      .filter((f) => {
        const format = toText(f.format || '')
          .trim()
          .toLowerCase();
        const hasSubFields = Array.isArray(f.fields) && f.fields.length;
        return format !== 'json' && format !== 'kvlist' && !hasSubFields;
      });

  const columns = fields
    .filter((f) => f.hidden !== true)
    .map(templateTableColumn);
  // The same path and label twice gives one column
  return [...new Map(columns.map((c) => [c.id, c])).values()];
}

/**
 * The one template a table uses, picked by the Template dropdown.
 *
 * @param {any[]} records
 * @returns {{ entry: any, note: string }} `note` says why there is none
 */
function chooseTableTemplate(records) {
  const selected = state.activeTemplateId;
  if (!selected) return { entry: null, note: '' };

  if (selected === TEMPLATE_AUTO_ID) {
    const votes = new Map();
    for (const record of records.slice(0, TABLE_AUTO_SAMPLE)) {
      const best = getBestTemplateForRecord(record);
      if (best) votes.set(best.entry, (votes.get(best.entry) || 0) + 1);
    }

    // A tie goes to the template loaded first
    let entry = null;
    for (const candidate of state.templates) {
      if ((votes.get(candidate) || 0) > (votes.get(entry) || 0)) {
        entry = candidate;
      }
    }
    return {
      entry,
      note: entry ? '' : 'No template matches. Showing default columns.',
    };
  }

  const entry = getExplicitActiveTemplate();
  if (!entry) return { entry: null, note: '' };
  if (records.some((r) => templateMatchesRecord(entry.template, r))) {
    return { entry, note: '' };
  }
  return {
    entry: null,
    note: `${entry.name} matches no record. Showing default columns.`,
  };
}

/**
 * The columns for a table, the line that says where they came from, and the id
 * of the template that supplied them ('' for default columns).
 *
 * @param {any[]} records
 * @returns {{ columns: TableColumn[], note: string, source: string }}
 */
function tableColumnsFor(records) {
  let { entry, note } = chooseTableTemplate(records);

  if (entry) {
    const columns = templateTableColumns(entry.template);
    if (columns.length) {
      return { columns, note: `Columns from: ${entry.name}`, source: entry.id };
    }
    note = `${entry.name} has no table columns. Showing default columns.`;
  }

  const defaults = buildTableColumns(records);
  const splitKeys = new Set(
    defaults.filter((c) => c.parts.length > 1).map((c) => c.parts[0]),
  );
  const columns = defaults.map((c) => defaultTableColumn(c, splitKeys));
  return { columns, note, source: '' };
}

/** Empty cells go last in both directions; numbers come before text. */
function compareTableValues(a, b, dir) {
  if (a === null || b === null) return (a === null) - (b === null);

  const aNumber = typeof a === 'number';
  const bNumber = typeof b === 'number';
  let result;
  if (aNumber && bNumber) result = a - b;
  else if (aNumber || bNumber) result = aNumber ? -1 : 1;
  else result = TABLE_COLLATOR.compare(a, b);

  return dir === 'desc' ? -result : result;
}

function getTableUi(fileId) {
  if (!state.tableUiByFileId[fileId]) {
    state.tableUiByFileId[fileId] = {
      page: 0,
      sort: null,
      filter: '',
      boxes: new Map(),
      source: '',
    };
  }
  return state.tableUiByFileId[fileId];
}

function isColumnShown(column, ui) {
  return ui.boxes.get(column.id) ?? !column.hidden;
}

/**
 * The rows to show, as positions in `records`: filtered, then sorted. Only this
 * list is reordered, never the records.
 */
function tableRowOrder(records, shown, ui) {
  let order = records.map((_, i) => i);

  const terms = parseSearchTerms(ui.filter);
  if (terms.length) {
    order = order.filter((i) =>
      textsMatch(
        shown.map((c) => c.text(records[i]).toLowerCase()),
        terms,
      ),
    );
  }

  if (!ui.sort) return order;
  const { id, dir } = ui.sort;

  if (id === TABLE_NUMBER_ID) return dir === 'desc' ? order.reverse() : order;

  // A sort on a column that is not shown is ignored
  const column = shown.find((c) => c.id === id);
  if (!column) return order;

  return order
    .map((i) => [i, column.sortValue(records[i])])
    .sort((a, b) => compareTableValues(a[1], b[1], dir))
    .map(([i]) => i);
}

function renderTableHeader(id, label, ui, extraClass = '') {
  const dir = ui.sort?.id === id ? ui.sort.dir : null;
  const sorted = dir
    ? ` aria-sort="${dir === 'asc' ? 'ascending' : 'descending'}"`
    : '';
  const arrow = dir ? (dir === 'asc' ? '▲' : '▼') : '';

  return `<th scope="col" class="${extraClass}"${sorted}>
    <button type="button" class="table-sort" data-sort="${escapeHtml(id)}">
      ${escapeHtml(label)}
      <span class="table-arrow" aria-hidden="true">${arrow}</span>
    </button>
  </th>`;
}

/** The table itself: the headers and one page of rows. */
function renderTable(records, shown, pageRows, ui) {
  const head =
    renderTableHeader(TABLE_NUMBER_ID, '#', ui, 'table-num') +
    shown.map((c) => renderTableHeader(c.id, c.label, ui)).join('');

  const body = pageRows
    .map((i) => {
      const cells = shown.map((c) => `<td>${c.html(records[i])}</td>`).join('');
      const open = `<button type="button" class="table-open" aria-label="Open record ${i + 1}">${i + 1}</button>`;
      return `<tr data-row="${i}"><td class="table-num">${open}</td>${cells}</tr>`;
    })
    .join('');

  const none = pageRows.length
    ? ''
    : `<p class="table-no-match">No rows match</p>`;

  return `
    <table class="record-table">
      <thead><tr>${head}</tr></thead>
      <tbody>${body}</tbody>
    </table>
    ${none}
  `;
}

/** Show a record picked from the table in Records mode. */
function openTableRecord(fileId, index) {
  state.viewModeByFileId[fileId] = 'records';
  state.selectedRecordIndexByFileId[fileId] = index;
  // The record must be in the dropdown, so no filter may leave it out
  state.recordFilterByFileId[fileId] = '';

  // The picked record wins over a dataset jump not yet carried over
  const dsEntry = state.datasetUiByFileId[fileId];
  if (dsEntry) dsEntry.carryToRecords = false;

  renderViewer();

  if (els.recordSelect.disabled) els.modeSelect.focus();
  else els.recordSelect.focus();
}

/**
 * One row per record, numbered as Records mode counts them. The tools are drawn
 * once, so the filter box keeps the cursor; only the table is redrawn.
 *
 * @param {number} fileId
 * @param {any[]} records
 */
function showTableView(fileId, records) {
  if (!records.length) {
    els.viewer.innerHTML = `<div class="empty-state">No records to show</div>`;
    return;
  }

  const ui = getTableUi(fileId);
  const { columns, note, source } = tableColumnsFor(records);
  // Other columns mean other rows on each page
  if (ui.source !== source) {
    ui.source = source;
    ui.page = 0;
  }

  const boxes = columns
    .map(
      (c, i) => `<label class="table-column">
        <input type="checkbox" data-column="${i}"${isColumnShown(c, ui) ? ' checked' : ''} />
        <span>${escapeHtml(c.label)}</span>
      </label>`,
    )
    .join('');

  els.viewer.innerHTML = `
    <div class="table-view">
      <div class="table-tools">
        <input type="search" class="table-filter" placeholder="Filter rows… e.g. open, high"
          title="Separate terms with commas. Or / And chooses whether any or every term must match."
          aria-label="Filter table rows" autocomplete="off" />
        <button type="button" class="mini-btn table-columns-btn"
          aria-expanded="false" aria-controls="tableColumns">Columns</button>
        <span class="table-count" aria-live="polite"></span>
        <span class="table-pager">
          <button type="button" class="mini-btn" data-page="-1">Previous</button>
          <button type="button" class="mini-btn" data-page="1">Next</button>
        </span>
      </div>
      ${note ? `<p class="template-source">${escapeHtml(note)}</p>` : ''}
      <div id="tableColumns" class="table-columns" role="group" aria-label="Columns" hidden>${boxes}</div>
      <div class="table-scroll" tabindex="0" role="region" aria-label="Table of records"></div>
    </div>
  `;

  const view = els.viewer.querySelector('.table-view');
  const filterInput = view.querySelector('.table-filter');
  const columnsButton = view.querySelector('.table-columns-btn');
  const columnList = view.querySelector('.table-columns');
  const count = view.querySelector('.table-count');
  const pager = view.querySelector('.table-pager');
  const [previous, next] = pager.querySelectorAll('button');
  const box = view.querySelector('.table-scroll');

  let shown = [];
  const draw = ({ toTop = false } = {}) => {
    shown = columns.filter((c) => isColumnShown(c, ui));
    const order = tableRowOrder(records, shown, ui);

    const pages = Math.max(1, Math.ceil(order.length / TABLE_PAGE_SIZE));
    ui.page = clamp(ui.page, 0, pages - 1);
    const first = ui.page * TABLE_PAGE_SIZE;
    const pageRows = order.slice(first, first + TABLE_PAGE_SIZE);

    const { scrollLeft, scrollTop } = box;
    const focusedSort = box.contains(document.activeElement)
      ? document.activeElement.dataset.sort
      : undefined;

    box.innerHTML = renderTable(records, shown, pageRows, ui);
    box.scrollLeft = scrollLeft;
    box.scrollTop = toTop ? 0 : scrollTop;

    if (focusedSort !== undefined) {
      Array.from(box.querySelectorAll('.table-sort'))
        .find((b) => b.dataset.sort === focusedSort)
        ?.focus({ preventScroll: true });
    }

    const range = pageRows.length
      ? `Rows ${first + 1}–${first + pageRows.length} of ${order.length}`
      : 'Rows 0 of 0';
    count.textContent = parseSearchTerms(ui.filter).length
      ? `${range} matches (${records.length} total)`
      : range;

    const focused = document.activeElement;
    pager.hidden = pages === 1;
    previous.disabled = ui.page === 0;
    next.disabled = ui.page === pages - 1;
    // Keep the keyboard on the pager when the button just used is now off
    if (focused === next && next.disabled) previous.focus();
    if (focused === previous && previous.disabled) next.focus();
  };

  pager.addEventListener('click', (e) => {
    const button = e.target.closest('button[data-page]');
    if (!button) return;
    ui.page += Number(button.dataset.page);
    draw({ toTop: true });
  });

  // The filter is set at once, so a redraw in the meantime uses the current one
  const drawDebounced = makeDebouncedInputHandler(
    () => draw({ toTop: true }),
    200,
  );
  filterInput.value = ui.filter;
  filterInput.addEventListener('input', () => {
    ui.filter = filterInput.value.trim();
    ui.page = 0;
    drawDebounced();
  });

  const openColumns = (open) => {
    columnList.hidden = !open;
    columnsButton.setAttribute('aria-expanded', String(open));
  };
  columnsButton.addEventListener('click', (e) => {
    openColumns(columnList.hidden);
    // Opened from the keyboard (no mouse click count): go straight to the list,
    // which would otherwise come after Previous and Next in the Tab order
    if (!columnList.hidden && e.detail === 0) {
      columnList.querySelector('input').focus();
    }
  });
  view.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || columnList.hidden) return;
    e.preventDefault();
    openColumns(false);
    columnsButton.focus();
  });

  columnList.addEventListener('change', (e) => {
    const column = columns[Number(e.target.dataset.column)];
    if (!column) return;
    ui.boxes.set(column.id, e.target.checked);
    // Hiding the sorted column returns to file order
    if (!e.target.checked && ui.sort?.id === column.id) ui.sort = null;
    draw();
  });

  box.addEventListener('click', (e) => {
    const sortButton = e.target.closest('.table-sort');
    if (sortButton) {
      const id = sortButton.dataset.sort;
      if (ui.sort?.id !== id) ui.sort = { id, dir: 'asc' };
      else if (ui.sort.dir === 'asc') ui.sort = { id, dir: 'desc' };
      else ui.sort = null;
      ui.page = 0;
      draw({ toTop: true });
      return;
    }

    // A link in a cell is followed, and does not open the record
    if (e.target.closest('a')) return;

    const row = e.target.closest('tr[data-row]');
    if (!row) return;
    // Selecting text in a cell is not a request to open the record
    const selection = window.getSelection();
    if (!selection.isCollapsed && row.contains(selection.anchorNode)) return;
    openTableRecord(fileId, Number(row.dataset.row));
  });

  // A cut-off cell shows its full value on hover. Checked at that moment, as
  // column widths change with the window
  box.addEventListener('mouseover', (e) => {
    const cell = e.target.closest('tr[data-row] > td');
    if (!cell) return;
    // The first cell is the row number, not a column
    const column = shown[cell.cellIndex - 1];
    if (!column) return;
    cell.title =
      cell.scrollWidth > cell.clientWidth
        ? column.text(records[Number(cell.parentElement.dataset.row)])
        : '';
  });

  draw();
}

// ===============================
// Templates
// Upload + parse + validate
// ===============================

/**
 * Parse JSON or JSONC (JSON with // and /* *\/ comments).
 * We only support a simple, safe subset:
 * - Line comments: // ...
 * - Block comments: /* ... *\/
 * - Trailing commas in objects/arrays are NOT supported (keep it strict)
 * @param {string} text
 * @returns {any}
 */
function parseJsonOrJsonc(text) {
  const stripped = stripJsoncComments(text);
  return JSON.parse(stripped);
}

/**
 * Remove // and / * * / comments, while trying not to break strings.
 * This is a small state machine, not a regex hack.
 * @param {string} input
 */
function stripJsoncComments(input) {
  let out = '';
  let i = 0;

  let inString = false;
  let stringQuote = '"';
  let escaped = false;

  while (i < input.length) {
    const c = input[i];
    const next = input[i + 1];

    if (inString) {
      out += c;

      if (escaped) {
        escaped = false;
      } else if (c === '\\') {
        escaped = true;
      } else if (c === stringQuote) {
        inString = false;
      }

      i++;
      continue;
    }

    // Enter string
    if (c === '"' || c === "'") {
      inString = true;
      stringQuote = c;
      out += c;
      i++;
      continue;
    }

    // Line comment //
    if (c === '/' && next === '/') {
      i += 2;
      while (i < input.length && input[i] !== '\n') i++;
      continue;
    }

    // Block comment /* */
    if (c === '/' && next === '*') {
      i += 2;
      while (i < input.length) {
        if (input[i] === '*' && input[i + 1] === '/') {
          i += 2;
          break;
        }
        // Keep line breaks so parse errors report the right line
        if (input[i] === '\n') out += '\n';
        i++;
      }
      continue;
    }

    out += c;
    i++;
  }

  return out;
}

/**
 * Check the optional "table" block.
 *
 * @param {any} table
 * @returns {string|null} What is wrong, or null
 */
function validateTableBlock(table) {
  if (table == null) return null;
  if (!isPlainObject(table)) return 'table must be an object if provided.';
  if (table.columns === undefined) return null;
  if (!Array.isArray(table.columns) || !table.columns.length) {
    return 'table.columns must be a non-empty array.';
  }

  for (const [i, column] of table.columns.entries()) {
    const where = `table.columns[${i}]`;
    if (!isPlainObject(column)) return `${where} must be an object.`;
    for (const key of ['path', 'label']) {
      if (typeof column[key] !== 'string' || !column[key].trim()) {
        return `${where}.${key} must be a string.`;
      }
    }
  }
  return null;
}

/**
 * Minimal template validation.
 * We are NOT supporting logic, loops, conditions, mutation, or anything fancy.
 * If invalid: return { ok:false, error:"..." }
 * @param {any} t
 */
function validateTemplate(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t)) {
    return { ok: false, error: 'Template must be a JSON object.' };
  }

  if (t.templateVersion !== 1) {
    return { ok: false, error: 'templateVersion must be 1.' };
  }

  if (typeof t.templateName !== 'string' || !t.templateName.trim()) {
    return { ok: false, error: 'templateName must be a non-empty string.' };
  }

  if (!Array.isArray(t.layout)) {
    return { ok: false, error: 'layout must be an array of sections.' };
  }

  for (const [si, section] of t.layout.entries()) {
    if (!section || typeof section !== 'object' || Array.isArray(section)) {
      return { ok: false, error: `layout[${si}] must be an object.` };
    }
    if (typeof section.section !== 'string' || !section.section.trim()) {
      return { ok: false, error: `layout[${si}].section must be a string.` };
    }
    if (!Array.isArray(section.fields)) {
      return { ok: false, error: `layout[${si}].fields must be an array.` };
    }

    for (const [fi, f] of section.fields.entries()) {
      if (!f || typeof f !== 'object' || Array.isArray(f)) {
        return {
          ok: false,
          error: `layout[${si}].fields[${fi}] must be an object.`,
        };
      }
      if (typeof f.path !== 'string' || !f.path.trim()) {
        return {
          ok: false,
          error: `layout[${si}].fields[${fi}].path must be a string.`,
        };
      }
      if (typeof f.label !== 'string' || !f.label.trim()) {
        return {
          ok: false,
          error: `layout[${si}].fields[${fi}].label must be a string.`,
        };
      }
    }
  }

  const tableError = validateTableBlock(t.table);
  if (tableError) return { ok: false, error: tableError };

  // Optional blocks: match, recordLabel. We only sanity check types.
  if (t.match != null) {
    if (typeof t.match !== 'object' || Array.isArray(t.match)) {
      return { ok: false, error: 'match must be an object if provided.' };
    }
    if (t.match.requiredKeys != null && !Array.isArray(t.match.requiredKeys)) {
      return {
        ok: false,
        error: 'match.requiredKeys must be an array if provided.',
      };
    }
  }

  if (t.recordLabel != null) {
    if (typeof t.recordLabel !== 'object' || Array.isArray(t.recordLabel)) {
      return { ok: false, error: 'recordLabel must be an object if provided.' };
    }
    if (t.recordLabel.fields != null && !Array.isArray(t.recordLabel.fields)) {
      return {
        ok: false,
        error: 'recordLabel.fields must be an array if provided.',
      };
    }
  }

  return { ok: true, error: null };
}

/**
 * Add template files to state.
 * Accepts .json and .jsonc. Files that do not load are listed on screen with
 * the reason.
 * @param {File[]} files
 */
async function addTemplateFiles(files) {
  if (!files.length) return;

  const errors = [];
  const hadActive = Boolean(state.activeTemplateId);
  const countBefore = state.templates.length;

  for (const f of files) {
    const n = f.name.toLowerCase();
    const isTemplateType =
      n.endsWith('.json') ||
      n.endsWith('.jsonc') ||
      f.type === 'application/json';

    if (!isTemplateType) {
      errors.push({ name: f.name, reason: 'Not a .json or .jsonc file.' });
      continue;
    }

    try {
      const raw = await f.text();
      const parsed = parseJsonOrJsonc(raw);

      const v = validateTemplate(parsed);
      if (!v.ok) {
        console.warn(`JTF: Template rejected (${f.name}): ${v.error}`);
        errors.push({ name: f.name, reason: v.error });
        continue;
      }

      const id = `tpl_${Date.now()}_${Math.random().toString(16).slice(2)}`;
      state.templates.push({
        id,
        name: toText(parsed.templateName),
        rawText: raw,
        template: parsed,
        sourceFileName: f.name,
      });

      // If nothing active yet, set the first valid one
      if (!state.activeTemplateId) {
        state.activeTemplateId = id;
      }
    } catch (err) {
      console.warn(`JTF: Template failed to load (${f.name}):`, err);
      errors.push({ name: f.name, reason: buildJsonErrorMessage(err) });
    }
  }

  renderTemplateSelect();
  refreshGlobalSearch();
  showErrorList(els.templateErrors, els.templateErrorList, errors);

  // Redraw only when this changes what is on screen (a first template, or one
  // more for "Auto" to pick from), so that open sections otherwise stay open
  const added = state.templates.length > countBefore;
  if (added && (!hadActive || state.activeTemplateId === TEMPLATE_AUTO_ID)) {
    renderViewer();
  }
}

/**
 * List the files that did not load. An empty list hides the message.
 * @param {HTMLElement} box
 * @param {HTMLElement} list
 * @param {{ name: string, reason: string }[]} errors
 */
function showErrorList(box, list, errors) {
  list.replaceChildren(
    ...errors.map((e) => {
      const li = document.createElement('li');
      li.textContent = `${e.name}: ${e.reason}`;
      return li;
    }),
  );
  box.hidden = errors.length === 0;
}

/** Refresh the Template dropdown UI from state. */
function renderTemplateSelect() {
  if (!els.templateSelect) return;

  const hasAny = state.templates.length > 0;

  const options = [
    `<option value="">None</option>`,

    // Only show Auto if there is at least one uploaded template
    ...(hasAny
      ? [
          `<option value="${TEMPLATE_AUTO_ID}">Auto (best match)</option>`,
        ]
      : []),

    ...state.templates.map((t) => {
      const label = `${t.name} (${t.sourceFileName})`;
      return `<option value="${escapeHtml(t.id)}">${escapeHtml(
        label,
      )}</option>`;
    }),
  ].join('');

  els.templateSelect.innerHTML = options;
  els.templateSelect.value = state.activeTemplateId || '';
  syncTemplateControlsEnabled();
}

/** The Template dropdown and Clear have nothing to act on in Raw JSON view. */
function syncTemplateControlsEnabled() {
  if (!els.templateSelect) return;

  els.templateSelect.disabled = state.showRaw || !state.templates.length;
  els.clearBtn.disabled = state.showRaw || !state.activeTemplateId;
}

/* ------------------------------------------------------------
    Template system (parse, validate, match, apply)
------------------------------------------------------------ */

/**
 * Return the explicitly selected template registry entry (not “Auto”).
 * @returns {{ id: string, name: string, rawText: string, template: any, sourceFileName: string } | null}
 */
function getExplicitActiveTemplate() {
  const id = state.activeTemplateId;
  if (!id) return null;
  if (id === TEMPLATE_AUTO_ID) return null;
  return state.templates.find((t) => t.id === id) || null;
}

/**
 * Compute a “best match” template for a specific record.
 *
 * Strategy (simple + predictable):
 * 1) Only consider templates that pass templateMatchesRecord().
 * 2) Prefer templates that actually “hit” more fields (countTemplateFieldHits).
 * 3) Break ties by “specificity” (more requiredKeys, then typeField present).
 *
 * Guardrail:
 * - If a template matches but hits 0 fields, we do NOT auto-apply it.
 *
 * @param {any} record
 * @returns {{ entry: any, templateObj: any } | null}
 */
function getBestTemplateForRecord(record) {
  if (!record || typeof record !== 'object') return null;
  if (!state.templates.length) return null;

  let best = null;
  let bestScore = -1;

  for (const entry of state.templates) {
    const tpl = entry.template;

    // Must pass match rules first
    if (!templateMatchesRecord(tpl, record)) continue;

    // Must actually have useful fields on this record
    const hits = countTemplateFieldHits(tpl, record);
    if (hits <= 0) continue;

    const m = tpl && typeof tpl === 'object' ? tpl.match : null;
    const requiredKeysCount =
      m && Array.isArray(m.requiredKeys)
        ? m.requiredKeys.filter(Boolean).length
        : 0;
    const hasTypeField = Boolean(
      m && typeof m.typeField === 'string' && m.typeField.trim(),
    );

    // Score: hits dominate, then specificity
    const score =
      hits * 1000 + requiredKeysCount * 10 + (hasTypeField ? 100 : 0);

    if (score > bestScore) {
      bestScore = score;
      best = { entry, templateObj: tpl };
    }
  }

  return best;
}

/**
 * Templates apply ONLY in Records and Table mode.
 * Dataset mode is a browsing view and must never apply templates.
 *
 * @param {boolean} datasetMode
 * @returns {boolean}
 */
function canApplyTemplates(datasetMode) {
  return datasetMode !== true;
}

/**
 * Resolve the template to use for a given record, based on the template dropdown.
 * - None: null
 * - Explicit template: only if it matches the record
 * - Auto: best match for this record
 *
 * @param {any} record
 * @returns {{ entry: any, templateObj: any } | null}
 */
function getTemplateForRecord(record, datasetMode) {
  // Hard stop: never apply templates in Dataset mode
  if (!canApplyTemplates(datasetMode)) return null;

  const sel = state.activeTemplateId;

  // None selected
  if (!sel) return null;

  // Auto
  if (sel === TEMPLATE_AUTO_ID) {
    return getBestTemplateForRecord(record);
  }

  // Explicit
  const explicit = getExplicitActiveTemplate();
  if (!explicit) return null;

  const tplObj = explicit.template;
  if (!templateMatchesRecord(tplObj, record)) return null;

  // An explicit choice that matches but has 0 hits is still returned: the
  // renderer shows a hint and the fallback view
  return { entry: explicit, templateObj: tplObj };
}

/**
 * Returns true if a template "matches" a record.
 * v1 rules (simple + predictable):
 * - requiredKeys: every key must exist on the record (top-level keys)
 * - typeField/typeValue: if both are set, record[typeField] must equal typeValue
 *
 * @param {any} tpl
 * @param {any} record
 */
function templateMatchesRecord(tpl, record) {
  if (!tpl || typeof tpl !== 'object') return false;
  if (!record || typeof record !== 'object') return false;

  const m = tpl.match;
  if (!m || typeof m !== 'object') return true; // no match block means "apply broadly"

  // requiredKeys: top-level keys only (by design for v1)
  if (Array.isArray(m.requiredKeys) && m.requiredKeys.length) {
    for (const k of m.requiredKeys) {
      if (typeof k !== 'string' || !k.trim()) continue;
      if (!Object.prototype.hasOwnProperty.call(record, k)) return false;
    }
  }

  // typeField/typeValue: optional
  if (
    typeof m.typeField === 'string' &&
    m.typeField.trim() &&
    m.typeValue != null
  ) {
    const field = m.typeField.trim();
    const expected = toText(m.typeValue).trim();
    const actual = getValueAtPath(record, field);

    if (actual == null) return false;
    if (toText(actual).trim() !== expected) return false;
  }

  return true;
}

init();
