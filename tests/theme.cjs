const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../static/theme.js'), 'utf8');
const key = 'shiti:appearance';

function boot({ systemDark = false, saved, legacyMedia = false, storageAvailable = true, bridge } = {}) {
  const values = saved || new Map();
  const events = new Map();
  const media = { matches: systemDark };
  let mediaChange;
  if (legacyMedia) {
    media.addListener = listener => { mediaChange = listener; };
  } else {
    media.addEventListener = (type, listener) => {
      assert.equal(type, 'change');
      mediaChange = listener;
    };
  }
  const meta = { content: null, setAttribute(name, value) {
    assert.equal(name, 'content');
    this.content = value;
  } };
  const document = {
    documentElement: { dataset: {}, style: {} },
    querySelector: selector => selector === 'meta[name="theme-color"]' ? meta : null,
  };
  const window = {
    matchMedia: query => {
      assert.equal(query, '(prefers-color-scheme: dark)');
      return media;
    },
    addEventListener: (type, listener) => events.set(type, listener),
  };
  if (bridge) window.ShitiAppearance = bridge;
  const sandbox = { window, document };
  if (storageAvailable) {
    sandbox.localStorage = {
      getItem: name => values.get(name) ?? null,
      setItem: (name, value) => values.set(name, value),
    };
  }
  vm.runInNewContext(script, sandbox, { filename: 'static/theme.js' });
  return {
    window, document, meta, values,
    mediaChange(dark) {
      assert.equal(typeof mediaChange, 'function');
      media.matches = dark;
      mediaChange({ matches: dark });
    },
    nativeChange(dark) {
      const listener = events.get('shiti:system-theme');
      assert.equal(typeof listener, 'function');
      listener({ detail: { dark } });
    },
  };
}

function assertAppearance(app, preference, dark) {
  assert.equal(app.window.ShitiTheme.getPreference(), preference);
  assert.equal(app.document.documentElement.dataset.theme, dark ? 'dark' : 'light');
  assert.equal(app.document.documentElement.style.colorScheme, dark ? 'dark' : 'light');
  assert.equal(app.meta.content, dark ? '#121722' : '#f6f8fc');
}

// Default preference follows the OS and updates while the page remains open.
{
  const app = boot();
  assertAppearance(app, 'system', false);
  app.mediaChange(true);
  assertAppearance(app, 'system', true);
  app.mediaChange(false);
  assertAppearance(app, 'system', false);
}

// Manual choices persist and must not be replaced by media-query changes.
{
  const app = boot();
  app.window.ShitiTheme.setPreference('light');
  assert.equal(app.values.get(key), 'light');
  app.mediaChange(true);
  assertAppearance(app, 'light', false);
  app.window.ShitiTheme.setPreference('dark');
  assert.equal(app.values.get(key), 'dark');
  app.mediaChange(false);
  assertAppearance(app, 'dark', true);
  app.window.ShitiTheme.setPreference('invalid');
  assertAppearance(app, 'dark', true);
}

// A new page load restores the saved choice; corrupt values fall back to OS.
{
  const saved = new Map([[key, 'dark']]);
  assertAppearance(boot({ systemDark: false, saved }), 'dark', true);
  saved.set(key, 'system');
  assertAppearance(boot({ systemDark: true, saved }), 'system', true);
  saved.set(key, 'invalid');
  assertAppearance(boot({ systemDark: false, saved }), 'system', false);
}

// The native bridge owns the initial settings and receives each appearance.
{
  const notifications = [];
  let nativeDark = true;
  const bridge = {
    getPreference: () => 'system',
    isSystemDark: () => nativeDark,
    setAppearance: (preference, dark) => notifications.push([preference, dark]),
  };
  const app = boot({ systemDark: false, saved: new Map([[key, 'light']]), bridge });
  assertAppearance(app, 'system', true);
  assert.deepEqual(notifications.at(-1), ['system', true]);
  nativeDark = false;
  app.mediaChange(true); // Native UI mode takes precedence over stale media.matches.
  assertAppearance(app, 'system', false);
  assert.deepEqual(notifications.at(-1), ['system', false]);
  app.window.ShitiTheme.setPreference('dark');
  assert.deepEqual(notifications.at(-1), ['dark', true]);
}

// Android's event updates system mode even when matchMedia is unchanged.
{
  const app = boot();
  app.nativeChange(true);
  assertAppearance(app, 'system', true);
  app.window.ShitiTheme.setPreference('light');
  app.nativeChange(false);
  assertAppearance(app, 'light', false);
}

// Restricted storage and old WebView media APIs must remain usable.
{
  const app = boot({ storageAvailable: false, legacyMedia: true });
  assertAppearance(app, 'system', false);
  app.mediaChange(true);
  assertAppearance(app, 'system', true);
  assert.doesNotThrow(() => app.window.ShitiTheme.setPreference('light'));
  assertAppearance(app, 'light', false);
}

console.log('theme: 7 scenarios passed');
