/* Look At This Media · operations, inside the command center.
   Calendar (everything with a date, one place), shoot day packs, gear, crew, social content, proposals, profit,
   settings, notifications (the bell), search (Ctrl/⌘ K) and video review.
   team.js calls LATM_OPS(ctx) once and routes the views here. Data comes from ctx.S, loaded by team.js. */
window.LATM_OPS = function (X) {
  var P = X.P, DB = X.DB, S = X.S, me = X.me, esc = P.esc, money = P.money;
  function can(a, n) { return X.can(a, n); }
  function head(t, s, a) { return X.head(t, s, a); }
  function empty(t, s) { return X.empty(t, s); }
  var LSK = 'latm-ops-' + me.id, store = {};
  try { store = JSON.parse(localStorage.getItem(LSK) || '{}') || {}; } catch (e) { store = {}; }
  function persist() { try { localStorage.setItem(LSK, JSON.stringify(store)); } catch (e) {} }

  /* ---------- data helpers ---------- */
  function list(t) { return S[t] || []; }
  function byId(t, id) { return list(t).filter(function (r) { return r.id === id; })[0]; }
  function cname(id) { var c = byId('clients', id); return c ? c.name : ''; }
  function project(id) { return id ? X.project(id) : null; }
  function crewMember(id) { return byId('crew_members', id); }
  function myCrew() { return list('crew_members').filter(function (c) { return c.user_id === me.id; })[0] || null; }
  function rateOf(cid) { return list('crew_rates').filter(function (r) { return r.crew_id === cid; })[0] || null; }
  function availOf(cid, date) { return list('availability').filter(function (a) { return a.crew_id === cid && a.date === date; })[0] || null; }
  function shootsOn(cid, date) { return list('shoots').filter(function (s) { return s.date === date && s.status !== 'cancelled' && (s.crew || []).indexOf(cid) >= 0; }); }
  function bookingsFor(shootId) { return list('gear_bookings').filter(function (b) { return b.shoot_id === shootId; }); }
  function gearName(id) { var g = byId('gear', id); return g ? g.name : 'Removed item'; }
  function crm(k) { return X.crm ? X.crm(k) : []; }
  function settings() { return list('biz_settings')[0] || {}; }
  function today() { return P.today(); }
  function clientOfProject(pid) { var p = project(pid); return p ? p.client_id : null; }
  function liveCfg() { return window.LATM_PORTAL || {}; }
  function dlg(title, body, foot, ready) { return P.drawer(title, body, foot, ready); }
  function arm(btn) { if (btn.dataset.armed) return true; btn.dataset.armed = 1; btn.textContent = 'Click again to confirm'; return false; }
  async function save(fn, msg) { try { await fn(); if (msg) P.toast(msg); await X.refresh(); return true; } catch (er) { X.fail(er); return false; } }
  function lines(txt) { return String(txt || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean); }

  /* ============================================================
     CALENDAR · one place for every date
     ============================================================ */
  var SOURCES = [['shoot', 'Shoots'], ['due', 'Deliveries due'], ['meeting', 'Meetings and follow-ups'], ['crm', 'Sales meetings'], ['post', 'Social posts'], ['task', 'Tasks'], ['money', 'Invoices due']];
  var cal = Object.assign({ mode: 'month', mine: false, src: { shoot: 1, due: 1, meeting: 1, crm: 1, post: 1, task: 0, money: 1 } }, store.cal || {});
  var now0 = new Date(); cal.y = now0.getFullYear(); cal.m = now0.getMonth(); cal.sel = today();
  function calSave() { store.cal = { mode: cal.mode, mine: cal.mine, src: cal.src }; persist(); }
  function weeklyDates(ev, from, to) {
    if (ev.repeat !== 'weekly') return ev.date >= from && ev.date <= to ? [ev.date] : [];
    var out = [], d = ev.date; while (d < from) d = P.addDays(d, 7); while (d <= to) { out.push(d); d = P.addDays(d, 7); } return out;
  }
  function calEvents(from, to) {
    var out = [], mc = myCrew();
    function add(e) { if (e.date >= from && e.date <= to && cal.src[e.kind] && (!cal.mine || e.mine)) out.push(e); }
    if (can('projects')) {
      var shotProjects = {};
      list('shoots').forEach(function (s) {
        if (s.status === 'cancelled') return; if (s.project_id) shotProjects[s.project_id + s.date] = 1;
        add({ kind: 'shoot', date: s.date, time: s.call_time, title: s.title, sub: s.location || '', href: '#shoots/' + s.id, mine: !!(mc && (s.crew || []).indexOf(mc.id) >= 0) });
      });
      list('projects').forEach(function (p) {
        if (p.shoot_date && !shotProjects[p.id + p.shoot_date]) add({ kind: 'shoot', date: p.shoot_date, title: 'Shoot: ' + p.title, sub: (cname(p.client_id) + (p.location ? ' · ' + p.location : '')) + ' · no shoot day pack yet', project: p.id, mine: OWN() });
        if (p.due_date && p.stage !== 'delivered') add({ kind: 'due', date: p.due_date, title: 'Due: ' + p.title, sub: cname(p.client_id), project: p.id, mine: OWN() });
      });
      list('project_steps').forEach(function (t) { if (t.status !== 'done' && t.due) add({ kind: 'task', date: t.due, title: t.title, sub: (t.project_id && project(t.project_id) ? project(t.project_id).title : cname(t.client_id)) || 'Task', task: t.id, mine: t.assignee_id === me.id }); });
      list('studio_events').forEach(function (ev) { if (ev.kind === 'followup' && ev.done) return; weeklyDates(ev, from, to).forEach(function (d) { add({ kind: 'meeting', date: d, time: ev.time, title: ev.title, sub: ev.kind === 'followup' ? 'Follow-up' : 'Meeting' + (ev.repeat === 'weekly' ? ' · weekly' : ''), href: '#studio/calendar', mine: ev.created_by === me.id || ev.kind === 'meeting' }); }); });
      list('content_posts').forEach(function (c) { if (c.publish_on) add({ kind: 'post', date: c.publish_on, time: c.publish_time, title: c.platform + ' · ' + cname(c.client_id), sub: P.label(P.POST_STATUS, c.status), href: '#content', post: c.id, mine: c.created_by === me.id }); });
    }
    if (can('crm')) crm('meetings').forEach(function (m) { if (m.date && m.status !== 'cancelled') add({ kind: 'crm', date: m.date, time: m.time, title: m.title, sub: 'Sales meeting' + (m.contact ? ' · ' + m.contact : ''), href: 'crm/index.html#/schedule', mine: (m.attendees || []).indexOf(me.full_name) >= 0 }); });
    if (can('invoices')) list('invoices').forEach(function (i) { if (i.status === 'sent' && i.due_on) add({ kind: 'money', date: i.due_on, title: 'Invoice ' + i.number + ' due', sub: cname(i.client_id) + ' · ' + money(i.amount), href: '#invoices', mine: OWN() }); });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.time || '99') < (b.time || '99') ? -1 : 1; });
  }
  function OWN() { return me.role === 'owner'; }
  function evChip(e, full) {
    var attrs = e.href ? 'href="' + esc(e.href) + '"' : 'href="#calendar" data-cal-open="' + esc(e.project || e.task || e.post || '') + '" data-cal-kind="' + e.kind + '"';
    return '<a class="evc k-' + e.kind + '" ' + attrs + ' title="' + esc(e.title + (e.sub ? ' · ' + e.sub : '')) + '">' + (e.time ? '<i>' + esc(P.clock(e.time).replace(':00 ', ' ')) + '</i>' : '') + '<span>' + esc(e.title) + '</span>' + (full && e.sub ? '<small>' + esc(e.sub) + '</small>' : '') + '</a>';
  }
  function calendarView() {
    var first = new Date(cal.y, cal.m, 1), startPad = (first.getDay() + 6) % 7, days = new Date(cal.y, cal.m + 1, 0).getDate();
    var gridFrom = P.addDays(cal.y + '-' + String(cal.m + 1).padStart(2, '0') + '-01', -startPad);
    var cells = Math.ceil((startPad + days) / 7) * 7, gridTo = P.addDays(gridFrom, cells - 1);
    var evs = calEvents(cal.mode === 'agenda' ? today() : gridFrom, cal.mode === 'agenda' ? P.addDays(today(), 41) : gridTo);
    var byDay = {}; evs.forEach(function (e) { (byDay[e.date] = byDay[e.date] || []).push(e); });
    var title = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    var filters = '<div class="chips" role="group" aria-label="Show on the calendar">' + SOURCES.filter(function (s) { return s[0] !== 'crm' || can('crm'); }).filter(function (s) { return s[0] !== 'money' || can('invoices'); }).map(function (s) { return '<button type="button" class="chip k-' + s[0] + '" data-cal-src="' + s[0] + '" aria-pressed="' + !!cal.src[s[0]] + '"><i></i>' + s[1] + '</button>'; }).join('')
      + '<button type="button" class="chip" data-cal-mine aria-pressed="' + cal.mine + '">Just mine</button></div>';
    var body;
    if (cal.mode === 'agenda') {
      var keys = Object.keys(byDay).sort();
      body = keys.length ? '<div class="card agenda">' + keys.map(function (k) { return '<section><h3>' + esc(P.date(k, true)) + ' <span class="muted">· ' + esc(P.when(k)) + '</span></h3>' + byDay[k].map(function (e) { return evChip(e, true); }).join('') + '</section>'; }).join('') + '</div>' : '<div class="card">' + empty('Nothing in the next six weeks.', ' Turn on more sources above, or add dates to projects.') + '</div>';
    } else {
      var head7 = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(function (d) { return '<div class="oh" aria-hidden="true">' + d + '</div>'; }).join('');
      var grid = '';
      for (var i = 0; i < cells; i++) {
        var d = P.addDays(gridFrom, i), inM = +d.slice(5, 7) === cal.m + 1, ev = byDay[d] || [];
        grid += '<div class="od' + (inM ? '' : ' dim') + (d === today() ? ' today' : '') + (d === cal.sel ? ' sel' : '') + '"><button type="button" class="odn" data-cal-day="' + d + '" aria-label="' + esc(P.date(d, true)) + ', ' + ev.length + ' item' + (ev.length === 1 ? '' : 's') + '">' + (+d.slice(8)) + '</button>'
          + ev.slice(0, 3).map(function (e) { return evChip(e); }).join('') + (ev.length > 3 ? '<button type="button" class="more" data-cal-day="' + d + '">+' + (ev.length - 3) + ' more</button>' : '') + '</div>';
      }
      var sel = byDay[cal.sel] || [];
      body = '<div class="ocal-wrap"><div class="ocal" role="group" aria-label="' + esc(title) + '">' + head7 + grid + '</div>'
        + '<aside class="card oday"><header><h2>' + esc(P.date(cal.sel, true)) + '</h2><span class="muted">' + esc(P.when(cal.sel)) + '</span></header>' + (sel.length ? sel.map(function (e) { return evChip(e, true); }).join('') : '<p class="muted">Nothing on this day.</p>')
        + (can('projects', 'edit') ? '<div class="btnrow"><button class="btn ghost sm" type="button" data-new-shoot="' + cal.sel + '">Plan a shoot day</button></div>' : '') + '</aside></div>';
    }
    return head('Calendar', 'Shoots, deliveries, meetings, sales calls, social posts and invoices in one place.',
        '<div class="who" role="group" aria-label="View" style="min-width:200px"><button type="button" data-cal-mode="month" aria-pressed="' + (cal.mode === 'month') + '">Month</button><button type="button" data-cal-mode="agenda" aria-pressed="' + (cal.mode === 'agenda') + '">List</button></div>')
      + (cal.mode === 'month' ? '<div class="calbar"><button class="btn quiet sm" type="button" data-cal-step="-1" aria-label="Previous month">‹</button><h2>' + esc(title) + '</h2><button class="btn quiet sm" type="button" data-cal-step="1" aria-label="Next month">›</button><button class="btn ghost sm" type="button" data-cal-today>Today</button></div>' : '')
      + filters + body + gcalCard() + feedCard();
  }
  function feedUrl() {
    var c = liveCfg(); if (!c.supabaseUrl || !me.cal_token) return '';
    return c.supabaseUrl.replace(/\/$/, '') + '/functions/v1/calendar-feed?u=' + encodeURIComponent(me.id) + '&t=' + encodeURIComponent(me.cal_token);
  }
  /* Google Calendar, two-way (gcal function). Status loads after the page draws. */
  var gcal = { loaded: false, st: { connected: false } };
  function gcalCard() {
    var st = gcal.st || {}, on = !!st.connected;
    var what = '<ul class="gwhat"><li><b>Both ways:</b> shoot days, meetings and your own tasks. Move one in Google and it moves here' + (can('projects', 'edit') ? '' : ' (shoots only if you can edit projects; otherwise it is put back)') + '.</li><li><b>Shown in Google, changed here:</b> project due dates, social posts' + (can('invoices') ? ', invoices due' : '') + '. Edits made to these in Google are put back.</li><li>Delete a meeting in Google and it is deleted here. Delete anything else and it only disappears from your Google Calendar.</li></ul>';
    return '<section class="card gcal" id="gcal-card" style="margin-top:14px" aria-live="polite"><header><h2>Google Calendar · two-way</h2>' + (gcal.loaded ? (on ? P.badge('ok', 'Connected') : '<span class="badge line">Not connected</span>') : '<span class="muted small">Checking…</span>') + '</header>'
      + (on ? '<p>Connected as <b>' + esc(st.google_email || 'your Google account') + '</b>. Your <b>Look At This Media</b> calendar is in Google Calendar on every device.</p>'
          + '<p class="muted small">' + (st.last_sync ? 'Last synced ' + esc(P.ago(st.last_sync)).replace(/^Just/, 'just') + '. ' : '') + (st.live_updates ? 'Changes in Google come over within a minute; changes here go out within 5 minutes.' : 'Checks every 5 minutes.') + '</p>'
          + (st.last_error ? '<p class="err">' + esc(st.last_error) + '</p>' : '')
          + what + '<div class="btnrow"><button class="btn ghost" type="button" data-gcal="sync">Sync now</button><button class="btn quiet" type="button" data-gcal="disconnect">Disconnect</button><label class="tick"><input type="checkbox" id="gcal-keep"><span>Keep the calendar in Google</span></label></div>'
        : '<p class="muted">Use your Google Workspace account. The command center adds a <b>Look At This Media</b> calendar to your Google Calendar and keeps it in step with this one. It can only touch that calendar, never your others.</p>' + what
          + '<div class="btnrow"><button class="btn" type="button" data-gcal="start">Connect Google Calendar</button></div>')
      + '</section>';
  }
  /* Gmail for the CRM (crm-mail function) */
  var gmail = { loaded: false, st: { connected: false } };
  function gmailCard() {
    if (!can('crm')) return '';
    var st = gmail.st || {}, on = !!st.connected;
    return '<section class="card gcal" id="gmail-card" style="margin-top:14px" aria-live="polite"><header><h2>Gmail · for the CRM</h2>' + (gmail.loaded ? (on ? P.badge('ok', 'Connected') : '<span class="badge line">Not connected</span>') : '<span class="muted small">Checking…</span>') + '</header>'
      + (on ? '<p>Connected as <b>' + esc(st.google_email || 'your Gmail') + '</b>.' + (st.last_sync ? ' <span class="muted small">Checked ' + esc(P.ago(st.last_sync)).replace(/^Just/, 'just') + '.</span>' : '') + '</p>' + (st.last_error ? '<p class="err">' + esc(st.last_error) + '</p>' : '')
        : '<p class="muted">Use your Google Workspace Gmail.</p>')
      + '<ul class="gwhat"><li><b>Send from the CRM:</b> ✉ Email on a contact sends from your own address, with your templates.</li><li><b>History on every contact:</b> emails you send to or receive from a CRM contact show on their timeline (who, when, subject and the first line), and their last-touch date updates. Nothing else in your inbox is stored.</li><li><b>Automation drafts:</b> “Draft email” automations put a draft in your Gmail for you to review. Nothing sends on its own.</li></ul>'
      + '<div class="btnrow">' + (on ? '<button class="btn ghost" type="button" data-gmail="sync">Check now</button><button class="btn quiet" type="button" data-gmail="disconnect">Disconnect</button>' : '<button class="btn" type="button" data-gmail="start">Connect Gmail</button>') + '</div></section>';
  }
  async function loadGmail() {
    if (!can('crm')) return;
    try { gmail.st = (await DB.gmailStatus()) || { connected: false }; } catch (er) { gmail.st = { connected: false }; }
    gmail.loaded = true; var c = P.$('#gmail-card'); if (c) c.outerHTML = gmailCard();
  }
  document.addEventListener('click', async function (e) {
    var b = e.target.closest('[data-gmail]'); if (!b) return;
    var act = b.dataset.gmail; if (act === 'disconnect' && !arm(b)) return;
    b.disabled = true;
    try {
      var r = await DB.gmail(act);
      if (act === 'start' && r && r.url) { location.href = r.url; return; }
      P.toast(act === 'start' ? 'Gmail connected (preview). In the live portal Google asks you to sign in first.' : act === 'sync' ? 'Checked' + (r && r.logged ? ': ' + r.logged + ' email' + (r.logged === 1 ? '' : 's') + ' logged on contacts' : '') : 'Gmail disconnected');
    } catch (er) { X.fail(er); }
    b.disabled = false; loadGmail();
  });
  async function loadGcal() {
    try { gcal.st = (await DB.gcalStatus()) || { connected: false }; } catch (er) { gcal.st = { connected: false }; }
    gcal.loaded = true; var c = P.$('#gcal-card'); if (c) c.outerHTML = gcalCard();
  }
  function gcalReturn() {
    var g = /[?&]gmail=([a-z]+)/.exec(location.search);
    if (g) { var gm = { connected: 'Gmail connected. Emails with CRM contacts will show on their timelines.', cancelled: 'Gmail was not connected.', expired: 'That took too long. Try connecting again.', domain: 'Use your work Google account (the company domain).', failed: 'Google did not finish connecting. Try again.' }[g[1]]; if (gm) P.toast(gm); try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {} }
    var m = /[?&]gcal=([a-z]+)/.exec(location.search); if (!m) return;
    var msg = { connected: 'Google Calendar connected. Your Look At This Media calendar is filling in now.', cancelled: 'Google Calendar was not connected.', expired: 'That took too long. Try connecting again.', domain: 'Use your work Google account (the company domain).', failed: 'Google did not finish connecting. Try again.' }[m[1]];
    if (msg) P.toast(msg);
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
  }
  document.addEventListener('click', async function (e) {
    var b = e.target.closest('[data-gcal]'); if (!b) return;
    var act = b.dataset.gcal;
    if (act === 'disconnect' && !arm(b)) return;
    b.disabled = true;
    try {
      var r = await DB.gcal(act, act === 'disconnect' ? { keep_calendar: !!(P.$('#gcal-keep') || {}).checked } : act === 'start' ? {} : null);
      if (act === 'start' && r && r.url) { location.href = r.url; return; }
      P.toast(act === 'start' ? 'Connected (preview). In the live portal Google asks you to sign in first.' : act === 'sync' ? (r && r.busy ? 'Already syncing. Try again in a moment.' : 'Synced' + (r && r.applied ? ': ' + r.applied + ' change' + (r.applied === 1 ? '' : 's') + ' from Google' : '')) : 'Disconnected');
    } catch (er) { X.fail(er); }
    b.disabled = false; loadGcal();
  });
  function feedCard() {
    var url = feedUrl();
    return '<section class="card feed" style="margin-top:14px"><header><h2>Or subscribe with a link (one-way)</h2>' + (url ? '<button class="btn quiet sm" type="button" data-cal-reset>New link</button>' : '') + '</header>'
      + '<p class="muted">For Apple Calendar, Outlook, or anyone not on Google Workspace: subscribe once and your shoots, deliveries, meetings and posts show up and stay up to date. It is one-way: change things here, not there.</p>'
      + (url ? '<div class="copyrow"><input readonly value="' + esc(url) + '" aria-label="Your private calendar link" id="cal-url"><button class="btn sm" type="button" data-copy="#cal-url">Copy</button></div>'
           + '<p class="muted small">In Google Calendar: Other calendars → + → From URL → paste. Keep this link private; it shows your schedule. “New link” turns the old one off.</p>'
           : '<p class="muted small">Your private link appears here once the portal is connected to its database (see SETUP-PORTAL.md, “Calendar in Google”).</p>') + '</section>';
  }
  function wireCalendar(root) {
    root.addEventListener('click', async function (e) {
      var t;
      if ((t = e.target.closest('[data-cal-src]'))) { cal.src[t.dataset.calSrc] = cal.src[t.dataset.calSrc] ? 0 : 1; calSave(); X.route(); return; }
      if (e.target.closest('[data-cal-mine]')) { cal.mine = !cal.mine; calSave(); X.route(); return; }
      if ((t = e.target.closest('[data-cal-mode]'))) { cal.mode = t.dataset.calMode; calSave(); X.route(); return; }
      if ((t = e.target.closest('[data-cal-step]'))) { cal.m += +t.dataset.calStep; if (cal.m < 0) { cal.m = 11; cal.y--; } if (cal.m > 11) { cal.m = 0; cal.y++; } X.route(); return; }
      if (e.target.closest('[data-cal-today]')) { var n = new Date(); cal.y = n.getFullYear(); cal.m = n.getMonth(); cal.sel = today(); X.route(); return; }
      if ((t = e.target.closest('[data-cal-day]'))) { cal.sel = t.dataset.calDay; X.route(); var o = P.$('.oday'); if (o && window.innerWidth < 900) o.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      if ((t = e.target.closest('[data-cal-open]'))) { e.preventDefault(); var k = t.dataset.calKind, id = t.dataset.calOpen; if (k === 'task' && X.openTask) X.openTask(id); else if (id) X.openProject(id); return; }
      if ((t = e.target.closest('[data-new-shoot]'))) { openShoot(null, { date: t.dataset.newShoot }); return; }
      if (e.target.closest('[data-cal-reset]')) { try { var tok = await DB.resetCalToken(); me.cal_token = tok; P.toast('New link made. The old one no longer works'); X.route(); } catch (er) { X.fail(er); } }
    });
  }

  /* ============================================================
     SHOOT DAYS · the page the crew opens on their phone
     ============================================================ */
  function shootList() {
    var t = today(), up = list('shoots').filter(function (s) { return s.date >= t && s.status !== 'cancelled'; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var past = list('shoots').filter(function (s) { return s.date < t || s.status === 'cancelled'; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 12);
    var mc = myCrew();
    function card(s) {
      var bk = bookingsFor(s.id), clash = bk.filter(function (b) { return P.gearClashes(list('gear_bookings'), b).length || (byId('gear', b.gear_id) || {}).status === 'repair'; }).length;
      var done = (s.shot_list || []).filter(function (x) { return x.done; }).length, total = (s.shot_list || []).length;
      var crewWarn = (s.crew || []).filter(function (cid) { var a = availOf(cid, s.date); return a && a.status === 'busy'; }).length;
      return '<a class="shootcard" href="#shoots/' + s.id + '"><span class="sdate"><b>' + esc(P.date(s.date, true).split(', ')[0]) + '</b><span>' + esc(new Date(s.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) + '</span></span>'
        + '<span class="grow"><b>' + esc(s.title) + '</b><span>' + (s.call_time ? 'Call ' + esc(P.clock(s.call_time)) + ' · ' : '') + esc(s.location || 'Location to be set') + '</span>'
        + '<span class="tags">' + P.badge(s.status === 'confirmed' ? 'ok' : s.status === 'cancelled' ? 'line' : 'line', P.label(P.SHOOT_STATUS, s.status)) + (mc && (s.crew || []).indexOf(mc.id) >= 0 ? '<span class="badge hold">You are on this</span>' : '')
        + (total ? '<span class="badge line">' + done + '/' + total + ' shots</span>' : '') + (bk.length ? '<span class="badge line">' + bk.length + ' gear</span>' : '') + (clash ? '<span class="badge alert">Gear clash</span>' : '') + (crewWarn ? '<span class="badge alert">Crew busy</span>' : '') + '</span></span>'
        + '<span class="avs">' + (s.crew || []).slice(0, 4).map(function (cid) { var c = crewMember(cid); return c ? '<span class="mini-av" title="' + esc(c.name) + '">' + esc(P.initials(c.name)) + '</span>' : ''; }).join('') + '</span></a>';
    }
    return head('Shoot days', 'Everything the crew needs on the day: call time, address, who is coming, the shot list and the gear. Open one on your phone on set.', can('projects', 'edit') ? '<button class="btn" type="button" data-new-shoot>Plan a shoot day</button>' : '')
      + '<section class="stack">' + (up.length ? up.map(card).join('') : '<div class="card">' + empty('No shoot days coming up.', can('projects', 'edit') ? ' Plan one from a project with a shoot date.' : '') + '</div>') + '</section>'
      + (past.length ? '<h2 class="sect">Earlier</h2><section class="stack">' + past.map(card).join('') + '</section>' : '');
  }
  function shootPage(id) {
    var s = byId('shoots', id); if (!s) return head('Shoot day') + '<div class="card">' + empty('That shoot day is gone.', ' It may have been deleted.') + '</div>';
    var p = project(s.project_id), edit = can('projects', 'edit'), bk = bookingsFor(s.id), mc = myCrew();
    var crewHtml = (s.crew || []).map(function (cid) {
      var c = crewMember(cid); if (!c) return '';
      var a = availOf(cid, s.date), other = shootsOn(cid, s.date).filter(function (x) { return x.id !== s.id; });
      return '<li><span class="mini-av">' + esc(P.initials(c.name)) + '</span><span class="grow"><b>' + esc(c.name) + (c.freelancer ? ' <span class="badge line" style="height:20px">Freelance</span>' : '') + '</b><span>' + esc(c.skills || '') + (a && a.status !== 'available' ? ' · <b class="warn">' + esc(P.label(P.AVAIL, a.status)) + (a.note ? ': ' + esc(a.note) : '') + '</b>' : '') + (other.length ? ' · <b class="warn">Also on ' + esc(other[0].title) + '</b>' : '') + '</span></span>'
        + (c.phone ? '<a class="btn ghost sm" href="tel:' + esc(c.phone.replace(/[^0-9+]/g, '')) + '">Call</a>' : '') + (c.email ? '<a class="btn quiet sm" href="mailto:' + esc(c.email) + '">Email</a>' : '') + '</li>';
    }).join('');
    var gearHtml = bk.map(function (b) {
      var g = byId('gear', b.gear_id) || {}, cl = P.gearClashes(list('gear_bookings'), b), mine = edit || (mc && (s.crew || []).indexOf(mc.id) >= 0);
      return '<li><span class="grow"><b>' + esc(g.name || 'Removed item') + '</b><span>' + esc(g.category || '') + (g.status === 'repair' ? ' · <b class="warn">In repair' + (g.notes ? ': ' + esc(g.notes) : '') + '</b>' : '') + (cl.length ? ' · <b class="warn">Also booked ' + cl.map(function (x) { var o = byId('shoots', x.shoot_id); return o ? 'for ' + esc(o.title) : esc(x.notes || 'elsewhere') + ' (' + esc(P.date(x.date_from, true)) + ')'; }).join(', ') + '</b>' : '') + '</span></span>'
        + '<label class="tick"><input type="checkbox" data-pack="' + b.id + '" data-f="packed"' + (b.packed ? ' checked' : '') + (mine ? '' : ' disabled') + '><span>Packed</span></label>'
        + '<label class="tick"><input type="checkbox" data-pack="' + b.id + '" data-f="returned"' + (b.returned ? ' checked' : '') + (mine ? '' : ' disabled') + '><span>Back</span></label>'
        + (edit ? '<button class="btn quiet sm" type="button" data-unbook="' + b.id + '" aria-label="Remove ' + esc(g.name || 'gear') + '">Remove</button>' : '') + '</li>';
    }).join('');
    var shots = (s.shot_list || []).map(function (x, i) { return '<li><label class="tick big"><input type="checkbox" data-shot="' + i + '"' + (x.done ? ' checked' : '') + (edit ? '' : ' disabled') + '><span>' + esc(x.t) + '</span></label></li>'; }).join('');
    var ros = (s.run_of_show || []).map(function (r) { return '<li><b class="mono">' + esc(P.clock(r.time)) + '</b><span>' + esc(r.what) + '</span></li>'; }).join('');
    var addr = s.address || s.location;
    return '<div class="pack">'
      + '<a class="back" href="#shoots">‹ All shoot days</a>'
      + head(s.title, (p ? '<a href="#projects" data-open-project="' + p.id + '">' + esc(p.title) + '</a> · ' + esc(cname(p.client_id)) + ' · ' : '') + P.badge(s.status === 'confirmed' ? 'ok' : 'line', P.label(P.SHOOT_STATUS, s.status)),
          (edit ? '<button class="btn ghost" type="button" data-edit-shoot="' + s.id + '">Edit</button>' : '') + '<button class="btn ghost" type="button" data-print>Print</button>'
          + (can('chat', 'edit') ? '<button class="btn ghost" type="button" data-share-shoot="' + s.id + '">Post to #shoots</button>' : '') + (can('payouts', 'edit') && (s.crew || []).length ? '<button class="btn" type="button" data-pay-shoot="' + s.id + '">Log crew pay</button>' : ''))
      + '<div class="packtop"><div class="calltime"><span class="eyebrow">' + esc(P.date(s.date, true)) + ' · ' + esc(P.when(s.date)) + '</span><b>' + (s.call_time ? 'Call ' + esc(P.clock(s.call_time)) : 'Call time to be set') + '</b>' + (s.wrap_time ? '<span>Wrap ' + esc(P.clock(s.wrap_time)) + '</span>' : '') + '</div>'
      + '<div class="where"><span class="eyebrow">Where</span><b>' + esc(s.location || 'To be set') + '</b>' + (s.address ? '<span>' + esc(s.address) + '</span>' : '') + (addr ? '<a class="btn sm" href="' + esc(P.mapsUrl(addr)) + '" target="_blank" rel="noopener">Open in Maps</a>' : '') + (s.parking ? '<p class="muted">' + esc(s.parking) + '</p>' : '') + '</div>'
      + '<div class="where"><span class="eyebrow">Client on site</span><b>' + esc(s.client_contact || '—') + '</b>' + (s.client_phone ? '<a class="btn ghost sm" href="tel:' + esc(s.client_phone.replace(/[^0-9+]/g, '')) + '">Call ' + esc(s.client_phone) + '</a>' : '') + '</div>'
      + (function () { var raw = s.project_id && list('drive_links').filter(function (l) { return l.project_id === s.project_id && l.slot === 'raw'; })[0]; return '<div class="where"><span class="eyebrow">Offload footage to</span>' + (raw ? '<b>01 Raw</b><span>Before anyone leaves: cards and audio go here.</span><a class="btn sm" href="' + esc(raw.url) + '" target="_blank" rel="noopener" data-drive-link>Open 01 Raw in Drive</a>' : '<b>No Raw folder yet</b><span>' + (can('projects', 'edit') && s.project_id ? '<a href="#studio/files">Set up the project\u2019s folders</a>' : 'Ask the producer where footage goes.') + '</span>') + '</div>'; })() + '</div>'
      + (s.notes ? '<div class="quote">' + esc(s.notes) + '</div>' : '')
      + '<div class="grid two">'
      + '<section class="card"><header><h2>Run of show</h2></header>' + (ros ? '<ol class="ros">' + ros + '</ol>' : '<p class="muted">No schedule yet.</p>') + '</section>'
      + '<section class="card"><header><h2>Crew</h2><span class="muted">' + (s.crew || []).length + '</span></header>' + (crewHtml ? '<ul class="list">' + crewHtml + '</ul>' : '<p class="muted">No one booked yet.</p>') + '</section>'
      + '<section class="card"><header><h2>Shot list</h2><span class="muted">' + (s.shot_list || []).filter(function (x) { return x.done; }).length + '/' + (s.shot_list || []).length + '</span></header>' + (shots ? '<ul class="shots">' + shots + '</ul>' : '<p class="muted">No shot list yet.</p>') + '</section>'
      + '<section class="card"><header><h2>Gear</h2>' + (edit ? '<button class="btn ghost sm" type="button" data-book-gear="' + s.id + '">Add gear</button>' : '') + '</header>' + (gearHtml ? '<ul class="list gearlist">' + gearHtml + '</ul>' : '<p class="muted">No gear booked for this shoot.</p>') + '</section>'
      + '</div></div>';
  }
  function shootFields(s) {
    return [{ name: 'title', label: 'Name', required: true, wide: true, placeholder: 'Spring Launch · event' },
      { name: 'project_id', label: 'Project', type: 'select', wide: true, options: [['', 'Not tied to a project']].concat(list('projects').map(function (p) { return [p.id, p.title + ' · ' + cname(p.client_id)]; })) },
      { name: 'date', label: 'Date', type: 'date', required: true }, { name: 'status', label: 'Status', type: 'select', options: P.SHOOT_STATUS },
      { name: 'call_time', label: 'Call time', type: 'time' }, { name: 'wrap_time', label: 'Wrap time', type: 'time' },
      { name: 'location', label: 'Location', wide: true, placeholder: 'Venue or office name' }, { name: 'address', label: 'Address', wide: true, help: 'Used for the Open in Maps button.' },
      { name: 'parking', label: 'Parking and load-in', type: 'textarea', wide: true },
      { name: 'client_contact', label: 'Client contact on site' }, { name: 'client_phone', label: 'Their phone', type: 'tel' },
      { name: 'shot_text', label: 'Shot list (one per line)', type: 'textarea', wide: true }, { name: 'ros_text', label: 'Run of show (one per line, start with the time: 09:00 Call)', type: 'textarea', wide: true },
      { name: 'notes', label: 'Notes for the crew', type: 'textarea', wide: true }];
  }
  function parseRos(txt) { return lines(txt).map(function (l) { var m = l.match(/^(\d{1,2})[:.](\d{2})\s*(am|pm)?\s*[-–·:]?\s*(.*)$/i); if (!m) return { time: '', what: l }; var h = +m[1]; if (m[3]) { if (/pm/i.test(m[3]) && h < 12) h += 12; if (/am/i.test(m[3]) && h === 12) h = 0; } return { time: String(h).padStart(2, '0') + ':' + m[2], what: m[4] || '' }; }); }
  function openShoot(id, preset) {
    var s0 = id ? byId('shoots', id) : Object.assign({ status: 'planned', date: today(), crew: [], shot_list: [], run_of_show: [] }, preset || {});
    if (!id && preset && preset.project_id) { var pp = project(preset.project_id), cl = byId('clients', pp.client_id) || {}; Object.assign(s0, { title: pp.title + ' · shoot', date: pp.shoot_date || s0.date, location: pp.location || '', client_contact: cl.contact_name || '', client_phone: cl.phone || '' }); }
    var vals = Object.assign({}, s0, { shot_text: (s0.shot_list || []).map(function (x) { return x.t; }).join('\n'), ros_text: (s0.run_of_show || []).map(function (r) { return (r.time ? r.time + ' ' : '') + r.what; }).join('\n') });
    var F = shootFields(s0);
    var crewPick = '<fieldset class="pick"><legend>Crew</legend>' + list('crew_members').filter(function (c) { return c.active !== false; }).map(function (c) {
      return '<label class="tick"><input type="checkbox" name="crew" value="' + c.id + '"' + ((s0.crew || []).indexOf(c.id) >= 0 ? ' checked' : '') + '><span>' + esc(c.name) + ' <span class="muted" data-avail-for="' + c.id + '"></span></span></label>';
    }).join('') + '</fieldset>';
    dlg(id ? 'Edit shoot day' : 'Plan a shoot day', P.form(F, vals) + crewPick, (id ? '<button class="btn ghost" type="button" data-act="del">Delete</button>' : '') + '<button class="btn" type="button" data-act="save">' + (id ? 'Save' : 'Create shoot day') + '</button>', function (d) {
      function marks() { var dt = d.querySelector('[name=date]').value; P.$$('[data-avail-for]', d).forEach(function (el) { var a = availOf(el.dataset.availFor, dt), o = shootsOn(el.dataset.availFor, dt).filter(function (x) { return x.id !== id; }); el.textContent = o.length ? '· on ' + o[0].title : a ? '· ' + P.label(P.AVAIL, a.status).toLowerCase() + (a.note ? ' (' + a.note + ')' : '') : ''; el.className = (o.length || (a && a.status === 'busy')) ? 'warn' : 'muted'; }); }
      d.querySelector('[name=date]').addEventListener('change', marks); marks();
      d.querySelector('[name=project_id]').addEventListener('change', function (e) { var pp = project(e.target.value); if (!pp) return; var cl = byId('clients', pp.client_id) || {}; ['location', 'client_contact', 'client_phone'].forEach(function (k) { var el = d.querySelector('[name=' + k + ']'); if (!el.value) el.value = k === 'location' ? (pp.location || '') : k === 'client_contact' ? (cl.contact_name || '') : (cl.phone || ''); }); var tl = d.querySelector('[name=title]'); if (!tl.value) tl.value = pp.title + ' · shoot'; if (pp.shoot_date) { d.querySelector('[name=date]').value = pp.shoot_date; marks(); } });
      d.addEventListener('click', async function (e) {
        var a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'del') { if (!arm(a)) return; if (await save(function () { return DB.remove('shoots', id); }, 'Shoot day deleted')) { P.closeDrawer(); location.hash = '#shoots'; } return; }
        var v = P.readForm(d, F); if (!v) return;
        var old = {}; (s0.shot_list || []).forEach(function (x) { old[x.t] = x.done; });
        var row = { title: v.title, project_id: v.project_id || null, date: v.date, status: v.status, call_time: v.call_time || null, wrap_time: v.wrap_time || null, location: v.location, address: v.address, parking: v.parking, client_contact: v.client_contact, client_phone: v.client_phone, notes: v.notes,
          shot_list: lines(v.shot_text).map(function (t) { return { t: t, done: !!old[t] }; }), run_of_show: parseRos(v.ros_text), crew: P.$$('[name=crew]:checked', d).map(function (x) { return x.value; }) };
        try { var r = id ? await DB.update('shoots', id, row) : await DB.insert('shoots', row); P.closeDrawer(); P.toast(id ? 'Shoot day saved' : 'Shoot day created. The crew can open it now'); await X.refresh(); if (!id && r) location.hash = '#shoots/' + r.id; } catch (er) { X.fail(er); }
      });
    });
  }
  function bookGear(shootId, gearId) {
    var s = shootId ? byId('shoots', shootId) : null;
    var F = [{ name: 'gear_id', label: 'Gear', type: 'select', required: true, wide: true, options: list('gear').filter(function (g) { return g.status !== 'retired'; }).map(function (g) { return [g.id, g.name + (g.status === 'repair' ? ' (in repair)' : '')]; }), value: gearId || '' },
      { name: 'shoot_id', label: 'For a shoot day', type: 'select', wide: true, options: [['', 'No shoot: other use or loan']].concat(list('shoots').filter(function (x) { return x.date >= P.addDays(today(), -1) && x.status !== 'cancelled'; }).map(function (x) { return [x.id, P.date(x.date, true) + ' · ' + x.title]; })), value: shootId || '' },
      { name: 'date_from', label: 'From', type: 'date', required: true, value: s ? s.date : today() }, { name: 'date_to', label: 'To', type: 'date', required: true, value: s ? s.date : today() },
      { name: 'notes', label: 'Note', wide: true, placeholder: 'Lent to Jamie, rental, repair…' }];
    dlg('Book gear', P.form(F) + '<p class="err" data-clash hidden></p>', '<button class="btn" type="button" data-act="save">Book</button>', function (d) {
      function chk() { var v = P.readForm(d, F) || {}; var cl = v.gear_id ? P.gearClashes(list('gear_bookings'), { id: '_', gear_id: v.gear_id, date_from: v.date_from, date_to: v.date_to || v.date_from }) : []; var g = byId('gear', v.gear_id) || {}; var w = d.querySelector('[data-clash]');
        var msg = (cl.length ? 'Already booked ' + cl.map(function (x) { var o = byId('shoots', x.shoot_id); return (o ? 'for ' + o.title : (x.notes || 'elsewhere')) + ' (' + P.date(x.date_from, true) + ')'; }).join(', ') + '. ' : '') + (g.status === 'repair' ? 'This item is in repair. ' : '');
        w.textContent = msg ? msg + 'You can still book it.' : ''; w.hidden = !msg; d.querySelector('[data-err]').hidden = true; }
      d.querySelector('[name=shoot_id]').addEventListener('change', function (e) { var x = byId('shoots', e.target.value); if (x) { d.querySelector('[name=date_from]').value = x.date; d.querySelector('[name=date_to]').value = x.date; } chk(); });
      d.addEventListener('change', chk); chk();
      d.querySelector('[data-act=save]').addEventListener('click', async function () {
        var v = P.readForm(d, F); if (!v) return; if (v.date_to < v.date_from) { var e2 = d.querySelector('[data-err]'); e2.textContent = 'The end date is before the start.'; e2.hidden = false; return; }
        if (await save(function () { return DB.insert('gear_bookings', { gear_id: v.gear_id, shoot_id: v.shoot_id || null, date_from: v.date_from, date_to: v.date_to, notes: v.notes, packed: false, returned: false }); }, gearName(v.gear_id) + ' booked')) P.closeDrawer();
      });
    });
  }
  function logCrewPay(id) {
    var s = byId('shoots', id), p = project(s.project_id);
    var rows = (s.crew || []).map(function (cid) { var c = crewMember(cid), r = rateOf(cid) || {}; return { cid: cid, name: c ? c.name : '', day: r.day_rate, half: r.half_rate }; });
    var body = '<p class="muted">Adds a job to Payouts for ' + esc(s.title) + (p ? ', tied to ' + esc(p.title) + ' so it counts toward its profit' : '') + '. Rates come from Crew.</p><ul class="list paylines">' + rows.map(function (r, i) {
      return '<li><span class="grow"><b>' + esc(r.name) + '</b><span>' + (r.day != null ? 'Day ' + money(r.day) + ' · half ' + money(r.half) : 'No rate saved') + '</span></span><select data-pl="' + i + '" aria-label="Rate for ' + esc(r.name) + '"><option value="day">Day</option><option value="half"' + (s.wrap_time && s.call_time && (parseInt(s.wrap_time) - parseInt(s.call_time)) <= 5 ? ' selected' : '') + '>Half day</option><option value="none">Not paid</option></select><input type="number" inputmode="decimal" step="any" data-amt="' + i + '" aria-label="Amount for ' + esc(r.name) + '" style="width:96px"></li>';
    }).join('') + '</ul><p class="muted">Total crew: <b data-total>$0</b></p>';
    dlg('Log crew pay', body, '<button class="btn" type="button" data-act="go">Add to Payouts</button>', function (d) {
      function fill(i) { var sel = d.querySelector('[data-pl="' + i + '"]').value, r = rows[i], a = d.querySelector('[data-amt="' + i + '"]'); a.value = sel === 'none' ? 0 : (sel === 'day' ? r.day : r.half) || 0; }
      function total() { var t = 0; P.$$('[data-amt]', d).forEach(function (a) { t += Number(a.value) || 0; }); d.querySelector('[data-total]').textContent = money(t); return t; }
      rows.forEach(function (r, i) { fill(i); }); total();
      d.addEventListener('change', function (e) { if (e.target.dataset.pl != null) fill(+e.target.dataset.pl); total(); });
      d.addEventListener('input', total);
      d.querySelector('[data-act=go]').addEventListener('click', async function () {
        var linesOut = rows.map(function (r, i) { return { who: r.name, label: (d.querySelector('[data-pl="' + i + '"]').value === 'half' ? 'Half day · ' : 'Day · ') + s.title, amount: Number(d.querySelector('[data-amt="' + i + '"]').value) || 0 }; }).filter(function (l) { return l.amount > 0; });
        if (!linesOut.length) { P.toast('Nothing to log'); return; }
        var crewTotal = linesOut.reduce(function (a, l) { return a + l.amount; }, 0);
        if (await save(function () { return DB.insert('payout_jobs', { date: s.date, client: p ? cname(p.client_id) : s.title, revenue: p ? Number(p.value || 0) : 0, crew: crewTotal, paid: false, project_id: p ? p.id : null, payload: { pkgName: s.title, lines: linesOut, from: 'shoot' } }); }, 'Added to Payouts')) P.closeDrawer();
      });
    });
  }
  function wireShoot(root, id) {
    root.addEventListener('change', async function (e) {
      var t = e.target, s = byId('shoots', id);
      if (t.dataset.shot != null) { var sl = (s.shot_list || []).map(function (x, i) { return i === +t.dataset.shot ? { t: x.t, done: t.checked } : x; }); s.shot_list = sl; try { await DB.update('shoots', id, { shot_list: sl }); } catch (er) { t.checked = !t.checked; X.fail(er); } }
      if (t.dataset.pack) { var b = byId('gear_bookings', t.dataset.pack), patch = {}; patch[t.dataset.f] = t.checked; try { await DB.update('gear_bookings', b.id, patch); b[t.dataset.f] = t.checked; } catch (er) { t.checked = !t.checked; X.fail(er); } }
    });
  }

  /* ============================================================
     GEAR
     ============================================================ */
  var gearCat = 'all';
  function gearView() {
    var t = today(), items = list('gear').filter(function (g) { return gearCat === 'all' || g.category === gearCat; }).sort(function (a, b) { return (a.category + a.name) < (b.category + b.name) ? -1 : 1; });
    var all = list('gear_bookings');
    var out = all.filter(function (b) { return !b.returned && b.date_to >= P.addDays(t, -30); }).sort(function (a, b) { return a.date_from < b.date_from ? -1 : 1; });
    var clashes = all.filter(function (b) { return b.date_to >= t && P.gearClashes(all, b).length; });
    var edit = can('projects', 'edit');
    return head('Gear', 'What you own, where it is going and whether two shoots want the same thing.', edit ? '<button class="btn ghost" type="button" data-book-gear>Book gear</button><button class="btn" type="button" data-new-gear>Add gear</button>' : '')
      + '<div class="grid kpis">' + X.kpi(list('gear').filter(function (g) { return g.status !== 'retired'; }).length, 'Items', '#gear') + X.kpi(out.filter(function (b) { return b.date_from <= t && b.date_to >= t; }).length, 'Out today', '#gear') + X.kpi(list('gear').filter(function (g) { return g.status === 'repair'; }).length, 'In repair', '#gear') + X.kpi(Math.ceil(clashes.length / 2), 'Double bookings', '#gear') + '</div>'
      + '<div class="chips" role="group" aria-label="Category">' + ['all'].concat(P.GEAR_CATS).map(function (c) { return '<button type="button" class="chip" data-gear-cat="' + esc(c) + '" aria-pressed="' + (gearCat === c) + '">' + (c === 'all' ? 'All' : esc(c)) + '</button>'; }).join('') + '</div>'
      + (items.length ? '<div class="tablewrap"><table><thead><tr><th>Item</th><th>Category</th><th>Status</th><th>Next out</th></tr></thead><tbody>' + items.map(function (g) {
        var nb = all.filter(function (b) { return b.gear_id === g.id && b.date_to >= t && !b.returned; }).sort(function (a, b) { return a.date_from < b.date_from ? -1 : 1; });
        var cl = nb.some(function (b) { return P.gearClashes(all, b).length; });
        var n = nb[0], ns = n && byId('shoots', n.shoot_id);
        return '<tr class="rowlink" tabindex="0" data-open-gear="' + g.id + '"><td><b style="font-weight:500">' + esc(g.name) + '</b>' + (g.serial ? '<span class="sub mono">' + esc(g.serial) + '</span>' : '') + '</td><td>' + esc(g.category) + '</td><td>' + (g.status === 'ok' ? P.badge('ok', 'Ready') : g.status === 'repair' ? '<span class="badge alert">In repair</span>' : '<span class="badge line">Retired</span>') + '</td><td>' + (n ? esc(P.date(n.date_from, true)) + '<span class="sub">' + esc(ns ? ns.title : n.notes || 'Booked') + (nb.length > 1 ? ' · +' + (nb.length - 1) + ' more' : '') + '</span>' : '<span class="muted">Free</span>') + (cl ? ' <span class="badge alert">Double booked</span>' : '') + (n && g.status === 'repair' ? ' <span class="badge alert">Booked while in repair</span>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="card">' + empty('No gear here yet.', edit ? ' Add your cameras, lights and audio so you can book them to shoots.' : '') + '</div>')
      + (out.length ? '<h2 class="sect">Booked and out</h2><section class="card"><ul class="list">' + out.map(function (b) {
        var g = byId('gear', b.gear_id) || {}, s = byId('shoots', b.shoot_id), cl = P.gearClashes(all, b);
        return '<li><span class="badge line" style="min-width:96px;justify-content:center">' + esc(P.date(b.date_from, true)) + '</span><span class="grow"><b>' + esc(g.name || 'Removed item') + '</b><span>' + (s ? '<a href="#shoots/' + s.id + '">' + esc(s.title) + '</a>' : esc(b.notes || 'Other use')) + (b.date_to !== b.date_from ? ' · until ' + esc(P.date(b.date_to, true)) : '') + (cl.length ? ' · <b class="warn">Double booked</b>' : '') + '</span></span>'
          + '<label class="tick"><input type="checkbox" data-gb-ret="' + b.id + '"' + (b.returned ? ' checked' : '') + (edit ? '' : ' disabled') + '><span>Back</span></label>' + (edit ? '<button class="btn quiet sm" type="button" data-unbook="' + b.id + '">Remove</button>' : '') + '</li>';
      }).join('') + '</ul></section>' : '');
  }
  function openGear(id) {
    var g = id ? byId('gear', id) : { category: 'Camera', status: 'ok' };
    var F = [{ name: 'name', label: 'Name', required: true, wide: true, placeholder: 'Sony FX3 · A' }, { name: 'category', label: 'Category', type: 'select', options: P.GEAR_CATS },
      { name: 'status', label: 'Status', type: 'select', options: [['ok', 'Ready'], ['repair', 'In repair'], ['retired', 'Retired']] }, { name: 'serial', label: 'Serial number', wide: true }, { name: 'notes', label: 'Notes', type: 'textarea', wide: true }];
    var hist = id ? list('gear_bookings').filter(function (b) { return b.gear_id === id; }).sort(function (a, b) { return a.date_from < b.date_from ? 1 : -1; }).slice(0, 8) : [];
    var r = X.ro('projects', P.form(F, g), (id ? '<button class="btn ghost" type="button" data-act="del">Delete</button><button class="btn ghost" type="button" data-act="book">Book it</button>' : '') + '<button class="btn" type="button" data-act="save">Save</button>');
    dlg(id ? g.name : 'Add gear', r[0] + (hist.length ? '<h3 class="sect" style="margin-top:18px">Bookings</h3><ul class="list">' + hist.map(function (b) { var s = byId('shoots', b.shoot_id); return '<li><span class="grow"><b>' + esc(P.date(b.date_from, true)) + (b.date_to !== b.date_from ? ' to ' + esc(P.date(b.date_to, true)) : '') + '</b><span>' + esc(s ? s.title : b.notes || 'Other use') + '</span></span>' + (b.returned ? P.badge('ok', 'Back') : '') + '</li>'; }).join('') + '</ul>' : ''), r[1], function (d) {
      d.addEventListener('click', async function (e) {
        var a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'book') { bookGear(null, id); return; }
        if (a.dataset.act === 'del') { if (!arm(a)) return; if (await save(function () { return DB.remove('gear', id); }, 'Removed')) P.closeDrawer(); return; }
        var v = P.readForm(d, F); if (!v) return;
        if (await save(function () { return id ? DB.update('gear', id, v) : DB.insert('gear', v); }, id ? 'Saved' : v.name + ' added')) P.closeDrawer();
      });
    });
  }

  /* ============================================================
     CREW · who is free, what they cost
     ============================================================ */
  function crewView() {
    var t = today(), days = []; for (var i = 0; i < 14; i++) days.push(P.addDays(t, i));
    var people = list('crew_members').filter(function (c) { return c.active !== false; }).sort(function (a, b) { return (a.freelancer === b.freelancer ? 0 : a.freelancer ? 1 : -1) || (a.name < b.name ? -1 : 1); });
    var mc = myCrew(), edit = can('projects', 'edit'), pay = can('payouts');
    var grid = '<div class="tablewrap"><table class="availgrid"><caption class="sr">Who is free in the next two weeks</caption><thead><tr><th scope="col">Crew</th>' + days.map(function (d) { var dt = new Date(d + 'T12:00:00'); return '<th scope="col" class="dcol' + (dt.getDay() % 6 === 0 ? ' we' : '') + '"><span>' + dt.toLocaleDateString('en-US', { weekday: 'narrow' }) + '</span><b>' + dt.getDate() + '</b></th>'; }).join('') + '</tr></thead><tbody>'
      + people.map(function (c) {
        var mine = edit || (mc && mc.id === c.id);
        return '<tr><th scope="row"><button class="linkish" type="button" data-open-crew="' + c.id + '">' + esc(c.name) + '</button><span class="sub">' + esc(c.skills || (c.freelancer ? 'Freelance' : 'Team')) + '</span></th>' + days.map(function (d) {
          var on = shootsOn(c.id, d), a = availOf(c.id, d), st = on.length ? 'booked' : a ? a.status : 'unknown';
          var lab = on.length ? 'Booked: ' + on[0].title : a ? P.label(P.AVAIL, a.status) + (a.note ? ': ' + a.note : '') : 'Not set';
          return '<td class="ac ' + st + '">' + (on.length ? '<a href="#shoots/' + on[0].id + '" title="' + esc(lab) + '" aria-label="' + esc(c.name + ', ' + P.date(d, true) + ': ' + lab) + '"></a>' : mine ? '<button type="button" data-avail="' + c.id + '" data-date="' + d + '" title="' + esc(lab) + '" aria-label="' + esc(c.name + ', ' + P.date(d, true) + ': ' + lab + '. Change') + '"></button>' : '<span title="' + esc(lab) + '" aria-label="' + esc(c.name + ', ' + P.date(d, true) + ': ' + lab) + '" role="img"></span>') + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>'
      + '<p class="legend"><span class="ac booked"><i></i>On a shoot</span><span class="ac available"><i></i>Free</span><span class="ac tentative"><i></i>Maybe</span><span class="ac busy"><i></i>Busy</span><span class="ac unknown"><i></i>Not set</span>' + (mc || edit ? '<span class="muted">Tap a day to change it.</span>' : '') + '</p>';
    var roster = '<div class="tablewrap" style="margin-top:14px"><table><thead><tr><th>Name</th><th>Does</th><th>Contact</th>' + (pay ? '<th class="num">Day</th><th class="num">Half day</th>' : '') + '<th>Next shoot</th></tr></thead><tbody>' + people.map(function (c) {
      var r = rateOf(c.id) || {}, nx = list('shoots').filter(function (s) { return s.date >= t && s.status !== 'cancelled' && (s.crew || []).indexOf(c.id) >= 0; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; })[0];
      return '<tr class="rowlink" tabindex="0" data-open-crew="' + c.id + '"><td><b style="font-weight:500">' + esc(c.name) + '</b><span class="sub">' + (c.freelancer ? 'Freelance' : 'Team') + (c.user_id ? ' · has a login' : '') + '</span></td><td>' + esc(c.skills || '—') + '</td><td>' + (c.phone ? '<a href="tel:' + esc(c.phone.replace(/[^0-9+]/g, '')) + '">' + esc(c.phone) + '</a>' : '') + (c.email ? '<span class="sub">' + esc(c.email) + '</span>' : '') + '</td>'
        + (pay ? '<td class="num">' + (r.day_rate != null ? money(r.day_rate) : '—') + '</td><td class="num">' + (r.half_rate != null ? money(r.half_rate) : '—') + '</td>' : '') + '<td>' + (nx ? esc(P.date(nx.date, true)) + '<span class="sub">' + esc(nx.title) + '</span>' : '<span class="muted">—</span>') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
    return head('Crew', 'Your team and freelancers: who is free, what they do' + (pay ? ', what they cost' : '') + '. Booking someone on a shoot day fills this in.', edit ? '<button class="btn" type="button" data-new-crew>Add a person</button>' : '')
      + grid + roster;
  }
  function openCrew(id) {
    var c = id ? crewMember(id) : { freelancer: true, active: true }, r = id ? (rateOf(id) || {}) : {};
    var F = [{ name: 'name', label: 'Name', required: true, wide: true }, { name: 'skills', label: 'What they do', wide: true, placeholder: 'Second shooter, photo, audio…' },
      { name: 'phone', label: 'Phone', type: 'tel' }, { name: 'email', label: 'Email', type: 'email' },
      { name: 'freelancer', label: 'Type', type: 'select', options: [['true', 'Freelancer'], ['false', 'Team']] },
      { name: 'user_id', label: 'Login (for their own My Day and availability)', type: 'select', options: [['', 'No login']].concat(list('profiles').filter(function (u) { return u.role !== 'client'; }).map(function (u) { return [u.id, u.full_name || u.email]; })) }];
    var RF = [{ name: 'day_rate', label: 'Day rate ($)', type: 'number' }, { name: 'half_rate', label: 'Half-day rate ($)', type: 'number' }, { name: 'rnotes', label: 'Rate notes', wide: true }];
    var vals = Object.assign({}, c, { freelancer: String(c.freelancer !== false), user_id: c.user_id || '' });
    var rr = X.ro('projects', P.form(F, vals) + (can('payouts') ? '<h3 class="sect" style="margin-top:16px">Pay (only people with Payouts see this)</h3>' + (can('payouts', 'edit') ? P.form(RF, { day_rate: r.day_rate, half_rate: r.half_rate, rnotes: r.notes }) : '<p>' + (r.day_rate != null ? money(r.day_rate) + ' a day · ' + money(r.half_rate) + ' a half day' : 'No rate saved') + '</p>') : ''),
      (id ? '<button class="btn ghost" type="button" data-act="del">Remove</button>' : '') + '<button class="btn" type="button" data-act="save">Save</button>');
    dlg(id ? c.name : 'Add a person', rr[0], rr[1], function (d) {
      d.addEventListener('click', async function (e) {
        var a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'del') { if (!arm(a)) return; if (await save(function () { return DB.update('crew_members', id, { active: false }); }, c.name + ' removed from the crew list')) P.closeDrawer(); return; }
        var v = P.readForm(d, F); if (!v) return; v.freelancer = v.freelancer === 'true'; v.user_id = v.user_id || null;
        var rv = can('payouts', 'edit') ? P.readForm(d, RF) : null;
        try {
          var row = id ? (await DB.update('crew_members', id, v), { id: id }) : await DB.insert('crew_members', Object.assign(v, { active: true }));
          if (rv && (rv.day_rate != null || rv.half_rate != null || rv.rnotes)) { var rowR = { day_rate: rv.day_rate, half_rate: rv.half_rate, notes: rv.rnotes || '' }; if (rateOf(row.id)) await DB.update('crew_rates', row.id, rowR); else await DB.insert('crew_rates', Object.assign({ crew_id: row.id }, rowR)); }
          P.closeDrawer(); P.toast('Saved'); X.refresh();
        } catch (er) { X.fail(er); }
      });
    });
  }
  async function cycleAvail(cid, date) {
    var a = availOf(cid, date), order = [null, 'available', 'tentative', 'busy'], next = order[(order.indexOf(a ? a.status : null) + 1) % order.length];
    try {
      if (!next) await DB.remove('availability', a.id);
      else if (a) await DB.update('availability', a.id, { status: next });
      else await DB.insert('availability', { crew_id: cid, date: date, status: next, note: '' });
      await X.refresh(); var b = P.$('[data-avail="' + cid + '"][data-date="' + date + '"]'); if (b) b.focus();
    } catch (er) { X.fail(er); }
  }

  /* ============================================================
     SOCIAL CONTENT · plan, write, get approval
     ============================================================ */
  var cnt = Object.assign({ client: 'all', mode: 'list' }, store.cnt || {});
  function contentView() {
    var posts = list('content_posts').filter(function (c) { return cnt.client === 'all' || c.client_id === cnt.client; }).sort(function (a, b) { return (a.publish_on || '9') < (b.publish_on || '9') ? -1 : 1; });
    var clientsWith = list('clients').filter(function (c) { return list('content_posts').some(function (p) { return p.client_id === c.id; }); });
    var n = function (st) { return posts.filter(function (p) { return p.status === st; }).length; };
    var edit = can('projects', 'edit'), t = today();
    var upcoming = posts.filter(function (p) { return !p.publish_on || p.publish_on >= P.addDays(t, -7); }), byWeek = {};
    upcoming.forEach(function (p) { var k = p.publish_on ? weekOf(p.publish_on) : 'Not scheduled'; (byWeek[k] = byWeek[k] || []).push(p); });
    var keys = Object.keys(byWeek).sort(function (a, b) { return a === 'Not scheduled' ? 1 : b === 'Not scheduled' ? -1 : a < b ? -1 : 1; });
    return head('Social content', 'Plan posts for each client, draft captions (with AI if you like), and send them for approval. Clients approve or ask for changes in their portal.', edit ? '<button class="btn" type="button" data-new-post>New post</button>' : '')
      + '<div class="grid kpis">' + [['draft', 'Drafts'], ['review', 'With the client'], ['changes', 'Changes asked'], ['approved', 'Approved'], ['scheduled', 'Scheduled']].map(function (s) { return X.kpi(n(s[0]), s[1], '#content'); }).join('') + '</div>'
      + '<div class="chips" role="group" aria-label="Client"><button type="button" class="chip" data-cnt-client="all" aria-pressed="' + (cnt.client === 'all') + '">All clients</button>' + clientsWith.map(function (c) { return '<button type="button" class="chip" data-cnt-client="' + c.id + '" aria-pressed="' + (cnt.client === c.id) + '">' + esc(c.name) + '</button>'; }).join('') + '</div>'
      + (keys.length ? keys.map(function (k) {
        return '<h2 class="sect">' + (k === 'Not scheduled' ? k : 'Week of ' + esc(P.date(k, true))) + '</h2><section class="posts">' + byWeek[k].map(postCard).join('') + '</section>';
      }).join('') : '<div class="card">' + empty('No posts planned.', edit ? ' Start with “New post”.' : '') + '</div>');
  }
  function weekOf(iso) { var d = new Date(iso + 'T12:00:00'); return P.addDays(iso, -((d.getDay() + 6) % 7)); }
  function postCard(c) {
    var st = { draft: 'line', review: 'hold', approved: 'ok', changes: 'alert', scheduled: 'ok', posted: 'ok' }[c.status];
    return '<button type="button" class="post" data-open-post="' + c.id + '"><span class="ptop"><span class="badge ' + st + '">' + esc(P.label(P.POST_STATUS, c.status)) + '</span><span class="muted">' + esc(c.platform) + '</span></span>'
      + '<b>' + esc(c.caption || 'No caption yet') + '</b><span class="muted">' + esc(cname(c.client_id)) + ' · ' + (c.publish_on ? esc(P.date(c.publish_on, true)) + (c.publish_time ? ' ' + esc(P.clock(c.publish_time)) : '') : 'No date') + '</span>'
      + (c.status === 'changes' && c.client_note ? '<span class="cnote">“' + esc(c.client_note) + '”</span>' : '') + '</button>';
  }
  function openPost(id, preset) {
    var c = id ? byId('content_posts', id) : Object.assign({ platform: 'Instagram', status: 'draft', client_id: cnt.client !== 'all' ? cnt.client : '' }, preset || {});
    var F = [{ name: 'client_id', label: 'Client', type: 'select', required: true, options: list('clients').map(function (x) { return [x.id, x.name]; }) }, { name: 'platform', label: 'Platform', type: 'select', options: P.PLATFORMS },
      { name: 'publish_on', label: 'Post on', type: 'date' }, { name: 'publish_time', label: 'Time', type: 'time' },
      { name: 'caption', label: 'Caption', type: 'textarea', wide: true }, { name: 'media_url', label: 'Image or video link', type: 'url', wide: true, placeholder: 'https://' },
      { name: 'notes', label: 'Brief or internal notes (the client does not see these)', type: 'textarea', wide: true },
      { name: 'status', label: 'Status', type: 'select', wide: true, options: P.POST_STATUS }];
    var ai = can('ai') && window.LATM_AI_CORE;
    var r = X.ro('projects', (c.status === 'changes' && c.client_note ? '<div class="quote"><b>The client asked:</b> ' + esc(c.client_note) + '</div>' : '') + P.form(F, c) + (ai ? '<div class="btnrow"><button class="btn ghost sm" type="button" data-act="ai">Draft the caption with AI</button><span class="muted small">Uses the brief, the platform and this client’s past posts.</span></div>' : ''),
      (id ? '<button class="btn ghost" type="button" data-act="del">Delete</button>' : '') + '<button class="btn ghost" type="button" data-act="save">Save</button><button class="btn" type="button" data-act="send">' + (c.status === 'review' ? 'Save, keep with client' : 'Send to client') + '</button>');
    dlg(id ? c.platform + ' post · ' + cname(c.client_id) : 'New post', r[0], r[1], function (d) {
      d.addEventListener('click', async function (e) {
        var a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'ai') {
          var v0 = P.readForm(d, F) || {}; a.disabled = true; a.textContent = 'Writing…';
          try { var res = await DB.ai({ feature: 'caption', client_id: v0.client_id, platform: v0.platform, brief: v0.notes || v0.caption || '' }); var txt = (res.text || '').replace(/^\*\*Sample answer \(preview\)\*\*\s*/i, '').replace(/^Sample answer \(preview\)[:.]?\s*/i, '').trim(); d.querySelector('[name=caption]').value = txt; P.toast(res.sample ? 'Sample caption (connect an AI provider for real ones)' : 'Draft ready. Edit it to sound like the brand'); }
          catch (er) { P.toast(er.aiMessage || P.friendly(er)); }
          a.disabled = false; a.textContent = 'Draft the caption with AI'; return;
        }
        if (a.dataset.act === 'del') { if (!arm(a)) return; if (await save(function () { return DB.remove('content_posts', id); }, 'Post deleted')) P.closeDrawer(); return; }
        var v = P.readForm(d, F); if (!v) return; v.publish_on = v.publish_on || null; v.publish_time = v.publish_time || null;
        if (a.dataset.act === 'send') { v.status = 'review'; v.client_note = ''; }
        if (await save(function () { return id ? DB.update('content_posts', id, v) : DB.insert('content_posts', v); }, a.dataset.act === 'send' ? 'Sent. ' + cname(v.client_id) + ' can approve it in their portal' : 'Saved')) P.closeDrawer();
      });
    });
  }

  /* ============================================================
     PROPOSALS · signed online, books the project and the deposit
     ============================================================ */
  function propLink(p) { return new URL('proposal.html?t=' + encodeURIComponent(p.token), location.href).href; }
  function proposalsView() {
    var rows = list('proposals').slice().sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });
    var sent = rows.filter(function (p) { return p.status === 'sent'; }), signed = rows.filter(function (p) { return p.status === 'signed'; });
    var decided = rows.filter(function (p) { return p.status === 'signed' || p.status === 'declined'; });
    var edit = can('leads', 'edit');
    return head('Proposals', 'Send a proposal with a private link. The client reads it, signs on their phone and pays the deposit. That books the project and the deposit invoice for you.', edit ? '<button class="btn" type="button" data-new-prop>New proposal</button>' : '')
      + '<div class="grid kpis">' + X.kpi(sent.length, 'Waiting to be signed', '#proposals') + X.kpi(money(sent.reduce(function (s, p) { return s + Number(p.total || 0); }, 0)), 'Value out for signature', '#proposals') + X.kpi(signed.filter(function (p) { return (p.signed_at || '').slice(0, 7) === today().slice(0, 7); }).length, 'Signed this month', '#proposals') + X.kpi(decided.length ? Math.round(signed.length / decided.length * 100) + '%' : '—', 'Signed vs declined', '#proposals') + '</div>'
      + (rows.length ? '<div class="tablewrap"><table><thead><tr><th>Proposal</th><th>For</th><th>Status</th><th class="num">Total</th><th>Deposit</th></tr></thead><tbody>' + rows.map(function (p) {
        var inv = byId('invoices', p.deposit_invoice_id), exp = p.status === 'sent' && p.valid_until && p.valid_until < today();
        return '<tr class="rowlink" tabindex="0" data-open-prop="' + p.id + '"><td><b style="font-weight:500">' + esc(p.title) + '</b><span class="sub mono">' + esc(p.number) + '</span></td><td>' + esc(p.contact_name) + '<span class="sub">' + esc(p.company || p.contact_email) + '</span></td>'
          + '<td>' + (p.status === 'signed' ? P.badge('ok', 'Signed') + '<span class="sub">' + esc(P.date(P.localDay(p.signed_at))) + '</span>' : p.status === 'sent' ? (exp ? '<span class="badge alert">Expired</span>' : P.badge('sent', 'Sent')) + (p.valid_until ? '<span class="sub">Good until ' + esc(P.date(p.valid_until, true)) + '</span>' : '') : p.status === 'declined' ? '<span class="badge line">Declined</span>' : '<span class="badge line">Draft</span>') + '</td>'
          + '<td class="num">' + money(p.total) + '</td><td>' + (inv ? P.badge(inv.status === 'paid' ? 'paid' : 'sent', inv.status === 'paid' ? 'Paid' : 'Not paid yet') + '<span class="sub mono">' + esc(inv.number) + '</span>' : '<span class="muted">' + p.deposit_pct + '% on signing</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="card">' + empty('No proposals yet.', edit ? ' Make one here or from a lead.' : '') + '</div>');
  }
  function itemsEditor(items) {
    return '<fieldset class="items"><legend>What is included</legend><div data-items>' + (items.length ? items : [{ label: '', amount: '' }]).map(itemRow).join('') + '</div><div class="btnrow"><button class="btn ghost sm" type="button" data-add-item>Add a line</button>' + (crm('packages').length ? '<select data-pkg aria-label="Add a package"><option value="">Add from a package…</option>' + crm('packages').map(function (k, i) { return '<option value="' + i + '">' + esc(k.name) + '</option>'; }).join('') + '</select>' : '') + '<span class="total">Total <b data-ptotal></b></span></div></fieldset>';
  }
  function itemRow(it) { return '<div class="itemrow"><input name="it_label" aria-label="Line" placeholder="Event photography, 4 hours" value="' + esc(it.label || '') + '"><input name="it_amount" aria-label="Price" type="number" step="any" inputmode="decimal" placeholder="0" value="' + esc(it.amount == null ? '' : it.amount) + '"><button type="button" class="btn quiet sm" data-del-item aria-label="Remove line">×</button></div>'; }
  function openProposal(id, preset) {
    var b = settings();
    var p = id ? byId('proposals', id) : Object.assign({ status: 'draft', items: [], deposit_pct: b.deposit_pct != null ? b.deposit_pct : 50, valid_until: P.addDays(today(), 14), terms: '' }, preset || {});
    if (p.status === 'signed' || p.status === 'declined') return viewProposal(p);
    var F = [{ name: 'title', label: 'Title', required: true, wide: true, placeholder: 'Annual gala coverage' }, { name: 'service', label: 'Service', type: 'select', options: [['', '—']].concat(P.SERVICES.map(function (s) { return [s, s]; })) },
      { name: 'inquiry_id', label: 'From lead', type: 'select', options: [['', 'None']].concat(list('inquiries').map(function (q) { return [q.id, q.name + (q.company ? ' · ' + q.company : '')]; })) },
      { name: 'contact_name', label: 'Client name', required: true }, { name: 'contact_email', label: 'Their email', type: 'email', required: true }, { name: 'company', label: 'Company', wide: true },
      { name: 'shoot_date', label: 'Shoot or event date', type: 'date' }, { name: 'valid_until', label: 'Good until', type: 'date' }, { name: 'deposit_pct', label: 'Deposit on signing (%)', type: 'number' },
      { name: 'client_id', label: 'Existing client', type: 'select', options: [['', 'New client (created when they sign)']].concat(list('clients').map(function (c) { return [c.id, c.name]; })) },
      { name: 'terms', label: 'Terms (blank uses your standard terms from Settings)', type: 'textarea', wide: true }, { name: 'notes', label: 'Internal notes (the client does not see these)', type: 'textarea', wide: true }];
    var r = X.ro('leads', P.form(F, p) + itemsEditor(p.items || []) + (p.status === 'sent' ? linkBox(p) : ''),
      (id && p.status === 'draft' ? '<button class="btn ghost" type="button" data-act="del">Delete</button>' : '') + (p.status === 'sent' ? '<button class="btn ghost" type="button" data-act="decline">Mark declined</button>' : '') + '<button class="btn ghost" type="button" data-act="save">Save</button><button class="btn" type="button" data-act="send">' + (p.status === 'sent' ? 'Save and keep link' : 'Send') + '</button>');
    dlg(id ? 'Proposal ' + p.number : 'New proposal', r[0], r[1], function (d) {
      function total() { var t = 0; P.$$('[name=it_amount]', d).forEach(function (x) { t += Number(x.value) || 0; }); var el = d.querySelector('[data-ptotal]'); if (el) el.textContent = money(t); return t; }
      total();
      d.addEventListener('input', function (e) { if (e.target.name === 'it_amount') total(); });
      d.querySelector('[name=inquiry_id]').addEventListener('change', function (e) { var q = byId('inquiries', e.target.value); if (!q) return; ['contact_name', 'contact_email', 'company'].forEach(function (k) { var el = d.querySelector('[name=' + k + ']'); if (!el.value) el.value = k === 'contact_name' ? q.name : k === 'contact_email' ? q.email : (q.company || ''); }); if (q.event_date && !d.querySelector('[name=shoot_date]').value) d.querySelector('[name=shoot_date]').value = q.event_date; });
      var pk = d.querySelector('[data-pkg]'); if (pk) pk.addEventListener('change', function () { var k = crm('packages')[+pk.value]; if (!k) return; var box = d.querySelector('[data-items]'); (k.lineItems || []).filter(function (l) { return l.included !== false; }).forEach(function (l) { box.insertAdjacentHTML('beforeend', itemRow({ label: l.name || l.label, amount: l.price })); }); P.$$('.itemrow', box).forEach(function (row) { if (!row.querySelector('[name=it_label]').value && !row.querySelector('[name=it_amount]').value && box.children.length > 1) row.remove(); }); pk.value = ''; total(); });
      d.addEventListener('click', async function (e) {
        if (e.target.closest('[data-add-item]')) { d.querySelector('[data-items]').insertAdjacentHTML('beforeend', itemRow({})); d.querySelector('[data-items] .itemrow:last-child input').focus(); return; }
        if (e.target.closest('[data-del-item]')) { var row = e.target.closest('.itemrow'); if (d.querySelectorAll('.itemrow').length > 1) row.remove(); else P.$$('input', row).forEach(function (x) { x.value = ''; }); total(); return; }
        var copy = e.target.closest('[data-copy]'); if (copy) return;
        var a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'del') { if (!arm(a)) return; if (await save(function () { return DB.remove('proposals', id); }, 'Proposal deleted')) P.closeDrawer(); return; }
        if (a.dataset.act === 'decline') { if (!arm(a)) return; if (await save(function () { return DB.update('proposals', id, { status: 'declined' }); }, 'Marked declined')) P.closeDrawer(); return; }
        var v = P.readForm(d, F); if (!v) return;
        var items = P.$$('.itemrow', d).map(function (row) { return { label: row.querySelector('[name=it_label]').value.trim(), amount: Number(row.querySelector('[name=it_amount]').value) || 0 }; }).filter(function (x) { return x.label; });
        var err = d.querySelector('[data-err]');
        if (!items.length) { err.textContent = 'Add at least one line with a price.'; err.hidden = false; return; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.contact_email)) { err.textContent = 'Enter a valid email.'; err.hidden = false; return; }
        var row2 = Object.assign(v, { items: items, total: Math.round(items.reduce(function (s, x) { return s + x.amount; }, 0) * 100) / 100, deposit_pct: Math.max(0, Math.min(100, Math.round(v.deposit_pct == null ? 50 : v.deposit_pct))), inquiry_id: v.inquiry_id || null, client_id: v.client_id || null, service: v.service || '' });
        if (a.dataset.act === 'send') row2.status = 'sent';
        try {
          var saved = id ? (await DB.update('proposals', id, row2), Object.assign({}, p, row2)) : await DB.insert('proposals', Object.assign(row2, { number: nextPropNumber() }));
          if (a.dataset.act === 'send' && row2.inquiry_id) { var q = byId('inquiries', row2.inquiry_id); if (q && ['new', 'contacted'].indexOf(q.status) >= 0) await DB.update('inquiries', q.id, { status: 'proposal' }); }
          await X.refresh();
          if (a.dataset.act === 'send') viewProposal(byId('proposals', saved.id) || saved, true); else { P.closeDrawer(); P.toast('Saved'); }
        } catch (er) { X.fail(er); }
      });
    });
  }
  function nextPropNumber() { var n = 1000; list('proposals').forEach(function (p) { var m = /(\d+)$/.exec(p.number || ''); if (m) n = Math.max(n, +m[1]); }); return 'P-' + (n + 1); }
  function linkBox(p) {
    var url = propLink(p), subj = 'Your proposal: ' + p.title, body = 'Hi ' + (p.contact_name || '').split(' ')[0] + ',\n\nHere is the proposal for ' + p.title + '. You can read it, sign on your phone and pay the deposit here:\n' + url + '\n\nAny questions, just reply.\n\n' + (me.full_name || 'Look At This Media');
    return '<div class="card linkbox"><b>Send this link</b><div class="copyrow"><input readonly value="' + esc(url) + '" aria-label="Proposal link" id="prop-url-' + esc(p.id) + '"><button class="btn sm" type="button" data-copy="#prop-url-' + esc(p.id) + '">Copy</button></div>'
      + '<div class="btnrow"><a class="btn ghost sm" href="mailto:' + esc(p.contact_email) + '?subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(body) + '">Email it</a><a class="btn quiet sm" href="' + esc(url) + '" target="_blank" rel="noopener">See what they see</a></div></div>';
  }
  function viewProposal(p, justSent) {
    var inv = byId('invoices', p.deposit_invoice_id), proj = project(p.project_id);
    var body = (justSent ? '<p class="okmsg">Sent. Share the link below with ' + esc(p.contact_name) + '.</p>' : '')
      + '<dl class="facts"><dt>For</dt><dd>' + esc(p.contact_name) + (p.company ? ' · ' + esc(p.company) : '') + '<br><a href="mailto:' + esc(p.contact_email) + '">' + esc(p.contact_email) + '</a></dd><dt>Total</dt><dd>' + money(p.total) + ' · deposit ' + p.deposit_pct + '%</dd>'
      + (p.status === 'signed' ? '<dt>Signed</dt><dd>' + esc(p.signed_name) + ' · ' + esc(new Date(p.signed_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })) + '</dd>' : '') + '<dt>Status</dt><dd>' + esc(P.label([['draft', 'Draft'], ['sent', 'Sent'], ['signed', 'Signed'], ['declined', 'Declined']], p.status)) + '</dd></dl>'
      + '<ul class="list">' + (p.items || []).map(function (x) { return '<li><span class="grow"><b>' + esc(x.label) + '</b></span><span class="mono">' + money(x.amount) + '</span></li>'; }).join('') + '</ul>'
      + (p.signature && /^data:image\//.test(p.signature) ? '<figure class="sig"><img src="' + esc(p.signature) + '" alt="Signature of ' + esc(p.signed_name || '') + '"><figcaption>Signature</figcaption></figure>' : '')
      + (p.status === 'sent' ? linkBox(p) : '')
      + (proj || inv ? '<div class="btnrow">' + (proj ? '<a class="btn ghost sm" href="#projects" data-open-project="' + proj.id + '">Open project</a>' : '') + (inv ? '<a class="btn ghost sm" href="#invoices" data-open-inv="' + inv.id + '">Deposit ' + esc(inv.number) + ' · ' + (inv.status === 'paid' ? 'paid' : 'not paid yet') + '</a>' : '') + '</div>' : '')
      + (p.status === 'signed' && proj && !list('project_steps').some(function (s) { return s.project_id === proj.id; }) && can('projects', 'edit') ? '<div class="btnrow"><button class="btn sm" type="button" data-steps-for="' + proj.id + '">Add standard steps to the project</button></div>' : '');
    dlg(p.title + ' · ' + p.number, body, p.status === 'sent' && can('leads', 'edit') ? '<button class="btn ghost" type="button" data-act="edit">Edit</button>' : '', function (d) {
      d.addEventListener('click', async function (e) {
        if (e.target.closest('[data-act=edit]')) { p.status = 'sent'; openProposal(p.id); }
        var st = e.target.closest('[data-steps-for]'); if (st) { st.disabled = true; try { var n = await P.addStandardSteps(project(st.dataset.stepsFor)); P.toast(n + ' steps added'); X.refresh(); } catch (er) { X.fail(er); } }
      });
    });
  }

  /* ============================================================
     PROFIT · what each job really made
     ============================================================ */
  var prof = Object.assign({ months: 6 }, store.prof || {});
  function projectMoney(p) {
    var inv = list('invoices').filter(function (i) { return i.project_id === p.id && i.status !== 'draft'; });
    var billed = inv.reduce(function (s, i) { return s + Number(i.amount || 0); }, 0), paid = inv.filter(function (i) { return i.status === 'paid'; }).reduce(function (s, i) { return s + Number(i.amount || 0); }, 0);
    var revenue = billed || Number(p.value || 0), quoted = !billed && !!p.value;
    var crewCost = list('payout_jobs').filter(function (j) { return j.project_id === p.id; }).reduce(function (s, j) { return s + Number(j.crew || 0); }, 0);
    var exp = list('expenses').filter(function (x) { return x.project_id === p.id; }).reduce(function (s, x) { return s + Number(x.amount || 0); }, 0);
    var profit = revenue - crewCost - exp;
    return { revenue: revenue, billed: billed, paid: paid, quoted: quoted, crew: crewCost, expenses: exp, profit: profit, margin: revenue ? Math.round(profit / revenue * 100) : null };
  }
  function profitView() {
    var since = prof.months ? P.addDays(today(), -Math.round(prof.months * 30.4)) : '0000';
    var projs = list('projects').filter(function (p) { var d = p.shoot_date || P.localDay(p.created_at) || today(); return d >= since; });
    var rows = projs.map(function (p) { return { p: p, m: projectMoney(p) }; }).sort(function (a, b) { return (a.m.margin == null ? 999 : a.m.margin) - (b.m.margin == null ? 999 : b.m.margin); });
    var tot = rows.reduce(function (s, r) { s.rev += r.m.revenue; s.crew += r.m.crew; s.exp += r.m.expenses; s.profit += r.m.profit; return s; }, { rev: 0, crew: 0, exp: 0, profit: 0 });
    var bySvc = {}; rows.forEach(function (r) { var k = r.p.service || 'Other'; var b = bySvc[k] = bySvc[k] || { rev: 0, profit: 0, n: 0 }; b.rev += r.m.revenue; b.profit += r.m.profit; b.n++; });
    var unlinked = list('payout_jobs').filter(function (j) { return !j.project_id; });
    function pct(m) { return m == null ? '—' : m + '%'; }
    return head('Profit', 'Revenue for each project minus crew pay (from Payouts) and expenses. Billed amounts come from invoices; projects with no invoice yet use their quoted value.',
        '<label class="muted small" for="prof-months" style="align-self:center">Projects from the last</label><select id="prof-months" data-prof-months class="mini-sel">' + [[3, '3 months'], [6, '6 months'], [12, '12 months'], [0, 'All time']].map(function (o) { return '<option value="' + o[0] + '"' + (prof.months === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' + (can('payouts', 'edit') ? '<button class="btn" type="button" data-new-expense>Add expense</button>' : ''))
      + '<div class="grid kpis">' + X.kpi(money(tot.rev), 'Revenue', '#profit') + X.kpi(money(tot.crew), 'Crew pay', '#payouts/month') + X.kpi(money(tot.exp), 'Expenses', '#profit') + X.kpi(money(tot.profit), 'Profit', '#profit') + X.kpi(pct(tot.rev ? Math.round(tot.profit / tot.rev * 100) : null), 'Margin', '#profit') + '</div>'
      + (unlinked.length ? '<div class="notice">' + unlinked.length + ' payout job' + (unlinked.length === 1 ? ' is' : 's are') + ' not tied to a project, so ' + (unlinked.length === 1 ? 'it is' : 'they are') + ' left out. <a href="#payouts/month">Link them in the Payout Desk</a>.</div>' : '')
      + '<div class="svcgrid">' + Object.keys(bySvc).sort().map(function (k) { var b = bySvc[k]; var m = b.rev ? Math.round(b.profit / b.rev * 100) : null; return '<div class="card svc"><span class="eyebrow">' + esc(k) + '</span><b>' + pct(m) + '</b><span class="muted">' + money(b.profit) + ' profit on ' + money(b.rev) + ' · ' + b.n + ' project' + (b.n === 1 ? '' : 's') + '</span><span class="bar"><i style="width:' + Math.max(0, Math.min(100, m || 0)) + '%"></i></span></div>'; }).join('') + '</div>'
      + (rows.length ? '<div class="tablewrap" style="margin-top:14px"><table><thead><tr><th>Project</th><th class="num">Revenue</th><th class="num">Crew</th><th class="num">Expenses</th><th class="num">Profit</th><th class="num">Margin</th></tr></thead><tbody>' + rows.map(function (r) {
        return '<tr class="rowlink" tabindex="0" data-prof-proj="' + r.p.id + '"><td><b style="font-weight:500">' + esc(r.p.title) + '</b><span class="sub">' + esc(cname(r.p.client_id)) + ' · ' + esc(r.p.service || '') + '</span></td><td class="num">' + money(r.m.revenue) + (r.m.quoted ? '<span class="sub">quoted</span>' : r.m.paid < r.m.billed ? '<span class="sub">' + money(r.m.paid) + ' paid</span>' : '') + '</td><td class="num">' + money(r.m.crew) + '</td><td class="num">' + money(r.m.expenses) + '</td><td class="num"><b>' + money(r.m.profit) + '</b></td><td class="num">' + (r.m.margin != null && r.m.margin < 35 ? '<span class="badge alert">' + pct(r.m.margin) + '</span>' : pct(r.m.margin)) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="card" style="margin-top:14px">' + empty('No projects in this period.') + '</div>');
  }
  function openProfitProject(pid) {
    var p = project(pid), m = projectMoney(p);
    var inv = list('invoices').filter(function (i) { return i.project_id === pid && i.status !== 'draft'; }), jobs = list('payout_jobs').filter(function (j) { return j.project_id === pid; }), ex = list('expenses').filter(function (x) { return x.project_id === pid; });
    function sec(t, rows, f) { return '<h3 class="sect">' + t + '</h3>' + (rows.length ? '<ul class="list">' + rows.map(f).join('') + '</ul>' : '<p class="muted">None.</p>'); }
    dlg(p.title, '<div class="grid kpis" style="grid-template-columns:repeat(2,1fr)">' + X.kpi(money(m.profit), 'Profit', '#profit') + X.kpi(m.margin == null ? '—' : m.margin + '%', 'Margin', '#profit') + '</div>'
      + sec('Billed', inv, function (i) { return '<li><span class="grow"><b class="mono">' + esc(i.number) + '</b><span>' + esc(i.status) + (i.kind === 'deposit' ? ' · deposit' : '') + '</span></span><span class="mono">' + money(i.amount) + '</span></li>'; })
      + sec('Crew pay', jobs, function (j) { return '<li><span class="grow"><b>' + esc((j.payload && j.payload.pkgName) || j.client) + '</b><span>' + esc(P.date(j.date)) + ((j.payload && j.payload.lines) ? ' · ' + j.payload.lines.map(function (l) { return l.who; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(', ') : '') + '</span></span><span class="mono">' + money(j.crew) + '</span></li>'; })
      + sec('Expenses', ex, function (x) { return '<li><span class="grow"><b>' + esc(x.label) + '</b><span>' + esc(x.category) + ' · ' + esc(P.date(x.date)) + '</span></span><span class="mono">' + money(x.amount) + '</span>' + (can('payouts', 'edit') ? '<button class="btn quiet sm" type="button" data-del-expense="' + x.id + '" aria-label="Delete ' + esc(x.label) + '">×</button>' : '') + '</li>'; }),
      can('payouts', 'edit') ? '<button class="btn" type="button" data-new-expense="' + pid + '">Add expense</button>' : '', function (d) {
        d.addEventListener('click', async function (e) { var t = e.target.closest('[data-del-expense]'); if (t) { if (!arm(t)) return; if (await save(function () { return DB.remove('expenses', t.dataset.delExpense); }, 'Expense deleted')) openProfitProject(pid); } });
      });
  }
  function openExpense(pid) {
    var F = [{ name: 'project_id', label: 'Project', type: 'select', required: true, wide: true, options: list('projects').map(function (p) { return [p.id, p.title + ' · ' + cname(p.client_id)]; }), value: pid || '' },
      { name: 'label', label: 'What', required: true, wide: true, placeholder: 'Studio rental, mileage, music license…' }, { name: 'category', label: 'Category', type: 'select', options: P.EXPENSE_CATS },
      { name: 'amount', label: 'Amount ($)', type: 'number', required: true }, { name: 'date', label: 'Date', type: 'date', value: today() }];
    dlg('Add expense', P.form(F), '<button class="btn" type="button" data-act="save">Add</button>', function (d) {
      d.querySelector('[data-act=save]').addEventListener('click', async function () { var v = P.readForm(d, F); if (!v) return; if (await save(function () { return DB.insert('expenses', v); }, 'Expense added')) P.closeDrawer(); });
    });
  }

  /* ============================================================
     ADD-ONS · extras clients can ask to add to a project (owner keeps the list)
     ============================================================ */
  function addonsCard() {
    var rows = list('addons').slice().sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); }), owner = me.role === 'owner';
    return '<section class="card" style="margin-top:14px"><header><h2>Add-ons clients can ask for</h2>' + (owner ? '<button class="btn ghost sm" type="button" data-addon-edit="">Add an add-on</button>' : '') + '</header>'
      + '<p class="muted">Clients see these on their projects and send a request, which lands in Requests. You confirm the details and price there. '
      + 'Leave the price blank to quote each time; with a price, clients see “From $…”.</p>'
      + (rows.length ? '<ul class="list">' + rows.map(function (a) {
        return '<li><span class="grow"><b>' + esc(a.name) + '</b><span>' + ((a.services || []).length ? esc(a.services.join(', ')) : 'Any project') + ' · '
          + (a.price_from != null ? 'From ' + money(a.price_from) : 'You quote each time') + '</span></span>'
          + (a.active === false ? P.badge('draft', 'Hidden from clients') : '')
          + (owner ? '<button class="btn ghost sm" type="button" data-addon-edit="' + a.id + '">Edit<span class="sr"> ' + esc(a.name) + '</span></button>' : '') + '</li>';
      }).join('') + '</ul>' : empty('No add-ons yet.', owner ? ' Add the extras clients often ask for.' : ''))
      + (owner ? '' : '<p class="muted small" style="margin:10px 0 0">Only the owner can change this list.</p>') + '</section>';
  }
  function openAddon(id) {
    var a = id ? byId('addons', id) : null;
    var F = [{ name: 'name', label: 'Name', required: true, wide: true, placeholder: 'Captions' },
      { name: 'description', label: 'What the client gets', type: 'textarea', wide: true, help: 'One sentence, in plain words.' },
      { name: 'price_from', label: 'Starting price ($)', type: 'number', help: 'Optional. Clients see “From” this amount.' },
      { name: 'active', label: 'Clients see it', type: 'select', options: [['true', 'Yes'], ['false', 'No, hidden for now']] }];
    var svc = (a && a.services) || [];
    var checks = '<fieldset class="field wide" style="border:0;padding:0;margin:12px 0 0"><legend style="font-weight:500;margin-bottom:6px">Shown on</legend>'
      + '<p class="muted small" style="margin:0 0 6px">Tick none to show it on every project.</p>'
      + P.SERVICES.map(function (s) { return '<label class="tick"><input type="checkbox" name="svc" value="' + esc(s) + '"' + (svc.indexOf(s) >= 0 ? ' checked' : '') + '><span>' + esc(s) + ' projects</span></label>'; }).join('') + '</fieldset>';
    dlg(a ? 'Edit add-on' : 'Add an add-on', P.form(F, a ? Object.assign({}, a, { active: String(a.active !== false), price_from: a.price_from == null ? '' : a.price_from }) : { active: 'true' }) + checks,
      (a ? '<button class="btn ghost" type="button" data-act="del">Delete</button>' : '') + '<button class="btn" type="button" data-act="save">' + (a ? 'Save' : 'Add') + '</button>', function (d) {
        d.querySelector('[data-act=save]').addEventListener('click', async function () {
          var v = P.readForm(d, F); if (!v) return;
          if (v.price_from != null && (isNaN(v.price_from) || v.price_from < 0)) { var x = d.querySelector('[data-err]'); x.textContent = 'Enter a price of 0 or more, or leave it blank.'; x.hidden = false; return; }
          var row = { name: v.name.slice(0, 80), description: (v.description || '').slice(0, 300), price_from: v.price_from, active: v.active !== 'false',
                      services: [].slice.call(d.querySelectorAll('input[name=svc]:checked')).map(function (c) { return c.value; }) };
          if (await save(function () { return a ? DB.update('addons', a.id, row) : DB.insert('addons', row); }, a ? 'Add-on saved' : 'Add-on added')) P.closeDrawer();
        });
        var del = d.querySelector('[data-act=del]');
        if (del) del.addEventListener('click', async function () { if (!arm(del)) return; if (await save(function () { return DB.remove('addons', a.id); }, 'Add-on deleted')) P.closeDrawer(); });
      });
  }

  /* ============================================================
     SETTINGS · notifications, calendar, billing (owner)
     ============================================================ */
  function settingsView() {
    var n = me.notify || { digest: true, urgent: true }, b = settings(), owner = me.role === 'owner';
    var install = '<section class="card"><header><h2>Put the command center on your phone</h2></header><p class="muted">It installs like an app: its own icon, full screen, and it opens to My Day. Handy on set for the shoot day pack.</p><div class="btnrow"><button class="btn" type="button" data-install' + (window.LATM_PWA && window.LATM_PWA.canPrompt() ? '' : ' hidden') + '>Install the app</button></div><p class="muted small" data-install-help>' + esc(window.LATM_PWA ? window.LATM_PWA.help() : '') + '</p></section>';
    var notif = '<section class="card"><header><h2>Notifications</h2></header><p class="muted">The bell in the menu always shows what changed. Email is extra.</p>'
      + '<label class="tick big"><input type="checkbox" data-notify="digest"' + (n.digest !== false ? ' checked' : '') + '><span><b>A short email every morning</b><br><span class="muted">What is due, what came in and what is waiting on you. Only sent when there is something.</span></span></label>'
      + '<label class="tick big"><input type="checkbox" data-notify="urgent"' + (n.urgent !== false ? ' checked' : '') + '><span><b>Email me right away for urgent things</b><br><span class="muted">A client asks for changes, or signs a proposal.</span></span></label></section>';
    var bill = owner ? '<section class="card wide"><header><h2>Getting paid</h2>' + (b.updated_at ? '<span class="muted small">Saved ' + esc(P.ago(b.updated_at)) + '</span>' : '') + '</header>'
      + '<p class="muted">Card and bank payments run through your Stripe account (the one connected to Bluevine), and the money lands in your Bluevine account. Each invoice gets its exact amount and marks itself paid. Until that is connected, clients see your Bluevine payment link and the note below, and you mark invoices paid yourself.</p>'
      + '<form id="billing" novalidate>' + P.form([
          { name: 'online_pay', label: 'Online payments', type: 'select', wide: true, options: [['false', 'Off: show my Bluevine payment link'], ['true', 'On: card and bank checkout through my Stripe account']], help: 'Turn on only after the “pay” function and your Stripe key are set up (SETUP-PORTAL.md, “Getting paid”).' },
          { name: 'default_pay_url', label: 'Bluevine payment link', type: 'url', wide: true, placeholder: 'https://', help: 'In Bluevine: Sales → Payment links → create one with an open amount. Used when an invoice has no link of its own.' },
          { name: 'pay_note', label: 'Payment note shown to clients', type: 'textarea', wide: true },
          { name: 'reminders_on', label: 'Overdue reminders', type: 'select', options: [['false', 'Off'], ['true', 'On: email the client automatically']] }, { name: 'reminder_days', label: 'Days after the due date', help: 'Example: 3, 7, 14' },
          { name: 'deposit_pct', label: 'Default deposit on proposals (%)', type: 'number' },
          { name: 'terms', label: 'Standard terms on proposals', type: 'textarea', wide: true }],
          Object.assign({}, b, { online_pay: String(!!b.online_pay), reminders_on: String(!!b.reminders_on), reminder_days: (b.reminder_days || []).join(', ') })) + '<div class="btnrow"><button class="btn" type="submit">Save</button></div></form></section>' : '';
    return head('Settings', owner ? 'Notifications, your calendar link, the phone app, and how clients pay you.' : 'Notifications, your calendar link and the phone app.')
      + '<div class="grid two">' + notif + install + '</div>' + gcalCard() + gmailCard() + (can('projects') ? feedCard() : '') + addonsCard() + (bill ? '<div style="margin-top:14px">' + bill + '</div>' : '')
      + '<p class="muted" style="font-size:13px;margin:18px 0 0">Portal version ' + esc(window.LATM_BUILD || 'preview') + (window.LATM_SCHEMA ? ' · database version ' + esc(window.LATM_SCHEMA) : '') + '. New versions load by themselves; an open page shows a notice when one is ready.</p>';
  }
  function wireSettings(root) {
    root.addEventListener('change', async function (e) {
      var t = e.target.closest('[data-notify]'); if (!t) return;
      var n = Object.assign({ digest: true, urgent: true }, me.notify || {}); n[t.dataset.notify] = t.checked;
      try { await DB.setNotify(n); me.notify = n; P.toast('Saved'); } catch (er) { t.checked = !t.checked; X.fail(er); }
    });
    var f = root.querySelector('#billing');
    if (f) f.addEventListener('submit', async function (e) {
      e.preventDefault();
      var F = [{ name: 'online_pay' }, { name: 'default_pay_url' }, { name: 'pay_note' }, { name: 'reminders_on' }, { name: 'reminder_days' }, { name: 'deposit_pct', type: 'number' }, { name: 'terms' }];
      var v = P.readForm(f, F), err = f.querySelector('[data-err]');
      if (v.default_pay_url && !/^https:\/\//i.test(v.default_pay_url)) { err.textContent = 'The payment link must start with https://'; err.hidden = false; return; }
      var days = String(v.reminder_days || '').split(/[,\s]+/).map(Number).filter(function (x) { return x > 0 && x < 366; });
      var row = { online_pay: v.online_pay === 'true', default_pay_url: v.default_pay_url || '', pay_note: v.pay_note || '', reminders_on: v.reminders_on === 'true', reminder_days: days.length ? days : [3, 7, 14], deposit_pct: Math.max(0, Math.min(100, Math.round(v.deposit_pct == null ? 50 : v.deposit_pct))), terms: v.terms || '' };
      await save(function () { return DB.update('biz_settings', 1, row); }, 'Payment settings saved');
    });
  }

  /* ============================================================
     VIDEO REVIEW (team side)
     ============================================================ */
  var RV = null;
  function reviewPage(id) {
    var dv = byId('deliverables', id); if (!dv) return head('Review') + '<div class="card">' + empty('That delivery is gone.') + '</div>';
    RV = window.LATM_REVIEW({ P: P, deliverable: dv, comments: function () { return list('review_comments'); }, canComment: can('deliveries'), canResolve: can('deliveries', 'edit'), isClient: false,
      add: async function (t, body) { var r = await DB.addReviewComment(dv.id, t, body); S.review_comments.push(r); },
      resolve: async function (cid, on) { await DB.update('review_comments', cid, { resolved: on }); byId('review_comments', cid).resolved = on; } });
    var p = project(dv.project_id) || {};
    return '<a class="back" href="#deliveries">‹ All deliveries</a>' + head(dv.title, esc(p.title || '') + ' · ' + esc(cname(dv.client_id)) + ' · ' + P.badge(dv.status, dv.status === 'changes' ? 'Changes asked' : dv.status === 'approved' ? 'Approved' : 'Waiting on the client') + (dv.client_feedback ? ' · “' + esc(dv.client_feedback) + '”' : ''),
        (can('deliveries', 'edit') ? '<button class="btn ghost" type="button" data-new-version="' + dv.id + '">Upload a new version</button>' : '') + (dv.url ? '<a class="btn ghost" href="' + esc(dv.url) + '" target="_blank" rel="noopener">Open the link</a>' : ''))
      + RV.html();
  }
  function newVersion(id) {
    var dv = byId('deliverables', id), F = [{ name: 'video_url', label: 'New video file link (.mp4 or .mov)', type: 'url', required: true, wide: true, placeholder: 'https://', help: 'Version ' + ((dv.version || 1) + 1) + '. The client sees it right away and is asked to review again. Notes on earlier versions are kept.' }];
    dlg('New version of ' + dv.title, P.form(F), '<button class="btn" type="button" data-act="go">Share version ' + ((dv.version || 1) + 1) + '</button>', function (d) {
      d.querySelector('[data-act=go]').addEventListener('click', async function () { var v = P.readForm(d, F); if (!v) return; if (!/^https:\/\//i.test(v.video_url) && P.live) { var e2 = d.querySelector('[data-err]'); e2.textContent = 'The link must start with https://'; e2.hidden = false; return; }
        if (await save(function () { return DB.update('deliverables', id, { video_url: v.video_url, version: (dv.version || 1) + 1, status: 'ready', client_feedback: '' }); }, 'Version ' + ((dv.version || 1) + 1) + ' shared')) P.closeDrawer(); });
    });
  }

  /* ============================================================
     NOTIFICATIONS · the bell
     ============================================================ */
  function unread() { return list('notifications').filter(function (n) { return !n.read; }); }
  function bellHtml() { var u = unread().length; return '<button class="bell" type="button" data-bell aria-label="Notifications' + (u ? ', ' + u + ' unread' : '') + '">' + ICON.bell + (u ? '<span class="dot">' + (u > 9 ? '9+' : u) + '</span>' : '') + '</button>'; }
  function openBell() {
    var rows = list('notifications').slice().sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; }).slice(0, 40);
    dlg('Notifications', rows.length ? '<ul class="list notifs">' + rows.map(function (n) {
      return '<li class="' + (n.read ? '' : 'unread') + (n.urgent ? ' urgent' : '') + '"><a href="' + esc(n.link || '#overview') + '" data-notif="' + n.id + '"><b>' + esc(n.title) + '</b>' + (n.body ? '<span>' + esc(n.body) + '</span>' : '') + '<small>' + esc(P.ago(n.created_at)) + (n.urgent ? ' · urgent' : '') + '</small></a></li>';
    }).join('') + '</ul>' : X.empty('Nothing new.', ' Leads, client notes, approvals, payments and tasks assigned to you show up here.'),
      unread().length ? '<button class="btn ghost" type="button" data-read-all>Mark all read</button>' : '', function (d) {
      d.addEventListener('click', async function (e) {
        var a = e.target.closest('[data-notif]');
        if (a) { var n = byId('notifications', a.dataset.notif); P.closeDrawer(true); if (n && !n.read) { n.read = true; DB.update('notifications', n.id, { read: true }).catch(function () {}); X.nav(); } return; }
        if (e.target.closest('[data-read-all]')) { var ids = unread().map(function (n) { return n.id; }); ids.forEach(function (id) { byId('notifications', id).read = true; }); try { for (var i = 0; i < ids.length; i++) await DB.update('notifications', ids[i], { read: true }); } catch (er) {} P.closeDrawer(); X.nav(); }
      });
    });
  }

  /* ============================================================
     SEARCH · Ctrl/⌘ K or /
     ============================================================ */
  function searchItems() {
    var out = [];
    function add(kind, title, sub, go) { out.push({ kind: kind, title: title || '', sub: sub || '', go: go }); }
    if (can('clients')) list('clients').forEach(function (c) { add('Client', c.name, [c.contact_name, c.email].filter(Boolean).join(' · '), function () { location.hash = '#clients'; setTimeout(function () { X.openClient(c.id); }, 0); }); });
    if (can('projects')) {
      list('projects').forEach(function (p) { add('Project', p.title, cname(p.client_id) + ' · ' + P.label(P.STAGES, p.stage), function () { location.hash = '#projects'; setTimeout(function () { X.openProject(p.id); }, 0); }); });
      list('project_steps').forEach(function (t) { add('Task', t.title, (project(t.project_id) || {}).title || cname(t.client_id) || 'Studio Board', function () { location.hash = '#studio/table'; setTimeout(function () { if (X.openTask) X.openTask(t.id); }, 50); }); });
      list('shoots').forEach(function (s) { add('Shoot day', s.title, P.date(s.date, true) + ' · ' + (s.location || ''), function () { location.hash = '#shoots/' + s.id; }); });
      list('gear').forEach(function (g) { add('Gear', g.name, g.category + (g.serial ? ' · ' + g.serial : ''), function () { location.hash = '#gear'; setTimeout(function () { openGear(g.id); }, 0); }); });
      list('crew_members').filter(function (c) { return c.active !== false; }).forEach(function (c) { add('Crew', c.name, c.skills || '', function () { location.hash = '#crew'; setTimeout(function () { openCrew(c.id); }, 0); }); });
      list('drive_links').filter(function (l) { return l.url && l.slot !== 'handoff'; }).forEach(function (l) { var pj = project(l.project_id); add('Drive', l.title || P.linkKind(l.url)[1], (pj ? pj.title + (l.slot && l.slot !== 'shortcut' ? ' · ' + P.label(P.FOLDER_SLOTS, l.slot) : '') : 'Team shortcut') + ' · ' + P.linkKind(l.url)[1], function () { if (!P.live && /\/sample-/.test(l.url)) { location.hash = '#studio/files'; P.toast('Sample link. In the live portal this opens it in Google Drive.'); } else window.open(l.url, '_blank', 'noopener'); }); });
      list('content_posts').forEach(function (c) { add('Post', c.caption.slice(0, 60) || c.platform + ' post', cname(c.client_id) + ' · ' + c.platform, function () { location.hash = '#content'; setTimeout(function () { openPost(c.id); }, 0); }); });
    }
    if (can('leads')) {
      list('inquiries').forEach(function (q) { add('Lead', q.name, [q.company, q.services].filter(Boolean).join(' · '), function () { location.hash = '#leads'; setTimeout(function () { X.openLead(q.id); }, 0); }); });
      list('proposals').forEach(function (p) { add('Proposal', p.title, p.number + ' · ' + p.contact_name, function () { location.hash = '#proposals'; setTimeout(function () { openProposal(p.id); }, 0); }); });
    }
    if (can('invoices')) list('invoices').forEach(function (i) { add('Invoice', i.number, cname(i.client_id) + ' · ' + money(i.amount) + ' · ' + P.invStatus(i), function () { location.hash = '#invoices'; setTimeout(function () { X.openInvoice(i.id); }, 0); }); });
    if (can('deliveries')) list('deliverables').forEach(function (d) { add('Delivery', d.title, cname(d.client_id), function () { location.hash = d.video_url ? '#review/' + d.id : '#deliveries'; }); });
    if (can('crm')) {
      crm('contacts').forEach(function (c) { add('CRM contact', c.name, [c.company, c.email].filter(Boolean).join(' · '), function () { location.href = 'crm/index.html#/contacts'; }); });
      crm('deals').forEach(function (d) { add('CRM deal', d.title, P.crmStage(d.stage) + ' · ' + money(d.value), function () { location.href = 'crm/index.html#/sales'; }); });
    }
    list('profiles').filter(function (u) { return u.role !== 'client'; }).forEach(function (u) { add('Person', u.full_name || u.email, u.email, function () { location.hash = me.role === 'owner' ? '#team' : '#chat'; }); });
    return out;
  }
  function openSearch() {
    if (P.$('#search')) return;
    var items = searchItems(), cur = 0, hits = [];
    var w = document.createElement('div'); w.className = 'searchwrap'; w.id = 'search';
    w.innerHTML = '<div class="searchbox" role="dialog" aria-modal="true" aria-label="Search"><div class="sinput">' + ICON.search + '<input type="search" id="search-q" placeholder="Search clients, projects, tasks, invoices, gear…" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="search-res" aria-autocomplete="list"><kbd>Esc</kbd></div><ul id="search-res" role="listbox" aria-label="Results"></ul></div>';
    var last = document.activeElement;
    document.body.appendChild(w);
    var q = w.querySelector('input'), res = w.querySelector('#search-res');
    function close() { w.remove(); if (last && last.focus) last.focus(); }
    function score(it, terms) { var hay = (it.title + ' ' + it.sub + ' ' + it.kind).toLowerCase(), s = 0; for (var i = 0; i < terms.length; i++) { var k = hay.indexOf(terms[i]); if (k < 0) return -1; s += k === 0 ? 0 : (it.title.toLowerCase().indexOf(terms[i]) === 0 ? 1 : 3); } return s; }
    function draw() {
      var terms = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      hits = terms.length ? items.map(function (it) { return { it: it, s: score(it, terms) }; }).filter(function (x) { return x.s >= 0; }).sort(function (a, b) { return a.s - b.s; }).slice(0, 12).map(function (x) { return x.it; }) : [];
      cur = Math.min(cur, Math.max(0, hits.length - 1));
      res.innerHTML = terms.length ? (hits.length ? hits.map(function (h, i) { return '<li role="option" id="sr-' + i + '" aria-selected="' + (i === cur) + '" data-sr="' + i + '"><span class="kind">' + esc(h.kind) + '</span><b>' + esc(h.title) + '</b><span>' + esc(h.sub) + '</span></li>'; }).join('') : '<li class="none">No matches.</li>') : '<li class="none">Type a name, a number or a word.</li>';
      q.setAttribute('aria-activedescendant', hits.length ? 'sr-' + cur : '');
    }
    function go(i) { var h = hits[i]; if (!h) return; close(); h.go(); }
    q.addEventListener('input', function () { cur = 0; draw(); });
    q.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); cur = Math.min(hits.length - 1, cur + 1); draw(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); cur = Math.max(0, cur - 1); draw(); }
      else if (e.key === 'Enter') { e.preventDefault(); go(cur); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Tab') e.preventDefault();
    });
    res.addEventListener('mousedown', function (e) { var li = e.target.closest('[data-sr]'); if (li) { e.preventDefault(); go(+li.dataset.sr); } });
    w.addEventListener('mousedown', function (e) { if (e.target === w) close(); });
    draw(); q.focus();
  }
  document.addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); openSearch(); return; }
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '') && !(document.activeElement || {}).isContentEditable && !P.$('#drawer') && X.curView() !== 'studio') { e.preventDefault(); openSearch(); }
  });

  /* ============================================================
     ROUTING + GLOBAL CLICKS
     ============================================================ */
  var ICON = {
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>'
  };
  var VIEWS = { calendar: calendarView, shoots: function (sub) { return sub ? shootPage(sub) : shootList(); }, gear: gearView, crew: crewView, content: contentView, proposals: proposalsView, profit: profitView, settings: settingsView, review: reviewPage };
  function render(v, sub) { return VIEWS[v] ? VIEWS[v](sub) : ''; }
  /* #view stays in the page between routes, so listeners added to it are tracked and removed on the next route. */
  var bound = [];
  function unwire() { var root = P.$('#view'); bound.forEach(function (b) { root.removeEventListener(b[0], b[1]); }); bound = []; }
  function after(v, sub) {
    var root = P.$('#view'); unwire();
    root.addEventListener = function (t, f, o) { bound.push([t, f]); return Element.prototype.addEventListener.call(root, t, f, o); };
    try {
      if (v === 'calendar') { wireCalendar(root); loadGcal(); }
      if (v === 'shoots' && sub) wireShoot(root, sub);
      if (v === 'settings') { wireSettings(root); if (can('projects')) wireCalendar(root); gcalReturn(); loadGcal(); loadGmail(); }
      if (v === 'review' && RV) RV.wire(root);
      if (v === 'proposals' && sub && byId('proposals', sub)) { var ps = sub; try { history.replaceState(null, '', location.pathname + location.search + '#proposals'); } catch (e) {} setTimeout(function () { openProposal(ps); }, 0); }
    } finally { delete root.addEventListener; }
  }
  /* clicks that can come from any view (cards, drawers, overview) */
  document.addEventListener('click', async function (e) {
    var t;
    if (e.target.closest('#drawer a[href^="#"]:not([data-open-project]):not([data-open-inv]):not([data-open-lead]):not([data-notif])')) { P.closeDrawer(true); }
    if (e.target.closest('[data-bell]')) { openBell(); return; }
    if ((t = e.target.closest('[data-addon-edit]')) && me.role === 'owner') { openAddon(t.dataset.addonEdit); return; }
    if (e.target.closest('[data-search]')) { openSearch(); return; }
    if ((t = e.target.closest('[data-copy]'))) { var inp = P.$(t.dataset.copy); if (inp) { inp.select(); try { await navigator.clipboard.writeText(inp.value); t.textContent = 'Copied'; } catch (er) { document.execCommand && document.execCommand('copy'); t.textContent = 'Selected'; } setTimeout(function () { t.textContent = 'Copy'; }, 1800); } return; }
    if ((t = e.target.closest('[data-new-shoot]')) && X.curView() !== 'calendar' && X.curView() !== 'settings') { openShoot(null, t.dataset.newShoot ? (t.dataset.newShoot.length === 10 ? { date: t.dataset.newShoot } : { project_id: t.dataset.newShoot }) : null); return; }
    if ((t = e.target.closest('[data-edit-shoot]'))) { openShoot(t.dataset.editShoot); return; }
    if (e.target.closest('[data-print]')) { window.print(); return; }
    if ((t = e.target.closest('[data-share-shoot]'))) { var s = byId('shoots', t.dataset.shareShoot); var text = s.title + ' · ' + P.date(s.date, true) + (s.call_time ? ', call ' + P.clock(s.call_time) : '') + (s.location ? ' at ' + s.location : '') + '. Everything is in the shoot day pack: ' + new URL('team.html#shoots/' + s.id, location.href).href; if (await X.postChat(text, 'shoots')) P.toast('Posted to #shoots'); return; }
    if ((t = e.target.closest('[data-pay-shoot]'))) { logCrewPay(t.dataset.payShoot); return; }
    if ((t = e.target.closest('[data-book-gear]'))) { bookGear(t.dataset.bookGear || null); return; }
    if ((t = e.target.closest('[data-unbook]'))) { if (!arm(t)) return; await save(function () { return DB.remove('gear_bookings', t.dataset.unbook); }, 'Removed'); return; }
    if ((t = e.target.closest('[data-new-gear]'))) { openGear(null); return; }
    if ((t = e.target.closest('[data-open-gear]'))) { openGear(t.dataset.openGear); return; }
    if ((t = e.target.closest('[data-gear-cat]'))) { gearCat = t.dataset.gearCat; X.route(); return; }
    if ((t = e.target.closest('[data-new-crew]'))) { openCrew(null); return; }
    if ((t = e.target.closest('[data-open-crew]'))) { openCrew(t.dataset.openCrew); return; }
    if ((t = e.target.closest('[data-avail]'))) { cycleAvail(t.dataset.avail, t.dataset.date); return; }
    if ((t = e.target.closest('[data-new-post]'))) { openPost(null); return; }
    if ((t = e.target.closest('[data-open-post]'))) { openPost(t.dataset.openPost); return; }
    if ((t = e.target.closest('[data-cnt-client]'))) { cnt.client = t.dataset.cntClient; store.cnt = cnt; persist(); X.route(); return; }
    if ((t = e.target.closest('[data-new-prop]'))) { openProposal(null, t.dataset.newProp ? leadPreset(t.dataset.newProp) : null); return; }
    if ((t = e.target.closest('[data-open-prop]'))) { var pr = byId('proposals', t.dataset.openProp); if (pr.status === 'draft' && can('leads', 'edit')) openProposal(pr.id); else viewProposal(pr); return; }
    if ((t = e.target.closest('[data-new-expense]'))) { openExpense(t.dataset.newExpense || null); return; }
    if ((t = e.target.closest('[data-prof-proj]'))) { openProfitProject(t.dataset.profProj); return; }
    if ((t = e.target.closest('[data-new-version]'))) { newVersion(t.dataset.newVersion); return; }
    if ((t = e.target.closest('[data-install]'))) { if (window.LATM_PWA) window.LATM_PWA.prompt(); return; }
  });
  document.addEventListener('change', async function (e) {
    var t;
    if ((t = e.target.closest('[data-gb-ret]'))) { try { await DB.update('gear_bookings', t.dataset.gbRet, { returned: t.checked }); X.refresh(); } catch (er) { t.checked = !t.checked; X.fail(er); } }
    if ((t = e.target.closest('[data-prof-months]'))) { prof.months = +t.value; store.prof = prof; persist(); X.route(); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var r = e.target.closest('tr.rowlink[data-open-gear], tr.rowlink[data-open-crew], tr.rowlink[data-open-prop], tr.rowlink[data-prof-proj]'); if (!r || e.target !== r) return;
    e.preventDefault(); r.click();
  });
  function leadPreset(qid) { var q = byId('inquiries', qid); if (!q) return null; return { inquiry_id: q.id, contact_name: q.name, contact_email: q.email, company: q.company || '', title: (q.services || 'Project') + (q.company ? ' · ' + q.company : ''), service: P.SERVICES.indexOf((q.services || '').split(', ')[0]) >= 0 ? (q.services || '').split(', ')[0] : '', shoot_date: q.event_date || null }; }

  return { unwire: unwire,
    render: render, after: after, bell: bellHtml, icon: ICON,
    counts: function () {
      var t = today(), mc = myCrew();
      return {
        shoots: list('shoots').filter(function (s) { return s.date >= t && s.date <= P.addDays(t, 7) && s.status !== 'cancelled' && (me.role === 'owner' || (mc && (s.crew || []).indexOf(mc.id) >= 0)); }).length,
        content: list('content_posts').filter(function (c) { return c.status === 'changes'; }).length,
        gear: list('gear_bookings').filter(function (b) { return b.date_to >= t && P.gearClashes(list('gear_bookings'), b).length; }).length ? 1 : 0,
        notifications: unread().length
      };
    },
    /* My Day and Overview use these */
    myShoots: function (days) { var t = today(), mc = myCrew(); if (!mc) return []; return list('shoots').filter(function (s) { return s.date >= t && s.date <= P.addDays(t, days || 7) && s.status !== 'cancelled' && (s.crew || []).indexOf(mc.id) >= 0; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; }); },
    newProposalFromLead: function (qid) { openProposal(null, leadPreset(qid)); },
    planShoot: function (pid) { openShoot(null, { project_id: pid }); },
    openSearch: openSearch
  };
};
