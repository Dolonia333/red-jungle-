/* Look At This Media · portal updates.
   Every build writes portal/version.json and puts the same build id in config.js (window.LATM_BUILD).
   An open command center, CRM or client portal checks version.json now and then; when a newer build is live it shows a
   small "new version" notice. Reloading picks it up. If the tab is in the background and nothing is being typed or
   saved, it reloads by itself the next time someone comes back to it, so a tablet left open all week stays current.
   For the owner it also checks the database is on the version this build expects (see RELEASES.md). */
(function () {
  var BUILD = window.LATM_BUILD;
  if (!BUILD || !window.fetch) return;
  var base = (function () { var s = document.currentScript && document.currentScript.src; return s ? s.replace(/update\.js(\?.*)?$/, '') : ''; })();
  var latest = null, last = 0, shown = false, hiddenAt = 0;

  function dirty() {
    if (window.LATM_DIRTY) return true;                                   /* e.g. the CRM is still saving */
    if (document.querySelector('#drawer, .drawer.on, dialog[open], [role="dialog"][aria-modal="true"]')) return true;
    var a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
    var f = document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=search]), textarea');
    for (var i = 0; i < f.length; i++) if (f[i].value !== f[i].defaultValue && f[i].offsetParent !== null) return true;
    return false;
  }

  function reload() { try { sessionStorage.setItem('latm-updated', BUILD + '>' + latest); } catch (e) {} location.reload(); }

  function show() {
    if (shown) return; shown = true;
    try { navigator.serviceWorker && navigator.serviceWorker.getRegistration().then(function (r) { if (r) r.update(); }); } catch (e) {}
    var el = document.createElement('div');
    el.className = 'latm-update'; el.setAttribute('role', 'status');
    el.innerHTML = '<span>A new version of the portal is ready.</span><button type="button" data-u="go">Reload</button><button type="button" data-u="x" aria-label="Later">Later</button>';
    var phone = document.body.classList.contains('cportal') && matchMedia('(max-width: 760px)').matches;
    el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:' + (phone ? 'calc(92px + env(safe-area-inset-bottom, 0px))' : '20px')
      + ';z-index:3000;display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:center;max-width:calc(100vw - 32px);box-sizing:border-box;'
      + 'padding:10px 12px 10px 18px;border-radius:999px;background:#1D1D1F;color:#F5F5F7;font:500 14px/1.3 Inter,system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.18)';
    el.querySelectorAll('button').forEach(function (b) {
      b.style.cssText = 'min-height:36px;padding:0 14px;border-radius:999px;border:1px solid ' + (b.dataset.u === 'go' ? '#F5F5F7;background:#F5F5F7;color:#1D1D1F' : 'rgba(245,245,247,.4);background:transparent;color:#F5F5F7') + ';font:inherit;cursor:pointer';
    });
    el.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.u === 'go') reload(); else { el.remove(); }
    });
    document.body.appendChild(el);
  }

  function check() {
    if (Date.now() - last < 60000) return; last = Date.now();
    fetch(base + 'version.json?t=' + Date.now(), { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) {
      if (!v || !v.build || v.build === BUILD) return;
      latest = v.build; window.LATM_LATEST = v;
      show();
    }).catch(function () {});
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (latest && hiddenAt && Date.now() - hiddenAt > 60000 && !dirty()) { reload(); return; }
    check();
  });
  window.addEventListener('online', check);
  setTimeout(check, 20000);
  setInterval(function () { if (!document.hidden) check(); }, 10 * 60000);

  try {
    var was = sessionStorage.getItem('latm-updated');
    if (was) { sessionStorage.removeItem('latm-updated'); setTimeout(function () { if (window.Portal && Portal.toast) Portal.toast('Updated to the newest version'); }, 1200); }
  } catch (e) {}

  /* Owner only: is the database on the version this build of the portal expects? */
  function checkSchema(DB) {
    if (!DB || !DB.schemaVersion) return;
    fetch(base + 'version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) {
      if (!v || !v.schema) return null;
      return DB.schemaVersion().then(function (have) {
        if (have == null || Number(have) >= Number(v.schema)) return;
        var el = document.createElement('div');
        el.setAttribute('role', 'alert');
        el.style.cssText = 'position:sticky;top:0;z-index:2500;padding:12px 18px;background:#1D1D1F;color:#F5F5F7;font:500 14px/1.45 Inter,system-ui,sans-serif;text-align:center';
        el.textContent = 'The database needs an update: it is on version ' + have + ' and this portal expects ' + v.schema
          + '. Run the newest backend/schema.sql in Supabase (RELEASES.md explains). Until then some features may not save.';
        document.body.insertBefore(el, document.body.firstChild);
      });
    }).catch(function () {});
  }

  window.LATM_UPDATE = { check: function () { last = 0; check(); }, checkSchema: checkSchema, build: BUILD };
})();
