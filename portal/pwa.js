/* Look At This Media · install the command center as an app (Android/desktop: a prompt; iPhone: Share → Add to Home Screen). */
(function () {
  var deferred = null;
  var standalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; document.querySelectorAll('[data-install]').forEach(function (b) { b.hidden = false; }); });
  window.addEventListener('appinstalled', function () { deferred = null; document.querySelectorAll('[data-install]').forEach(function (b) { b.hidden = true; }); });
  window.LATM_PWA = {
    canPrompt: function () { return !!deferred; },
    prompt: function () { if (!deferred) return; deferred.prompt(); deferred.userChoice.finally(function () { deferred = null; }); },
    help: function () {
      if (standalone) return 'It is installed. You are using it now.';
      if (ios) return 'On iPhone: open this page in Safari, tap the Share button, then “Add to Home Screen”.';
      return deferred ? '' : 'On Android: Chrome menu ⋮ → “Install app”. On a computer: the install icon in the address bar.';
    }
  };
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', function () { try { navigator.serviceWorker.register('sw.js').catch(function () {}); } catch (e) {} });
  }
})();
