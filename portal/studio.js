/* Look At This Media · Studio Board.
   The team's shared task board inside the command center: Calendar, Table, Board, Team, Activity and Files (files.js).
   Tasks live in project_steps (a task can belong to a project, a client, or neither), meetings and follow-ups in
   studio_events, plus task_comments, task_activity (written by the database) and task_templates.
   team.js calls LATM_STUDIO(ctx) once and routes #studio/<tab> here. */
window.LATM_STUDIO = function (X) {
  var P = X.P, DB = X.DB, S = X.S, me = X.me, esc = P.esc;
  function can(a, n) { return X.can(a, n); }
  function EDIT() { return can('projects', 'edit'); }
  var TABS = [['calendar', 'Calendar'], ['table', 'Table'], ['board', 'Board'], ['team', 'Team'], ['activity', 'Activity'], ['files', 'Files']];
  var BANDS = ['Overdue', 'Due today', 'This week', 'Upcoming', 'Completed'];
  var LSK = 'latm-studio-' + me.id;
  var store = {}; try { store = JSON.parse(localStorage.getItem(LSK) || '{}') || {}; } catch (e) { store = {}; }
  function persist() { try { localStorage.setItem(LSK, JSON.stringify(store)); } catch (e) {} }
  var now0 = new Date();
  var ui = { tab: 'calendar', f: { client: 'all', person: 'all', type: 'all', search: '' }, preset: null, calMode: 'month', calY: now0.getFullYear(), calM: now0.getMonth(), sel: P.today(), sort: null, dir: 1, checked: {}, cursor: -1, focusSearch: false };
  if (store.f) ui.f = Object.assign(ui.f, store.f);

  /* ---------- data helpers ---------- */
  function tasks() { return S.project_steps || []; }
  function task(id) { return tasks().filter(function (t) { return t.id === id; })[0]; }
  function project(id) { return id ? X.project(id) : null; }
  function clientOf(t) { return t.client_id || ((project(t.project_id) || {}).client_id) || null; }
  function cname(id) { var c = (S.clients || []).filter(function (x) { return x.id === id; })[0]; return c ? c.name : ''; }
  function person(id) { return X.person(id); }
  function pname(id) { return id ? (person(id).full_name || person(id).email || '') : 'Unassigned'; }
  function first(id) { return pname(id).split(' ')[0]; }
  function crew() { return (S.profiles || []).filter(function (u) { return u.role !== 'client' && u.active !== false && P.can(u, 'projects'); }); }
  function today() { return P.today(); }
  function label(st) { return P.label(P.STEP_STATUS, st); }
  function age(t) { if (!t.stage_changed_at) return 0; return Math.max(0, Math.floor((Date.now() - new Date(t.stage_changed_at).getTime()) / 864e5)); }
  function stale(t) { return (t.status === 'review' || t.status === 'approval') && age(t) >= P.STALE_DAYS; }
  function late(t) { return t.status !== 'done' && t.due && t.due < today(); }
  function canTouch(t) { return EDIT() || (t.assignee_id === me.id && can('projects')); }
  function weekStart(iso) { var d = new Date(iso + 'T12:00:00'); return P.addDays(iso, -((d.getDay() + 6) % 7)); }
  function band(t) {
    if (t.status === 'done') return 'Completed';
    if (!t.due) return 'Upcoming';
    var t0 = today(); if (t.due < t0) return 'Overdue'; if (t.due === t0) return 'Due today'; if (t.due <= P.addDays(t0, 7)) return 'This week'; return 'Upcoming';
  }
  function shippedSince(from, to) { return tasks().filter(function (t) { return t.status === 'done' && t.done_at && P.localDay(t.done_at) >= from && (!to || P.localDay(t.done_at) < to); }); }
  var PRESETS = {
    active: ['Active', function (t) { return t.status !== 'done'; }],
    flight: ['In flight', function (t) { return t.status === 'doing'; }],
    waiting: ['Waiting', function (t) { return t.status === 'review' || t.status === 'approval'; }],
    overdue: ['Overdue', late],
    shipped: ['Done this week', function (t) { return t.status === 'done' && t.done_at && P.localDay(t.done_at) >= weekStart(today()); }],
    stuck: ['Stuck', function (t) { return t.status === 'blocked' || stale(t); }]
  };
  function filtered(list) {
    var f = ui.f, q = f.search.trim().toLowerCase();
    return list.filter(function (t) {
      if (f.client !== 'all' && clientOf(t) !== f.client) return false;
      if (f.person !== 'all' && (f.person === 'none' ? !!t.assignee_id : t.assignee_id !== f.person)) return false;
      if (f.type !== 'all' && t.type !== f.type) return false;
      if (q && (t.title + ' ' + cname(clientOf(t)) + ' ' + ((project(t.project_id) || {}).title || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  function visible() { var l = filtered(tasks()); if (ui.preset && PRESETS[ui.preset]) l = l.filter(PRESETS[ui.preset][1]); return l; }
  function anyFilter() { var f = ui.f; return f.client !== 'all' || f.person !== 'all' || f.type !== 'all' || !!f.search || !!ui.preset; }

  /* events: Studio meetings and follow-ups (weekly repeats computed), shoots and deliveries from projects, CRM meetings */
  function eventsOn(day) {
    var out = [];
    (S.studio_events || []).forEach(function (e) {
      var hit = e.date === day || (e.repeat === 'weekly' && day > e.date && Math.round((new Date(day + 'T12:00:00') - new Date(e.date + 'T12:00:00')) / 864e5) % 7 === 0);
      if (hit) out.push({ kind: e.kind, id: e.id, title: e.title, time: e.time || '', repeat: e.repeat, done: e.done, notes: e.notes, mine: e.created_by === me.id, src: e });
    });
    (S.projects || []).forEach(function (p) {
      if (p.shoot_date === day) out.push({ kind: 'shoot', id: p.id, title: 'Shoot: ' + p.title, time: '', sub: cname(p.client_id) });
      if (p.due_date === day && p.stage !== 'delivered') out.push({ kind: 'delivery', id: p.id, title: 'Deliver ' + p.title, time: '', sub: cname(p.client_id) });
    });
    if (can('crm')) X.crm('meetings').forEach(function (m) { if (m.date === day && m.status !== 'cancelled') out.push({ kind: 'crm', id: m.id, title: m.title, time: m.time || '', sub: m.contact || 'CRM meeting' }); });
    if (can('crm')) salesTasks().forEach(function (t) { if (String(t.due || '').slice(0, 10) === day) out.push({ kind: 'sales', id: t.id, title: t.title, time: '', sub: (t.contact || 'Sales') + ' · ' + (t.assignee || 'unassigned') }); });
    var f = ui.f.search.trim().toLowerCase();
    if (f) out = out.filter(function (e) { return e.title.toLowerCase().indexOf(f) >= 0; });
    return out.sort(function (a, b) { return (a.time || '99') < (b.time || '99') ? -1 : 1; });
  }

  /* ---------- small pieces ---------- */
  function dot(type) { return '<i class="tdot" style="background:' + P.typeHex(type) + '" aria-hidden="true"></i>'; }
  function chip(st) { return '<span class="schip s-' + st + '">' + esc(label(st)) + '</span>'; }
  function prio(p) { return '<span class="prio p-' + (p || 'medium') + '">' + esc(P.label(P.PRIOS, p || 'medium')) + '</span>'; }
  /* on board cards: only say the priority when it is not the usual one, so High, Urgent and Low stand out */
  function prioCard(p) { return !p || p === 'medium' ? '' : prio(p); }
  function cl(t) { var c = t.checklist || []; if (!c.length) return ''; var d = c.filter(function (x) { return x.done; }).length; return '<span class="cbadge' + (d === c.length ? ' full' : '') + '" title="Checklist">☑ ' + d + '/' + c.length + '</span>'; }
  function ageChip(t) { if (t.status === 'done') return ''; var a = age(t); if (a < 3 && !stale(t)) return ''; return '<span class="age' + (stale(t) || a >= 7 ? ' warn' : '') + '" title="Days in ' + esc(label(t.status)) + '">◷ ' + a + 'd</span>' + (stale(t) ? '<span class="age warn">Stale</span>' : ''); }
  function ctx(t) { var p = project(t.project_id), c = cname(clientOf(t)); return [c, p ? p.title : ''].filter(Boolean).join(' · ') || 'Internal'; }
  function fmtDay(iso) { return iso ? P.date(iso, true) : 'No date'; }
  function fmtTime(t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ''); if (!m) return t || ''; var h = +m[1]; return (h % 12 || 12) + ':' + m[2] + (h < 12 ? ' AM' : ' PM'); }
  function opt(v, l, sel) { return '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + '>' + esc(l) + '</option>'; }
  function personOpts(sel, none) { return (none !== false ? opt('', 'Unassigned', !sel) : '') + crew().map(function (u) { return opt(u.id, u.full_name || u.email, u.id === sel); }).join(''); }
  function clientOpts(sel) { return opt('', 'No client (internal)', !sel) + (S.clients || []).map(function (c) { return opt(c.id, c.name, c.id === sel); }).join(''); }

  /* ---------- header, filters, stats, quick add ---------- */
  function unseen() { var seen = store.seen || new Date(Date.now() - 2 * 864e5).toISOString(); return feed().filter(function (a) { return a.created_at > seen && a.user_id !== me.id; }).length; }
  function header() {
    var f = ui.f, nUnseen = unseen();
    var tabs = '<nav class="sbtabs" aria-label="Studio Board views">' + TABS.map(function (t, i) { return '<a href="#studio/' + t[0] + '"' + (ui.tab === t[0] ? ' aria-current="page"' : '') + ' title="Press ' + (i + 1) + '">' + t[1] + (t[0] === 'activity' && nUnseen ? ' <span class="count">' + nUnseen + '</span>' : '') + (t[0] === 'files' && FILES && FILES.waiting() ? ' <span class="count" aria-label="' + FILES.waiting() + ' handed to you">' + FILES.waiting() + '</span>' : '') + '</a>'; }).join('') + '<a href="#myday">My Day</a></nav>';
    var sel = function (id, lab, v, opts) { return '<label class="sr" for="' + id + '">' + lab + '</label><select id="' + id + '" class="mini-sel" data-sb-filter="' + id.slice(3) + '">' + opts + '</select>'; };
    var clients = (S.clients || []).filter(function (c) { return tasks().some(function (t) { return clientOf(t) === c.id; }); });
    var filters = '<div class="sbfilters">'
      + sel('sb-client', 'Client', f.client, opt('all', 'All clients', f.client === 'all') + clients.map(function (c) { return opt(c.id, c.name, f.client === c.id); }).join(''))
      + sel('sb-person', 'Person', f.person, opt('all', 'Everyone', f.person === 'all') + crew().map(function (u) { return opt(u.id, u.id === me.id ? 'Me' : u.full_name || u.email, f.person === u.id); }).join('') + opt('none', 'Unassigned', f.person === 'none'))
      + sel('sb-type', 'Type', f.type, opt('all', 'All types', f.type === 'all') + P.TYPES.map(function (t) { return opt(t[0], t[0], f.type === t[0]); }).join(''))
      + '<label class="sr" for="sb-search">Search</label><input id="sb-search" class="sbsearch" type="search" placeholder="Search tasks (press /)" value="' + esc(f.search) + '" autocomplete="off">'
      + (anyFilter() ? '<button class="btn quiet sm" type="button" data-sb-clear>Clear</button>' : '')
      + '</div>';
    var views = (store.views || []);
    var chips = '<div class="sbviews">' + views.map(function (v, i) { return '<span class="vchip"><button type="button" data-sb-view="' + i + '">' + esc(v.name) + '</button><button type="button" class="x" data-sb-unview="' + i + '" aria-label="Remove saved view ' + esc(v.name) + '">×</button></span>'; }).join('') + '<button class="btn quiet sm" type="button" data-sb-saveview>+ Save view</button></div>';
    var base = filtered(tasks());
    var stats = '<div class="sbstats" role="group" aria-label="Quick filters">' + Object.keys(PRESETS).map(function (k) { var n = base.filter(PRESETS[k][1]).length; return '<button type="button" data-sb-preset="' + k + '" aria-pressed="' + (ui.preset === k) + '"' + (k === 'overdue' || k === 'stuck' ? ' class="' + (n ? 'hot' : '') + '"' : '') + '><b>' + n + '</b><span>' + PRESETS[k][0] + '</span></button>'; }).join('') + '</div>';
    var quick = EDIT() ? '<form class="sbquick" data-sb-quick><label class="sr" for="sb-quick">Quick add a task</label><input id="sb-quick" autocomplete="off" placeholder="Quick add: Acme reel edit @Sam fri #social !high"><button class="btn sm" type="submit">Add</button><button class="btn quiet sm" type="button" data-sb-help>Shortcuts</button></form>' : '';
    return '<div class="sbbar">' + X.head('Studio Board', 'Everything the team is making, who has it, and when it is due. Everyone sees the same board.',
      (EDIT() ? '<button class="btn" type="button" data-sb-new>New task</button>' : ''))
      + tabs + filters + chips + '</div>' + stats + quick + (ui.preset ? '<p class="sbpreset">Showing <b>' + esc(PRESETS[ui.preset][0].toLowerCase()) + '</b> tasks. <button class="linkbtn" type="button" data-sb-preset="' + ui.preset + '">Show all</button></p>' : '');
  }

  /* ---------- Calendar ---------- */
  function pill(e, day) {
    if (e.kind === 'meeting') return '<span class="pill meet">' + (e.time ? '<b>' + esc(fmtTime(e.time)) + '</b> ' : '') + (e.repeat ? '↻ ' : '') + esc(e.title) + '</span>';
    if (e.kind === 'followup') return '<span class="pill fup' + (e.done ? ' done' : '') + (!e.done && day < today() ? ' late' : '') + '">⚑ ' + esc(e.title) + '</span>';
    if (e.kind === 'shoot') return '<span class="pill shoot">' + esc(e.title) + '</span>';
    if (e.kind === 'delivery') return '<span class="pill dlv">' + esc(e.title) + '</span>';
    if (e.kind === 'sales') return '<a class="pill crm" href="crm/index.html#/schedule/tasks" title="Sales task in the CRM' + (e.sub ? ': ' + esc(e.sub) : '') + '">☎ ' + esc(e.title) + '</a>';
    return '<a class="pill crm" href="crm/index.html#/schedule/tasks" title="Client meeting in the CRM' + (e.sub ? ': ' + esc(e.sub) : '') + '">' + (e.time ? '<b>' + esc(fmtTime(e.time)) + '</b> ' : '') + esc(e.title) + '</a>';
  }
  function taskPill(t) { return '<button type="button" class="pill task' + (t.status === 'done' ? ' done' : '') + (late(t) ? ' late' : '') + '" style="--tc:' + P.typeHex(t.type) + '" data-sb-open="' + t.id + '" title="' + esc(t.title + ' · ' + pname(t.assignee_id)) + '"><i class="mini-av">' + esc(P.initials(pname(t.assignee_id))) + '</i>' + esc(t.title) + '</button>'; }
  function calendar() {
    var tlist = visible(), byDay = {};
    tlist.forEach(function (t) { if (t.due) (byDay[t.due] = byDay[t.due] || []).push(t); });
    var nav = '<div class="calnav"><button class="btn quiet sm" type="button" data-sb-cal="-1" aria-label="Previous">‹</button><b>' + esc(calLabel()) + '</b><button class="btn quiet sm" type="button" data-sb-cal="1" aria-label="Next">›</button><button class="btn ghost sm" type="button" data-sb-today>Today</button>'
      + '<div class="who" role="group" aria-label="Calendar view" style="min-width:180px"><button type="button" data-sb-calmode="month" aria-pressed="' + (ui.calMode === 'month') + '">Month</button><button type="button" data-sb-calmode="week" aria-pressed="' + (ui.calMode === 'week') + '">Week</button></div>'
      + '<span class="legend"><span class="pill meet">Meeting</span><span class="pill task" style="--tc:#8E8378">Task</span><span class="pill fup">⚑ Follow-up</span><span class="pill shoot">Shoot</span>' + (can('crm') ? '<span class="pill crm">☎ Sales task</span><span class="pill crm">Client meeting</span>' : '') + '</span></div>';
    return nav + '<div class="calwrap">' + (ui.calMode === 'week' ? week(byDay) : month(byDay)) + dayPanel(ui.sel, byDay[ui.sel] || []) + '</div>';
  }
  function calLabel() {
    if (ui.calMode === 'week') { var s = weekStart(ui.sel), e = P.addDays(s, 6); return P.date(s, false).replace(/, \d{4}$/, '') + ' – ' + P.date(e, false).replace(/, \d{4}$/, ''); }
    return new Date(ui.calY, ui.calM, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }
  function iso(y, m, d) { var x = new Date(y, m, d, 12); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); }
  function month(byDay) {
    var first = new Date(ui.calY, ui.calM, 1, 12), lead = (first.getDay() + 6) % 7, t0 = today(), cells = '';
    for (var i = 0; i < 42; i++) {
      var day = iso(ui.calY, ui.calM, 1 - lead + i), dim = new Date(day + 'T12:00:00').getMonth() !== ui.calM;
      var items = eventsOn(day).map(function (e) { return pill(e, day); }).concat((byDay[day] || []).map(taskPill));
      cells += '<div class="cday' + (dim ? ' dim' : '') + (day === t0 ? ' today' : '') + (day === ui.sel ? ' sel' : '') + '" data-sb-day="' + day + '"><button type="button" class="dnum" data-sb-day="' + day + '" aria-label="' + esc(P.date(day, true)) + ', ' + items.length + ' items">' + Number(day.slice(8)) + '</button>' + items.slice(0, 3).join('') + (items.length > 3 ? '<span class="more">+' + (items.length - 3) + ' more</span>' : '') + '</div>';
    }
    return '<div class="cal"><div class="chead">' + ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(function (d) { return '<span>' + d + '</span>'; }).join('') + '</div><div class="cgrid">' + cells + '</div></div>';
  }
  function week(byDay) {
    var s = weekStart(ui.sel), days = [0, 1, 2, 3, 4, 5, 6].map(function (i) { return P.addDays(s, i); }), t0 = today(), H = 44, BODY = 12 * H;
    var head = '<div class="wk-head"><span></span>' + days.map(function (d) { var dt = new Date(d + 'T12:00:00'); return '<button type="button" class="wkd' + (d === t0 ? ' today' : '') + (d === ui.sel ? ' sel' : '') + '" data-sb-day="' + d + '"><span>' + dt.toLocaleDateString('en-US', { weekday: 'short' }) + '</span><b>' + dt.getDate() + '</b></button>'; }).join('') + '</div>';
    var all = '<div class="wk-all"><span class="lbl">All day</span>' + days.map(function (d) {
      var items = eventsOn(d).filter(function (e) { return !e.time; }).map(function (e) { return pill(e, d); }).concat((byDay[d] || []).map(taskPill));
      return '<div class="adc" data-sb-day="' + d + '">' + items.slice(0, 4).join('') + (items.length > 4 ? '<span class="more">+' + (items.length - 4) + '</span>' : '') + '</div>';
    }).join('') + '</div>';
    var gut = '<div class="wk-gut" style="height:' + BODY + 'px">' + [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19].map(function (h, i) { return '<span style="top:' + i * H + 'px">' + (h % 12 || 12) + (h < 12 ? ' AM' : ' PM') + '</span>'; }).join('') + '</div>';
    var nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    var cols = days.map(function (d) {
      var timed = eventsOn(d).filter(function (e) { return e.time; }).map(function (e) {
        var m = /^(\d{1,2}):(\d{2})/.exec(e.time); var top = m ? Math.max(0, Math.min(BODY - 36, ((+m[1] * 60 + +m[2]) - 480) / 720 * BODY)) : 0;
        return '<button type="button" class="wk-ev ' + e.kind + '" style="top:' + top + 'px" data-sb-day="' + d + '"><b>' + esc(fmtTime(e.time)) + '</b> ' + (e.repeat ? '↻ ' : '') + esc(e.title) + '</button>';
      }).join('');
      var line = d === t0 && nowMin >= 480 && nowMin <= 1200 ? '<i class="nowline" style="top:' + ((nowMin - 480) / 720 * BODY) + 'px" aria-hidden="true"></i>' : '';
      return '<div class="wk-col' + (d === t0 ? ' today' : '') + '" style="height:' + BODY + 'px" data-sb-day="' + d + '">' + timed + line + '</div>';
    }).join('');
    return '<div class="cal week">' + head + all + '<div class="wk-body">' + gut + cols + '</div></div>';
  }
  function dayPanel(day, due) {
    var ev = eventsOn(day), sales = ev.filter(function (e) { return e.kind === 'sales'; }), meets = ev.filter(function (e) { return e.kind === 'meeting' || e.kind === 'crm'; }), fups = ev.filter(function (e) { return e.kind === 'followup'; }), proj = ev.filter(function (e) { return e.kind === 'shoot' || e.kind === 'delivery'; });
    var edit = EDIT();
    function sec(t, body) { return '<section><h3>' + t + '</h3>' + body + '</section>'; }
    return '<aside class="daypanel" aria-label="' + esc(P.date(day, true)) + '"><header><h2>' + esc(new Date(day + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })) + '</h2>' + (edit ? '<button class="btn sm" type="button" data-sb-new data-date="' + day + '">+ Task</button>' : '') + '</header>'
      + sec('Tasks due', due.length ? '<ul class="dplist">' + due.map(function (t) { return '<li><button type="button" class="linkrow" data-sb-open="' + t.id + '">' + dot(t.type) + '<span><b>' + esc(t.title) + '</b><small>' + esc(pname(t.assignee_id)) + ' · ' + esc(label(t.status)) + '</small></span></button></li>'; }).join('') + '</ul>' : '<p class="muted">Nothing due.</p>')
      + sec('Meetings', (meets.length ? '<ul class="dplist">' + meets.map(function (e) { return '<li><span class="tm">' + (e.time ? esc(fmtTime(e.time)) : 'All day') + '</span><span class="grow"><b>' + (e.repeat ? '↻ ' : '') + esc(e.title) + '</b>' + (e.kind === 'crm' ? '<small>Client meeting · ' + esc(e.sub) + ' · <a href="crm/index.html#/schedule/tasks">Open in the CRM</a></small>' : e.notes ? '<small>' + esc(e.notes) + '</small>' : '') + '</span>' + (e.kind === 'meeting' && edit ? '<button class="btn quiet sm" type="button" data-sb-delev="' + e.id + '" aria-label="Delete ' + esc(e.title) + (e.repeat ? ' (every week)' : '') + '">✕</button>' : '') + '</li>'; }).join('') + '</ul>' : '<p class="muted">No meetings.</p>')
        + (edit ? '<form class="dpadd" data-sb-addev="meeting" data-date="' + day + '"><label class="sr" for="mt-time">Time</label><input id="mt-time" name="time" type="time" class="mini-date"><label class="sr" for="mt-title">Meeting</label><input id="mt-title" name="title" placeholder="Add a meeting" autocomplete="off"><button class="btn sm" type="submit">Add</button><label class="check"><input type="checkbox" name="repeat"> Repeat weekly</label></form>' : ''))
      + sec('Follow-ups', (fups.length ? '<ul class="dplist">' + fups.map(function (e) { var mine = edit || e.mine; return '<li class="' + (e.done ? 'done' : '') + (!e.done && day < today() ? ' late' : '') + '"><input type="checkbox" class="tick" data-sb-fup="' + e.id + '"' + (e.done ? ' checked' : '') + (mine ? '' : ' disabled') + ' aria-label="' + esc(e.title) + ' done"><span class="grow"><b>' + esc(e.title) + '</b></span>' + (edit && !e.done ? '<button class="btn quiet sm" type="button" data-sb-fup2task="' + e.id + '">→ task</button><button class="btn quiet sm" type="button" data-sb-delev="' + e.id + '" aria-label="Delete ' + esc(e.title) + '">✕</button>' : '') + '</li>'; }).join('') + '</ul>' : '<p class="muted">No follow-ups.</p>')
        + (edit ? '<form class="dpadd" data-sb-addev="followup" data-date="' + day + '"><label class="sr" for="fu-title">Follow-up</label><input id="fu-title" name="title" placeholder="Add a follow-up" autocomplete="off"><button class="btn sm" type="submit">Add</button></form>' : ''))
      + (sales.length ? sec('Sales tasks', '<ul class="dplist">' + sales.map(function (e) { return '<li><input type="checkbox" class="tick" data-sb-sales="' + esc(String(e.id)) + '" aria-label="Mark ' + esc(e.title) + ' done"' + (can('crm', 'edit') ? '' : ' disabled') + '><span class="grow"><b>' + esc(e.title) + '</b><small>' + esc(e.sub) + '</small></span><a class="btn quiet sm" href="crm/index.html#/schedule/tasks">CRM</a></li>'; }).join('') + '</ul>') : '')
      + (proj.length ? sec('Shoots and deliveries', '<ul class="dplist">' + proj.map(function (e) { return '<li><span class="grow"><b>' + esc(e.title) + '</b><small>' + esc(e.sub) + '</small></span><button class="btn quiet sm" type="button" data-open-project="' + e.id + '">Open</button></li>'; }).join('') + '</ul>') : '')
      + '</aside>';
  }

  /* ---------- Table ---------- */
  function actBtn(t) {
    if (!canTouch(t) || t.status === 'done') return '';
    var n = P.NEXT[t.status]; if (!n) return '';
    return '<button class="btn sm' + (t.status === 'blocked' ? ' ghost' : '') + '" type="button" data-sb-advance="' + t.id + '">' + n[1] + '</button>';
  }
  function row(t, i) {
    var edit = EDIT(), touch = canTouch(t);
    return '<tr data-task="' + t.id + '" class="' + (ui.cursor === i ? 'cursor ' : '') + (t.status === 'done' ? 'done ' : '') + (late(t) ? 'late' : '') + '">'
      + '<td class="ck">' + (edit ? '<input type="checkbox" data-sb-check="' + t.id + '"' + (ui.checked[t.id] ? ' checked' : '') + ' aria-label="Select ' + esc(t.title) + '">' : '') + '</td>'
      + '<td class="ttl"><button type="button" class="linkrow" data-sb-open="' + t.id + '">' + dot(t.type) + '<span><b>' + esc(t.title) + '</b><small>' + esc(ctx(t)) + ' ' + cl(t) + ageChip(t) + '</small>' + (t.status === 'blocked' ? '<small class="why">Stuck: ' + esc(t.note || '') + '</small>' : '') + '</span></button></td>'
      + '<td>' + (edit ? '<label class="sr" for="as-' + t.id + '">Assignee for ' + esc(t.title) + '</label><select class="mini-sel" id="as-' + t.id + '" data-sb-assign="' + t.id + '">' + personOpts(t.assignee_id) + '</select>' : esc(pname(t.assignee_id))) + '</td>'
      + '<td>' + (touch ? '<label class="sr" for="du-' + t.id + '">Due date for ' + esc(t.title) + '</label><input class="mini-date" type="date" id="du-' + t.id + '" data-sb-due="' + t.id + '" value="' + esc(t.due || '') + '">' : esc(fmtDay(t.due))) + '</td>'
      + '<td>' + chip(t.status) + '</td><td>' + prio(t.priority) + '</td><td class="act">' + actBtn(t) + '</td></tr>';
  }
  var COLS = [['title', 'Task'], ['assignee', 'Person'], ['due', 'Due'], ['status', 'Status'], ['priority', 'Priority']];
  function sortVal(t, k) { if (k === 'assignee') return pname(t.assignee_id); if (k === 'priority') return ['urgent', 'high', 'medium', 'low'].indexOf(t.priority || 'medium'); if (k === 'status') return ['blocked', 'todo', 'doing', 'review', 'approval', 'done'].indexOf(t.status); if (k === 'due') return t.due || '9999'; return (t.title || '').toLowerCase(); }
  function orderedForTable() {
    var list = visible();
    if (ui.sort) return [{ name: null, rows: list.slice().sort(function (a, b) { var x = sortVal(a, ui.sort), y = sortVal(b, ui.sort); return (x > y ? 1 : x < y ? -1 : 0) * ui.dir; }) }];
    var pr = { urgent: 0, high: 1, medium: 2, low: 3 };
    return BANDS.map(function (b) {
      var rows = list.filter(function (t) { return band(t) === b; });
      if (b === 'Completed') rows = rows.filter(function (t) { return t.done_at && P.localDay(t.done_at) >= P.addDays(today(), -14); }).sort(function (x, y) { return x.done_at < y.done_at ? 1 : -1; });
      else rows.sort(function (x, y) { return (x.due || '9') < (y.due || '9') ? -1 : (x.due || '9') > (y.due || '9') ? 1 : pr[x.priority || 'medium'] - pr[y.priority || 'medium']; });
      return { name: b, rows: rows };
    }).filter(function (g) { return g.rows.length; });
  }
  function flatRows() { var out = []; orderedForTable().forEach(function (g) { out = out.concat(g.rows); }); return out; }
  function table() {
    var groups = orderedForTable(), i = -1;
    if (!groups.length) return '<div class="card">' + X.empty(anyFilter() ? 'Nothing matches.' : 'No tasks yet.', anyFilter() ? ' Clear a filter or your search.' : ' Add one with Quick add above, or press N.') + '</div>' + salesSection();
    var checked = Object.keys(ui.checked).filter(function (k) { return ui.checked[k] && task(k); });
    var bulk = checked.length ? '<div class="bulkbar" role="region" aria-label="Bulk actions"><b>' + checked.length + ' selected</b><label class="sr" for="bulk-as">Reassign</label><select id="bulk-as" class="mini-sel" data-sb-bulk-assign>' + opt('', 'Reassign to…', true) + crew().map(function (u) { return opt(u.id, u.full_name || u.email, false); }).join('') + opt('none', 'Unassigned', false) + '</select><button class="btn sm" type="button" data-sb-bulk="advance">Advance</button><button class="btn sm" type="button" data-sb-bulk="push">Push +1 week</button><button class="btn sm" type="button" data-sb-bulk="done">Mark done</button><button class="btn quiet sm" type="button" data-sb-bulk="clear">Clear</button></div>' : '';
    var arr = function (k) { return ui.sort === k ? (ui.dir > 0 ? ' ▲' : ' ▼') : ''; };
    var thead = '<thead><tr><th class="ck">' + (EDIT() ? '<input type="checkbox" data-sb-checkall aria-label="Select all shown">' : '') + '</th>' + COLS.map(function (c) { return '<th' + (c[0] === 'title' ? '' : '') + '><button type="button" class="sortbtn" data-sb-sort="' + c[0] + '">' + c[1] + arr(c[0]) + '</button></th>'; }).join('') + '<th>Next</th></tr></thead>';
    var body = groups.map(function (g) {
      return (g.name ? '<tbody class="band"><tr class="bandrow b-' + g.name.replace(/\s/g, '') + '"><th colspan="7">' + g.name + ' <span>' + g.rows.length + '</span></th></tr></tbody>' : '') + '<tbody>' + g.rows.map(function (t) { i++; return row(t, i); }).join('') + '</tbody>';
    }).join('');
    return bulk + (ui.sort ? '<p><button class="linkbtn" type="button" data-sb-sort="">← Back to triage order</button></p>' : '') + '<div class="tablewrap"><table class="sbtable">' + thead + body + '</table></div>'
      + '<p class="muted keys">J and K move · E moves the task to its next step · O opens it</p>' + salesSection();
  }

  /* ---------- Sales tasks (CRM tasks), shown with the production work ---------- */
  function salesTasks() {
    if (!can('crm')) return [];
    var f = ui.f, q = (f.search || '').trim().toLowerCase(), who = f.person && f.person !== 'all' ? (f.person === 'none' ? '' : pname(f.person)) : null;
    // a type filter (Edit, Shoot…) or a production preset (In flight, Waiting, Stuck, Done) is about production work, so sales tasks step aside
    if (f.type && f.type !== 'all') return [];
    if (ui.preset && ui.preset !== 'active' && ui.preset !== 'overdue') return [];
    var cl = f.client && f.client !== 'all' ? (S.clients || []).filter(function (c) { return c.id === f.client; })[0] : null;
    var contacts = X.crm('contacts'), t0 = today(), lc = function (v) { return String(v || '').trim().toLowerCase(); };
    return X.crm('tasks').filter(function (t) {
      if (t.done || t.status === 'done') return false;
      if (who !== null && (t.assignee || '') !== who) return false;
      if (ui.preset === 'overdue' && !(String(t.due || '').slice(0, 10) && String(t.due).slice(0, 10) < t0)) return false;
      if (cl) { var c = contacts.filter(function (x) { return x.name === t.contact; })[0]; if (!c || !((lc(c.email) && lc(c.email) === lc(cl.email)) || lc(c.company) === lc(cl.name) || lc(c.name) === lc(cl.contact_name))) return false; }
      if (q && (t.title + ' ' + (t.contact || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) { return String(a.due || '9') < String(b.due || '9') ? -1 : 1; });
  }
  function salesSection() {
    var list = salesTasks(); if (!can('crm') || !list.length) return '';
    var edit = can('crm', 'edit'), t0 = today();
    return '<section class="card salesbox" aria-labelledby="sales-h"><header><h2 id="sales-h">Sales tasks <span class="muted">' + list.length + ' from the CRM</span></h2><a class="btn ghost sm" href="crm/index.html#/schedule/tasks">Open in the CRM</a></header><ul class="list">'
      + list.slice(0, 12).map(function (t) { var due = String(t.due || '').slice(0, 10), lateT = due && due < t0;
        return '<li class="' + (lateT ? 'late' : '') + '"><input type="checkbox" class="tick" data-sb-sales="' + esc(String(t.id)) + '" aria-label="Mark ' + esc(t.title) + ' done"' + (edit ? '' : ' disabled') + '><span class="grow"><b>' + esc(t.title) + '</b><span>' + esc([t.contact, t.assignee || 'Unassigned', t.priority ? t.priority + ' priority' : ''].filter(Boolean).join(' · ')) + '</span></span><span class="badge ' + (lateT ? 'alert' : 'line') + '">' + (due ? (lateT ? 'Was due ' : '') + esc(P.date(due, true)) : 'No date') + '</span></li>'; }).join('')
      + '</ul>' + (list.length > 12 ? '<p class="muted small">' + (list.length - 12) + ' more in the CRM.</p>' : '') + '</section>';
  }

  /* ---------- Board ---------- */
  var COLS_B = [['todo', 'To do'], ['doing', 'In progress'], ['review', 'Review'], ['approval', 'Client approval'], ['blocked', 'Stuck'], ['done', 'Done (14 days)']];
  function board() {
    var list = visible(), cut = P.addDays(today(), -14);
    return '<h2 class="sr">Tasks by status</h2><div class="board sbboard" data-sb-board>' + COLS_B.map(function (c) {
      var items = list.filter(function (t) { return t.status === c[0] && (c[0] !== 'done' || P.localDay(t.done_at) >= cut); }).sort(function (a, b) { return (a.due || '9') < (b.due || '9') ? -1 : 1; });
      var tile = function (t) {
        return '<button type="button" class="tile scard' + (late(t) ? ' islate' : '') + '" style="--tc:' + P.typeHex(t.type) + '"' + (canTouch(t) ? ' draggable="true"' : '') + ' data-sb-open="' + t.id + '"><b>' + esc(t.title) + '</b><span>' + esc(ctx(t)) + '</span>'
          + (t.status === 'blocked' ? '<span class="why">Stuck: ' + esc(t.note || '') + '</span>' : '')
          + '<span class="cmeta">' + prioCard(t.priority) + cl(t) + ageChip(t) + '</span><span class="cfoot"><span>' + (late(t) ? '<span class="latetag">Late</span> ' : '') + esc(fmtDay(t.due)) + '</span>' + (t.assignee_id ? X.avatar(person(t.assignee_id)) : '<span class="muted">Unassigned</span>') + '</span></button>';
      };
      /* a long To do column splits into what is due within a week and the rest, which folds away */
      var soon = P.addDays(today(), 7), cards;
      if (c[0] === 'todo' && items.length > 8) {
        var now = items.filter(function (t) { return t.due && t.due <= soon; }), later = items.filter(function (t) { return !t.due || t.due > soon; });
        cards = (later.length && now.length ? '<p class="colsub">Due this week <span>' + now.length + '</span></p>' : '') + now.map(tile).join('')
          + (later.length ? (now.length ? '<details class="collater"' + (ui.laterOpen ? ' open' : '') + ' data-sb-later><summary>Later <span>' + later.length + '</span></summary>' + later.map(tile).join('') + '</details>' : later.map(tile).join('')) : '');
      } else cards = items.map(tile).join('');
      return '<div class="col s-' + c[0] + '" data-status="' + c[0] + '"><h3>' + c[1] + '<span>' + items.length + '</span></h3>' + cards
        + (c[0] === 'todo' && EDIT() ? '<button class="btn quiet sm addcard" type="button" data-sb-new>+ Add task</button>' : '') + '</div>';
    }).join('') + '</div>';
  }
  function wireBoard() {
    var b = document.querySelector('[data-sb-board]'); if (!b) return;
    var lt = b.querySelector('[data-sb-later]'); if (lt) lt.addEventListener('toggle', function () { ui.laterOpen = lt.open; });
    var drag = null;
    b.addEventListener('dragstart', function (e) { var t = e.target.closest('[data-sb-open]'); if (!t) return; drag = t.dataset.sbOpen; t.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', drag); } catch (er) {} });
    b.addEventListener('dragend', function (e) { var t = e.target.closest('.tile'); if (t) t.classList.remove('dragging'); P.$$('.col.over', b).forEach(function (c) { c.classList.remove('over'); }); });
    b.addEventListener('dragover', function (e) { var c = e.target.closest('.col'); if (!c || !drag) return; e.preventDefault(); P.$$('.col.over', b).forEach(function (x) { if (x !== c) x.classList.remove('over'); }); c.classList.add('over'); });
    b.addEventListener('drop', function (e) { var c = e.target.closest('.col'); if (!c || !drag) return; e.preventDefault(); var id = drag; drag = null; moveTo(id, c.dataset.status); });
  }

  /* ---------- Team ---------- */
  function standupText() {
    var t0 = today(), list = filtered(tasks());
    function li(a, f) { return a.length ? a.map(f).join('\n') : '• None'; }
    var over = list.filter(late), dueT = list.filter(function (t) { return t.status !== 'done' && t.due === t0; }), stuck = list.filter(function (t) { return t.status === 'blocked'; }), st = list.filter(stale), meets = eventsOn(t0).filter(function (e) { return e.kind === 'meeting' || e.kind === 'crm'; });
    var sl = salesTasks().filter(function (x) { var d = String(x.due || '').slice(0, 10); return d && d <= t0; });
    var tl = function (t) { return '• ' + t.title + ' (' + (t.assignee_id ? first(t.assignee_id) : 'unassigned') + (cname(clientOf(t)) ? ', ' + cname(clientOf(t)) : '') + ')'; };
    return 'Standup · ' + new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
      + '\n\nOverdue (' + over.length + '):\n' + li(over, tl) + '\n\nDue today (' + dueT.length + '):\n' + li(dueT, tl)
      + '\n\nMeetings:\n' + li(meets, function (e) { return '• ' + (e.time ? fmtTime(e.time) + ' ' : '') + e.title; })
      + (sl.length ? '\n\nSales tasks due (' + sl.length + '):\n' + li(sl, function (x) { return '• ' + x.title + ' (' + (x.assignee ? x.assignee.split(' ')[0] : 'unassigned') + (String(x.due).slice(0, 10) < t0 ? ', overdue' : '') + ')'; }) : '')
      + '\n\nStuck (' + stuck.length + '):\n' + li(stuck, function (t) { return tl(t) + ': ' + (t.note || ''); })
      + (st.length ? '\n\nWaiting too long (' + st.length + '):\n' + li(st, function (t) { return tl(t) + ', ' + age(t) + ' days in ' + label(t.status); }) : '');
  }
  function recap() {
    var ws = weekStart(today()), lastWs = P.addDays(ws, -7), cur = shippedSince(ws), prev = shippedSince(lastWs, ws), diff = cur.length - prev.length;
    var by = {}; cur.forEach(function (t) { var k = t.done_by || t.assignee_id || 'x'; by[k] = (by[k] || 0) + 1; });
    var max = Math.max.apply(null, [1].concat(Object.keys(by).map(function (k) { return by[k]; })));
    var text = 'This week at Look At This Media: ' + cur.length + ' done' + (prev.length || cur.length ? ' (' + (diff >= 0 ? '↑ ' + diff : '↓ ' + Math.abs(diff)) + ' vs last week)' : '') + '\n' + cur.slice(0, 12).map(function (t) { return '• ' + t.title + (cname(clientOf(t)) ? ' · ' + cname(clientOf(t)) : '') + ' (' + first(t.done_by || t.assignee_id) + ')'; }).join('\n');
    return { cur: cur, prev: prev, diff: diff, by: by, max: max, text: text };
  }
  function teamView() {
    var t0 = today(), wk = P.addDays(t0, 7), open = filtered(tasks()).filter(function (t) { return t.status !== 'done'; });
    var sales = salesTasks(), people = crew(), maxOpen = Math.max.apply(null, [4].concat(people.map(function (u) { return open.filter(function (t) { return t.assignee_id === u.id; }).length; })));
    var load = '<section class="card"><header><h2>Workload</h2><span class="muted">Open tasks · dark part is overdue</span></header><ul class="wl">' + people.map(function (u) {
      var mine = open.filter(function (t) { return t.assignee_id === u.id; }), o = mine.filter(late).length, wkN = mine.filter(function (t) { return t.due && t.due >= t0 && t.due <= wk; }).length, st = mine.filter(function (t) { return t.status === 'blocked'; }).length;
      return '<li><button type="button" class="wlrow" data-sb-person="' + u.id + '">' + X.avatar(u) + '<span class="grow"><b>' + esc(u.full_name || u.email) + (u.id === me.id ? ' (you)' : '') + '</b><span class="bar" aria-hidden="true"><i class="o" style="width:' + (o / maxOpen * 100) + '%"></i><i style="width:' + ((mine.length - o) / maxOpen * 100) + '%"></i></span><small>' + mine.length + ' open · ' + o + ' overdue · ' + wkN + ' due this week' + (st ? ' · ' + st + ' stuck' : '') + (function () { var sl = sales.filter(function (x) { return x.assignee === (u.full_name || ''); }).length; return sl ? ' · ' + sl + ' sales' : ''; })() + '</small></span></button></li>';
    }).join('') + '</ul></section>';
    var un = open.filter(function (t) { return !t.assignee_id; });
    var unas = '<section class="card"><header><h2>Unassigned</h2><span class="muted">' + un.length + '</span></header>' + (un.length ? '<ul class="list">' + un.slice(0, 10).map(function (t) { return '<li><span class="grow"><b>' + esc(t.title) + '</b><span>' + esc(ctx(t)) + ' · ' + esc(fmtDay(t.due)) + '</span></span>' + (EDIT() ? '<label class="sr" for="ua-' + t.id + '">Assign ' + esc(t.title) + '</label><select class="mini-sel" id="ua-' + t.id + '" data-sb-assign="' + t.id + '">' + personOpts('', true) + '</select>' : '') + '</li>'; }).join('') + '</ul>' : X.empty('Every task has an owner.')) + '</section>';
    var clients = {};
    filtered(tasks()).forEach(function (t) { var c = clientOf(t) || 'internal'; clients[c] = clients[c] || []; clients[c].push(t); });
    var health = '<section class="card"><header><h2>Client health</h2><span class="muted">Click a client to filter the board</span></header><div class="tablewrap flat"><table><thead><tr><th>Client</th><th class="num">Open</th><th class="num">Overdue</th><th class="num">Stuck</th><th>Next deadline</th></tr></thead><tbody>' + Object.keys(clients).map(function (k) {
      var l = clients[k], op = l.filter(function (t) { return t.status !== 'done'; }), ov = op.filter(late).length, sk = op.filter(function (t) { return t.status === 'blocked' || stale(t); }).length;
      var nx = op.filter(function (t) { return t.due && t.due >= t0; }).sort(function (a, b) { return a.due < b.due ? -1 : 1; })[0];
      return { k: k, ov: ov, sk: sk, html: '<tr class="rowlink" tabindex="0" data-sb-client="' + (k === 'internal' ? '' : k) + '"><td><b style="font-weight:500">' + esc(k === 'internal' ? 'Internal' : cname(k)) + '</b></td><td class="num">' + op.length + '</td><td class="num">' + (ov ? '<b>' + ov + '</b>' : 0) + '</td><td class="num">' + (sk ? '<b>' + sk + '</b>' : 0) + '</td><td>' + (nx ? esc(P.date(nx.due, true)) + ' · ' + esc(nx.title) : '<span class="muted">—</span>') + '</td></tr>' };
    }).sort(function (a, b) { return (b.ov + b.sk) - (a.ov + a.sk); }).map(function (r) { return r.html; }).join('') + '</tbody></table></div></section>';
    var r = recap();
    var week = '<section class="card"><header><h2>This week</h2><span class="muted">From the date each task was marked done</span></header><div class="recap"><b class="big">' + r.cur.length + '</b><span>done this week<br><span class="mom ' + (r.diff >= 0 ? 'up' : 'down') + '">' + (r.diff >= 0 ? '↑ ' + r.diff : '↓ ' + Math.abs(r.diff)) + ' vs last week (' + r.prev.length + ')</span></span></div>'
      + '<ul class="wl small">' + Object.keys(r.by).map(function (k) { return '<li><span class="nm">' + esc(first(k)) + '</span><span class="bar" aria-hidden="true"><i style="width:' + (r.by[k] / r.max * 100) + '%"></i></span><b>' + r.by[k] + '</b></li>'; }).join('') + '</ul>'
      + '<div class="btnrow"><button class="btn ghost sm" type="button" data-sb-copy="recap">Copy recap</button>' + (can('chat', 'edit') ? '<button class="btn ghost sm" type="button" data-sb-post="recap">Post to #general</button>' : '') + '</div></section>';
    var standup = '<section class="card"><header><h2>Standup</h2><span class="muted">Overdue, due today, meetings, stuck</span></header><pre class="standup" tabindex="0" aria-label="Standup text">' + esc(standupText()) + '</pre><div class="btnrow"><button class="btn ghost sm" type="button" data-sb-copy="standup">Copy standup</button>' + (can('chat', 'edit') ? '<button class="btn sm" type="button" data-sb-post="standup">Post to #general</button>' : '') + '</div></section>';
    return '<div class="grid two">' + '<div class="stack">' + load + unas + '</div><div class="stack">' + week + standup + '</div></div>' + '<div style="margin-top:14px">' + health + '</div>';
  }

  /* ---------- Activity ---------- */
  function feed() {
    var a = (S.task_activity || []).map(function (x) { return { kind: 'act', task_id: x.task_id, user_id: x.user_id, text: x.text, created_at: x.created_at }; })
      .concat((S.task_comments || []).map(function (x) { return { kind: 'comment', task_id: x.task_id, user_id: x.user_id, text: x.body, created_at: x.created_at }; }));
    return a.filter(function (x) { return task(x.task_id); }).sort(function (x, y) { return x.created_at < y.created_at ? 1 : -1; });
  }
  function activity() {
    var seen = store.seen || new Date(Date.now() - 2 * 864e5).toISOString(), list = feed().filter(function (x) { var t = task(x.task_id); return filtered([t]).length; }).slice(0, 120), groups = {}, order = [];
    list.forEach(function (x) { var d = new Date(x.created_at), k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); if (!groups[k]) { groups[k] = []; order.push(k); } groups[k].push(x); });
    if (!list.length) return '<div class="card">' + X.empty('No activity yet.', ' Changes and comments show up here.') + '</div>';
    return '<div class="pagehead" style="margin:0 0 10px"><span class="muted">' + unseen() + ' new since you last looked</span><button class="btn ghost sm" type="button" data-sb-seen>Mark all as seen</button></div>'
      + order.map(function (k) {
        var n = P.days(k);
        return '<section class="card" style="margin-bottom:12px"><header><h2>' + (n === 0 ? 'Today' : n === -1 ? 'Yesterday' : esc(P.date(k, true))) + '</h2></header><ul class="list feed">' + groups[k].map(function (x) {
          var t = task(x.task_id), u = person(x.user_id || ''), isNew = x.created_at > seen && x.user_id !== me.id;
          return '<li class="' + (isNew ? 'new' : '') + '">' + X.avatar(u) + '<span class="grow"><b style="white-space:normal">' + esc(u.full_name || 'Someone') + ' ' + (x.kind === 'comment' ? 'commented on' : esc(x.text.charAt(0).toLowerCase() + x.text.slice(1)) + ' ·') + ' <button type="button" class="linkbtn" data-sb-open="' + t.id + '">' + esc(t.title) + '</button></b>' + (x.kind === 'comment' ? '<span class="quote">“' + esc(x.text) + '”</span>' : '') + '<span>' + esc(ctx(t)) + ' · ' + P.ago(x.created_at) + '</span></span>' + (isNew ? '<span class="badge alert">New</span>' : '') + '</li>';
        }).join('') + '</ul></section>';
      }).join('');
  }

  /* ---------- task drawer ---------- */
  var draft = null;
  function openTask(id, preset) {
    var t = id ? task(id) : null; if (id && !t) return;
    var edit = EDIT(), touch = t ? canTouch(t) : edit;
    if (!t && !edit) return;
    draft = t ? JSON.parse(JSON.stringify(t)) : Object.assign({ title: '', client_id: ui.f.client !== 'all' ? ui.f.client : '', project_id: '', type: ui.f.type !== 'all' ? ui.f.type : 'Video', status: 'todo', priority: 'medium', assignee_id: ui.f.person !== 'all' && ui.f.person !== 'none' ? ui.f.person : '', due: P.addDays(today(), 7), notes: '', note: '', checklist: [] }, preset || {});
    var dis = touch ? '' : ' disabled';
    var projs = (S.projects || []).filter(function (p) { return !draft.client_id || p.client_id === draft.client_id; });
    var tpl = !t && (S.task_templates || []).length ? '<div class="field wide"><label for="tk-tpl">Start from a template</label><select id="tk-tpl" data-tk-tpl>' + opt('', 'Blank task', true) + (S.task_templates || []).map(function (x) { return opt(x.id, x.name, false); }).join('') + '</select></div>' : '';
    var body = '<div class="formgrid">' + tpl
      + '<div class="field wide"><label for="tk-title">Task</label><input id="tk-title" name="title" value="' + esc(draft.title) + '" required' + dis + ' placeholder="What needs doing?"></div>'
      + '<div class="field"><label for="tk-client">Client</label><select id="tk-client" name="client_id"' + (edit ? '' : ' disabled') + '>' + clientOpts(draft.client_id) + '</select></div>'
      + '<div class="field"><label for="tk-project">Project</label><select id="tk-project" name="project_id"' + (edit ? '' : ' disabled') + '>' + opt('', 'No project', !draft.project_id) + projs.map(function (p) { return opt(p.id, p.title, p.id === draft.project_id); }).join('') + '</select></div>'
      + '<div class="field"><label for="tk-assignee">Person</label><select id="tk-assignee" name="assignee_id"' + (edit ? '' : ' disabled') + '>' + personOpts(draft.assignee_id) + '</select></div>'
      + '<div class="field"><label for="tk-due">Due</label><input id="tk-due" name="due" type="date" value="' + esc(draft.due || '') + '"' + dis + '></div>'
      + '<div class="field"><label for="tk-type">Type</label><select id="tk-type" name="type"' + dis + '>' + P.TYPES.map(function (x) { return opt(x[0], x[0], x[0] === draft.type); }).join('') + '</select></div>'
      + '<div class="field"><label for="tk-prio">Priority</label><select id="tk-prio" name="priority"' + dis + '>' + P.PRIOS.map(function (x) { return opt(x[0], x[1], x[0] === draft.priority); }).join('') + '</select></div>'
      + '<div class="field wide"><span class="flabel" id="tk-st-l">Status</span><div class="seg stseg" role="radiogroup" aria-labelledby="tk-st-l">' + P.STEP_STATUS.map(function (x) { return '<label class="s-' + x[0] + '"><input type="radio" name="tk-status" value="' + x[0] + '"' + (draft.status === x[0] ? ' checked' : '') + dis + '><span>' + x[1] + '</span></label>'; }).join('') + '</div></div>'
      + '<div class="field wide" id="tk-why-f"' + (draft.status === 'blocked' ? '' : ' hidden') + '><label for="tk-why">What is it stuck on?</label><input id="tk-why" name="note" value="' + esc(draft.note || '') + '"' + dis + ' placeholder="Waiting on client footage"></div>'
      + '<div class="field wide"><label for="tk-notes">Notes</label><textarea id="tk-notes" name="notes" rows="3"' + dis + ' placeholder="Brief, links, references">' + esc(draft.notes || '') + '</textarea></div>'
      + '</div>'
      + '<div class="card" style="padding:16px" id="tk-check">' + checklistHTML(touch) + '</div>'
      + (t && FILES ? '<div class="card" style="padding:16px" id="tk-files">' + FILES.taskCard(t) + '</div>' : '')
      + (t ? '<div class="card" style="padding:16px" id="tk-comments">' + commentsHTML(t) + '</div><div class="card" style="padding:16px"><header role="none"><h2 style="font-size:16px">Activity</h2></header>' + logHTML(t) + '</div>' : '');
    var foot = t ? ((edit ? '<button class="btn ghost" type="button" data-tk="del">Delete</button><button class="btn ghost" type="button" data-tk="dup">Duplicate</button><button class="btn ghost" type="button" data-tk="tpl">Save as template</button>' : '') + (t.project_id ? '<button class="btn ghost" type="button" data-tk="proj">Open project</button>' : '') + (touch ? '<button class="btn" type="button" data-tk="save">Save</button>' : ''))
      : '<button class="btn" type="button" data-tk="save">Create task</button>';
    P.drawer(t ? t.title : 'New task', body, foot, function (d) {
      var f = function (n) { return d.querySelector('[name="' + n + '"]'); };
      if (t && FILES) FILES.wireTask(d, t);
      d.addEventListener('change', async function (e) {
        var el = e.target;
        if (el.name === 'tk-status') { d.querySelector('#tk-why-f').hidden = el.value !== 'blocked'; if (el.value === 'blocked') d.querySelector('#tk-why').focus(); }
        if (el.name === 'client_id') { var p2 = (S.projects || []).filter(function (p) { return !el.value || p.client_id === el.value; }); f('project_id').innerHTML = opt('', 'No project', true) + p2.map(function (p) { return opt(p.id, p.title, false); }).join(''); }
        if (el.name === 'project_id' && el.value) { var pp = project(el.value); if (pp && !f('client_id').value) f('client_id').value = pp.client_id; }
        if (el.matches('[data-tk-tpl]')) { var x = (S.task_templates || []).filter(function (y) { return y.id === el.value; })[0]; if (x) { f('title').value = x.title; f('type').value = x.type || 'Video'; f('priority').value = x.priority || 'medium'; f('notes').value = x.notes || ''; draft.checklist = JSON.parse(JSON.stringify(x.checklist || [])).map(function (c) { c.done = false; return c; }); d.querySelector('#tk-check').innerHTML = checklistHTML(true); } }
        if (el.matches('[data-ck-i]')) { draft.checklist[+el.dataset.ckI].done = el.checked; if (t) saveField(t.id, { checklist: draft.checklist }); d.querySelector('#tk-check').innerHTML = checklistHTML(touch); }
      });
      d.addEventListener('submit', async function (e) {
        var fm = e.target;
        if (fm.matches('[data-ck-add]')) { e.preventDefault(); var v = fm.ck.value.trim(); if (!v) { fm.ck.focus(); P.toast('Type the item first'); return; } draft.checklist.push({ t: v, done: false }); if (t) await saveField(t.id, { checklist: draft.checklist }); d.querySelector('#tk-check').innerHTML = checklistHTML(touch); var n = d.querySelector('[data-ck-add] input'); if (n) n.focus(); }
        if (fm.matches('[data-cm-add]')) { e.preventDefault(); var b = fm.body.value.trim(); if (!b) { fm.body.focus(); P.toast('Write the comment first'); return; } try { var row = await DB.insert('task_comments', { task_id: t.id, user_id: me.id, body: b }); if (row) S.task_comments.push(row); d.querySelector('#tk-comments').innerHTML = commentsHTML(t); var n2 = d.querySelector('[data-cm-add] textarea'); if (n2) n2.focus(); } catch (er) { X.fail(er); } }
      });
      d.addEventListener('click', async function (e) {
        var a;
        if ((a = e.target.closest('[data-ck-del]'))) { draft.checklist.splice(+a.dataset.ckDel, 1); if (t) await saveField(t.id, { checklist: draft.checklist }); d.querySelector('#tk-check').innerHTML = checklistHTML(touch); return; }
        if ((a = e.target.closest('[data-cm-del]'))) { try { await DB.remove('task_comments', a.dataset.cmDel); S.task_comments = S.task_comments.filter(function (c) { return c.id !== a.dataset.cmDel; }); d.querySelector('#tk-comments').innerHTML = commentsHTML(t); } catch (er) { X.fail(er); } return; }
        a = e.target.closest('[data-tk]'); if (!a) return;
        var act = a.dataset.tk;
        if (act === 'proj') { P.closeDrawer(true); X.openProject(t.project_id); return; }
        if (act === 'del') {
          if (!a.dataset.armed) { a.dataset.armed = '1'; a.textContent = 'Click again to delete'; a.classList.add('danger-confirm'); setTimeout(function () { delete a.dataset.armed; a.textContent = 'Delete'; a.classList.remove('danger-confirm'); }, 4000); return; }
          try { await DB.remove('project_steps', t.id); P.closeDrawer(); P.toast('Task deleted'); X.refresh(); } catch (er) { X.fail(er); } return;
        }
        if (act === 'tpl') { var nm = window.prompt ? null : null; openSaveTemplate(t); return; }
        var v = { title: f('title').value.trim(), client_id: f('client_id').value || null, project_id: f('project_id').value || null, assignee_id: f('assignee_id').value || null, due: f('due').value || null, type: f('type').value, priority: f('priority').value, notes: f('notes').value, status: (d.querySelector('[name="tk-status"]:checked') || {}).value || 'todo', note: f('note').value.trim(), checklist: draft.checklist };
        if (!v.title) { f('title').focus(); f('title').setAttribute('aria-invalid', 'true'); return; }
        if (v.status === 'blocked' && !v.note) { var w = d.querySelector('#tk-why'); w.focus(); w.setAttribute('aria-invalid', 'true'); P.toast('Say what it is stuck on'); return; }
        if (v.status !== 'blocked') v.note = '';
        if (act === 'dup') { v.title = v.title + ' (copy)'; v.status = 'todo'; v.note = ''; v.checklist = v.checklist.map(function (c) { return { t: c.t, done: false }; }); try { var nr = await DB.insert('project_steps', v); P.toast('Duplicated'); await X.refresh(); P.closeDrawer(true); if (nr) openTask(nr.id); } catch (er) { X.fail(er); } return; }
        try {
          if (t) {
            if (!EDIT()) { delete v.assignee_id; delete v.client_id; delete v.project_id; }
            var wasDone = t.status === 'done';
            await DB.update('project_steps', t.id, v); P.closeDrawer(); P.toast('Saved');
            if (v.status === 'blocked' && t.status !== 'blocked') X.tellOwners('Stuck on "' + v.title + '": ' + v.note, ctx(t));
            if (v.status === 'done' && !wasDone && FILES) { await X.refresh(); FILES.askHandoff(t.id); return; }
          } else {
            var row = await DB.insert('project_steps', Object.assign(v, { sort: tasks().length }));
            if (preset && preset._fromFollowup) { try { await DB.remove('studio_events', preset._fromFollowup); } catch (er) {} }
            P.closeDrawer(); P.toast('Task added' + (v.assignee_id ? ' for ' + first(v.assignee_id) : ''));
          }
          X.refresh();
        } catch (er) { X.fail(er); }
      });
      setTimeout(function () { if (!t) f('title').focus(); }, 60);
    });
  }
  function checklistHTML(touch) {
    var c = draft.checklist || [], d = c.filter(function (x) { return x.done; }).length;
    return '<header role="none"><h2 style="font-size:16px">Checklist</h2><span class="muted">' + (c.length ? d + ' of ' + c.length : 'None') + '</span></header>'
      + (c.length ? '<span class="tprog big"><i style="width:' + Math.round(d / c.length * 100) + '%"></i></span><ul class="list cklist">' + c.map(function (x, i) { return '<li class="' + (x.done ? 'done' : '') + '"><input type="checkbox" class="tick" data-ck-i="' + i + '"' + (x.done ? ' checked' : '') + (touch ? '' : ' disabled') + ' aria-label="' + esc(x.t) + '"><span class="grow"><b>' + esc(x.t) + '</b></span>' + (touch ? '<button class="btn quiet sm" type="button" data-ck-del="' + i + '" aria-label="Remove ' + esc(x.t) + '">✕</button>' : '') + '</li>'; }).join('') + '</ul>' : '')
      + (touch ? '<form class="stepadd" data-ck-add><label class="sr" for="ck-new">Add a checklist item</label><input id="ck-new" name="ck" placeholder="Add an item" autocomplete="off"><button class="btn sm" type="submit">Add</button></form>' : '');
  }
  function commentsHTML(t) {
    var list = (S.task_comments || []).filter(function (c) { return c.task_id === t.id; }).sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; });
    return '<header role="none"><h2 style="font-size:16px">Comments</h2><span class="muted">' + list.length + '</span></header>'
      + (list.length ? '<ul class="list">' + list.map(function (c) { var u = person(c.user_id); return '<li>' + X.avatar(u) + '<span class="grow"><b style="white-space:normal;font-weight:400">' + esc(c.body) + '</b><span>' + esc(u.full_name || u.email || 'Someone') + ' · ' + P.ago(c.created_at) + '</span></span>' + (c.user_id === me.id || X.OWNER ? '<button class="btn quiet sm" type="button" data-cm-del="' + c.id + '" aria-label="Delete comment">✕</button>' : '') + '</li>'; }).join('') + '</ul>' : '<p class="muted">Keep the conversation with the work. Comments are visible to the whole team.</p>')
      + '<form class="cmadd" data-cm-add><label class="sr" for="cm-new">Add a comment</label><textarea id="cm-new" name="body" rows="2" placeholder="Add a comment"></textarea><button class="btn sm" type="submit">Comment</button></form>';
  }
  function logHTML(t) {
    var list = (S.task_activity || []).filter(function (a) { return a.task_id === t.id; }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });
    return list.length ? '<ul class="log">' + list.map(function (a) { return '<li><b>' + esc(first(a.user_id) || 'Someone') + '</b> ' + esc(a.text.charAt(0).toLowerCase() + a.text.slice(1)) + ' <span class="muted">· ' + P.ago(a.created_at) + '</span></li>'; }).join('') + '</ul>' : '<p class="muted">No changes yet.</p>';
  }
  function openSaveTemplate(t) {
    var F = [{ name: 'name', label: 'Template name', required: true, value: t.title, wide: true }];
    P.drawer('Save as template', P.form(F) + '<p class="muted">Saves the title, type, priority, notes and checklist. Pick it under "Start from a template" when you make a new task.</p>', '<button class="btn" type="button" data-act="go">Save template</button>', function (d) {
      d.querySelector('[data-act=go]').addEventListener('click', async function () {
        var v = P.readForm(d, F); if (!v) return;
        try { await DB.insert('task_templates', { name: v.name, title: t.title, type: t.type, priority: t.priority, notes: t.notes || '', checklist: (t.checklist || []).map(function (c) { return { t: c.t, done: false }; }) }); P.closeDrawer(); P.toast('Template saved'); X.refresh(); } catch (er) { X.fail(er); }
      });
    });
  }
  async function saveField(id, patch) { try { await DB.update('project_steps', id, patch); var t = task(id); if (t) Object.assign(t, patch); } catch (er) { X.fail(er); } }

  /* ---------- actions ---------- */
  async function setStatus(id, st, note) {
    var t = task(id); if (!t) return;
    if (st === 'blocked' && !note) { askStuck(id); return; }
    var patch = { status: st }; if (st === 'blocked') patch.note = note; else if (t.status === 'blocked') patch.note = '';
    var wasDone = t.status === 'done';
    try { await DB.update('project_steps', id, patch); P.toast(t.title + ' → ' + label(st)); if (st === 'blocked') X.tellOwners('Stuck on "' + t.title + '": ' + note, ctx(t)); await X.refresh(); if (st === 'done' && !wasDone && FILES) FILES.askHandoff(id); } catch (er) { X.fail(er); X.refresh(); }
  }
  function moveTo(id, st) { var t = task(id); if (!t || t.status === st) return; if (!canTouch(t)) { P.toast('Only the person assigned or an editor can move this'); return; } setStatus(id, st); }
  function askStuck(id) {
    var t = task(id), F = [{ name: 'why', label: 'What is it stuck on?', required: true, wide: true, placeholder: 'Waiting on client footage' }];
    P.drawer('Stuck: ' + t.title, P.form(F) + '<p class="muted">The reason shows on the card so nobody has to ask. The owner gets a note in My Day.</p>', '<button class="btn" type="button" data-act="go">Mark stuck</button>', function (d) {
      var go = async function () { var v = P.readForm(d, F); if (!v) return; P.closeDrawer(); await setStatus(id, 'blocked', v.why); };
      d.querySelector('[data-act=go]').addEventListener('click', go);
      d.querySelector('[name=why]').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      setTimeout(function () { d.querySelector('[name=why]').focus(); }, 60);
    });
  }
  function advance(id) { var t = task(id); if (!t) return; var n = P.NEXT[t.status]; if (n) setStatus(id, n[0]); }

  /* Quick add: "Acme reel edit @Sam fri #social !high" */
  var DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  function parseQuick(s) {
    var out = { title: '', assignee_id: null, type: null, priority: 'medium', due: null, client_id: null }, words = [];
    s.split(/\s+/).forEach(function (w) {
      var lw = w.toLowerCase(), m;
      if (/^@\w/.test(w)) { var nm = lw.slice(1); var u = crew().filter(function (x) { return (x.full_name || x.email || '').toLowerCase().split(/\s+/).some(function (p) { return p.indexOf(nm) === 0; }); })[0]; if (u) { out.assignee_id = u.id; return; } }
      if (/^#\w/.test(w)) { var ty = P.TYPES.filter(function (x) { return x[0].toLowerCase().indexOf(lw.slice(1)) === 0; })[0]; if (ty) { out.type = ty[0]; return; } }
      if (/^!\w/.test(w)) { var pr = P.PRIOS.filter(function (x) { return x[0].indexOf(lw.slice(1).replace(/^med$/, 'medium')) === 0; })[0]; if (pr) { out.priority = pr[0]; return; } }
      if (lw === 'today') { out.due = today(); return; }
      if (lw === 'tomorrow' || lw === 'tmrw') { out.due = P.addDays(today(), 1); return; }
      if ((m = /^\+(\d{1,3})d?$/.exec(lw))) { out.due = P.addDays(today(), +m[1]); return; }
      var di = DAYS.findIndex(function (d) { return lw === d || lw === d + 'day' || (lw.length >= 3 && (d + ['day', 'day', 'sday', 'nesday', 'rsday', 'day', 'urday'][DAYS.indexOf(d)]).indexOf(lw) === 0 && lw.indexOf(d) === 0); });
      if (di >= 0) { var cur = new Date(today() + 'T12:00:00').getDay(), add = (di - cur + 7) % 7; out.due = P.addDays(today(), add || 7); return; }
      words.push(w);
    });
    out.title = words.join(' ').trim();
    var low = out.title.toLowerCase();
    (S.clients || []).forEach(function (c) { if (!out.client_id && (low.indexOf(c.name.toLowerCase()) >= 0 || low.split(/\W+/).indexOf(c.name.toLowerCase().split(' ')[0]) >= 0)) out.client_id = c.id; });
    if (!out.due) out.due = P.addDays(today(), 7);
    if (!out.type) out.type = 'Video';
    return out;
  }

  /* Files: Drive links and hand-offs (files.js) */
  var FILES = window.LATM_FILES ? window.LATM_FILES({ X: X, EDIT: EDIT, tasks: tasks, task: task, first: first, pname: pname, cname: cname, ctx: ctx, ui: function () { return ui; } }) : null;

  /* ---------- render + events ---------- */
  function render(sub) {
    if (sub && TABS.some(function (t) { return t[0] === sub; })) ui.tab = sub;
    var body = ui.tab === 'calendar' ? calendar() : ui.tab === 'table' ? table() : ui.tab === 'board' ? board() : ui.tab === 'team' ? teamView() : ui.tab === 'files' && FILES ? FILES.view() : activity();
    return '<div class="studio">' + header() + '<div class="sbbody">' + body + '</div></div>';
  }
  function after() {
    if (ui.tab === 'board') wireBoard();
    if (ui.tab === 'activity') { /* opening the feed counts as seeing it */ setTimeout(function () { store.seen = new Date().toISOString(); persist(); }, 4000); }
    if (ui.focusSearch) { var s = P.$('#sb-search'); if (s) { s.focus(); var n = s.value.length; try { s.setSelectionRange(n, n); } catch (e) {} } ui.focusSearch = false; }
    if (ui.focusQuick) { var q = P.$('#sb-quick'); if (q) q.focus(); ui.focusQuick = false; }
  }
  function rerender() { X.route(); }
  function saveFilters() { store.f = ui.f; persist(); }
  async function copy(text) { try { await navigator.clipboard.writeText(text); P.toast('Copied. Paste it anywhere.'); } catch (e) { P.toast('Copy is blocked here. Select the text and copy it.'); } }

  var searchT;
  document.addEventListener('input', function (e) {
    if (e.target.id !== 'sb-search') return;
    ui.f.search = e.target.value; clearTimeout(searchT);
    searchT = setTimeout(function () { ui.focusSearch = true; saveFilters(); rerender(); }, 220);
  });
  document.addEventListener('change', async function (e) {
    var el = e.target; if (!el.closest('.studio')) return;
    if (el.dataset.sbFilter) { ui.f[el.dataset.sbFilter] = el.value; saveFilters(); rerender(); }
    else if (el.dataset.sbAssign !== undefined) { try { await DB.update('project_steps', el.dataset.sbAssign, { assignee_id: el.value || null }); P.toast(el.value ? 'Assigned to ' + first(el.value) : 'Unassigned'); X.refresh(); } catch (er) { X.fail(er); X.refresh(); } }
    else if (el.dataset.sbDue !== undefined) { try { await DB.update('project_steps', el.dataset.sbDue, { due: el.value || null }); P.toast('Due date saved'); X.refresh(); } catch (er) { X.fail(er); X.refresh(); } }
    else if (el.dataset.sbCheck) { ui.checked[el.dataset.sbCheck] = el.checked; rerender(); }
    else if (el.matches('[data-sb-checkall]')) { flatRows().forEach(function (t) { ui.checked[t.id] = el.checked; }); rerender(); }
    else if (el.matches('[data-sb-bulk-assign]') && el.value) { var ids = Object.keys(ui.checked).filter(function (k) { return ui.checked[k]; }); try { await DB.updateMany('project_steps', ids, { assignee_id: el.value === 'none' ? null : el.value }); P.toast(ids.length + ' reassigned'); ui.checked = {}; X.refresh(); } catch (er) { X.fail(er); } }
    else if (el.dataset.sbFup) { try { await DB.update('studio_events', el.dataset.sbFup, { done: el.checked }); X.refresh(); } catch (er) { X.fail(er); X.refresh(); } }
  });
  document.addEventListener('submit', async function (e) {
    var fm = e.target; if (!fm.closest('.studio')) return;
    if (fm.matches('[data-sb-quick]')) {
      e.preventDefault(); var raw = fm.querySelector('input').value.trim(); if (!raw) { fm.querySelector('input').focus(); P.toast('Type the task first, e.g. "Acme reel edit @Sam fri"'); return; }
      var q = parseQuick(raw); if (!q.title) { P.toast('Add a title, e.g. "Acme reel edit @Sam fri"'); return; }
      try { await DB.insert('project_steps', Object.assign(q, { status: 'todo', checklist: [], sort: tasks().length })); P.toast('Added: ' + q.title + ' · ' + P.date(q.due, true) + (q.assignee_id ? ' · ' + first(q.assignee_id) : '') + (q.client_id ? ' · ' + cname(q.client_id) : '')); ui.focusQuick = true; X.refresh(); } catch (er) { X.fail(er); }
    }
    if (fm.matches('[data-sb-addev]')) {
      e.preventDefault(); var title = fm.title.value.trim(); if (!title) { fm.title.focus(); P.toast('Type a title first'); return; }
      var row = { kind: fm.dataset.sbAddev, title: title, date: fm.dataset.date, time: fm.time ? fm.time.value || null : null, repeat: fm.repeat && fm.repeat.checked ? 'weekly' : null, done: false, notes: '' };
      try { await DB.insert('studio_events', row); P.toast(row.kind === 'meeting' ? 'Meeting added' + (row.repeat ? ', every week' : '') : 'Follow-up added'); X.refresh(); } catch (er) { X.fail(er); }
    }
  });
  document.addEventListener('click', async function (e) {
    var a; if (!e.target.closest('.studio') && !e.target.closest('.drawer')) return;
    if (e.target.closest('.drawer')) return;
    if ((a = e.target.closest('[data-sb-open]')) && !e.target.closest('input,select')) { e.preventDefault(); openTask(a.dataset.sbOpen); }
    else if ((a = e.target.closest('[data-sb-new]'))) openTask(null, a.dataset.date ? { due: a.dataset.date } : null);
    else if ((a = e.target.closest('[data-sb-advance]'))) advance(a.dataset.sbAdvance);
    else if ((a = e.target.closest('[data-sb-preset]'))) { ui.preset = ui.preset === a.dataset.sbPreset ? null : a.dataset.sbPreset; if (ui.preset && ui.tab !== 'table' && ui.tab !== 'board') location.hash = '#studio/table'; else rerender(); }
    else if (e.target.closest('[data-sb-clear]')) { ui.f = { client: 'all', person: 'all', type: 'all', search: '' }; ui.preset = null; saveFilters(); rerender(); }
    else if ((a = e.target.closest('[data-sb-sort]'))) { var k = a.dataset.sbSort; if (!k) ui.sort = null; else if (ui.sort === k) ui.dir *= -1; else { ui.sort = k; ui.dir = 1; } ui.cursor = -1; rerender(); }
    else if ((a = e.target.closest('[data-sb-bulk]'))) {
      var ids = Object.keys(ui.checked).filter(function (k) { return ui.checked[k] && task(k); }), act = a.dataset.sbBulk;
      if (act === 'clear') { ui.checked = {}; rerender(); return; }
      try {
        for (var i = 0; i < ids.length; i++) {
          var t = task(ids[i]);
          if (act === 'advance' && P.NEXT[t.status] && t.status !== 'blocked') await DB.update('project_steps', t.id, { status: P.NEXT[t.status][0] });
          if (act === 'push') await DB.update('project_steps', t.id, { due: P.addDays(t.due && t.due > today() ? t.due : today(), 7) });
          if (act === 'done' && t.status !== 'done') await DB.update('project_steps', t.id, { status: 'done', note: '' });
        }
        P.toast(ids.length + ' updated'); ui.checked = {}; X.refresh();
      } catch (er) { X.fail(er); X.refresh(); }
    }
    else if ((a = e.target.closest('[data-sb-day]')) && !e.target.closest('[data-sb-open]')) { ui.sel = a.dataset.sbDay; var dt = new Date(ui.sel + 'T12:00:00'); ui.calY = dt.getFullYear(); ui.calM = dt.getMonth(); rerender(); }
    else if ((a = e.target.closest('[data-sb-cal]'))) { var dlt = +a.dataset.sbCal; if (ui.calMode === 'week') { ui.sel = P.addDays(ui.sel, 7 * dlt); var d2 = new Date(ui.sel + 'T12:00:00'); ui.calY = d2.getFullYear(); ui.calM = d2.getMonth(); } else { var d3 = new Date(ui.calY, ui.calM + dlt, 1); ui.calY = d3.getFullYear(); ui.calM = d3.getMonth(); } rerender(); }
    else if (e.target.closest('[data-sb-today]')) { ui.sel = today(); ui.calY = new Date().getFullYear(); ui.calM = new Date().getMonth(); rerender(); }
    else if ((a = e.target.closest('[data-sb-calmode]'))) { ui.calMode = a.dataset.sbCalmode; rerender(); }
    else if ((a = e.target.closest('[data-sb-delev]'))) {
      if (!a.dataset.armed) { a.dataset.armed = '1'; a.textContent = 'Delete?'; setTimeout(function () { delete a.dataset.armed; a.textContent = '✕'; }, 3000); return; }
      try { await DB.remove('studio_events', a.dataset.sbDelev); P.toast('Deleted'); X.refresh(); } catch (er) { X.fail(er); }
    }
    else if ((a = e.target.closest('[data-sb-sales]'))) {
      var sid = a.dataset.sbSales; a.disabled = true;
      try { await X.saveCrm('tasks', X.crm('tasks').map(function (t) { return String(t.id) === sid ? Object.assign({}, t, { done: true, status: 'done', statusHistory: (t.statusHistory || []).concat([{ status: 'done', at: today() }]) }) : t; })); P.toast('Done. Closed in the CRM too'); X.refresh(); }
      catch (er) { a.disabled = false; a.checked = false; X.fail(er); }
    }
    else if ((a = e.target.closest('[data-sb-fup2task]'))) { var ev = (S.studio_events || []).filter(function (x) { return x.id === a.dataset.sbFup2task; })[0]; if (ev) openTask(null, { title: ev.title, due: ev.date < today() ? today() : ev.date, notes: 'From a follow-up on ' + P.date(ev.date, true) + '.', _fromFollowup: ev.id }); }
    else if ((a = e.target.closest('[data-sb-person]'))) { ui.f.person = a.dataset.sbPerson; saveFilters(); location.hash = '#studio/table'; }
    else if ((a = e.target.closest('[data-sb-client]'))) { ui.f.client = a.dataset.sbClient || 'all'; saveFilters(); location.hash = '#studio/table'; }
    else if ((a = e.target.closest('[data-sb-copy]'))) copy(a.dataset.sbCopy === 'recap' ? recap().text : standupText());
    else if ((a = e.target.closest('[data-sb-post]'))) { var ok = await X.postChat(a.dataset.sbPost === 'recap' ? recap().text : standupText()); if (ok) P.toast('Posted to #general'); }
    else if (e.target.closest('[data-sb-seen]')) { store.seen = new Date().toISOString(); persist(); rerender(); }
    else if (e.target.closest('[data-sb-saveview]')) openSaveView();
    else if ((a = e.target.closest('[data-sb-view]'))) { var v = (store.views || [])[+a.dataset.sbView]; if (v) { ui.f = Object.assign({ client: 'all', person: 'all', type: 'all', search: '' }, v.f); ui.preset = v.preset || null; saveFilters(); location.hash = '#studio/' + (v.tab || 'table'); rerender(); } }
    else if ((a = e.target.closest('[data-sb-unview]'))) { store.views.splice(+a.dataset.sbUnview, 1); persist(); rerender(); }
    else if (e.target.closest('[data-sb-help]')) openHelp();
  });
  function openSaveView() {
    var F = [{ name: 'name', label: 'Name this view', required: true, wide: true, placeholder: 'Acme this week' }];
    P.drawer('Save this view', P.form(F) + '<p class="muted">Saves this tab with its filters and search as a one-click button. Only you see your saved views.</p>', '<button class="btn" type="button" data-act="go">Save view</button>', function (d) {
      d.querySelector('[data-act=go]').addEventListener('click', function () { var v = P.readForm(d, F); if (!v) return; store.views = (store.views || []).concat([{ name: v.name, tab: ui.tab, f: JSON.parse(JSON.stringify(ui.f)), preset: ui.preset }]); persist(); P.closeDrawer(); rerender(); });
    });
  }
  function openHelp() {
    var rows = [['1 – 6', 'Calendar, Table, Board, Team, Activity, Files'], ['/', 'Search'], ['N', 'New task'], ['J / K', 'Move down and up the table'], ['E', 'Move the selected task to its next step'], ['O or Enter', 'Open the selected task'], ['?', 'This list']];
    var q = [['@sam', 'Assign to Sam'], ['#social', 'Type (video, photo, podcast, social, design, admin)'], ['!high', 'Priority (low, med, high, urgent)'], ['today, tomorrow, fri, +3', 'Due date'], ['A client name', 'Sets the client']];
    P.drawer('Shortcuts', '<h3 class="drawer-sub" style="margin-top:0">Keys</h3><table class="keys"><tbody>' + rows.map(function (r) { return '<tr><th><kbd>' + esc(r[0]) + '</kbd></th><td>' + esc(r[1]) + '</td></tr>'; }).join('') + '</tbody></table><h3 class="drawer-sub">Quick add</h3><p class="muted">Type a task and add any of these:</p><table class="keys"><tbody>' + q.map(function (r) { return '<tr><th><code>' + esc(r[0]) + '</code></th><td>' + esc(r[1]) + '</td></tr>'; }).join('') + '</tbody></table><p class="muted">No date means due in a week.</p>', '');
  }
  document.addEventListener('keydown', function (e) {
    if (X.curView() !== 'studio' || P.$('.drawer.in') || e.metaKey || e.ctrlKey || e.altKey) return;
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') { if (e.key === 'Escape') e.target.blur(); return; }
    var k = e.key;
    if (k >= '1' && k <= String(TABS.length)) { location.hash = '#studio/' + TABS[+k - 1][0]; e.preventDefault(); }
    else if (k === '/') { e.preventDefault(); var s = P.$('#sb-search'); if (s) s.focus(); }
    else if (k === 'n' || k === 'N') { if (EDIT()) { e.preventDefault(); openTask(null); } }
    else if (k === '?') { e.preventDefault(); openHelp(); }
    else if (ui.tab === 'table' && (k === 'j' || k === 'k' || k === 'e' || k === 'o' || k === 'Enter')) {
      var rows = flatRows(); if (!rows.length) return;
      if (k === 'j') ui.cursor = Math.min(rows.length - 1, ui.cursor + 1);
      else if (k === 'k') ui.cursor = Math.max(0, ui.cursor - 1);
      else if (ui.cursor >= 0 && rows[ui.cursor]) { e.preventDefault(); if (k === 'e') advance(rows[ui.cursor].id); else openTask(rows[ui.cursor].id); return; }
      else return;
      e.preventDefault(); rerender();
      var tr = P.$('tr.cursor'); if (tr) tr.scrollIntoView({ block: 'nearest' });
    }
  });

  return { render: render, after: after, openTask: openTask, unseen: unseen, setTab: function (t) { ui.tab = t; } };
};
