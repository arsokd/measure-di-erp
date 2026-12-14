// Registers the service worker (see public/sw.js, served at the site root
// as /sw.js) on every page, including the pre-login pages that don't load
// auth-guard.js. Since 2026-12-14 it also keeps pages so the app opens
// without internet (network-first; see sw.js). Safe to call repeatedly;
// the browser no-ops if a matching registration already exists.
// Skipped for automated test browsers (navigator.webdriver): requests a
// service worker answers bypass the tests' Firebase stub. A test that
// wants it sets localStorage.forceServiceWorker = '1'.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function() {
    var forced = false;
    try { forced = localStorage.getItem('forceServiceWorker') === '1'; } catch (e) {}
    if (navigator.webdriver && !forced) return;
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(function(err) {
      console.warn('Service worker registration failed:', err);
    });
  });
}
