// Runs before first paint (external file so the CSP can forbid inline scripts).
// Applies the last-used theme to avoid a light/dark flash.
(function () {
  try {
    var mode = localStorage.getItem('zona.theme') || 'dark';
    var dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#06050a' : '#faf5f9');
  } catch (e) {
    /* default dark */
  }
})();
