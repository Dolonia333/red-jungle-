/* Look At This Media · video review.
   A delivery with a direct video file (video_url) can be reviewed in the portal: play it, pause on a moment,
   and leave a note pinned to that time. Clients add notes through add_review_comment(); the team resolves them.
   Used by the client portal (client.js) and the command center (ops.js). */
window.LATM_REVIEW = function (o) {
  var P = o.P, esc = P.esc, d = o.deliverable;
  var showOld = false;
  function notes() {
    return (o.comments() || []).filter(function (c) { return c.deliverable_id === d.id && (showOld || (c.version || 1) === (d.version || 1)); })
      .sort(function (a, b) { return (b.version || 1) - (a.version || 1) || a.t - b.t; });
  }
  function src() { return d.video_url || ''; }
  function list() {
    var rows = notes(), open = rows.filter(function (c) { return !c.resolved && (c.version || 1) === (d.version || 1); }).length;
    return '<header class="rv-head"><h2>Notes <span class="muted">· version ' + (d.version || 1) + '</span></h2><span class="muted" data-rv-open>' + open + ' open</span></header>'
      + (rows.length ? '<ol class="rv-list">' + rows.map(function (c) {
        var old = (c.version || 1) !== (d.version || 1);
        return '<li class="' + (c.resolved ? 'done' : '') + (old ? ' old' : '') + '"><button type="button" class="rv-t" data-rv-seek="' + c.t + '" aria-label="Play from ' + P.mmss(c.t) + '">' + P.mmss(c.t) + '</button>'
          + '<div class="rv-body"><b>' + esc(c.author_name || (c.from_client ? 'Client' : 'Team')) + (c.from_client && !o.isClient ? ' <span class="badge hold" style="height:20px">Client</span>' : '') + (old ? ' <span class="muted">· v' + c.version + '</span>' : '') + '</b><p>' + esc(c.body) + '</p></div>'
          + (o.canResolve && !old ? '<label class="rv-res"><input type="checkbox" data-rv-resolve="' + c.id + '"' + (c.resolved ? ' checked' : '') + '><span>Done</span></label>' : (c.resolved ? '<span class="badge ok" style="height:22px">Done</span>' : ''))
          + '</li>';
      }).join('') + '</ol>' : '<p class="muted rv-empty">' + (o.canComment ? 'Pause on any moment and leave a note. It is pinned to that time.' : 'No notes yet.') + '</p>')
      + ((o.comments() || []).some(function (c) { return c.deliverable_id === d.id && (c.version || 1) !== (d.version || 1); }) ? '<button class="btn quiet sm" type="button" data-rv-old>' + (showOld ? 'Hide earlier versions' : 'Show notes on earlier versions') + '</button>' : '');
  }
  function html() {
    if (!src()) return '<div class="card"><div class="empty"><b>No video file on this delivery.</b>Add a direct video link (an .mp4 or .mov file) to review it here.</div></div>';
    return '<div class="rv">'
      + '<div class="rv-stage"><video id="rv-video" src="' + esc(src()) + '" controls playsinline preload="metadata"></video>'
      + '<div class="rv-marks" aria-hidden="true" id="rv-marks"></div></div>'
      + '<aside class="rv-side card">'
      + (o.canComment ? '<form class="rv-add" id="rv-add" novalidate><label for="rv-text">' + (o.isClient ? 'Note' : 'Team note (the client does not see it)') + ' at <b id="rv-at">0:00</b></label><textarea id="rv-text" rows="3" placeholder="What should change at this moment?"></textarea><div class="btnrow"><button class="btn sm" type="submit">Add note</button><span class="muted rv-hint">Typing pauses the video.</span></div><p class="err" id="rv-err" hidden></p></form>' : '')
      + '<div id="rv-list">' + list() + '</div></aside></div>';
  }
  function marks(v) {
    var m = document.getElementById('rv-marks'); if (!m || !v || !v.duration || !isFinite(v.duration)) return;
    m.innerHTML = notes().filter(function (c) { return (c.version || 1) === (d.version || 1); }).map(function (c) {
      return '<i class="' + (c.resolved ? 'done' : '') + (c.from_client ? ' cl' : '') + '" style="left:' + Math.min(100, c.t / v.duration * 100).toFixed(2) + '%"></i>';
    }).join('');
  }
  function wire(root) {
    var v = root.querySelector('#rv-video'); if (!v) return;
    var at = root.querySelector('#rv-at'), ta = root.querySelector('#rv-text');
    function tick() { if (at) at.textContent = P.mmss(v.currentTime); }
    v.addEventListener('timeupdate', tick); v.addEventListener('seeked', tick);
    v.addEventListener('loadedmetadata', function () { marks(v); tick(); });
    if (ta) ta.addEventListener('focus', function () { if (!v.paused) v.pause(); });
    function redraw() { root.querySelector('#rv-list').innerHTML = list(); marks(v); }
    root.addEventListener('click', async function (e) {
      var t = e.target.closest('[data-rv-seek]');
      if (t) { v.currentTime = Number(t.dataset.rvSeek) || 0; v.play().catch(function () {}); return; }
      if (e.target.closest('[data-rv-old]')) { showOld = !showOld; redraw(); }
    });
    root.addEventListener('change', async function (e) {
      var c = e.target.closest('[data-rv-resolve]'); if (!c) return;
      try { await o.resolve(c.dataset.rvResolve, c.checked); redraw(); } catch (er) { c.checked = !c.checked; P.toast(P.friendly(er)); }
    });
    var f = root.querySelector('#rv-add');
    if (f) f.addEventListener('submit', async function (e) {
      e.preventDefault(); var err = root.querySelector('#rv-err'), body = ta.value.trim();
      if (!body) { err.textContent = 'Write a note first.'; err.hidden = false; ta.focus(); return; }
      var b = f.querySelector('[type=submit]'); b.disabled = true;
      try { await o.add(v.currentTime, body); ta.value = ''; err.hidden = true; redraw(); P.toast('Note added at ' + P.mmss(v.currentTime)); }
      catch (er) { err.textContent = P.friendly(er); err.hidden = false; }
      b.disabled = false;
    });
    tick();
  }
  return { html: html, wire: wire, open: function () { return notes().filter(function (c) { return !c.resolved && (c.version || 1) === (d.version || 1); }).length; } };
};
