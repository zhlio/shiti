/** 日间、夜间和跟随系统模式；同步本地偏好、页面配色与 Android 系统栏。 */
(() => {
  const key = 'shiti:appearance';
  const choices = ['system', 'light', 'dark'];
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  let preference = 'system';
  let systemDark = media.matches;
  try { preference = localStorage.getItem(key) || 'system'; } catch { /* Storage may be unavailable. */ }
  if (window.ShitiAppearance) {
    preference = window.ShitiAppearance.getPreference();
    systemDark = window.ShitiAppearance.isSystemDark();
  }
  if (!choices.includes(preference)) preference = 'system';
  let appliedPreference;
  let appliedDark;

  function apply() {
    const dark = preference === 'dark' || (preference === 'system' && systemDark);
    if (dark !== appliedDark) {
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#121722' : '#f6f8fc');
    }
    if (preference !== appliedPreference || dark !== appliedDark) {
      window.ShitiAppearance?.setAppearance(preference, dark);
    }
    appliedPreference = preference;
    appliedDark = dark;
  }

  window.ShitiTheme = {
    getPreference: () => preference,
    setPreference(value) {
      if (!choices.includes(value) || value === preference) return;
      preference = value;
      try { localStorage.setItem(key, value); } catch { /* Native preferences still persist in the app. */ }
      apply();
    },
  };
  const onSystemChange = event => {
    // Android supplies its actual UI mode; this also supports older WebViews
    // whose prefers-color-scheme query does not follow the device setting.
    systemDark = window.ShitiAppearance ? window.ShitiAppearance.isSystemDark() : event.matches;
    apply();
  };
  if (media.addEventListener) media.addEventListener('change', onSystemChange);
  else media.addListener(onSystemChange);
  window.addEventListener('shiti:system-theme', event => {
    systemDark = Boolean(event.detail.dark);
    apply();
  });
  apply();
})();
