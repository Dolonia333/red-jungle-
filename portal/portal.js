/* Look At This Media · portal core.
   One data layer (DB) with two backends:
     live  Supabase (sign-in links, Postgres, row-level security). Used when portal/config.js has a URL and key.
     demo  In-browser sample data, so the portal can be clicked through before the backend exists.
   Pages never talk to Supabase directly; they call DB. */
(function () {
  var CFG = window.LATM_PORTAL || {};
  var LIVE = !!CFG.supabaseAnonKey; /* url may be blank → same-origin /sb */
  var P = window.Portal = {};

  /* ---------- helpers ---------- */
  P.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  P.money = function (n) { n = Math.round(Number(n) || 0); return (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US'); };
  /* The local calendar day of a stored timestamp (stored times are UTC; the team works in local days) */
  P.localDay = function (ts) { if (!ts) return ''; ts = String(ts); if (ts.length <= 10) return ts; var d = new Date(ts); if (isNaN(d)) return ts.slice(0, 10); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  P.today = function () { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  P.addDays = function (iso, n) { var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  P.days = function (iso) { if (!iso) return null; return Math.round((new Date(iso.slice(0, 10) + 'T12:00:00') - new Date(P.today() + 'T12:00:00')) / 864e5); };
  P.date = function (iso, withDay) { if (!iso) return '—'; var d = new Date(iso.slice(0, 10) + 'T12:00:00'); return d.toLocaleDateString('en-US', withDay ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' }); };
  P.when = function (iso) { var n = P.days(iso); if (n === null) return '—'; if (n === 0) return 'Today'; if (n === 1) return 'Tomorrow'; if (n === -1) return 'Yesterday'; return n > 0 ? 'In ' + n + ' days' : Math.abs(n) + ' days ago'; };
  P.ago = function (ts) { var h = Math.round((Date.now() - new Date(ts).getTime()) / 36e5); if (h < 1) return 'Just now'; if (h < 24) return h + 'h ago'; return Math.round(h / 24) + 'd ago'; };
  P.uid = function () { return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };
  P.$ = function (s, r) { return (r || document).querySelector(s); };
  P.$$ = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };

  P.STAGES = [['booked', 'Booked'], ['shoot', 'Shoot day'], ['editing', 'Editing'], ['review', 'In review'], ['delivered', 'Delivered']];
  P.LEAD = [['new', 'New'], ['contacted', 'Contacted'], ['proposal', 'Proposal sent'], ['won', 'Won'], ['lost', 'Closed']];
  P.SERVICES = ['Media Production', 'Event coverage', 'Photography', 'Podcasts', 'Social Media', 'Brand Strategy'];
  /* Production steps. Standard steps per service; dates count from the shoot ('s') or the delivery date ('d'). */
  /* Studio Board pipeline. "Stuck" always carries a reason. */
  P.STEP_STATUS = [['todo', 'To do'], ['doing', 'In progress'], ['review', 'Review'], ['approval', 'Client approval'], ['blocked', 'Stuck'], ['done', 'Done']];
  P.NEXT = { todo: ['doing', 'Start'], doing: ['review', 'To review'], review: ['approval', 'To approval'], approval: ['done', 'Done'], blocked: ['doing', 'Unstick'] };
  /* Studio Board task types, in its evergreen family */
  P.TYPES = [['Video', '#163A2F'], ['Photo', '#7C9A8B'], ['Podcast', '#2A6A55'], ['Social', '#4E7F86'], ['Design', '#7A6E58'], ['Admin', '#A3ADA6']];
  P.PRIOS = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['urgent', 'Urgent']];
  P.STALE_DAYS = 4;
  /* Operations */
  P.SHOOT_STATUS = [['planned', 'Planned'], ['confirmed', 'Confirmed'], ['done', 'Done'], ['cancelled', 'Cancelled']];
  P.POST_STATUS = [['draft', 'Draft'], ['review', 'With client'], ['approved', 'Approved'], ['changes', 'Changes asked'], ['scheduled', 'Scheduled'], ['posted', 'Posted']];
  P.PLATFORMS = ['Instagram', 'TikTok', 'YouTube Shorts', 'Facebook', 'LinkedIn'];
  P.GEAR_CATS = ['Camera', 'Lens', 'Lighting', 'Audio', 'Support', 'Power and media', 'Other'];
  P.EXPENSE_CATS = ['Location', 'Gear rental', 'Travel', 'Licensing', 'Supplies', 'Food', 'Other'];
  P.AVAIL = [['available', 'Free'], ['tentative', 'Maybe'], ['busy', 'Busy']];
  P.clock = function (t) { if (!t) return ''; var m = String(t).match(/^(\d{1,2}):(\d{2})/); if (!m) return String(t); var h = +m[1], ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return h + ':' + m[2] + ' ' + ap; };
  P.mmss = function (sec) { sec = Math.max(0, Math.floor(Number(sec) || 0)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); };
  /* Overlapping bookings of the same gear (returns the other bookings that clash) */
  P.gearClashes = function (bookings, b) { return (bookings || []).filter(function (x) { return x.id !== b.id && x.gear_id === b.gear_id && !x.returned && x.date_from <= b.date_to && b.date_from <= x.date_to; }); };
  /* Drive links: what kind of link it is, from the URL alone (nothing is fetched) */
  P.FOLDER_SLOTS = [['root', 'Project folder', 'Everything for this project lives under here'], ['raw', '01 Raw', 'Camera cards and audio, straight off the shoot'], ['selects', '02 Selects', 'Picks, pulls and stills'], ['edit', '03 Project files', 'Premiere or Resolve projects and working files'], ['exports', '04 Exports', 'Cuts for review'], ['delivered', '05 Delivered', 'Final files the client gets']];
  P.STAGE_SLOT = { booked: ['root', 'Prep: call sheet, shot list and brief go in the project folder.'], shoot: ['raw', 'Shoot day: offload cards to 01 Raw before anyone leaves.'], editing: ['edit', 'Editing: work in 03 Project files, export cuts to 04 Exports.'], review: ['exports', 'In review: the client is looking at what is in 04 Exports.'], delivered: ['delivered', 'Delivered: finals are in 05 Delivered.'] };
  P.linkKind = function (url) {
    var u = String(url || '');
    if (/drive\.google\.com\/(drive\/(u\/\d+\/)?folders|embeddedfolderview)/i.test(u)) return ['folder', 'Folder'];
    if (/docs\.google\.com\/document/i.test(u)) return ['doc', 'Doc'];
    if (/docs\.google\.com\/spreadsheets/i.test(u)) return ['sheet', 'Sheet'];
    if (/docs\.google\.com\/presentation/i.test(u)) return ['slides', 'Slides'];
    if (/docs\.google\.com\/forms/i.test(u)) return ['form', 'Form'];
    if (/drive\.google\.com\/(file|open)/i.test(u)) return ['file', 'File'];
    if (/frame\.io/i.test(u)) return ['review', 'Frame.io'];
    if (/dropbox\.com/i.test(u)) return ['file', 'Dropbox'];
    return ['link', 'Link'];
  };
  P.cleanUrl = function (u) { u = String(u || '').trim(); if (!u) return ''; if (!/^https?:\/\//i.test(u) && /^[\w.-]+\.[a-z]{2,}\//i.test(u)) u = 'https://' + u; return /^https:\/\/\S+$/i.test(u) && u.length <= 2000 ? u : null; };
  /* ---------- CRM data ----------
     Busy CRM collections are kept one record per row (crm_records), so two people editing different deals never overwrite
     each other; settings stay whole in crm_store. These helpers turn rows back into the lists the CRM works with, save only
     what changed, and move older whole-list data over once. Used by the CRM bridge, the command center and the AI. */
  P.CRM_RECORD_KEYS = { contacts: 1, deals: 1, tasks: 1, meetings: 1, submissions: 1, notes: 1, quotes: 1, companies: 1 };
  function crmRecId(x, i) { return x && x.id != null && String(x.id) !== '' ? String(x.id).slice(0, 80) : 'i' + i; }
  P.crmCollect = function (storeRows, recRows) {
    var out = {}, moved = {}, g = {};
    (storeRows || []).forEach(function (r) { out[r.key] = r.value; if (r.key === 'recordsMigrated' && Array.isArray(r.value)) r.value.forEach(function (k) { moved[k] = 1; }); });
    (recRows || []).forEach(function (r) { (g[r.key] = g[r.key] || []).push(r); });
    Object.keys(P.CRM_RECORD_KEYS).forEach(function (k) {
      if (moved[k] || g[k]) out[k] = (g[k] || []).slice().sort(function (a, b) { return (a.pos || 0) - (b.pos || 0); }).map(function (r) { return r.data; });
    });
    delete out.recordsMigrated;
    return out;
  };
  /* Saves a list as records: only new or changed ones are written, removed ones deleted. */
  P.crmWriter = function (DB) {
    var last = {};
    function index(list) { var m = {}; (list || []).forEach(function (x, i) { m[crmRecId(x, i)] = JSON.stringify(x); }); return m; }
    return {
      seed: function (key, list) { last[key] = index(list); },
      save: async function (key, list) {
        if (!P.CRM_RECORD_KEYS[key]) return DB.kvSet('crm_store', key, list);
        var before = last[key] || {}, now = {}, put = [], seen = {};
        (list || []).forEach(function (x, i) { var id = crmRecId(x, i); if (seen[id]) return; seen[id] = 1; var j = JSON.stringify(x); now[id] = j; if (before[id] !== j) put.push({ rec_id: id, data: x, pos: i }); });
        var del = Object.keys(before).filter(function (id) { return !(id in now); });
        if (put.length) await DB.crmPut(key, put);
        if (del.length) await DB.crmDel(key, del);
        last[key] = now;
      }
    };
  };
  /* One time: lists still kept whole in crm_store move into records (whoever with Edit on the CRM opens it first). */
  P.crmMigrate = async function (DB, storeRows, recRows) {
    var moved = {}, have = {}, done = [];
    (storeRows || []).forEach(function (r) { if (r.key === 'recordsMigrated' && Array.isArray(r.value)) r.value.forEach(function (k) { moved[k] = 1; }); });
    (recRows || []).forEach(function (r) { have[r.key] = 1; });
    var todo = Object.keys(P.CRM_RECORD_KEYS).filter(function (k) { return !moved[k]; });
    if (!todo.length) return null;
    var added = [];
    for (var i = 0; i < todo.length; i++) {
      var k = todo[i], row = (storeRows || []).filter(function (r) { return r.key === k; })[0];
      if (!have[k] && row && Array.isArray(row.value) && row.value.length) {
        var rows = row.value.map(function (x, j) { return { rec_id: crmRecId(x, j), data: x, pos: j }; });
        await DB.crmPut(k, rows); rows.forEach(function (r) { added.push(Object.assign({ key: k }, r)); });
      }
      done.push(k);
    }
    await DB.kvSet('crm_store', 'recordsMigrated', Object.keys(moved).concat(done));
    return added;
  };
  /* CRM stage names as the team sees them (crm-app/src/lib/stages.ts keeps the same words) */
  P.crmStage = function (stage) {
    var c = (window.LATM_PORTAL || {}).crm || {}, ed = c.edition || 'studio';
    var map = Object.assign({}, ed === 'studio' ? { Lead: 'Inquiry', Qualified: 'Discovery call', Proposal: 'Proposal sent', Negotiation: 'Negotiating', 'Closed Won': 'Booked', 'Closed Lost': 'Lost' } : {}, c.stageLabels || {});
    return map[stage] || stage;
  };
  P.mapsUrl = function (q) { return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q || ''); };
  P.typeOf = function (service) { return /photo/i.test(service || '') ? 'Photo' : /podcast/i.test(service || '') ? 'Podcast' : /social/i.test(service || '') ? 'Social' : /brand/i.test(service || '') ? 'Design' : 'Video'; };
  P.typeHex = function (t) { var x = P.TYPES.filter(function (y) { return y[0] === t; })[0]; return x ? x[1] : '#A1A1A6'; };
  P.STALL = { booked: 0, shoot: 3, editing: 7, review: 4 };
  P.STEP_TEMPLATES = {
    'Media Production': [['Pre-production call', 's', -7], ['Shot list and call sheet', 's', -2], ['Shoot', 's', 0], ['Pull selects', 's', 2], ['Rough cut', 'd', -6], ['Client review', 'd', -3], ['Final delivery', 'd', 0]],
    'Event coverage': [['Confirm run of show', 's', -3], ['Event coverage', 's', 0], ['Photo selects and edit', 's', 3], ['Recap cut', 'd', -2], ['Deliver gallery and recap', 'd', 0]],
    'Photography': [['Confirm shot list', 's', -3], ['Shoot', 's', 0], ['Cull and select', 's', 2], ['Edit and retouch', 'd', -2], ['Deliver gallery', 'd', 0]],
    'Podcasts': [['Prep topics with guest', 's', -3], ['Record', 's', 0], ['Edit episode', 's', 3], ['Clips and captions', 'd', -2], ['Publish and deliver', 'd', 0]],
    'Social Media': [['Content plan', 's', -5], ['Content day', 's', 0], ['Edit posts', 's', 3], ['Client approval', 'd', -2], ['Schedule posts', 'd', 0]],
    'Brand Strategy': [['Discovery call', 's', 0], ['Moodboard and direction', 's', 5], ['Concepts', 'd', -10], ['Client review', 'd', -5], ['Final files and guide', 'd', 0]]
  };
  P.standardSteps = function (proj) {
    var tpl = P.STEP_TEMPLATES[proj.service]; if (!tpl) return [];
    var t = P.today();
    return tpl.map(function (x, i) {
      var base = x[1] === 's' ? (proj.shoot_date || proj.due_date) : (proj.due_date || proj.shoot_date);
      var due = base ? P.addDays(base, x[2]) : null;
      return { project_id: proj.id, client_id: proj.client_id || null, title: x[0], due: due, status: 'todo', sort: i, assignee_id: null, type: x[0] === 'Client review' || x[0] === 'Client approval' ? 'Admin' : P.typeOf(proj.service), priority: 'medium', checklist: [] };
    });
  };
  /* Adds the standard steps to a new project. Quietly skips if the person cannot edit projects. */
  P.addStandardSteps = async function (proj) {
    var rows = P.standardSteps(proj); if (!rows.length) return 0;
    for (var i = 0; i < rows.length; i++) await P.DB.insert('project_steps', rows[i]);
    return rows.length;
  };
  /* ---------- permissions ----------
     Owner: everything. Team and clients: a level per area, set by the owner on Team and access.
     The database applies the same rules (schema.sql: perm_level / can), so hiding a button here is a convenience, not the lock. */
  P.LEVELS = [['none', 'No access'], ['view', 'View'], ['edit', 'Edit']];
  P.TEAM_AREAS = [['planner', 'My Day', 'Personal planner, to-dos and notes'], ['crm', 'CRM', 'Contacts, deals, tasks, quotes, meetings'], ['leads', 'Leads and proposals', 'Website inquiries, proposals and signing'], ['projects', 'Projects and production', 'Projects, calendar, shoot days, gear, crew list, social content'], ['clients', 'Clients', 'Client records and portal invites'],
    ['deliveries', 'Deliveries', 'Links shared with clients'], ['files', 'Files and drives (Nexus)', 'Projects, check-outs, drives and backups from Nexus. Edit lets them ask the studio computer to make project folders, check projects out or in and make delivery copies'], ['invoices', 'Invoices', 'Amounts, payment links, paid status'], ['requests', 'Client requests', 'Messages and change requests'],
    ['payouts', 'Payouts and profit', 'The Payout Desk (what every person earns, pay runs, rates), crew rates, expenses and profit per project. Off for staff until you turn it on; only the owner can change rates'], ['chat', 'Team chat', 'Channels and messages'], ['ai', 'AI assistant', 'View: ask, daily brief, sales coach. Edit: also update the shared playbook and post watch reports']];
  P.CLIENT_AREAS = [['projects', 'Projects', 'Progress timeline and dates', ['none', 'view']], ['deliveries', 'Deliveries', 'Edit lets them approve or ask for changes', ['none', 'view', 'edit']],
    ['invoices', 'Invoices', 'Amounts and Pay now links', ['none', 'view']], ['messages', 'Messages', 'Edit lets them send messages', ['none', 'view', 'edit']],
    ['content', 'Social content', 'Edit lets them approve posts or ask for changes', ['none', 'view', 'edit']]];
  P.TEAM_DEFAULT = { planner: 'edit', crm: 'edit', leads: 'edit', projects: 'edit', clients: 'edit', deliveries: 'edit', files: 'edit', invoices: 'edit', requests: 'edit', payouts: 'none', chat: 'edit', ai: 'view' };
  P.CLIENT_DEFAULT = { projects: 'view', deliveries: 'edit', invoices: 'view', messages: 'edit', content: 'edit' };
  P.PRESETS = {
    team: [['Full access', { planner: 'edit', crm: 'edit', leads: 'edit', projects: 'edit', clients: 'edit', deliveries: 'edit', files: 'edit', invoices: 'edit', requests: 'edit', payouts: 'edit', chat: 'edit', ai: 'edit' }],
           ['Producer', { planner: 'edit', crm: 'edit', leads: 'edit', projects: 'edit', clients: 'edit', deliveries: 'edit', files: 'edit', invoices: 'view', requests: 'edit', payouts: 'none', chat: 'edit', ai: 'view' }],
           ['Editor', { planner: 'edit', crm: 'view', leads: 'none', projects: 'view', clients: 'none', deliveries: 'edit', files: 'edit', invoices: 'none', requests: 'view', payouts: 'none', chat: 'edit', ai: 'view' }],
           ['View only', { planner: 'edit', crm: 'view', leads: 'view', projects: 'view', clients: 'view', deliveries: 'view', files: 'view', invoices: 'view', requests: 'view', payouts: 'none', chat: 'view', ai: 'view' }]],
    client: [['Full portal', { projects: 'view', deliveries: 'edit', invoices: 'view', messages: 'edit', content: 'edit' }],
             ['No billing', { projects: 'view', deliveries: 'edit', invoices: 'none', messages: 'edit', content: 'edit' }],
             ['View only', { projects: 'view', deliveries: 'view', invoices: 'none', messages: 'view', content: 'view' }]]
  };
  P.perms = function (u) {
    if (!u) return {};
    if (u.role === 'owner') { var all = {}; P.TEAM_AREAS.forEach(function (a) { all[a[0]] = 'edit'; }); return all; }
    return Object.assign({}, u.role === 'client' ? P.CLIENT_DEFAULT : P.TEAM_DEFAULT, u.permissions || {});
  };
  P.can = function (u, area, need) {
    if (!u || u.active === false) return false;
    var lv = { none: 0, view: 1, edit: 2 }[P.perms(u)[area] || 'none'] || 0;
    return lv >= ({ view: 1, edit: 2 }[need || 'view']);
  };
  P.presetName = function (u) {
    if (u.role === 'owner') return 'Owner: everything';
    var mine = P.perms(u), list = P.PRESETS[u.role === 'client' ? 'client' : 'team'];
    for (var i = 0; i < list.length; i++) { var p = list[i][1]; if (Object.keys(p).every(function (k) { return p[k] === mine[k]; })) return list[i][0]; }
    return 'Custom';
  };
  /* ---------- Nexus (files, drives, editing projects) ----------
     The studio computer is the one Nexus computer marked "runs requests". Seen in the last 10 minutes = online. */
  P.nexusStudio = function (devices) { return (devices || []).filter(function (x) { return x.is_studio && !x.revoked_at; })[0] || null; };
  P.nexusOnline = function (dev) { return !!(dev && dev.last_seen && Date.now() - new Date(dev.last_seen).getTime() < 6e5); };
  /* the project template that fits a service best (by name), else the studio's first one */
  P.nexusTemplate = function (templates, service, title) {
    templates = templates || []; if (!templates.length) return null;
    var t = ((service || '') + ' ' + (title || '')).toLowerCase(), K = [[/podcast|episode/, /podcast|episode|audio/], [/photo|headshot|portrait/, /photo|headshot|portrait|still/], [/social|content/, /social|content|reel/],
      [/brand|identity/, /brand|identity/], [/event|gala|conference|recap/, /event|recap/], [/video|film|production|interview/, /film|video|edit|production|interview/]];
    for (var i = 0; i < K.length; i++) if (K[i][0].test(t)) { var m = templates.filter(function (x) { return K[i][1].test(String(x.name).toLowerCase()); })[0]; if (m) return m; }
    return templates[0];
  };
  /* A won deal's project gets its folders on the studio computer: only for someone with Edit on Files, only when a studio
     computer is connected, and never twice for the same project. Returns a sentence for the person, or ''. */
  P.nexusAutoFolders = async function (me, proj, clientName) {
    if (!proj || !P.can(me, 'files', 'edit')) return '';
    try {
      var devs = await P.DB.list('nexus_devices'), dev = P.nexusStudio(devs); if (!dev) return '';
      var linked = (await P.DB.list('nexus_projects')).some(function (n) { return n.portal_project_id === proj.id; });
      var asked = (await P.DB.list('nexus_commands')).some(function (c) { return c.kind === 'create_project' && c.portal_project_id === proj.id && ['queued', 'running', 'done'].indexOf(c.status) >= 0; });
      if (linked || asked) return '';
      var tp = P.nexusTemplate((dev.info || {}).templates, proj.service, proj.title);
      await P.DB.insert('nexus_commands', { kind: 'create_project', portal_project_id: proj.id,
        args: { template: tp ? tp.id : '', title: proj.title, client: clientName || '', date: proj.shoot_date || P.today(), due: proj.due_date || '', portal_project_id: proj.id } });
      return P.nexusOnline(dev) ? ' Project folders are being made on ' + dev.name + '.' : ' Project folders will be made when ' + dev.name + ' is back online.';
    } catch (e) { return ''; }
  };
  P.initials = function (n) { return String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0].toUpperCase(); }).join(''); };
  P.label = function (list, v) { var f = list.filter(function (x) { return x[0] === v; })[0]; return f ? f[1] : v; };
  P.invStatus = function (i) { if (i.status === 'sent' && i.due_on && P.days(i.due_on) < 0) return 'overdue'; return i.status; };
  P.badge = function (kind, text) {
    var cls = { new: 'alert', overdue: 'alert', changes: 'alert', open: 'alert', review: 'hold', proposal: 'hold', sent: 'hold', contacted: 'line', draft: 'line', booked: 'line', shoot: 'hold', editing: '', ready: 'hold',
                won: 'ok', paid: 'ok', approved: 'ok', delivered: 'ok', done: 'ok', lost: 'line' }[kind];
    return '<span class="badge ' + (cls || '') + '">' + P.esc(text) + '</span>';
  };

  /* ---------- toast, drawer, forms ---------- */
  var toastEl, toastT;
  P.toast = function (msg) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.classList.add('in'); clearTimeout(toastT); toastT = setTimeout(function () { toastEl.classList.remove('in'); }, 2600);
  };
  var lastFocus;
  P.drawer = function (title, bodyHTML, footHTML, onReady) {
    P.closeDrawer(true);
    lastFocus = document.activeElement;
    var s = document.createElement('div'); s.className = 'scrim'; s.id = 'scrim';
    var d = document.createElement('div'); d.className = 'drawer'; d.id = 'drawer'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'drawer-title');
    d.innerHTML = '<header role="none"><h2 id="drawer-title">' + P.esc(title) + '</h2><button class="btn quiet" type="button" data-close aria-label="Close">Close</button></header><div class="body">' + bodyHTML + '</div>' + (footHTML ? '<div class="foot">' + footHTML + '</div>' : '');
    document.body.appendChild(s); document.body.appendChild(d);
    requestAnimationFrame(function () { s.classList.add('in'); d.classList.add('in'); var f = d.querySelector('input, select, textarea, .body button, .foot button'); (f || d.querySelector('[data-close]')).focus(); });
    s.addEventListener('click', function () { P.closeDrawer(); });
    d.addEventListener('click', function (e) { if (e.target.closest('[data-close]')) P.closeDrawer(); });
    if (onReady) onReady(d);
    return d;
  };
  P.closeDrawer = function (instant) {
    var d = P.$('#drawer'), s = P.$('#scrim'); if (!d) return;
    d.id = ''; if (s) s.id = '';
    d.classList.remove('in'); if (s) s.classList.remove('in');
    setTimeout(function () { d.remove(); if (s) s.remove(); }, instant ? 0 : 250);
    if (!instant && lastFocus && lastFocus.focus) lastFocus.focus();
  };
  document.addEventListener('keydown', function (e) {
    var d = P.$('#drawer'); if (!d) return;
    if (e.key === 'Escape') { P.closeDrawer(); return; }
    if (e.key === 'Tab') { var f = P.$$('a[href], button:not([disabled]), input, select, textarea', d).filter(function (x) { return x.offsetParent; }); if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); } }
  });
  /* A form from a list of fields: [{name, label, type, options, required, value, help, wide}] */
  P.form = function (fields, values) {
    values = values || {};
    return '<div class="formgrid">' + fields.map(function (f) {
      var id = 'f-' + f.name, v = values[f.name] != null ? values[f.name] : (f.value != null ? f.value : ''), req = f.required ? ' required' : '';
      var input;
      if (f.type === 'select') input = '<select id="' + id + '" name="' + f.name + '"' + req + '>' + f.options.map(function (o) { var ov = Array.isArray(o) ? o[0] : o, ol = Array.isArray(o) ? o[1] : o; return '<option value="' + P.esc(ov) + '"' + (String(ov) === String(v) ? ' selected' : '') + '>' + P.esc(ol) + '</option>'; }).join('') + '</select>';
      else if (f.type === 'textarea') input = '<textarea id="' + id + '" name="' + f.name + '"' + req + '>' + P.esc(v) + '</textarea>';
      else input = '<input id="' + id + '" name="' + f.name + '" type="' + (f.type || 'text') + '" value="' + P.esc(v) + '"' + req + (f.type === 'number' ? ' step="any" inputmode="decimal"' : '') + (f.placeholder ? ' placeholder="' + P.esc(f.placeholder) + '"' : '') + '>';
      return '<div class="field' + (f.wide ? ' wide' : '') + '"><label for="' + id + '">' + P.esc(f.label) + '</label>' + input + (f.help ? '<span class="help">' + P.esc(f.help) + '</span>' : '') + '</div>';
    }).join('') + '</div><p class="err" data-err hidden></p>';
  };
  P.readForm = function (root, fields) {
    var out = {}, missing = [];
    fields.forEach(function (f) {
      var el = root.querySelector('[name="' + f.name + '"]'); if (!el) return;
      var v = el.value.trim();
      if (f.type === 'number') v = v === '' ? null : Number(v);
      if (f.type === 'date' && v === '') v = null;
      if (f.required && (v === '' || v === null)) missing.push(f.label);
      out[f.name] = v;
    });
    var err = root.querySelector('[data-err]');
    if (missing.length) { err.textContent = 'Fill in: ' + missing.join(', ') + '.'; err.hidden = false; return null; }
    if (err) err.hidden = true;
    return out;
  };

  /* ---------- demo data ---------- */
  /* Nexus (files, drives and editing projects): two computers, as the studio has them. The always-on PC at the second
     location runs requests (it has the NAS); the owner's MacBook reports but never runs them. */
  function nexusSeed(D, H) {
    var M = function (m) { return new Date(Date.now() - m * 6e4).toISOString(); }, stamp = function (h) { return H(h).slice(0, 16).replace('T', ' '); };
    var tmpl = [{ id: 'event', name: 'Event film' }, { id: 'photo', name: 'Photo shoot' }, { id: 'podcast', name: 'Podcast episode' }, { id: 'brand', name: 'Brand film' }];
    var CL = function (texts, n) { return texts.map(function (x, i) { return { text: x, done: i < n }; }); };
    var steps = ['Cards backed up', 'Proxies made', 'First cut', 'Client notes in', 'Color and sound', 'Exported and delivered'];
    return {
      devices: [
        { id: 'nd-studio', name: 'Studio PC', person: 'Studio', machine: 'STUDIO-PC', os: 'win', version: '2026.11.03.2', is_studio: true, info: { templates: tmpl, team: true, root: 'Projects › Clients' }, last_error: '', created_at: H(400), last_seen: M(1), revoked_at: null },
        { id: 'nd-mac', name: "Alex's MacBook", person: 'Alex Carter', machine: 'Alex-MacBook-Pro', os: 'mac', version: '2026.11.03.2', is_studio: false, info: { templates: tmpl, team: true, root: 'Projects › Clients' }, last_error: '', created_at: H(390), last_seen: M(40), revoked_at: null }
      ],
      projects: [
        { id: 'nxspring01', portal_project_id: 'p1', name: D(-8) + ' - Acme Coffee - Spring Launch', client: 'Acme Coffee', title: 'Spring Launch', date: D(-8), due: D(2), status: 'active', template_name: 'Event film', created_by: 'Alex Carter', created: stamp(220),
          team: ['Sam Rivera', 'Riley Brooks'], checklist: CL(steps, 4), where_short: 'Projects › Clients › Acme Coffee › ' + D(-8) + ' - Acme Coffee - Spring Launch', here_on: 'Studio PC',
          deliveries: [{ when: stamp(30), by: 'Riley Brooks', files: ['Spring Launch - Event film v1.mp4'], note: 'First cut for review' }],
          exports: [{ rel: 'Exports/Spring Launch v2.mp4', name: 'Spring Launch v2.mp4', size_h: '1.4 GB', when: stamp(3) }, { rel: 'Exports/Spring Launch v1.mp4', name: 'Spring Launch v1.mp4', size_h: '1.3 GB', when: stamp(31) }],
          history: [{ when: stamp(220), who: 'Alex Carter', what: 'Made from Event film' }, { when: stamp(30), who: 'Riley Brooks', what: 'Delivered 1 file' }], updated_at: M(1), device_id: 'nd-studio' },
        { id: 'nxfounder4', portal_project_id: 'p3', name: D(-4) + ' - Northside Clinic - Founder Series Ep 4', client: 'Northside Clinic', title: 'Founder Series Ep 4', date: D(-4), due: D(5), status: 'active', template_name: 'Podcast episode', created_by: 'Sam Rivera', created: stamp(110),
          team: ['Riley Brooks'], checklist: CL(['Audio synced', 'Rough cut', 'Clips for social', 'Exported and delivered'], 1), where_short: 'Projects › Clients › Northside Clinic › ' + D(-4) + ' - Northside Clinic - Founder Series Ep 4', here_on: 'Studio PC',
          deliveries: [], exports: [], history: [{ when: stamp(110), who: 'Sam Rivera', what: 'Made from Podcast episode' }], updated_at: M(1), device_id: 'nd-studio' },
        { id: 'nxwinter25', portal_project_id: null, name: '2026-01-14 - Acme Coffee - Winter Menu', client: 'Acme Coffee', title: 'Winter Menu', date: '2026-01-14', due: '2026-01-30', status: 'delivered', template_name: 'Photo shoot', created_by: 'Alex Carter', created: '2026-01-10 09:12',
          team: ['Sam Rivera'], checklist: CL(['Cards backed up', 'Selects', 'Retouch', 'Exported and delivered'], 4), where_short: 'Archive › Acme Coffee › 2026-01-14 - Acme Coffee - Winter Menu', here_on: '',
          deliveries: [{ when: '2026-01-29 16:40', by: 'Sam Rivera', files: ['Winter Menu - 48 photos.zip'], note: '' }], exports: null, history: [], updated_at: H(2), device_id: 'nd-studio' }
      ],
      checkouts: [
        { key: 'a1b2c3d4e5f601', name: 'Spring Launch.prproj', editor: 'Premiere Pro', where_short: 'Projects › Clients › Acme Coffee › Spring Launch', is_out: true, who: 'Riley Brooks', machine: 'RILEY-EDIT', since: stamp(5), clash: '', history: [{ v: 3, who: 'Riley Brooks', when: stamp(28), note: 'v1 exported' }], updated_at: M(1), device_id: 'nd-studio' },
        { key: 'b2c3d4e5f6a702', name: 'Founder Series Ep 4.drp', editor: 'DaVinci Resolve', where_short: 'Projects › Clients › Northside Clinic › Founder Series Ep 4', is_out: false, who: '', machine: '', since: '', clash: '', history: [{ v: 1, who: 'Sam Rivera', when: stamp(100), note: 'synced audio' }], updated_at: M(1), device_id: 'nd-studio' }
      ],
      drives: [
        { id: 'nas-projects', name: 'Projects (NAS)', mounted: true, on_computer: 'Studio PC', holder: '', note: 'Always connected at the studio', free_bytes: 6.2e12, total_bytes: 16e12, seen: stamp(0), updated_at: M(1), device_id: 'nd-studio' },
        { id: 'ssd-t7-blue', name: 'T7 Blue (shoot drive)', mounted: false, on_computer: '', holder: 'Sam Rivera', note: 'Out for the Red Dirt shoot', free_bytes: 0.4e12, total_bytes: 2e12, seen: stamp(26), updated_at: H(26), device_id: 'nd-mac' }
      ],
      health: [{ device_id: 'nd-studio', backups: { when: stamp(50), checked: 18432, damaged: 0, missing: 0, complete: true, volumes: ['Backup NAS'] }, report: { from: D(-7), to: D(0), made: 2, delivered: 1, due: 2, imported: 3, exports: 6, cleaned_h: '84 GB', when: stamp(60) }, updated_at: M(1) }],
      commands: [
        { id: 'nc-1', kind: 'deliver', args: { project_id: 'nxspring01', title: 'Spring Launch', files: ['Exports/Spring Launch v1.mp4'] }, portal_project_id: 'p1', requested_by: 'u-riley', requested_name: 'Riley Brooks', target_device: null, status: 'done',
          result: { files: ['Spring Launch - Event film v1.mp4'], folder: 'Projects › Clients › Acme Coffee › Spring Launch › Delivered' }, error: '', created_at: H(30.1), picked_at: H(30.05), done_at: H(30), picked_by: 'nd-studio' }
      ]
    };
  }
  function stepSeed(D, H) {
    var PC = { p1: ['c1', 'Video'], p2: ['c1', 'Photo'], p3: ['c2', 'Podcast'], p4: ['c3', 'Design'] };
    function st(id, pid, sort, title, who, due, status, note, doneH, extra) { var pc = PC[pid] || [null, 'Admin']; return Object.assign({ id: id, project_id: pid, client_id: pc[0], type: pc[1], priority: 'medium', notes: '', checklist: [], created_by: 'u-team', sort: sort, title: title, assignee_id: who, due: due === null ? null : D(due), status: status, note: note || '', done_at: doneH != null ? H(doneH) : null, done_by: doneH != null ? who : null, stage_changed_at: H(doneH != null ? doneH : 30), created_at: H(400) }, extra || {}); }
    return [
      st('s11', 'p1', 0, 'Pre-production call', 'u-team', -15, 'done', '', 300), st('s12', 'p1', 1, 'Shoot', 'u-sam', -8, 'done', '', 190),
      st('s13', 'p1', 2, 'Rough cut', 'u-riley', -4, 'done', '', 90), st('s14', 'p1', 3, 'Client review', 'u-team', 0, 'doing'),
      st('s15', 'p1', 4, '30-second Instagram cut', 'u-riley', 1, 'todo'), st('s16', 'p1', 5, 'Final delivery', 'u-riley', 2, 'todo'),
      st('s21', 'p2', 0, 'Confirm shot list', 'u-sam', 6, 'todo'), st('s22', 'p2', 1, 'Shoot', 'u-sam', 9, 'todo'), st('s23', 'p2', 2, 'Edit and retouch', null, 14, 'todo'), st('s24', 'p2', 3, 'Deliver gallery', null, 16, 'todo'),
      st('s31', 'p3', 0, 'Record', 'u-sam', -4, 'done', '', 100), st('s32', 'p3', 1, 'Edit episode', 'u-riley', -1, 'doing'),
      st('s33', 'p3', 2, 'Clips and captions', 'u-riley', 0, 'blocked', 'Waiting on the brand font files from Northside'), st('s34', 'p3', 3, 'Publish and deliver', 'u-team', 5, 'todo'),
      st('s41', 'p4', 0, 'Discovery call', 'u-team', -6, 'done', '', 150), st('s42', 'p4', 1, 'Shot list and call sheet', 'u-sam', -1, 'todo'), st('s43', 'p4', 2, 'Studio shoot', 'u-sam', 1, 'todo'), st('s44', 'p4', 3, 'Concepts', 'u-team', 20, 'todo'),
      st('t1', null, 0, 'Holiday promo reel', 'u-riley', 3, 'doing', '', null, { client_id: 'c3', type: 'Social', priority: 'high', checklist: [{ t: 'Pull best clips', done: true }, { t: 'Music', done: true }, { t: 'Captions', done: false }, { t: 'Export 9:16', done: false }], notes: 'Three 15-second cuts for Instagram and TikTok.' }),
      st('t2', null, 1, 'Monthly content calendar', 'u-sam', 0, 'approval', '', null, { client_id: 'c1', type: 'Social', stage_changed_at: H(130) }),
      st('t3', null, 2, 'Update the studio reel', 'u-riley', 9, 'todo', '', null, { type: 'Video', priority: 'low' }),
      st('t4', null, 3, 'Website case study: Spring Launch', 'u-team', -2, 'review', '', null, { client_id: 'c1', type: 'Design', stage_changed_at: H(110) }),
      st('t5', null, 4, 'Order backup drives', 'u-sam', 4, 'todo', '', null, { type: 'Admin', priority: 'medium' }),
      st('t6', null, 5, 'Founder Series ep. 2 thumbnails', 'u-team', -1, 'done', '', 18, { client_id: 'c2', type: 'Design' }),
      st('t7', null, 6, 'Acme menu board photos', 'u-sam', -9, 'done', '', 200, { client_id: 'c1', type: 'Photo' })
    ];
  }
  function seed() {
    var t = P.today(), D = function (n) { return P.addDays(t, n); }, H = function (h) { return new Date(Date.now() - h * 36e5).toISOString(); };
    var nx = nexusSeed(D, H);
    return Object.assign({
      profiles: [
        { id: 'u-team', email: 'you@lookatthismedia.example', full_name: 'Alex Carter', role: 'owner', client_id: null, active: true, permissions: {}, notify: { digest: true, urgent: true }, cal_token: 'preview-alex' },
        { id: 'u-sam', email: 'sam@lookatthismedia.example', full_name: 'Sam Rivera', role: 'team', client_id: null, active: true,
          permissions: { planner: 'edit', crm: 'edit', leads: 'edit', projects: 'edit', clients: 'edit', deliveries: 'edit', invoices: 'view', requests: 'edit', payouts: 'none', chat: 'edit' }, notify: { digest: true, urgent: true }, cal_token: 'preview-sam' },
        { id: 'u-riley', email: 'riley@lookatthismedia.example', full_name: 'Riley Brooks', role: 'team', client_id: null, active: true,
          permissions: { planner: 'edit', crm: 'view', leads: 'none', projects: 'view', clients: 'none', deliveries: 'edit', files: 'view', invoices: 'none', requests: 'view', payouts: 'none', chat: 'edit' }, notify: { digest: true, urgent: true }, cal_token: 'preview-riley' },
        { id: 'u-client', email: 'jordan@acmecoffee.example', full_name: 'Jordan Smith', role: 'client', client_id: 'c1', active: true, permissions: {} },
        { id: 'u-client2', email: 'priya@northside.example', full_name: 'Priya Shah', role: 'client', client_id: 'c2', active: true, permissions: { projects: 'view', deliveries: 'edit', invoices: 'none', messages: 'edit' } }
      ],
      clients: [
        { id: 'c1', name: 'Acme Coffee', contact_name: 'Jordan Smith', email: 'jordan@acmecoffee.example', phone: '', created_at: H(900) },
        { id: 'c2', name: 'Northside Clinic', contact_name: 'Priya Shah', email: 'priya@northside.example', phone: '', created_at: H(600) },
        { id: 'c3', name: 'Red Dirt Studio', contact_name: 'Marcus Lee', email: 'marcus@reddirt.example', phone: '', created_at: H(300) }
      ],
      inquiries: [
        { id: 'q1', created_at: H(3), name: 'Taylor Reed', email: 'taylor@brightpath.example', company: 'BrightPath', services: 'Photography', nonprofit: 'No', event_date: D(21), timeframe: 'Within 1 month', message: 'Headshots for 12 people at our office, ideally one afternoon.', sent_from: '/contact.html#photography', utm_source: 'instagram', status: 'new' },
        { id: 'q2', created_at: H(30), name: 'Ana Cruz', email: 'ana@harborfoods.example', company: 'Harbor Foods', services: 'Social Media', nonprofit: 'No', event_date: null, timeframe: 'As soon as possible', message: 'We are interested in the Growth plan.', sent_from: '/contact.html#social-growth', utm_source: '', status: 'new' },
        { id: 'q3', created_at: H(80), name: 'Chris Park', email: 'chris@okcfoundation.example', company: 'Community Foundation', services: 'Event coverage', nonprofit: 'Yes', event_date: D(40), timeframe: 'In 1 to 3 months', message: 'Annual gala, about 300 guests. Photo and a short recap film.', sent_from: '/contact.html#events', utm_source: '', status: 'proposal', in_crm: true },
        { id: 'q4', created_at: H(200), name: 'Dana Wells', email: 'dana@example.com', company: '', services: 'Podcasts', nonprofit: 'No', event_date: null, timeframe: 'Just exploring', message: 'Thinking about starting a show next year.', sent_from: '/podcasts.html', utm_source: '', status: 'contacted' }
      ],
      projects: [
        { stage_changed_at: H(72), id: 'p1', client_id: 'c1', title: 'Spring Launch', service: 'Media Production', stage: 'review', shoot_date: D(-8), location: 'Acme Coffee, Midtown', due_date: D(2), value: 1600 },
        { stage_changed_at: H(240), id: 'p2', client_id: 'c1', title: 'Team headshots', service: 'Photography', stage: 'booked', shoot_date: D(9), location: 'Acme Coffee HQ', due_date: D(16), value: 600 },
        { stage_changed_at: H(216), id: 'p3', client_id: 'c2', title: 'Founder Series', service: 'Podcasts', stage: 'editing', shoot_date: D(-4), location: 'Northside Clinic', due_date: D(5), value: 1200 },
        { stage_changed_at: H(30), id: 'p4', client_id: 'c3', title: 'New Identity', service: 'Brand Strategy', stage: 'shoot', shoot_date: D(1), location: 'Red Dirt Studio', due_date: D(30), value: 3200 },
        { stage_changed_at: H(24 * 34), id: 'p5', client_id: 'c1', title: 'Grand Opening', service: 'Photography', stage: 'delivered', shoot_date: D(-45), location: 'Acme Coffee, Midtown', due_date: D(-36), value: 900 }
      ],
      deliverables: [
        { id: 'd1', project_id: 'p1', client_id: 'c1', title: 'Event film (1:30)', kind: 'Film', url: 'https://example.com/acme-spring-film', video_url: 'sample-review.webm', version: 2, delivered_at: D(-1), status: 'ready', client_feedback: '' },
        { id: 'd2', project_id: 'p1', client_id: 'c1', title: 'Event photos (64)', kind: 'Photos', url: 'https://example.com/acme-spring-gallery', delivered_at: D(-3), status: 'approved', client_feedback: 'Love these.' },
        { id: 'd3', project_id: 'p3', client_id: 'c2', title: 'Episode 1 vertical clips', kind: 'Clips', url: 'https://example.com/founder-ep1-clips', delivered_at: D(-1), status: 'changes', client_feedback: 'Can the captions be larger?' },
        { id: 'd4', project_id: 'p5', client_id: 'c1', title: 'Opening night photos (48)', kind: 'Photos', url: 'https://example.com/acme-opening-gallery', delivered_at: D(-37), status: 'approved', client_feedback: '' }
      ],
      invoices: [
        { id: 'i1', client_id: 'c1', project_id: 'p1', number: 'LATM-1007', amount: 800, status: 'paid', issued_on: D(-30), due_on: D(-16), paid_on: D(-20), pay_url: '', kind: 'deposit', reminders: [], paid_via: 'Bank transfer' },
        { id: 'i2', client_id: 'c1', project_id: 'p1', number: 'LATM-1012', amount: 800, status: 'sent', issued_on: D(-2), due_on: D(12), paid_on: null, pay_url: '', kind: 'invoice', reminders: [], paid_via: '' },
        { id: 'i3', client_id: 'c2', project_id: 'p3', number: 'LATM-1010', amount: 1200, status: 'sent', issued_on: D(-20), due_on: D(-5), paid_on: null, pay_url: '', kind: 'invoice', reminders: [{ day: 3, at: H(48), to: 'priya@northside.example' }], paid_via: '' },
        { id: 'i4', client_id: 'c3', project_id: 'p4', number: 'LATM-1013', amount: 1600, status: 'draft', issued_on: null, due_on: null, paid_on: null, pay_url: '', kind: 'invoice', reminders: [], paid_via: '' }
      ],
      requests: [
        { id: 'r1', client_id: 'c1', project_id: 'p1', kind: 'message', body: 'Could we also get a 30-second cut for Instagram?', status: 'open', created_by: 'u-client', created_at: H(5) },
        { id: 'r2', client_id: 'c2', project_id: 'p3', kind: 'changes', body: 'Episode 1 vertical clips: Can the captions be larger?', status: 'open', created_by: 'u-x', created_at: H(20) },
        { id: 'r0', client_id: 'c1', project_id: 'p2', kind: 'message', body: 'For the headshots, should people bring a change of clothes?', status: 'done', created_by: 'u-client', created_at: H(52) }
      ],
      request_replies: [
        { id: 'rr1', request_id: 'r0', client_id: 'c1', body: 'Yes, one extra top is plenty. Solid colors work best, and we will have a mirror and lint roller on set.', from_client: false, author_id: 'u-sam', author_name: 'Sam Rivera', created_at: H(50) },
        { id: 'rr2', request_id: 'r0', client_id: 'c1', body: 'Perfect, I will let everyone know. Thanks!', from_client: true, author_id: 'u-client', author_name: 'Jordan Smith', created_at: H(49) }
      ],
      internal_notes: [],
      project_steps: stepSeed(D, H),
      studio_events: [
        { id: 'e1', kind: 'meeting', title: 'Monday team sync', date: D(-((new Date(t + 'T12:00:00').getDay() + 6) % 7)), time: '09:00', repeat: 'weekly', done: false, notes: '', created_by: 'u-team', created_at: H(900) },
        { id: 'e2', kind: 'meeting', title: 'Acme content review', date: D(1), time: '14:00', repeat: null, done: false, notes: 'Bring the content calendar', created_by: 'u-sam', created_at: H(40) },
        { id: 'e3', kind: 'followup', title: 'Send Red Dirt the moodboard', date: D(0), time: null, repeat: null, done: false, notes: '', created_by: 'u-team', created_at: H(30) },
        { id: 'e4', kind: 'followup', title: 'Ask Northside for brand fonts', date: D(-1), time: null, repeat: null, done: false, notes: '', created_by: 'u-riley', created_at: H(30) },
        { id: 'e5', kind: 'meeting', title: 'Founder Series record day', date: D(4), time: '10:30', repeat: null, done: false, notes: '', created_by: 'u-team', created_at: H(30) }
      ],
      task_comments: [
        { id: 'tc1', task_id: 's33', user_id: 'u-riley', body: 'Captions are done except the brand font. I emailed Priya yesterday.', created_at: H(20) },
        { id: 'tc2', task_id: 's33', user_id: 'u-team', body: 'Thanks. I will call her this afternoon.', created_at: H(6) },
        { id: 'tc3', task_id: 't1', user_id: 'u-sam', body: 'Use the slow-motion pour shots, the client loved them.', created_at: H(26) }
      ],
      task_activity: [
        { id: 'ta1', task_id: 's33', user_id: 'u-riley', text: 'Moved to Stuck: Waiting on the brand font files from Northside', created_at: H(28) },
        { id: 'ta2', task_id: 's13', user_id: 'u-riley', text: 'Moved to Done', created_at: H(90) },
        { id: 'ta3', task_id: 't2', user_id: 'u-sam', text: 'Moved to Client approval', created_at: H(130) },
        { id: 'ta4', task_id: 't1', user_id: 'u-team', text: 'Assigned to Riley Brooks', created_at: H(50) },
        { id: 'ta5', task_id: 't6', user_id: 'u-team', text: 'Moved to Done', created_at: H(18) },
        { id: 'ta6', task_id: 't4', user_id: 'u-team', text: 'Moved to Review', created_at: H(110) }
      ],
      task_templates: [
        { id: 'tt1', name: 'Short-form reel', title: 'Reel edit', type: 'Social', priority: 'medium', checklist: [{ t: 'Pull selects', done: false }, { t: 'Music', done: false }, { t: 'Captions', done: false }, { t: 'Export 9:16', done: false }], notes: '', created_by: 'u-team', created_at: H(500) },
        { id: 'tt2', name: 'Headshot retouch batch', title: 'Retouch headshots', type: 'Photo', priority: 'medium', checklist: [{ t: 'Cull', done: false }, { t: 'Skin and stray hairs', done: false }, { t: 'Crop 4:5 and 1:1', done: false }], notes: '', created_by: 'u-team', created_at: H(500) }
      ],
      planner_items: [
        { id: 'pi1', user_id: 'u-team', title: 'Send BrightPath a headshot quote', date: D(0), done: false, created_at: H(20) },
        { id: 'pi2', user_id: 'u-team', title: 'Charge camera batteries for Red Dirt', date: D(1), done: false, created_at: H(20) },
        { id: 'pi3', user_id: 'u-team', title: 'Book a second shooter for the gala', date: D(-2), done: false, created_at: H(60) },
        { id: 'pi4', user_id: 'u-sam', title: 'Scout the Red Dirt studio light', date: D(0), done: false, created_at: H(20) }
      ],
      planner_notes: [
        { id: 'pn1', from_id: 'u-sam', to_id: 'u-team', body: 'Acme asked if we can shoot the headshots on a Friday instead. I said I would check with you.', related: 'Team headshots', read: false, created_at: H(2) },
        { id: 'pn2', from_id: 'u-riley', to_id: 'u-team', body: 'Spring Launch film is exported. Captions double-checked.', related: '', read: true, created_at: H(22) }
      ],
      crm_store: crmStoreSeed(D), crm_records: crmRecordSeed(D),
      crm_email_log: [
        { id: 'em1', user_id: 'u-team', gmail_id: 'demo-1', direction: 'out', contact_email: 'chris@okcfoundation.example', contact_name: 'Chris Park', subject: 'Your gala proposal', snippet: 'Hi Chris, here is the proposal for the gala, with the honoree film as an add-on.', sent_at: H(140) },
        { id: 'em2', user_id: 'u-team', gmail_id: 'demo-2', direction: 'in', contact_email: 'chris@okcfoundation.example', contact_name: 'Chris Park', subject: 'Re: Your gala proposal', snippet: 'Thanks! The board meets Thursday. Can the honoree film be 2 minutes?', sent_at: H(30) },
        { id: 'em3', user_id: 'u-sam', gmail_id: 'demo-3', direction: 'out', contact_email: 'taylor@brightpath.example', contact_name: 'Taylor Reed', subject: 'Headshot samples', snippet: 'Hi Taylor, a few recent team headshots so you can see the style.', sent_at: H(52) }
      ],
      nexus_devices: nx.devices, nexus_projects: nx.projects, nexus_checkouts: nx.checkouts, nexus_drives: nx.drives, nexus_health: nx.health, nexus_commands: nx.commands,
      ai_config: [{ id: 1, enabled: false, provider: 'anthropic', model: '', base_url: '', features: { ask: true, brief: true, sales: true, team: true, watch: true, drafts: true }, monthly_token_limit: 2000000, watch_daily: false, updated_at: H(900) }],
      ai_insights: [], ai_log: [],
      chat_channels: [
        { id: 'ch-general', name: 'general', topic: 'Everything the whole team should see', members: null, created_by: 'u-team', created_at: H(900) },
        { id: 'ch-shoots', name: 'shoots', topic: 'Call times, gear and locations', members: null, created_by: 'u-team', created_at: H(900) },
        { id: 'ch-edits', name: 'edits', topic: 'Cuts, reviews and client notes', members: null, created_by: 'u-team', created_at: H(900) },
        { id: 'ch-ai', name: 'ai', topic: 'Daily watch reports from the AI', members: null, created_by: 'u-team', created_at: H(900) },
        { id: 'ch-leads', name: 'leadership', topic: 'Pricing and pay. Owner and invited people only', members: ['u-team', 'u-sam'], created_by: 'u-team', created_at: H(900) }
      ],
      chat_messages: [
        { id: 'm1', channel_id: 'ch-general', user_id: 'u-team', body: 'Morning team. Two new leads came in overnight, BrightPath headshots and Harbor Foods social. I will reply to both by noon.', created_at: H(27) },
        { id: 'm2', channel_id: 'ch-general', user_id: 'u-sam', body: 'Nice. I can take the BrightPath call if you want, I know their office.', created_at: H(26.8) },
        { id: 'm3', channel_id: 'ch-general', user_id: 'u-team', body: '@Sam yes please, thank you.', created_at: H(26.7) },
        { id: 'm4', channel_id: 'ch-general', user_id: 'u-riley', body: 'Spring Launch film is uploaded for Acme to review. Link is in Deliveries.', created_at: H(4) },
        { id: 'm5', channel_id: 'ch-general', user_id: 'u-team', body: 'Great work Riley. Jordan already asked for a 30-second cut for Instagram, it is in Requests.', created_at: H(3.6) },
        { id: 'm6', channel_id: 'ch-shoots', user_id: 'u-sam', body: 'Red Dirt Studio tomorrow: call time 9:00, load-in through the side door. Bringing the two-light kit and the gimbal.', created_at: H(6) },
        { id: 'm7', channel_id: 'ch-shoots', user_id: 'u-team', body: 'Parking is on the street, meters are free before 10.', created_at: H(5.5) },
        { id: 'm8', channel_id: 'ch-edits', user_id: 'u-riley', body: 'Northside wants bigger captions on the Episode 1 clips. Bumping to 64px and re-exporting tonight.', created_at: H(19) },
        { id: 'm9', channel_id: 'ch-edits', user_id: 'u-sam', body: 'Use the bold weight too, it reads better on phones. Reference: https://example.com/caption-guide', created_at: H(18.5) },
        { id: 'm10', channel_id: 'ch-leads', user_id: 'u-team', body: 'Thinking about raising the half-day rate after the new year. Let us talk Friday.', created_at: H(30) }
      ],
      payout_config: [],
      payout_jobs: [
        { id: 'j1', project_id: 'p1', date: D(-26), client: 'Acme Coffee', revenue: 1600, crew: 575, paid: false, paid_at: null, payload: { pkg: 'we', pkgName: 'Whole Event', dur: 1, tier: 'list', lines: [{ who: 'Alex Carter', label: 'Half-day call · L2', amount: 200 }, { who: 'Sam Rivera', label: 'Half-day call · L2', amount: 200 }, { who: 'Sam Rivera', label: 'Speaker / highlight film · L2', amount: 175 }] } },
        { id: 'j2', project_id: 'p3', date: D(-4), client: 'Northside Clinic', revenue: 1200, crew: 475, paid: false, paid_at: null, payload: { pkg: 'pod', pkgName: 'Podcast', dur: 2, tier: 'list', lines: [{ who: 'Alex Carter', label: 'Half-day call · L2', amount: 200 }, { who: 'Sam Rivera', label: 'Content day edit · L2', amount: 275 }] } }
      ]
    }, opsSeed(D, H));
  }
  /* Shoots, gear, crew, reviews, social content, proposals, expenses, notifications and billing settings */
  function opsSeed(D, H) {
    function dl(id, pid, step, slot, title, url, h) { return { id: id, project_id: pid, step_id: step, to_step: null, slot: slot, title: title, url: url, note: '', created_by: 'u-team', created_at: H(h) }; }
    function cm(id, name, uid, free, skills, email, phone) { return { id: id, name: name, user_id: uid, freelancer: free, skills: skills, email: email || '', phone: phone || '', active: true, created_at: H(900) }; }
    function g(id, name, cat, serial, status, notes) { return { id: id, name: name, category: cat, serial: serial || '', status: status || 'ok', notes: notes || '', created_at: H(900) }; }
    function gb(id, gear, shoot, from, to, notes) { return { id: id, gear_id: gear, shoot_id: shoot, date_from: D(from), date_to: D(to), packed: false, returned: false, notes: notes || '', created_by: 'u-team', created_at: H(40) }; }
    function sl(list) { return list.map(function (t) { return { t: t, done: false }; }); }
    function cp(id, client, platform, day, time, caption, status, note, media) { return { id: id, client_id: client, platform: platform, publish_on: D(day), publish_time: time, caption: caption, media_url: media || '', notes: '', status: status, client_note: note || '', created_by: 'u-sam', created_at: H(100), updated_at: H(20) }; }
    function n(id, kind, title, body, link, hrs, read, urgent) { return { id: id, user_id: 'u-team', kind: kind, title: title, body: body || '', link: link || '', urgent: !!urgent, read: !!read, emailed: false, created_at: H(hrs) }; }
    return {
      crew_members: [
        cm('cm1', 'Alex Carter', 'u-team', false, 'Director, camera', 'you@lookatthismedia.example'), cm('cm2', 'Sam Rivera', 'u-sam', false, 'Producer, photo, camera', 'sam@lookatthismedia.example'),
        cm('cm3', 'Riley Brooks', 'u-riley', false, 'Editor, color', 'riley@lookatthismedia.example'), cm('cm4', 'Jamie Cole', null, true, 'Second shooter, photo', 'jamie@example.com', '405-555-0170'),
        cm('cm5', 'Morgan Hale', null, true, 'Audio, podcast tech', 'morgan@example.com', '405-555-0133'), cm('cm6', 'Casey Lin', null, true, 'Hair and makeup', 'casey@example.com', '405-555-0122')
      ],
      crew_rates: [
        { crew_id: 'cm1', day_rate: 350, half_rate: 200, notes: '', updated_at: H(500) }, { crew_id: 'cm2', day_rate: 350, half_rate: 200, notes: '', updated_at: H(500) },
        { crew_id: 'cm3', day_rate: 300, half_rate: 175, notes: 'Edit days', updated_at: H(500) }, { crew_id: 'cm4', day_rate: 450, half_rate: 275, notes: 'Brings own A7 IV', updated_at: H(500) },
        { crew_id: 'cm5', day_rate: 400, half_rate: 250, notes: '', updated_at: H(500) }, { crew_id: 'cm6', day_rate: 350, half_rate: 200, notes: '', updated_at: H(500) }
      ],
      availability: [
        { id: 'av1', crew_id: 'cm4', date: D(2), status: 'busy', note: 'Wedding', created_by: 'u-team', created_at: H(50) }, { id: 'av2', crew_id: 'cm4', date: D(3), status: 'tentative', note: '', created_by: 'u-team', created_at: H(50) },
        { id: 'av3', crew_id: 'cm5', date: D(4), status: 'available', note: '', created_by: 'u-team', created_at: H(50) }, { id: 'av4', crew_id: 'cm2', date: D(6), status: 'busy', note: 'Dentist', created_by: 'u-sam', created_at: H(50) },
        { id: 'av5', crew_id: 'cm3', date: D(10), status: 'busy', note: 'Out of town', created_by: 'u-riley', created_at: H(50) }, { id: 'av6', crew_id: 'cm3', date: D(11), status: 'busy', note: 'Out of town', created_by: 'u-riley', created_at: H(50) },
        { id: 'av7', crew_id: 'cm6', date: D(9), status: 'available', note: '', created_by: 'u-team', created_at: H(50) }
      ],
      shoots: [
        { id: 'sh1', project_id: 'p4', title: 'New Identity · studio shoot', date: D(1), call_time: '09:00', wrap_time: '15:00', location: 'Red Dirt Studio', address: '1 NE 3rd St, Oklahoma City, OK', parking: 'Street parking; meters are free before 10. Load in through the side door.', notes: 'Marcus wants the brick wall in the founder portrait.', client_contact: 'Marcus Lee', client_phone: '405-555-0188', crew: ['cm2', 'cm4'],
          shot_list: sl(['Founder portrait on the brick wall', 'Team at work, wide', 'Hands and tools, details', 'Product on the bench', 'Logo wall']), run_of_show: [{ time: '09:00', what: 'Call. Load in, build the two-light set' }, { time: '10:00', what: 'Founder portraits' }, { time: '12:00', what: 'Lunch' }, { time: '13:00', what: 'Team and detail shots' }, { time: '15:00', what: 'Wrap and strike' }], status: 'confirmed', created_by: 'u-team', created_at: H(80) },
        { id: 'sh2', project_id: 'p3', title: 'Founder Series · record day', date: D(4), call_time: '10:00', wrap_time: '14:00', location: 'Northside Clinic', address: '2200 N Classen Blvd, Oklahoma City, OK', parking: 'Visitor lot by the east entrance.', notes: 'Two episodes back to back. Quiet room on the 2nd floor.', client_contact: 'Priya Shah', client_phone: '405-555-0144', crew: ['cm1', 'cm5'],
          shot_list: sl(['Three-camera set: wide plus two singles', 'Room tone, 30 seconds', 'B-roll: hallway and front desk', 'Vertical intro from each host']), run_of_show: [{ time: '10:00', what: 'Call and set up' }, { time: '11:00', what: 'Episode 3' }, { time: '12:15', what: 'Episode 4' }, { time: '13:30', what: 'B-roll and strike' }], status: 'planned', created_by: 'u-team', created_at: H(60) },
        { id: 'sh3', project_id: 'p2', title: 'Team headshots · Acme', date: D(9), call_time: '12:30', wrap_time: '16:30', location: 'Acme Coffee HQ', address: '800 W Main St, Oklahoma City, OK', parking: 'Back lot.', notes: '12 people, 10 minutes each.', client_contact: 'Jordan Smith', client_phone: '405-555-0101', crew: ['cm2', 'cm6'],
          shot_list: sl(['Gray backdrop, 4:5 and 1:1', 'One relaxed shot per person by the window', 'Group photo']), run_of_show: [{ time: '12:30', what: 'Call, set backdrop and lights' }, { time: '13:15', what: 'Headshots, 10 minutes each' }, { time: '16:00', what: 'Group photo, then strike' }], status: 'planned', created_by: 'u-sam', created_at: H(60) }
      ],
      gear: [
        g('g1', 'Sony FX3 · A', 'Camera', 'FX3-4412'), g('g2', 'Sony FX3 · B', 'Camera', 'FX3-4419'), g('g3', 'Sony A7 IV', 'Camera', 'A74-2290'), g('g4', 'Sony 24-70mm f/2.8 GM II', 'Lens', '24G-1180'),
        g('g5', 'Godox AD200 pair', 'Lighting', ''), g('g6', 'Aputure 300d kit', 'Lighting', ''), g('g7', 'Rode Wireless PRO', 'Audio', 'RWP-8812'), g('g8', 'Shure SM7B ×3', 'Audio', ''),
        g('g9', 'Rodecaster Pro II', 'Audio', 'RCP-1022', 'repair', 'Channel 3 crackles. At the shop until next week.'), g('g10', 'DJI RS 3 gimbal', 'Support', '')
      ],
      gear_bookings: [
        gb('gb1', 'g1', 'sh1', 1, 1), gb('gb2', 'g3', 'sh1', 1, 1), gb('gb3', 'g5', 'sh1', 1, 1), gb('gb4', 'g10', 'sh1', 1, 1),
        gb('gb5', 'g1', 'sh2', 4, 4), gb('gb6', 'g2', 'sh2', 4, 4), gb('gb7', 'g8', 'sh2', 4, 4), gb('gb8', 'g9', 'sh2', 4, 4), gb('gb9', 'g7', 'sh2', 4, 4),
        gb('gb10', 'g3', 'sh3', 9, 9), gb('gb11', 'g5', 'sh3', 9, 9), gb('gb12', 'g3', null, 8, 10, 'Lent to Jamie for a wedding')
      ],
      review_comments: [
        { id: 'rc1', deliverable_id: 'd1', client_id: 'c1', version: 1, t: 4, body: 'Can we open on the latte art shot instead?', author_id: 'u-client', author_name: 'Jordan Smith', from_client: true, resolved: true, created_at: H(70) },
        { id: 'rc2', deliverable_id: 'd1', client_id: 'c1', version: 2, t: 9, body: 'Logo looks a little small here.', author_id: 'u-client', author_name: 'Jordan Smith', from_client: true, resolved: false, created_at: H(2) },
        { id: 'rc3', deliverable_id: 'd1', client_id: 'c1', version: 2, t: 15, body: 'Music swell lands here. Keep it.', author_id: 'u-riley', author_name: 'Riley Brooks', from_client: false, resolved: false, created_at: H(20) }
      ],
      content_posts: [
        cp('cp1', 'c1', 'Instagram', -2, '08:00', 'Fall menu is here. Maple oat latte, cold foam, all of it. ☕', 'posted'),
        cp('cp2', 'c1', 'Instagram', 1, '08:00', 'Meet Dani, our head roaster. 12 years, 4 countries, one perfect medium roast.', 'approved'),
        cp('cp3', 'c1', 'TikTok', 3, '12:00', 'POV: you ordered the maple oat latte. 30 seconds behind the bar.', 'review'),
        cp('cp4', 'c1', 'Instagram', 5, '17:30', 'Saturday cupping class, 10 AM. Six seats left. Link in bio.', 'review'),
        cp('cp5', 'c1', 'Facebook', 7, '09:00', 'New weekend hours: open until 6 on Saturdays.', 'draft'),
        cp('cp6', 'c1', 'TikTok', 10, '12:00', 'The pour. In slow motion. That is it, that is the post.', 'changes', 'Use the slow-motion pour from the Spring Launch shoot instead.'),
        cp('cp7', 'c3', 'Instagram', 6, '11:00', 'Something new is coming to Red Dirt Studio.', 'draft')
      ],
      proposals: [
        { id: 'pr1', number: 'P-1001', client_id: null, inquiry_id: 'q3', contact_name: 'Chris Park', contact_email: 'chris@okcfoundation.example', company: 'Community Foundation', title: 'Annual gala coverage', service: 'Event coverage',
          items: [{ label: 'Event photography, 4 hours', amount: 1600 }, { label: '90-second recap film', amount: 1800 }, { label: 'Speaker film for the honoree', amount: 400 }], total: 3800, deposit_pct: 50, shoot_date: D(40), valid_until: D(14),
          terms: '', notes: 'Chris asked about adding a photo booth. Quote separately if they want it.', status: 'sent', token: 'demo-gala', signed_name: null, signed_at: null, signature: null, project_id: null, deposit_invoice_id: null, created_by: 'u-team', created_at: H(80) },
        { id: 'pr2', number: 'P-1002', client_id: null, inquiry_id: 'q1', contact_name: 'Taylor Reed', contact_email: 'taylor@brightpath.example', company: 'BrightPath', title: 'Team headshots', service: 'Photography',
          items: [{ label: 'Team headshots, half day (up to 12 people)', amount: 600 }, { label: 'Four extra retouched images', amount: 120 }], total: 720, deposit_pct: 50, shoot_date: D(21), valid_until: D(21),
          terms: '', notes: '', status: 'draft', token: 'demo-brightpath', signed_name: null, signed_at: null, signature: null, project_id: null, deposit_invoice_id: null, created_by: 'u-sam', created_at: H(2) }
      ],
      expenses: [
        { id: 'x1', project_id: 'p1', date: D(-9), label: 'Studio rental, half day', category: 'Location', amount: 250, created_by: 'u-team', created_at: H(200) },
        { id: 'x2', project_id: 'p1', date: D(-6), label: 'Music license', category: 'Licensing', amount: 49, created_by: 'u-team', created_at: H(150) },
        { id: 'x3', project_id: 'p3', date: D(-4), label: 'Extra mic rental', category: 'Gear rental', amount: 60, created_by: 'u-team', created_at: H(100) },
        { id: 'x4', project_id: 'p4', date: D(-1), label: 'Backdrop paper', category: 'Supplies', amount: 85, created_by: 'u-team', created_at: H(20) }
      ],
      notifications: [
        n('n1', 'review', 'Acme Coffee left a note at 0:09', 'Logo looks a little small here.', '#deliveries', 2, false),
        n('n2', 'lead', 'New lead: Taylor Reed · BrightPath', 'Photography', '#leads', 3, false),
        n('n3', 'content', 'Acme Coffee wants changes to a TikTok post', 'Use the slow-motion pour from the Spring Launch shoot instead.', '#content', 6, false, true),
        n('n4', 'request', 'Northside Clinic asked for changes', 'Episode 1 vertical clips: Can the captions be larger?', '#requests', 20, true, true),
        n('n5', 'paid', 'Acme Coffee paid LATM-1007', '$800.00 via Bank transfer', '#invoices', 480, true)
      ],
      drive_links: [
        dl('dl1', null, null, 'shortcut', 'Brand kits (every client)', 'https://drive.google.com/drive/folders/sample-brand-kits', 900),
        dl('dl2', null, null, 'shortcut', 'Proposal and contract templates', 'https://drive.google.com/drive/folders/sample-templates', 900),
        dl('dl3', null, null, 'shortcut', 'Shot list template', 'https://docs.google.com/document/d/sample-shot-list-template/edit', 880),
        dl('dl4', null, null, 'shortcut', 'Crew sheet and rates', 'https://docs.google.com/spreadsheets/d/sample-crew-sheet/edit', 870),
        dl('dl5', null, null, 'shortcut', 'Music library (licensed)', 'https://drive.google.com/drive/folders/sample-music', 860),
        dl('dl6', null, null, 'shortcut', 'Editing presets and LUTs', 'https://drive.google.com/drive/folders/sample-luts', 850),
        dl('dl10', 'p1', null, 'root', 'Acme Coffee · Spring Launch', 'https://drive.google.com/drive/folders/sample-acme-spring', 400),
        dl('dl11', 'p1', null, 'raw', '01 Raw', 'https://drive.google.com/drive/folders/sample-acme-spring-raw', 400),
        dl('dl12', 'p1', null, 'selects', '02 Selects', 'https://drive.google.com/drive/folders/sample-acme-spring-selects', 400),
        dl('dl13', 'p1', null, 'edit', '03 Project files', 'https://drive.google.com/drive/folders/sample-acme-spring-edit', 400),
        dl('dl14', 'p1', null, 'exports', '04 Exports', 'https://drive.google.com/drive/folders/sample-acme-spring-exports', 400),
        Object.assign(dl('dl15', 'p1', 's13', 'handoff', 'Rough cut v2', 'https://drive.google.com/file/d/sample-spring-rough-v2/view', 90), { to_step: 's14', note: 'Music is a temp track. The licensed one goes in v3.', created_by: 'u-riley' }),
        Object.assign(dl('dl16', 'p1', 's12', 'handoff', 'Shoot footage', 'https://drive.google.com/drive/folders/sample-acme-spring-raw', 190), { to_step: 's13', note: 'Both cameras plus the lav audio are in 01 Raw. The pour shots are clip A012 onward.', created_by: 'u-sam' }),
        dl('dl20', 'p3', null, 'root', 'Northside Clinic · Founder Series', 'https://drive.google.com/drive/folders/sample-northside-founder', 300),
        dl('dl21', 'p3', null, 'raw', '01 Raw', 'https://drive.google.com/drive/folders/sample-northside-raw', 300),
        dl('dl22', 'p3', null, 'edit', '03 Project files', 'https://drive.google.com/drive/folders/sample-northside-edit', 300),
        Object.assign(dl('dl23', 'p3', 's31', 'handoff', 'Episode 4 audio and cameras', 'https://drive.google.com/drive/folders/sample-northside-ep4', 100), { to_step: 's32', note: 'Audio is synced. Cam B drops out at 31:20, use cam A there.', created_by: 'u-sam' }),
        Object.assign(dl('dl24', 'p3', 's33', '', 'Northside brand guide', 'https://docs.google.com/document/d/sample-northside-brand/edit', 40), { created_by: 'u-riley' }),
        dl('dl30', 'p4', null, 'root', 'Red Dirt Studio · New Identity', 'https://drive.google.com/drive/folders/sample-reddirt-identity', 150),
        Object.assign(dl('dl31', 'p4', 's41', 'handoff', 'Discovery call notes', 'https://docs.google.com/document/d/sample-reddirt-discovery/edit', 150), { to_step: 's42', note: 'They want warm, film-like color. Moodboard is on page 2.', created_by: 'u-team' })
      ],
      biz_settings: [{ id: 1, default_pay_url: '', pay_note: 'Card or bank transfer. Payments go to our Bluevine business account.', online_pay: false, reminders_on: false, reminder_days: [3, 7, 14], deposit_pct: 50,
        terms: 'A deposit books your date and is not refundable within 14 days of the shoot. The balance is due on delivery. One round of revisions is included; more are billed hourly. You may use the finished work for any purpose; we may show it in our portfolio unless you ask us not to. Either side can cancel in writing; work done to that point is billed.', updated_at: H(900) }]
    };
  }
  /* Demo CRM records, in the CRM's own shapes, so the CRM and My Day tell the same story. */
  /* the sample CRM, split like the live one: busy lists as records, the rest whole */
  function crmStoreSeed(D) { return crmSeed(D).filter(function (r) { return !P.CRM_RECORD_KEYS[r.key]; }).concat([{ id: 'kv-migrated', key: 'recordsMigrated', value: Object.keys(P.CRM_RECORD_KEYS) }]); }
  function crmRecordSeed(D) { var out = []; crmSeed(D).forEach(function (r) { if (P.CRM_RECORD_KEYS[r.key] && Array.isArray(r.value)) r.value.forEach(function (x, i) { out.push({ key: r.key, rec_id: String(x.id != null ? x.id : 'i' + i), data: x, pos: i }); }); }); return out; }
  function crmSeed(D) {
    var T = function (id, title, contact, due, pr, status, who, tag, subs) { return { id: id, title: title, description: '', contact: contact, due: due, priority: pr, done: status === 'done', status: status, assignee: who, createdBy: 'Alex Carter', projectTag: tag, projectColor: '#356E5C', isClientFacing: false, subtasks: subs || [], createdAt: D(-6), statusHistory: [{ status: status, at: D(-6) }], comments: [] }; };
    return [
      { id: 'kv-contacts', key: 'contacts', value: [
        { id: 1, name: 'Jordan Smith', company: 'Acme Coffee', email: 'jordan@acmecoffee.example', phone: '405-555-0101', status: 'Customer', tags: ['Retail', 'Repeat'], score: 88, lastContact: D(-3), interactions: 14, leadSource: 'Referral', contactFrequency: 'bi-weekly' },
        { id: 2, name: 'Priya Shah', company: 'Northside Clinic', email: 'priya@northside.example', phone: '405-555-0144', status: 'Customer', tags: ['Healthcare'], score: 76, lastContact: D(-16), interactions: 9, leadSource: 'Organic Search', contactFrequency: 'weekly' },
        { id: 3, name: 'Marcus Lee', company: 'Red Dirt Studio', email: 'marcus@reddirt.example', phone: '405-555-0188', status: 'Customer', tags: ['Creative'], score: 81, lastContact: D(-1), interactions: 7, leadSource: 'Event', contactFrequency: 'weekly' },
        { id: 4, name: 'Taylor Reed', company: 'BrightPath', email: 'taylor@brightpath.example', phone: '', status: 'Lead', tags: ['Headshots'], score: 64, lastContact: D(-8), interactions: 2, leadSource: 'Social Media', contactFrequency: 'weekly' },
        { id: 5, name: 'Chris Park', company: 'Community Foundation', email: 'chris@okcfoundation.example', phone: '', status: 'Prospect', tags: ['Nonprofit', 'Gala'], score: 72, lastContact: D(-12), interactions: 4, leadSource: 'Referral', contactFrequency: 'weekly' },
        { id: 6, name: 'Ana Cruz', company: 'Harbor Foods', email: 'ana@harborfoods.example', phone: '', status: 'Lead', tags: ['Social'], score: 58, lastContact: D(-1), interactions: 1, leadSource: 'Organic Search', contactFrequency: 'monthly' },
        { id: 7, name: 'Lena Ortiz', company: 'Prairie Bakery', email: 'lena@prairiebakery.example', phone: '', status: 'Customer', tags: ['Food'], score: 79, lastContact: D(-21), interactions: 11, leadSource: 'Referral', contactFrequency: 'monthly' },
        { id: 8, name: 'Devon Hall', company: 'OKC Runners Club', email: 'devon@okcrunners.example', phone: '', status: 'Customer', tags: ['Events'], score: 70, lastContact: D(-45), interactions: 6, leadSource: 'Event', contactFrequency: 'quarterly' },
        { id: 9, name: 'Sara Kim', company: 'Kim Dental', email: 'sara@kimdental.example', phone: '', status: 'Customer', tags: ['Healthcare'], score: 66, lastContact: D(-18), interactions: 5, leadSource: 'Organic Search', contactFrequency: 'monthly' }
      ] },
      { id: 'kv-deals', key: 'deals', value: [
        { id: 1, title: 'Community Foundation · Gala coverage', contact: 'Chris Park', value: 3800, stage: 'Proposal', probability: 60, closeDate: D(5), daysInStage: 6, health: 'good', ownerId: 'u-team', leadSource: 'Referral', nextStep: 'Call Chris about the honoree film', nextStepDue: D(0) },
        { id: 2, title: 'BrightPath · Team headshots', contact: 'Taylor Reed', value: 1800, stage: 'Qualified', probability: 40, closeDate: D(12), daysInStage: 2, health: 'good', ownerId: 'u-sam', leadSource: 'Social Media', nextStep: 'Send headshot samples and two dates', nextStepDue: D(2) },
        { id: 3, title: 'Harbor Foods · Social Growth plan', contact: 'Ana Cruz', value: 1500, stage: 'Lead', probability: 20, closeDate: D(20), daysInStage: 1, health: 'good', ownerId: 'u-team', leadSource: 'Organic Search' },
        { id: 4, title: 'Acme Coffee · Summer campaign', contact: 'Jordan Smith', value: 6400, stage: 'Negotiation', probability: 75, closeDate: D(3), daysInStage: 9, health: 'at-risk', ownerId: 'u-team', leadSource: 'Referral', nextStep: 'Revise scope to fit the $6k budget', nextStepDue: D(-2) },
        { id: 5, title: 'Red Dirt Studio · New Identity', contact: 'Marcus Lee', value: 3200, stage: 'Closed Won', probability: 100, closeDate: D(-10), daysInStage: 0, health: 'good', ownerId: 'u-sam', leadSource: 'Event', service: 'Brand Strategy', stageChangedAt: D(-10), createdAt: D(-24) },
        { id: 6, title: 'Acme Coffee · Spring Launch film', contact: 'Jordan Smith', value: 1600, stage: 'Closed Won', probability: 100, closeDate: D(-40), stageChangedAt: D(-40), createdAt: D(-55), daysInStage: 0, health: 'good', ownerId: 'u-team', leadSource: 'Referral', service: 'Media Production' },
        { id: 7, title: 'Acme Coffee · Launch event photos', contact: 'Jordan Smith', value: 600, stage: 'Closed Won', probability: 100, closeDate: D(-38), stageChangedAt: D(-38), createdAt: D(-50), daysInStage: 0, health: 'good', ownerId: 'u-sam', leadSource: 'Referral', service: 'Photography' },
        { id: 8, title: 'Northside Clinic · Founder Series podcast', contact: 'Priya Shah', value: 1200, stage: 'Closed Won', probability: 100, closeDate: D(-30), stageChangedAt: D(-30), createdAt: D(-44), daysInStage: 0, health: 'good', ownerId: 'u-team', leadSource: 'Organic Search', service: 'Podcasts' },
        { id: 9, title: 'Northside Clinic · Staff headshots', contact: 'Priya Shah', value: 600, stage: 'Closed Won', probability: 100, closeDate: D(-120), stageChangedAt: D(-120), createdAt: D(-130), daysInStage: 0, health: 'good', ownerId: 'u-sam', leadSource: 'Organic Search', service: 'Photography' },
        { id: 10, title: 'Prairie Bakery · Launch video', contact: 'Lena Ortiz', value: 1300, stage: 'Closed Won', probability: 100, closeDate: D(-90), stageChangedAt: D(-90), createdAt: D(-104), daysInStage: 0, health: 'good', ownerId: 'u-team', leadSource: 'Referral', service: 'Media Production' },
        { id: 11, title: 'Prairie Bakery · Social Starter (3 months)', contact: 'Lena Ortiz', value: 1650, stage: 'Closed Won', probability: 100, closeDate: D(-70), stageChangedAt: D(-70), createdAt: D(-78), daysInStage: 0, health: 'good', ownerId: 'u-sam', leadSource: 'Referral', service: 'Social Media' },
        { id: 12, title: 'OKC Runners Club · Race recap film', contact: 'Devon Hall', value: 750, stage: 'Closed Won', probability: 100, closeDate: D(-60), stageChangedAt: D(-60), createdAt: D(-70), daysInStage: 0, health: 'good', ownerId: 'u-team', leadSource: 'Event', service: 'Media Production' },
        { id: 13, title: 'OKC Runners Club · Race photography', contact: 'Devon Hall', value: 500, stage: 'Closed Won', probability: 100, closeDate: D(-60), stageChangedAt: D(-60), createdAt: D(-70), daysInStage: 0, health: 'good', ownerId: 'u-sam', leadSource: 'Event', service: 'Photography' },
        { id: 14, title: 'Kim Dental · Team headshots', contact: 'Sara Kim', value: 600, stage: 'Closed Won', probability: 100, closeDate: D(-45), stageChangedAt: D(-45), createdAt: D(-52), daysInStage: 0, health: 'good', ownerId: 'u-sam', leadSource: 'Organic Search', service: 'Photography' },
        { id: 15, title: 'Kim Dental · Social Growth', contact: 'Sara Kim', value: 950, stage: 'Closed Lost', probability: 0, closeDate: D(-20), stageChangedAt: D(-20), createdAt: D(-30), daysInStage: 0, health: 'good', ownerId: 'u-team', leadSource: 'Organic Search', service: 'Social Media' },
        { id: 16, title: 'Harbor Foods · Brand film', contact: 'Ana Cruz', value: 1300, stage: 'Closed Lost', probability: 0, closeDate: D(-15), stageChangedAt: D(-15), createdAt: D(-35), daysInStage: 0, health: 'good', ownerId: 'u-team', leadSource: 'Organic Search', service: 'Media Production' }
      ] },
      { id: 'kv-tasks', key: 'tasks', value: [
        T(1, 'Send gala proposal to Chris', 'Chris Park', D(0), 'High', 'in-progress', 'Alex Carter', 'Sales', [{ id: 1, title: 'Price photo + recap film', done: true }, { id: 2, title: 'Attach sample reel', done: false }]),
        T(2, 'Follow up on Summer campaign terms', 'Jordan Smith', D(-1), 'High', 'todo', 'Alex Carter', 'Sales'),
        T(3, 'Call Taylor about headshot dates', 'Taylor Reed', D(0), 'Medium', 'todo', 'Sam Rivera', 'Sales'),
        T(4, 'Draft Harbor Foods content calendar', 'Ana Cruz', D(2), 'Medium', 'todo', 'Alex Carter', 'Social'),
        T(5, 'Export Founder Series ep. 2 clips', 'Priya Shah', D(1), 'Medium', 'in-progress', 'Riley Brooks', 'Edit'),
        T(6, 'Color pass on Spring Launch film', 'Jordan Smith', D(-3), 'Low', 'done', 'Riley Brooks', 'Edit')
      ] },
      { id: 'kv-meetings', key: 'meetings', value: [
        { id: 1, title: 'Gala walkthrough · Community Foundation', type: 'discovery', date: D(0), time: '14:00', duration: 45, contact: 'Chris Park', attendees: ['Chris Park', 'Alex Carter'], status: 'confirmed', notes: 'Walk the venue, confirm shot list', meetingUrl: '' },
        { id: 2, title: 'Summer campaign check-in · Acme', type: 'check-in', date: D(1), time: '10:30', duration: 30, contact: 'Jordan Smith', attendees: ['Jordan Smith', 'Alex Carter', 'Sam Rivera'], status: 'confirmed', notes: '', meetingUrl: 'https://meet.example.com/acme' },
        { id: 3, title: 'Headshot planning · BrightPath', type: 'discovery', date: D(0), time: '16:00', duration: 30, contact: 'Taylor Reed', attendees: ['Taylor Reed', 'Sam Rivera'], status: 'confirmed', notes: '', meetingUrl: '' }
      ] },
      { id: 'kv-notes', key: 'notes', value: [
        { id: 1, contact: 'Chris Park', text: 'About 300 guests. Wants photo and a 90-second recap film.', date: D(-5), type: 'Call' },
        { id: 2, contact: 'Jordan Smith', text: 'Interested in a monthly content day starting in June.', date: D(-3), type: 'Meeting' }
      ] }
    ];
  }
  var DEMO_KEY = 'latm-portal-demo-v12';
  /* the add-ons clients can ask for (schema.sql seeds the same list; the owner edits it in Settings) */
  function seedAddons() {
    return [['Vertical clips for social', 'Short vertical videos cut from the same footage, ready for Reels, TikTok and Shorts.', ['Media Production', 'Podcasts']],
      ['Captions', 'Captions burned into your videos, so they work with the sound off.', ['Media Production', 'Podcasts', 'Social Media']],
      ['Another round of changes', 'One more round of edits after your review.', ['Media Production', 'Photography', 'Podcasts', 'Brand Strategy']],
      ['Faster delivery', 'Your files sooner than our usual turnaround.', ['Media Production', 'Photography', 'Podcasts']],
      ['More edited photos', 'More finished photos from the same shoot.', ['Photography']],
      ['Detailed retouching', 'Extra retouching on the photos you pick.', ['Photography']],
      ['Extra time on the day', 'More time for filming or photos on your shoot day.', ['Media Production', 'Photography', 'Podcasts']],
      ['All the original files', 'The unedited footage or photos, delivered as a download.', ['Media Production', 'Photography', 'Podcasts']],
      ['Another episode', 'One more episode recorded in the same session.', ['Podcasts']],
      ['Live stream', 'Stream the recording live while we capture it.', ['Podcasts', 'Media Production']],
      ['Extra posts this month', 'More finished posts for your channels this month.', ['Social Media']],
      ['A content day', 'A filming day that gives you a batch of posts for the weeks ahead.', ['Social Media']],
      ['Social media templates', 'Ready-made post and story templates in your brand style.', ['Brand Strategy', 'Social Media']]]
      .map(function (a, i) { return { id: 'ao' + (i + 1), name: a[0], description: a[1], services: a[2], price_from: null, active: true, sort: (i + 1) * 10, created_at: '2026-10-01T12:00:00Z' }; });
  }
  function demoData() {
    var d = null; try { d = JSON.parse(sessionStorage.getItem(DEMO_KEY) || 'null'); } catch (e) {}
    if (!d) { d = seed(); demoSave(d); }
    if (!d.addons) { d.addons = seedAddons(); demoSave(d); }
    /* inquiries sent from the preview website's contact form (contact.html) land in Leads, like the live site */
    try {
      var pend = JSON.parse(sessionStorage.getItem('latm-preview-inquiries') || '[]');
      if (pend.length) {
        sessionStorage.removeItem('latm-preview-inquiries');
        pend.forEach(function (q) {
          var row = { id: P.uid(), created_at: q.created_at || new Date().toISOString(), name: q.name, email: q.email, company: q.company || '', services: q.services || '', nonprofit: q.nonprofit || 'No', event_date: q.event_date || null, timeframe: q.timeframe || '', message: q.message || '', sent_from: q.sent_from || '', first_page: q.first_page || '', referrer: q.referrer || '', utm_source: q.utm_source || '', utm_medium: q.utm_medium || '', utm_campaign: q.utm_campaign || '', status: 'new', in_crm: false };
          (d.inquiries = d.inquiries || []).unshift(row);
          notifyArea(d, null, 'leads', 1, 'lead', 'New lead: ' + row.name + (row.company ? ' · ' + row.company : ''), row.services, '#leads');
        });
        demoSave(d);
      }
    } catch (e) {}
    return d;
  }
  function demoSave(d) { try { sessionStorage.setItem(DEMO_KEY, JSON.stringify(d)); } catch (e) {} }
  function demoRole() { try { return sessionStorage.getItem('latm-demo-role'); } catch (e) { return null; } }

  /* Which rows a client may see; mirrors the row-level security in schema.sql. */
  var CLIENT_TABLES = { clients: 'id', projects: 'client_id', deliverables: 'client_id', invoices: 'client_id', requests: 'client_id', request_replies: 'client_id', content_posts: 'client_id', review_comments: 'client_id' };
  var CLIENT_AREA = { projects: 'projects', deliverables: 'deliveries', invoices: 'invoices', requests: 'messages', request_replies: 'messages', content_posts: 'content', review_comments: 'deliveries' };
  var TEAM_AREA = { inquiries: 'leads', projects: 'projects', clients: 'clients', deliverables: 'deliveries', invoices: 'invoices', requests: 'requests', request_replies: 'requests',
                    payout_jobs: 'payouts', payout_config: 'payouts', payout_settings: 'payouts', internal_notes: 'projects', chat_channels: 'chat', chat_messages: 'chat',
                    crm_store: 'crm', crm_records: 'crm', crm_email_log: 'crm', planner_items: 'planner', planner_notes: 'planner', project_steps: 'projects', drive_links: 'projects',
                    studio_events: 'projects', task_templates: 'projects', task_comments: 'projects', task_activity: 'projects',
                    ai_config: 'ai', ai_insights: 'ai', ai_log: 'ai',
                    shoots: 'projects', gear: 'projects', gear_bookings: 'projects', crew_members: 'projects', availability: 'projects', content_posts: 'projects',
                    review_comments: 'deliveries', proposals: 'leads', crew_rates: 'payouts', expenses: 'payouts',
                    nexus_devices: 'files', nexus_projects: 'files', nexus_checkouts: 'files', nexus_drives: 'files', nexus_health: 'files', nexus_commands: 'files' };
  var STEP_LABEL = { todo: 'To do', doing: 'In progress', review: 'Review', approval: 'Client approval', blocked: 'Stuck', done: 'Done' };
  function rejected(msg) { var e = new Error(msg); e.code = 'rejected'; return e; }
  function logTask(d, taskId, me, text) { (d.task_activity = d.task_activity || []).push({ id: P.uid(), task_id: taskId, user_id: me.id, text: text, created_at: new Date().toISOString() }); }
  var PERSONAL = { notifications: function (r, me) { return r.user_id === me.id; }, planner_items: function (r, me) { return r.user_id === me.id; }, planner_notes: function (r, me) { return r.from_id === me.id || r.to_id === me.id; } };
  function clientVisible(table, row, me) {
    if (table === 'addons') return row.active !== false;
    if (!(table in CLIENT_TABLES)) return table === 'profiles' ? row.id === me.id : false;
    if (row[CLIENT_TABLES[table]] !== me.client_id) return false;
    if (CLIENT_AREA[table] && !P.can(me, CLIENT_AREA[table], 'view')) return false;
    if (table === 'invoices' && row.status === 'draft') return false;
    if (table === 'content_posts' && row.status === 'draft') return false;
    if (table === 'review_comments' && !row.from_client) return false;
    return true;
  }
  function chanOk(ch, me) { return !!ch && (!ch.members || me.role === 'owner' || ch.members.indexOf(me.id) >= 0); }
  function teamCheck(table, me, need) {
    if (table === 'profiles') { if (need === 'edit' && me.role !== 'owner') throw denied(); return; }
    if (table === 'addons') { if (need === 'edit' && me.role !== 'owner') throw denied(); return; }
    if ((table === 'payout_config' || table === 'payout_settings') && need === 'edit' && me.role !== 'owner') throw denied();
    var a = TEAM_AREA[table]; if (a && !P.can(me, a, need)) throw denied();
  }
  function denied() { var e = new Error('You do not have access to that.'); e.code = 'denied'; return e; }
  /* Notifications, as the database triggers write them (schema.sql: trg_notify) */
  function notifyArea(d, me, area, need, kind, title, body, link, urgent) {
    if (typeof need === 'number') need = need >= 2 ? 'edit' : 'view';
    (d.profiles || []).forEach(function (u) { if (u.active !== false && u.role !== 'client' && (!me || u.id !== me.id) && P.can(u, area, need)) (d.notifications = d.notifications || []).push({ id: P.uid(), user_id: u.id, kind: kind, title: title, body: body || '', link: link || '', urgent: !!urgent, read: false, emailed: false, created_at: new Date().toISOString() }); });
  }
  function notifyOne(d, me, uid, kind, title, body, link) {
    var u = (d.profiles || []).filter(function (x) { return x.id === uid; })[0];
    if (!u || u.active === false || u.role === 'client' || (me && uid === me.id)) return;
    (d.notifications = d.notifications || []).push({ id: P.uid(), user_id: uid, kind: kind, title: title, body: body || '', link: link || '', urgent: false, read: false, emailed: false, created_at: new Date().toISOString() });
  }
  function cliName(d, id) { return ((d.clients || []).filter(function (c) { return c.id === id; })[0] || {}).name || 'A client'; }
  function crewUser(d, cid) { return ((d.crew_members || []).filter(function (c) { return c.id === cid; })[0] || {}).user_id || null; }
  function shootNotify(d, me, sh, before) {
    (sh.crew || []).forEach(function (cid) { if (before && before.indexOf(cid) >= 0) return; var uid = crewUser(d, cid); if (uid) notifyOne(d, me, uid, 'shoot', 'You are on ' + sh.title, P.date(sh.date, true) + (sh.call_time ? ' · call ' + P.clock(sh.call_time) : ''), '#shoots/' + sh.id); });
  }
  function stepNotify(d, me, st) { if (st.assignee_id) notifyOne(d, me, st.assignee_id, 'task', 'Assigned to you: ' + st.title, st.due ? 'Due ' + P.date(st.due, true) : '', '#studio/table'); }
  function ownAvail(d, me, crewId) { return P.can(me, 'projects', 'view') && (d.crew_members || []).some(function (c) { return c.id === crewId && c.user_id === me.id; }); }
  function onShootCrew(d, me, shootId) { var sh = (d.shoots || []).filter(function (x) { return x.id === shootId; })[0]; return !!sh && (sh.crew || []).some(function (cid) { return crewUser(d, cid) === me.id; }); }
  function nextNumber(d) { var n = 1000; (d.invoices || []).forEach(function (i) { var m = /^LATM-(\d+)$/.exec(i.number || ''); if (m) n = Math.max(n, +m[1]); }); return 'LATM-' + (n + 1); }
  function proposalView(d, p) {
    var inv = (d.invoices || []).filter(function (i) { return i.id === p.deposit_invoice_id; })[0], b = (d.biz_settings || [])[0] || {};
    return { number: p.number, title: p.title, service: p.service, contact_name: p.contact_name, company: p.company, items: p.items, total: p.total, deposit_pct: p.deposit_pct, shoot_date: p.shoot_date, valid_until: p.valid_until,
      terms: p.terms || b.terms || '', status: p.status, signed_name: p.signed_name, signed_at: p.signed_at, created_at: p.created_at, expired: p.status === 'sent' && !!p.valid_until && p.valid_until < P.today(),
      deposit: inv ? { number: inv.number, amount: inv.amount, status: inv.status, pay_url: inv.pay_url } : null, pay: { default_pay_url: b.default_pay_url || '', pay_note: b.pay_note || '', online_pay: !!b.online_pay } };
  }

  /* ---------- the preview's stand-in for the studio computer ----------
     In the preview, requests are "run" here a moment after they're asked for, the way Nexus on the studio PC would:
     queued → running → done (or failed, with the reason). Only when a studio computer was seen in the last 10 minutes. */
  var NX_KINDS = ['create_project', 'checkout', 'checkin', 'deliver', 'mark_delivered', 'checklist_toggle', 'set_due', 'link_portal'];
  var demoWatchers = {};
  function demoEmit(table, row) { (demoWatchers[table] || []).slice().forEach(function (cb) { try { cb({ eventType: 'UPDATE', new: row || {}, old: {} }); } catch (e) {} }); }
  function nxSlug(t) { return String(t || '').replace(/[\\/:*?"<>|]+/g, '-').trim(); }
  function demoNexusRun(id) {
    var d = demoData(), c = (d.nexus_commands || []).filter(function (x) { return x.id === id; })[0];
    if (!c || c.status !== 'queued') return;
    var dev = (d.nexus_devices || []).filter(function (x) { return x.is_studio && !x.revoked_at && x.last_seen && Date.now() - new Date(x.last_seen).getTime() < 6e5; })[0];
    if (!dev) return;                                 /* waits until a studio computer is back */
    c.status = 'running'; c.picked_at = new Date().toISOString(); c.picked_by = dev.id; demoSave(d); demoEmit('nexus_commands', c);
    setTimeout(function () {
      var d2 = demoData(), c2 = (d2.nexus_commands || []).filter(function (x) { return x.id === id; })[0]; if (!c2 || c2.status !== 'running') return;
      var a = c2.args || {}, now = new Date(), stamp = now.toISOString().slice(0, 16).replace('T', ' '), out = null, err = '';
      var np = (d2.nexus_projects || []).filter(function (x) { return x.id === a.project_id; })[0];
      var by = (c2.requested_name || 'someone') + ' (portal)';
      try {
        if (c2.kind === 'create_project') {
          var tl = (dev.info && dev.info.templates) || [], tp = tl.filter(function (x) { return x.id === a.template; })[0] || tl[0];
          if (!a.title) throw new Error('Give the project a name.');
          var date = a.date || P.today(), name = nxSlug(date + ' - ' + (a.client ? a.client + ' - ' : '') + a.title), nid = 'nx' + Math.random().toString(36).slice(2, 12);
          var where = 'Projects › Clients › ' + (a.client ? nxSlug(a.client) + ' › ' : '') + name;
          (d2.nexus_projects = d2.nexus_projects || []).unshift({ id: nid, portal_project_id: a.portal_project_id || null, name: name, client: a.client || '', title: a.title, date: date, due: a.due || '', status: 'active', template_name: tp ? tp.name : '', created_by: by, created: stamp,
            team: a.team || [], checklist: ['Cards backed up', 'Proxies made', 'First cut', 'Client notes in', 'Exported and delivered'].map(function (x) { return { text: x, done: false }; }), where_short: where, here_on: dev.name, deliveries: [], exports: [],
            history: [{ when: stamp, who: by, what: 'Asked for from the portal' }], updated_at: now.toISOString(), device_id: dev.id });
          out = { project_id: nid, name: name, where: where };
        } else if (c2.kind === 'checkout' || c2.kind === 'checkin') {
          var co = (d2.nexus_checkouts || []).filter(function (x) { return x.key === a.key; })[0]; if (!co) throw new Error('That check-out is not in Nexus any more.');
          if (c2.kind === 'checkout') {
            if (co.is_out && co.who && co.who !== a.who && !a.take_over) throw new Error(co.who + ' has it checked out on ' + (co.machine || 'their computer') + ' since ' + co.since + '.');
            co.is_out = true; co.who = a.who; co.machine = 'the studio portal'; co.since = stamp; (co.history = co.history || []).push({ v: '', who: by, when: stamp, note: 'checked out for ' + a.who + ' from the portal' });
            out = { key: co.key, who: a.who };
          } else {
            var was = co.who, v = 1 + (co.history || []).reduce(function (m, h) { return Math.max(m, +h.v || 0); }, 0);
            if (co.is_out) (co.history = co.history || []).push({ v: v, who: was || by, when: stamp, note: (a.note || 'checked in') + ' - from the portal by ' + c2.requested_name });
            co.is_out = false; co.who = ''; co.machine = ''; co.since = ''; out = { key: co.key, was: was, version: v };
          }
          co.updated_at = now.toISOString();
        } else {
          if (!np) throw new Error("That project isn't in Nexus any more.");
          if (c2.kind === 'deliver') {
            if (!np.here_on) throw new Error(np.name + " isn't reachable from the studio computer - is the drive connected?");
            var files = (a.files && a.files.length ? a.files : (np.exports || []).slice(0, 1).map(function (x) { return x.rel; }));
            if (!files.length) throw new Error("Pick at least one file from the project's Exports folder.");
            var names = files.map(function (r, i) { return P.today() + ' - ' + (np.client ? np.client + ' - ' : '') + np.title + ' v' + ((np.deliveries || []).length + i + 1) + (String(r).match(/\.\w+$/) || [''])[0]; });
            (np.deliveries = np.deliveries || []).push({ when: stamp, by: dev.person || dev.name, files: names, note: (a.note ? a.note + ' ' : '') + '(asked for in the portal by ' + c2.requested_name + ')' });
            np.history.push({ when: stamp, who: dev.person || dev.name, what: 'Delivered ' + names.length + ' file' + (names.length === 1 ? '' : 's') });
            if (a.mark_delivered) np.status = 'delivered';
            out = { project_id: np.id, files: names, folder: np.where_short + ' › Delivered › ' + P.today(), client_copy: a.also_client ? 'Clients › ' + np.client + ' › Delivered' : '' };
          } else if (c2.kind === 'mark_delivered') { np.status = 'delivered'; np.history.push({ when: stamp, who: by, what: 'Marked delivered' }); out = { project_id: np.id }; }
          else if (c2.kind === 'checklist_toggle') { var it = (np.checklist || [])[+a.index]; if (!it) throw new Error("That checklist step isn't there any more."); it.done = a.done != null ? !!a.done : !it.done; np.history.push({ when: stamp, who: by, what: (it.done ? 'Ticked ' : 'Unticked ') + it.text }); out = { project_id: np.id }; }
          else if (c2.kind === 'set_due') { np.due = a.due || ''; np.history.push({ when: stamp, who: by, what: 'Due date ' + (np.due || 'removed') }); out = { project_id: np.id }; }
          else out = { project_id: np.id };
          np.updated_at = now.toISOString();
        }
      } catch (e) { err = e.message; }
      c2.status = err ? 'failed' : 'done'; c2.result = out; c2.error = err; c2.done_at = new Date().toISOString();
      if (err && c2.requested_by) notifyOne(d2, null, c2.requested_by, 'files', "The studio computer couldn't finish that", err, '#files/requests');
      demoSave(d2); demoEmit('nexus_commands', c2); demoEmit('nexus_projects'); demoEmit('nexus_checkouts');
    }, 1300);
  }

  var Demo = {
    mode: 'demo',
    me: async function () {
      var r = demoRole(); if (!r) return null;
      var id = { client: 'u-client', team: 'u-team', owner: 'u-team', sam: 'u-sam', riley: 'u-riley' }[r] || r;
      var d = demoData(); return d.profiles.filter(function (p) { return p.id === id; })[0] || null;
    },
    sendLink: async function () { return { demo: true }; },
    signInDemo: function (role) { try { sessionStorage.setItem('latm-demo-role', role); } catch (e) {} },
    signOut: async function () { try { sessionStorage.removeItem('latm-demo-role'); } catch (e) {} },
    reset: function () { try { sessionStorage.removeItem(DEMO_KEY); } catch (e) {} },
    list: async function (table, opt) {
      var me = await Demo.me(); if (!me) throw denied();
      var rows = (demoData()[table] || []).slice();
      if (me.active === false) throw denied();
      if (me.role === 'client' && table !== 'addons' && (table.indexOf('payout') === 0 || table === 'internal_notes' || table.indexOf('chat') === 0 || table === 'crm_store' || table === 'crm_records' || table === 'crm_email_log' || table.indexOf('planner') === 0 || table === 'project_steps' || table === 'studio_events' || table.indexOf('task_') === 0 || table.indexOf('ai_') === 0 || table.indexOf('nexus_') === 0)) throw denied();
      if (me.role === 'client') rows = rows.filter(function (r) { return clientVisible(table, r, me); });
      else {
        teamCheck(table, me, 'view');
        var d0 = demoData();
        if (table === 'chat_channels') rows = rows.filter(function (c) { return chanOk(c, me); });
        if (PERSONAL[table]) rows = rows.filter(function (r) { return PERSONAL[table](r, me); });
        if (table === 'ai_insights') rows = rows.filter(function (r) { return r.audience === 'team' || (r.audience === 'owner' && me.role === 'owner') || r.audience === me.id; });
        if (table === 'ai_log') rows = rows.filter(function (r) { return r.user_id === me.id || me.role === 'owner'; });
        if (table === 'chat_messages') rows = rows.filter(function (m) { return chanOk((d0.chat_channels || []).filter(function (c) { return c.id === m.channel_id; })[0], me); });
      }
      if (opt && opt.eq) Object.keys(opt.eq).forEach(function (k) { rows = rows.filter(function (r) { return r[k] === opt.eq[k]; }); });
      if (opt && opt.order) { var k = opt.order[0], asc = opt.order[1] !== false; rows.sort(function (a, b) { return (String(a[k] || '') < String(b[k] || '') ? -1 : 1) * (asc ? 1 : -1); }); }
      return JSON.parse(JSON.stringify(rows));
    },
    insert: async function (table, row) {
      var me = await Demo.me(); if (!me) throw denied();
      if (me.role === 'client' && (table !== 'requests' || !P.can(me, 'messages', 'edit'))) throw denied();
      if (table === 'task_activity' || table.indexOf('ai_') === 0 || table === 'notifications' || table === 'biz_settings' || table === 'crm_email_log') throw denied();
      var d = demoData();
      if (table.indexOf('nexus_') === 0 && table !== 'nexus_commands') throw denied();
      if (me.role !== 'client') {
        if (table === 'availability') { if (!P.can(me, 'projects', 'edit') && !ownAvail(d, me, row.crew_id)) throw denied(); }
        else if (table === 'drive_links') { if (!P.can(me, 'projects', 'edit') && !(P.can(me, 'projects', 'view') && (row.slot || '') in { '': 1, handoff: 1 } && row.step_id && (d.project_steps || []).some(function (x) { return x.id === row.step_id && x.assignee_id === me.id; }))) throw denied(); }
        else teamCheck(table, me, table === 'task_comments' || table === 'review_comments' ? 'view' : 'edit');
      }
      row = Object.assign({ id: P.uid(), created_at: new Date().toISOString() }, row);
      if (table === 'availability' && (d.availability || []).some(function (a) { return a.crew_id === row.crew_id && a.date === row.date; })) { var ex = new Error('That day is already set.'); ex.code = 'exists'; throw ex; }
      if (table === 'review_comments') { var dv = (d.deliverables || []).filter(function (x) { return x.id === row.deliverable_id; })[0]; if (!dv) throw denied(); row = Object.assign(row, { client_id: dv.client_id, version: dv.version || 1, author_id: me.id, author_name: me.full_name || me.email, from_client: false, resolved: false }); }
      if (table === 'crew_rates') row.crew_id = row.crew_id || row.id;
      if (table === 'drive_links') {
        row = Object.assign({ project_id: null, step_id: null, to_step: null, slot: '', title: '', url: null, note: '' }, row, { created_by: me.id });
        if (row.url != null && !/^https:\/\/\S+$/i.test(row.url)) throw rejected('Links must start with https://');
        if (row.slot !== 'handoff' && !row.url) throw rejected('Paste a link');
        if (row.slot === 'handoff' && !row.url && !row.note) throw rejected('Add a link or a note');
        if (P.FOLDER_SLOTS.some(function (f) { return f[0] === row.slot; }) && (d.drive_links || []).some(function (x) { return x.project_id === row.project_id && x.slot === row.slot; })) { var dx = new Error('That folder already has a link. Change it instead.'); dx.code = 'exists'; throw dx; }
      }
      if (table === 'shoots') row = Object.assign({ crew: [], shot_list: [], run_of_show: [], status: 'planned', location: '', address: '', parking: '', notes: '', client_contact: '', client_phone: '' }, row, { created_by: me.id });
      if (table === 'content_posts') row = Object.assign({ caption: '', media_url: '', notes: '', status: 'draft', client_note: '' }, row, { created_by: me.id, updated_at: row.created_at });
      if (table === 'proposals') row = Object.assign({ token: P.uid() + P.uid(), status: 'draft', items: [], total: 0, deposit_pct: 50, terms: '', notes: '', signed_name: null, signed_at: null, project_id: null, deposit_invoice_id: null }, row, { created_by: me.id });
      if (table === 'task_comments') row.user_id = me.id;
      if (table === 'studio_events' || table === 'task_templates') row.created_by = me.id;
      if (table === 'project_steps') {
        if (row.status === 'blocked' && !row.note) throw rejected('Add a reason when marking a task stuck.');
        row = Object.assign({ status: 'todo', priority: 'medium', checklist: [], notes: '', note: '', type: 'Video', sort: 0 }, row, { created_by: me.id, stage_changed_at: row.created_at });
        if (!row.client_id && row.project_id) row.client_id = ((d.projects || []).filter(function (x) { return x.id === row.project_id; })[0] || {}).client_id || null;
        if (row.status === 'done') { row.done_at = row.created_at; row.done_by = me.id; }
        logTask(d, row.id, me, 'Created');
      }
      if (table === 'chat_messages') { if (!chanOk((d.chat_channels || []).filter(function (c) { return c.id === row.channel_id; })[0], me)) throw denied(); row.user_id = me.id; }
      if (table === 'chat_channels') { if (row.members && me.role !== 'owner') throw denied(); row.created_by = me.id; }
      if (table === 'planner_items') row.user_id = me.id;
      if (table === 'nexus_commands') {
        if (NX_KINDS.indexOf(row.kind) < 0) throw rejected('Nexus does not do that.');
        if (JSON.stringify(row.args || {}).length > 20000) throw rejected('That request is too big.');
        row = Object.assign({}, row, { args: row.args || {}, requested_by: me.id, requested_name: me.full_name || me.email, status: 'queued', result: null, error: '', picked_at: null, done_at: null, picked_by: null, target_device: row.target_device || null });
        if (!row.portal_project_id && /^p\w+$|^x\w+$/.test(String((row.args || {}).portal_project_id || ''))) row.portal_project_id = row.args.portal_project_id;
        setTimeout(function () { demoNexusRun(row.id); }, 900);
      }
      if (table === 'projects') row.stage_changed_at = row.created_at;
      if (table === 'planner_notes') { row.from_id = me.id; row.read = false; }
      if (me.role === 'client') {
        row.client_id = me.client_id; row.created_by = me.id; row.status = 'open';
        if (row.project_id && !(d.projects || []).some(function (x) { return x.id === row.project_id && x.client_id === me.client_id; })) throw denied();
        var want = (row.items || []).map(function (x) { return String(x && x.id || x); });
        row.items = (d.addons || []).filter(function (a) { return a.active !== false && want.indexOf(a.id) >= 0; })
          .sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); }).map(function (a) { return { id: a.id, name: a.name, price_from: a.price_from }; });
        if (row.items.length > 20) throw rejected('Pick fewer add-ons');
      }
      if (table === 'requests') { row.items = row.items || []; if (!row.kind) row.kind = 'message'; }
      if (table === 'addons') row = Object.assign({ description: '', services: [], price_from: null, active: true, sort: ((d.addons || []).length + 1) * 10 }, row);
      (d[table] = d[table] || []).push(row);
      if (table === 'project_steps') stepNotify(d, me, row);
      if (table === 'shoots') shootNotify(d, me, row, null);
      if (table === 'drive_links' && row.slot === 'handoff' && row.to_step) { var ns2 = (d.project_steps || []).filter(function (x) { return x.id === row.to_step; })[0]; if (ns2) notifyOne(d, me, ns2.assignee_id, 'handoff', ((me.full_name || '').split(' ')[0] || 'A teammate') + ' handed off to you: ' + ns2.title, row.note || row.title, '#studio/files'); }
      if (table === 'requests' && me.role === 'client') notifyArea(d, me, 'requests', 1, 'request', cliName(d, row.client_id) + (row.kind === 'changes' ? ' asked for changes' : row.kind === 'addon' ? ' wants to add to a project' : ' sent a message'), row.body, '#requests', row.kind === 'changes');
      demoSave(d); return row;
    },
    update: async function (table, id, patch) {
      var me = await Demo.me(); if (!me || me.role === 'client') throw denied();
      var d = demoData();
      if (table.indexOf('nexus_') === 0) {
        var nc = table === 'nexus_commands' && (d.nexus_commands || []).filter(function (r) { return r.id === id; })[0];
        if (!nc || patch.status !== 'cancelled' || Object.keys(patch).length !== 1 || nc.status !== 'queued' || !P.can(me, 'files', 'edit') || (nc.requested_by !== me.id && me.role !== 'owner')) throw denied();
        nc.status = 'cancelled'; nc.done_at = new Date().toISOString(); demoSave(d); demoEmit('nexus_commands'); return;
      }
      /* the person a step is assigned to may update it with View on Projects (schema.sql: latm_step_mine) */
      var ownStep = table === 'project_steps' && !P.can(me, 'projects', 'edit') && P.can(me, 'projects', 'view') && (d.project_steps || []).some(function (r) { return r.id === id && r.assignee_id === me.id; });
      if (ownStep && patch.assignee_id !== undefined && patch.assignee_id !== me.id) throw denied();
      var ownEvent = table === 'studio_events' && P.can(me, 'projects', 'view') && (d.studio_events || []).some(function (r) { return r.id === id && r.created_by === me.id; });
      if (table === 'task_activity' || table === 'task_comments') throw denied();
      if (table === 'ai_config' || table === 'ai_insights') { if (me.role !== 'owner') throw denied(); (d[table] || []).forEach(function (r) { if (r.id === id) Object.assign(r, patch, table === 'ai_config' ? { updated_at: new Date().toISOString(), updated_by: me.id } : {}); }); demoSave(d); return; }
      if (table === 'ai_log') { if (!(d.ai_log || []).some(function (r) { return r.id === id && r.user_id === me.id; })) throw denied(); (d.ai_log || []).forEach(function (r) { if (r.id === id) r.rating = patch.rating; }); demoSave(d); return; }
      if (table === 'notifications') { if (!(d.notifications || []).some(function (r) { return r.id === id && r.user_id === me.id; })) throw denied(); (d.notifications || []).forEach(function (r) { if (r.id === id) r.read = !!patch.read; }); demoSave(d); return; }
      if (table === 'biz_settings') { if (me.role !== 'owner') throw denied(); (d.biz_settings || []).forEach(function (r) { if (r.id === id) Object.assign(r, patch, { updated_at: new Date().toISOString(), updated_by: me.id }); }); demoSave(d); return; }
      var ownLink = table === 'drive_links' && P.can(me, 'projects', 'view') && (d.drive_links || []).some(function (r) { return r.id === id && r.created_by === me.id; });
      if (ownLink && !P.can(me, 'projects', 'edit') && patch.slot !== undefined && !(patch.slot in { '': 1, handoff: 1 })) throw denied();
      var ownAv = table === 'availability' && (d.availability || []).some(function (r) { return r.id === id && ownAvail(d, me, r.crew_id); });
      var ownPack = table === 'gear_bookings' && P.can(me, 'projects', 'view') && Object.keys(patch).every(function (k) { return k === 'packed' || k === 'returned'; }) && (d.gear_bookings || []).some(function (r) { return r.id === id && onShootCrew(d, me, r.shoot_id); });
      if (table === 'review_comments') { teamCheck(table, me, 'edit'); patch = { resolved: !!patch.resolved }; }
      else if (!ownStep && !ownEvent && !ownAv && !ownPack && !ownLink) teamCheck(table, me, 'edit');
      if (table === 'project_steps' && patch.assignee_id && (d.project_steps || []).some(function (r) { return r.id === id && r.assignee_id !== patch.assignee_id; })) { var st0 = (d.project_steps || []).filter(function (r) { return r.id === id; })[0]; stepNotify(d, me, Object.assign({}, st0, patch)); }
      if (table === 'shoots' && patch.crew) { var sh0 = (d.shoots || []).filter(function (r) { return r.id === id; })[0]; if (sh0) shootNotify(d, me, Object.assign({}, sh0, patch), sh0.crew || []); }
      if (table === 'invoices' && patch.status === 'paid') (d.invoices || []).forEach(function (r) { if (r.id === id && r.status !== 'paid') notifyArea(d, me, 'invoices', 1, 'paid', cliName(d, r.client_id) + ' paid ' + r.number, P.money(r.amount) + (patch.paid_via ? ' via ' + patch.paid_via : ''), '#invoices'); });
      if (table === 'content_posts') patch.updated_at = new Date().toISOString();
      if (table === 'projects' && patch.stage && (d.projects || []).some(function (r) { return r.id === id && r.stage !== patch.stage; })) patch = Object.assign({}, patch, { stage_changed_at: new Date().toISOString() }); // as the database's stamp_stage trigger does
      if (table === 'project_steps') {
        var cur = (d.project_steps || []).filter(function (r) { return r.id === id; })[0];
        if (cur) {
          var ns = patch.status || cur.status, nn = patch.note !== undefined ? patch.note : cur.note;
          if (ns === 'blocked' && !nn) throw rejected('Add a reason when marking a task stuck.');
          if (patch.status && patch.status !== cur.status) { cur.stage_changed_at = new Date().toISOString(); logTask(d, id, me, 'Moved to ' + STEP_LABEL[patch.status] + (patch.status === 'blocked' ? ': ' + nn : '')); if (cur.status === 'blocked' && patch.note === undefined) patch.note = ''; }
          if (patch.assignee_id !== undefined && patch.assignee_id !== cur.assignee_id) { var who = (d.profiles || []).filter(function (u) { return u.id === patch.assignee_id; })[0]; logTask(d, id, me, patch.assignee_id ? 'Assigned to ' + (who ? who.full_name || who.email : 'someone') : 'Unassigned'); }
          if (patch.due !== undefined && patch.due !== cur.due) logTask(d, id, me, patch.due ? 'Due date moved to ' + new Date(patch.due + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'Due date cleared');
          if (patch.title !== undefined && patch.title !== cur.title) logTask(d, id, me, 'Renamed to "' + patch.title + '"');
        }
      }
      if (table === 'projects' && patch.stage) (d.projects || []).forEach(function (r) { if (r.id === id && r.stage !== patch.stage) r.stage_changed_at = new Date().toISOString(); });
      if (table === 'project_steps' && patch.status) (d.project_steps || []).forEach(function (r) { if (r.id === id) { if (patch.status === 'done' && r.status !== 'done') { r.done_at = new Date().toISOString(); r.done_by = me.id; } else if (patch.status !== 'done') { r.done_at = null; r.done_by = null; } } });
      if (table === 'chat_messages' && (d.chat_messages || []).some(function (m) { return m.id === id && m.user_id !== me.id; })) throw denied();
      if (table === 'payout_jobs' && (d.payout_jobs || []).some(function (j) { return j.id === id && j.paid; })) throw denied();
      if (PERSONAL[table] && !(d[table] || []).some(function (r) { return r.id === id && (table === 'planner_notes' ? r.to_id === me.id : PERSONAL[table](r, me)); })) throw denied();
      (d[table] || []).forEach(function (r) { if (r.id === id || (table === 'crew_rates' && r.crew_id === id)) Object.assign(r, patch, table === 'crew_rates' ? { updated_at: new Date().toISOString() } : {}); }); demoSave(d);
    },
    updateMany: async function (table, ids, patch) { for (var i = 0; i < ids.length; i++) await Demo.update(table, ids[i], patch); },
    /* Preview AI: the same checks and the same exact facts as the live "ai" function, with a labelled sample answer instead of a model */
    ai: async function (body) {
      var me = await Demo.me(); if (!me || me.role === 'client' || me.active === false) throw denied();
      var C = window.LATM_AI_CORE; if (!C) throw Object.assign(new Error('AI core missing'), { code: 'unavailable' });
      var level = P.can(me, 'ai', 'edit') ? 2 : P.can(me, 'ai', 'view') ? 1 : 0, feature = String(body.feature || '');
      if (!(feature in C.FEATURE_FLAG)) throw rejected('Unknown AI feature');
      if (level < 1) throw denied();
      if ((feature === 'team' || feature === 'test') && me.role !== 'owner') throw denied();
      if (((feature === 'sales' && body.save) || (feature === 'watch' && body.post)) && level < 2) throw denied();
      var d = demoData(), cfg = d.ai_config[0], flag = C.FEATURE_FLAG[feature];
      if (flag && cfg.features && cfg.features[flag] === false) throw rejected('The owner has turned this AI feature off');
      var D = { today: P.today(), me: me }, T = ['profiles', 'clients', 'projects', 'project_steps', 'inquiries', 'invoices', 'requests', 'studio_events', 'task_activity', 'chat_messages', 'crm_store', 'crm_records', 'ai_insights', 'content_posts'];
      for (var i = 0; i < T.length; i++) { try { D[T[i]] = await Demo.list(T[i]); } catch (e) { D[T[i]] = []; } }
      D.crm = P.crmCollect(D.crm_store, D.crm_records);
      var built = feature === 'test' ? { ctx: {}, title: '' } : C.context(feature, D, me, body);
      if (built.error) throw rejected(built.error);
      d = demoData();
      var text = C.sample(feature, built.ctx), now = new Date().toISOString();
      var log = { id: P.uid(), user_id: me.id, feature: feature, provider: 'preview', model: 'sample', input_tokens: 0, output_tokens: 0, ok: true, error: '', rating: null, created_at: now };
      (d.ai_log = d.ai_log || []).push(log);
      var insight = null;
      function save(kind, audience, data) { insight = { id: P.uid(), kind: kind, title: built.title, body: text, data: data || {}, audience: audience, created_by: me.id, pinned: false, created_at: now }; (d.ai_insights = d.ai_insights || []).push(insight); }
      if (feature === 'sales' && body.save) save('playbook', 'team', { won_deals: built.ctx.sales.won_deals });
      if (feature === 'team') save('team', 'owner', {});
      if (feature === 'brief') save('brief', me.id, {});
      if (feature === 'watch' && body.post) { save('watch', 'team', { alerts: built.ctx.alerts }); var ch = (d.chat_channels || []).filter(function (c) { return c.name === 'ai'; })[0]; if (ch) d.chat_messages.push({ id: P.uid(), channel_id: ch.id, user_id: me.id, body: 'AI watch · ' + P.today() + '\n\n' + text, created_at: now }); }
      demoSave(d);
      return { text: text, provider: 'preview', model: 'sample', sample: true, usage: { input: 0, output: 0 }, log_id: log.id, insight: insight, alerts: feature === 'watch' ? built.ctx.alerts : undefined };
    },
    aiKeyStatus: async function () { var me = await Demo.me(); if (!me || !P.can(me, 'ai')) return null; var d = demoData(); return { has_key: !!d.ai_key_last4, last4: me.role === 'owner' ? d.ai_key_last4 || null : null }; },
    setAiKey: async function (key) { var me = await Demo.me(); if (!me || me.role !== 'owner') throw denied(); var d = demoData(); key = String(key || '').trim(); d.ai_key_last4 = !key ? null : key.length > 8 ? key.slice(-4) : '••••'; demoSave(d); },
    remove: async function (table, id) {
      var me = await Demo.me(); if (!me || me.role === 'client') throw denied();
      var d = demoData();
      if (table === 'chat_messages') { var m = (d.chat_messages || []).filter(function (x) { return x.id === id; })[0]; if (m && m.user_id !== me.id && me.role !== 'owner') throw denied(); }
      else if (table === 'chat_channels') { if (me.role !== 'owner') throw denied(); d.chat_messages = (d.chat_messages || []).filter(function (x) { return x.channel_id !== id; }); }
      else if (PERSONAL[table]) { if (!(d[table] || []).some(function (r) { return r.id === id && PERSONAL[table](r, me); })) throw denied(); }
      else if (table === 'availability') { if (!P.can(me, 'projects', 'edit') && !(d.availability || []).some(function (r) { return r.id === id && ownAvail(d, me, r.crew_id); })) throw denied(); }
      else if (table === 'review_comments') { if (!P.can(me, 'deliveries', 'edit') && !(d.review_comments || []).some(function (r) { return r.id === id && r.author_id === me.id; })) throw denied(); }
      else if (table === 'biz_settings' || table.indexOf('nexus_') === 0) throw denied();
      else if (table === 'drive_links') { if (!P.can(me, 'projects', 'edit') && !(P.can(me, 'projects', 'view') && (d.drive_links || []).some(function (r) { return r.id === id && r.created_by === me.id; }))) throw denied(); }
      else if (table === 'task_comments') { teamCheck(table, me, 'view'); if (!(d.task_comments || []).some(function (r) { return r.id === id && (r.user_id === me.id || me.role === 'owner'); })) throw denied(); }
      else if (table === 'task_activity' || table === 'ai_log' || table === 'ai_config') throw denied();
      else if (table === 'ai_insights') { teamCheck(table, me, 'view'); if (!(d.ai_insights || []).some(function (r) { return r.id === id && (me.role === 'owner' || r.audience === me.id); })) throw denied(); }
      else teamCheck(table, me, 'edit');
      d[table] = (d[table] || []).filter(function (r) { return r.id !== id; });
      if (table === 'projects') { var gone = (d.project_steps || []).filter(function (r) { return r.project_id === id; }).map(function (r) { return r.id; }); d.project_steps = (d.project_steps || []).filter(function (r) { return r.project_id !== id; }); id = null; d.task_comments = (d.task_comments || []).filter(function (r) { return gone.indexOf(r.task_id) < 0; }); d.task_activity = (d.task_activity || []).filter(function (r) { return gone.indexOf(r.task_id) < 0; }); }
      if (table === 'project_steps') { d.drive_links = (d.drive_links || []).filter(function (r) { return r.step_id !== id; }).map(function (r) { if (r.to_step === id) r.to_step = null; return r; }); d.task_comments = (d.task_comments || []).filter(function (r) { return r.task_id !== id; }); d.task_activity = (d.task_activity || []).filter(function (r) { return r.task_id !== id; }); }
      if (table === 'shoots') d.gear_bookings = (d.gear_bookings || []).filter(function (r) { return r.shoot_id !== id; });
      if (table === 'gear') d.gear_bookings = (d.gear_bookings || []).filter(function (r) { return r.gear_id !== id; });
      if (table === 'crew_members') { d.crew_rates = (d.crew_rates || []).filter(function (r) { return r.crew_id !== id; }); d.availability = (d.availability || []).filter(function (r) { return r.crew_id !== id; }); }
      if (table === 'deliverables') d.review_comments = (d.review_comments || []).filter(function (r) { return r.deliverable_id !== id; });
      demoSave(d);
    },
    reviewDeliverable: async function (id, status, feedback) {
      var me = await Demo.me(); var d = demoData();
      var row = (d.deliverables || []).filter(function (x) { return x.id === id && (me.role !== 'client' || x.client_id === me.client_id); })[0];
      if (!row || !P.can(me, 'deliveries', 'edit')) throw denied();
      row.status = status; row.client_feedback = feedback || '';
      if (status === 'changes') d.requests.push({ id: P.uid(), client_id: row.client_id, project_id: row.project_id, kind: 'changes', body: row.title + ': ' + (feedback || 'Changes requested'), status: 'open', created_by: me.id, created_at: new Date().toISOString() });
      notifyArea(d, me, 'deliveries', 1, 'delivery', cliName(d, row.client_id) + (status === 'approved' ? ' approved ' : ' wants changes to ') + row.title, feedback || '', '#deliveries', status === 'changes');
      demoSave(d);
    },
    /* Video review: a note pinned to a moment (clients go through this; the team may too) */
    addReviewComment: async function (id, t, body) {
      var me = await Demo.me(); if (!me) throw denied(); var d = demoData();
      var dv = (d.deliverables || []).filter(function (x) { return x.id === id; })[0]; if (!dv) throw denied();
      var team = me.role !== 'client';
      if (team ? !P.can(me, 'deliveries', 'view') : !(dv.client_id === me.client_id && P.can(me, 'deliveries', 'edit'))) throw denied();
      body = String(body || '').trim(); if (!body) throw rejected('Write a note first');
      var row = { id: P.uid(), deliverable_id: id, client_id: dv.client_id, version: dv.version || 1, t: Math.max(0, Math.round((Number(t) || 0) * 100) / 100), body: body.slice(0, 2000), author_id: me.id, author_name: me.full_name || me.email, from_client: !team, resolved: false, created_at: new Date().toISOString() };
      (d.review_comments = d.review_comments || []).push(row);
      if (!team) notifyArea(d, me, 'deliveries', 1, 'review', cliName(d, dv.client_id) + ' left a note at ' + P.mmss(row.t), row.body, '#deliveries');
      demoSave(d); return row;
    },
    /* Social content: the client approves a post or asks for changes */
    reviewPost: async function (id, status, note) {
      var me = await Demo.me(); if (!me || me.role !== 'client') throw denied(); var d = demoData();
      var c = (d.content_posts || []).filter(function (x) { return x.id === id; })[0];
      if (!c || c.client_id !== me.client_id || !P.can(me, 'content', 'edit') || ['review', 'approved', 'changes'].indexOf(c.status) < 0) throw denied();
      if (status === 'changes' && !String(note || '').trim()) throw rejected('Tell us what to change');
      c.status = status; c.client_note = String(note || '').slice(0, 2000); c.updated_at = new Date().toISOString();
      notifyArea(d, me, 'projects', 1, 'content', cliName(d, c.client_id) + (status === 'approved' ? ' approved a ' : ' wants changes to a ') + c.platform + ' post', c.client_note, '#content', status === 'changes');
      demoSave(d);
    },
    /* Proposals: anyone with the private link can read and sign (no account) */
    getProposal: async function (token) { var d = demoData(); var p = (d.proposals || []).filter(function (x) { return x.token === token && (x.status === 'sent' || x.status === 'signed'); })[0]; return p ? proposalView(d, p) : null; },
    signProposal: async function (token, name, sig) {
      var d = demoData(), p = (d.proposals || []).filter(function (x) { return x.token === token; })[0];
      if (!p || p.status !== 'sent') throw rejected('This proposal is not open for signing');
      if (p.valid_until && p.valid_until < P.today()) throw rejected('This proposal has expired. Ask us for a fresh one.');
      if (String(name || '').trim().length < 2) throw rejected('Type your full name to sign');
      var now = new Date().toISOString(), cid = p.client_id;
      if (!cid) { cid = P.uid(); d.clients.push({ id: cid, name: p.company || p.contact_name, contact_name: p.contact_name, email: p.contact_email, phone: '', created_at: now }); }
      var pid = P.uid(); d.projects.push({ id: pid, client_id: cid, inquiry_id: p.inquiry_id, title: p.title, service: p.service || null, stage: 'booked', shoot_date: p.shoot_date, due_date: null, location: '', value: p.total, stage_changed_at: now, created_at: now });
      var dep = Math.round(p.total * p.deposit_pct) / 100, iid = null;
      if (dep > 0) { iid = P.uid(); d.invoices.push({ id: iid, client_id: cid, project_id: pid, number: nextNumber(d), amount: dep, status: 'sent', issued_on: P.today(), due_on: P.today(), paid_on: null, pay_url: '', kind: 'deposit', proposal_id: p.id, reminders: [], paid_via: '', created_at: now }); }
      Object.assign(p, { status: 'signed', signed_name: String(name).trim().slice(0, 200), signed_at: now, signature: sig || '', client_id: cid, project_id: pid, deposit_invoice_id: iid });
      (d.inquiries || []).forEach(function (q) { if (q.id === p.inquiry_id) q.status = 'won'; });
      notifyArea(d, null, 'leads', 1, 'signed', p.contact_name + ' signed ' + p.title, 'Proposal ' + p.number + ' · ' + P.money(p.total), '#proposals', true);
      demoSave(d); return proposalView(d, p);
    },
    /* Paying: in the preview no money moves; the invoice is marked paid as if the card went through */
    payInfo: async function () { var b = (demoData().biz_settings || [])[0] || {}; return { default_pay_url: b.default_pay_url || '', pay_note: b.pay_note || '', online_pay: !!b.online_pay }; },
    payInvoice: async function (id, token) {
      var d = demoData(), me = await Demo.me(), inv = (d.invoices || []).filter(function (i) { return i.id === id; })[0];
      if (token) { var pr = (d.proposals || []).filter(function (x) { return x.token === token; })[0]; inv = pr && (d.invoices || []).filter(function (i) { return i.id === pr.deposit_invoice_id; })[0]; }
      else if (!inv || !me || (me.role === 'client' && inv.client_id !== me.client_id)) throw denied();
      if (!inv || inv.status !== 'sent') throw rejected('This invoice is not open for payment');
      inv.status = 'paid'; inv.paid_on = P.today(); inv.paid_via = 'Card (preview)';
      notifyArea(d, me && me.role !== 'client' ? me : null, 'invoices', 1, 'paid', cliName(d, inv.client_id) + ' paid ' + inv.number, P.money(inv.amount) + ' via Card (preview)', '#invoices');
      demoSave(d); return { demo: true, paid: true };
    },
    /* when this person last opened the portal: returns the visit before this one (null the first time) */
    markSeen: async function () {
      var me = await Demo.me(); if (!me) return null; var d = demoData(), prev = null, now = Date.now();
      d.profiles.forEach(function (u) { if (u.id !== me.id) return; if (u.seen_at && now - new Date(u.seen_at).getTime() > 30 * 6e4) u.seen_prev = u.seen_at; prev = u.seen_prev || null; u.seen_at = new Date(now).toISOString(); });
      demoSave(d); return prev;
    },
    setClientUpdates: async function (on) { var me = await Demo.me(); if (!me || me.role !== 'client') throw denied(); var d = demoData(); d.profiles.forEach(function (u) { if (u.id === me.id) u.notify = Object.assign({}, u.notify, { updates: on !== false }); }); demoSave(d); },
    setNotify: async function (v) { var me = await Demo.me(); if (!me || me.role === 'client') throw denied(); var d = demoData(); d.profiles.forEach(function (u) { if (u.id === me.id) u.notify = { digest: v.digest !== false, urgent: v.urgent !== false }; }); demoSave(d); },
    /* Gmail in the preview: connecting and sending are simulated; sent emails are logged on the contact like the live one */
    gmailStatus: async function () { var me = await Demo.me(); if (!me || me.role === 'client') return null; var g = (demoData().gmail_demo || {})[me.id]; return g ? Object.assign({ connected: true, last_error: '' }, g) : { connected: false }; },
    gmail: async function (action, extra) {
      var me = await Demo.me(); if (!me || me.role === 'client') throw denied(); if (!P.can(me, 'crm')) throw denied();
      var d = demoData(); d.gmail_demo = d.gmail_demo || {};
      if (action === 'start') { d.gmail_demo[me.id] = { google_email: (me.email || 'you').replace(/@.*$/, '') + '@lookatthismedia.com', last_sync: new Date().toISOString() }; demoSave(d); return { demo: true }; }
      if (action === 'sync') { if (!d.gmail_demo[me.id]) throw rejected('Connect Gmail first.'); d.gmail_demo[me.id].last_sync = new Date().toISOString(); demoSave(d); return { logged: 0 }; }
      if (action === 'disconnect') { delete d.gmail_demo[me.id]; demoSave(d); return { disconnected: true }; }
      if (action === 'send') {
        if (!P.can(me, 'crm', 'edit')) throw rejected('Sending email from the CRM needs Edit on the CRM.');
        if (!d.gmail_demo[me.id]) throw rejected('Connect Gmail in Settings first.');
        var to = String((extra || {}).to || '').trim(), subj = String((extra || {}).subject || '').trim();
        if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)) throw rejected('That email address does not look right.');
        if (!subj) throw rejected('Add a subject.');
        (d.crm_email_log = d.crm_email_log || []).push({ id: P.uid(), user_id: me.id, gmail_id: 'demo-' + P.uid(), direction: 'out', contact_email: to.toLowerCase(), contact_name: (extra || {}).contact_name || '', subject: subj.slice(0, 300), snippet: String((extra || {}).body || '').replace(/\s+/g, ' ').slice(0, 200), sent_at: new Date().toISOString() });
        (d.crm_records || []).forEach(function (r) { if (r.key === 'contacts' && String((r.data || {}).email || '').toLowerCase() === to.toLowerCase()) r.data = Object.assign({}, r.data, { lastContact: P.today(), interactions: (r.data.interactions || 0) + 1 }); });
        demoSave(d); return { sent: true, demo: true };
      }
      throw rejected('Unknown action.');
    },
    /* Google Calendar in the preview: connecting is simulated (nothing leaves this tab) */
    gcalStatus: async function () { var me = await Demo.me(); if (!me || me.role === 'client') return null; var g = (demoData().gcal_demo || {})[me.id]; return g ? Object.assign({ connected: true, live_updates: true, last_error: '' }, g) : { connected: false }; },
    gcal: async function (action, extra) {
      var me = await Demo.me(); if (!me || me.role === 'client') throw denied(); var d = demoData(); d.gcal_demo = d.gcal_demo || {};
      if (action === 'start') { d.gcal_demo[me.id] = { google_email: (me.email || 'you').replace(/@.*$/, '') + '@lookatthismedia.com', last_sync: new Date().toISOString() }; demoSave(d); return { demo: true }; }
      if (action === 'sync') { if (!d.gcal_demo[me.id]) throw rejected('Connect Google Calendar first.'); d.gcal_demo[me.id].last_sync = new Date().toISOString(); demoSave(d); return { applied: 0, created: 0, updated: 0 }; }
      if (action === 'disconnect') { delete d.gcal_demo[me.id]; demoSave(d); return { disconnected: true }; }
      throw rejected('Unknown action.');
    },
    resetCalToken: async function () { var me = await Demo.me(); if (!me || me.role === 'client') throw denied(); var d = demoData(), t = P.uid(); d.profiles.forEach(function (u) { if (u.id === me.id) u.cal_token = t; }); demoSave(d); return t; },
    nextInvoiceNumber: async function () { return nextNumber(demoData()); },
    /* Shared key/value store (the CRM keeps each collection as one row). */
    crmPut: async function (key, rows) {
      var me = await Demo.me(); if (!me || me.role === 'client') throw denied(); teamCheck('crm_records', me, 'edit');
      if (!P.CRM_RECORD_KEYS[key]) throw rejected('Unknown CRM list');
      var d = demoData(), list = (d.crm_records = d.crm_records || []), now = new Date().toISOString();
      var migrated = (d.crm_store || []).some(function (x) { return x.key === 'recordsMigrated'; });
      rows.forEach(function (r) { var cur = list.filter(function (x) { return x.key === key && x.rec_id === r.rec_id; })[0];
        /* same rule as the database: a CRM task given to a teammate notifies them */
        if (key === 'tasks' && migrated && r.data && r.data.assignee && !r.data.done && (!cur || (cur.data || {}).assignee !== r.data.assignee)) {
          var to = (d.profiles || []).filter(function (u) { return u.full_name === r.data.assignee && u.role !== 'client' && u.active !== false && P.can(u, 'crm'); })[0];
          if (to) notifyOne(d, me, to.id, 'task', 'Sales task for you: ' + r.data.title, [r.data.due ? 'Due ' + P.date(String(r.data.due).slice(0, 10), true) : '', r.data.contact || ''].filter(Boolean).join(' · '), '#myday');
        }
        var v = { key: key, rec_id: r.rec_id, data: r.data, pos: r.pos || 0, updated_at: now, updated_by: me.id }; if (cur) Object.assign(cur, v); else list.push(v); });
      demoSave(d);
    },
    crmDel: async function (key, ids) {
      var me = await Demo.me(); if (!me || me.role === 'client') throw denied(); teamCheck('crm_records', me, 'edit');
      var d = demoData(); d.crm_records = (d.crm_records || []).filter(function (x) { return !(x.key === key && ids.indexOf(x.rec_id) >= 0); }); demoSave(d);
    },
    kvSet: async function (table, key, value) {
      var me = await Demo.me(); if (!me || me.role === 'client') throw denied();
      teamCheck(table, me, 'edit');
      var d = demoData(), list = (d[table] = d[table] || []), row = list.filter(function (r) { return r.key === key; })[0];
      if (row) { row.value = value; row.updated_at = new Date().toISOString(); row.updated_by = me.id; }
      else list.push({ id: P.uid(), key: key, value: value, updated_at: new Date().toISOString(), updated_by: me.id });
      demoSave(d);
    },
    watch: function (table, cb) { (demoWatchers[table] = demoWatchers[table] || []).push(cb); return function () { demoWatchers[table] = (demoWatchers[table] || []).filter(function (x) { return x !== cb; }); }; },
    /* Nexus: connect computers, link projects; clients see only their own projects' delivery status (schema.sql) */
    nexusPairCode: async function (studio, name) {
      var me = await Demo.me(); if (!me || me.role !== 'owner') throw denied();
      var a = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', c = ''; for (var i = 0; i < 8; i++) c += a[Math.floor(Math.random() * a.length)];
      return { code: c.slice(0, 4) + '-' + c.slice(4), expires_at: new Date(Date.now() + 6e5).toISOString(), demo: true };
    },
    nexusDevice: async function (id, studio, name) {
      var me = await Demo.me(); if (!me || me.role !== 'owner') throw denied(); var d = demoData();
      (d.nexus_devices || []).forEach(function (x) { if (x.id === id && !x.revoked_at) { if (studio != null) x.is_studio = !!studio; if (name && String(name).trim()) x.name = String(name).trim().slice(0, 80); } }); demoSave(d);
    },
    nexusRevoke: async function (id) {
      var me = await Demo.me(); if (!me || me.role !== 'owner') throw denied(); var d = demoData();
      (d.nexus_devices || []).forEach(function (x) { if (x.id === id) { x.revoked_at = new Date().toISOString(); x.is_studio = false; } }); demoSave(d);
    },
    nexusLink: async function (nexusId, projectId) {
      var me = await Demo.me(); if (!me || !P.can(me, 'files', 'edit')) throw denied(); var d = demoData();
      var np = (d.nexus_projects || []).filter(function (x) { return x.id === nexusId; })[0]; if (!np) throw rejected('That Nexus project is not in the list.');
      np.portal_project_id = projectId || null; demoSave(d);
      await Demo.insert('nexus_commands', { kind: 'link_portal', args: { project_id: nexusId, portal_project_id: projectId || null }, portal_project_id: projectId || null });
    },
    /* Replies on a client request: the team (Requests, Edit) and the client (Messages, Edit) both write here; a client reply reopens the thread */
    replyRequest: async function (id, body) {
      var me = await Demo.me(); if (!me) throw denied(); var d = demoData();
      var q = (d.requests || []).filter(function (x) { return x.id === id; })[0]; if (!q) throw denied();
      var team = me.role !== 'client';
      if (team ? !P.can(me, 'requests', 'edit') : (q.client_id !== me.client_id || !P.can(me, 'messages', 'edit'))) throw denied();
      body = String(body || '').trim(); if (!body) throw rejected('Write a reply first');
      var r = { id: P.uid(), request_id: q.id, client_id: q.client_id, body: body.slice(0, 5000), from_client: !team, author_id: me.id, author_name: me.full_name || me.email, created_at: new Date().toISOString() };
      (d.request_replies = d.request_replies || []).push(r);
      if (!team) { q.status = 'open'; notifyArea(d, me, 'requests', 1, 'request', cliName(d, q.client_id) + ' replied', body.slice(0, 300), '#requests', false); }
      demoSave(d); return JSON.parse(JSON.stringify(r));
    },
    /* A client sees when and where their shoots are, and parking. Never crew, shot list, run of show or internal notes. */
    clientShoots: async function () {
      var me = await Demo.me(); if (!me || me.role !== 'client' || !P.can(me, 'projects', 'view')) return [];
      var d = demoData(), mine = (d.projects || []).filter(function (p) { return p.client_id === me.client_id; }).map(function (p) { return p.id; });
      return (d.shoots || []).filter(function (s) { return mine.indexOf(s.project_id) >= 0 && s.status !== 'cancelled'; })
        .map(function (s) { return { id: s.id, project_id: s.project_id, title: s.title, date: s.date, call_time: s.call_time, wrap_time: s.wrap_time, location: s.location, address: s.address, parking: s.parking, status: s.status }; })
        .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    },
    schemaVersion: async function () { return null; },   /* sample data has no database to update */
    clientDeliveryStatus: async function () {
      var me = await Demo.me(); if (!me || me.role !== 'client' || !P.can(me, 'deliveries', 'view')) return [];
      var d = demoData(), mine = (d.projects || []).filter(function (p) { return p.client_id === me.client_id; }).map(function (p) { return p.id; });
      return (d.nexus_projects || []).filter(function (n) { return n.portal_project_id && mine.indexOf(n.portal_project_id) >= 0; }).map(function (n) {
        return { project_id: n.portal_project_id, status: n.status, delivered_at: (n.deliveries || []).reduce(function (m, x) { return x.when > m ? x.when : m; }, ''), deliveries: (n.deliveries || []).length };
      });
    },
    /* Chat: new messages and who is online. Demo: one tab, so it only shows you and a teammate as online. */
    realtime: function (onMessage, onPresence) { setTimeout(function () { onPresence && onPresence(['u-sam']); }, 0); return function () {}; },
    registerClient: async function (p) {
      var r = await client().functions.invoke('register-client', { body: Object.assign({ redirectTo: location.origin + location.pathname.replace(/[^/]*$/, '') + 'login.html' }, p) });
      if (r.error) throw r.error; if (r.data && r.data.error) throw new Error(r.data.error); return r.data;
    },
    invite: async function (p) {
      var d = demoData(); if (d.profiles.some(function (x) { return x.email === p.email; })) { var e = new Error('That email already has access.'); e.code = 'exists'; throw e; }
      d.profiles.push({ id: P.uid(), email: p.email, full_name: p.full_name, role: p.role, client_id: p.client_id || null, active: true, permissions: p.permissions || {} }); demoSave(d);
      return { demo: true };
    }
  };

  /* ---------- live: Supabase ---------- */
  var sb = null, meCache;
  function client() {
    if (!sb) {
      var _url = CFG.supabaseUrl || (location.origin + '/sb');
      var _schema = CFG.supabaseSchema || 'latm';
      sb = window.supabase.createClient(_url, CFG.supabaseAnonKey, {
        auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' },
        db: { schema: _schema }
      });
    }
    return sb;
  }
  function wrap(r) {
    if (r.error) {
      var m = r.error.message || 'Request failed', e = new Error(m);
      var st = r.status || 0, pg = r.error.code || '';
      /* Only a real auth failure makes a page read-only. A rejected value (bad input, constraint) is reported, not treated as lost access. */
      e.code = (st === 401 || st === 403 || pg === '42501' || /JWT|not authorized|row-level/i.test(m)) ? 'denied'
             : (pg === '23505' || st === 409) ? 'exists'
             : (st === 400 || st === 422 || /^(22|23)/.test(pg)) ? 'rejected' : 'unavailable';
      throw e;
    }
    return r.data;
  }
  var Live = {
    mode: 'live',
    me: async function () {
      if (meCache !== undefined) return meCache;
      var s = await client().auth.getSession(); var user = s.data && s.data.session && s.data.session.user;
      if (!user) return (meCache = null);
      var r = await client().from('profiles').select('*').eq('id', user.id).maybeSingle();
      meCache = r.data || { id: user.id, email: user.email, role: null };
      return meCache;
    },
    sendLink: async function (email) {
      var r = await client().auth.signInWithOtp({ email: email, options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname.replace(/[^/]*$/, '') + 'login.html' } });
      if (r.error) {
        var e = new Error(r.error.message); e.code = /signups? not allowed|not found|Signups/i.test(r.error.message) ? 'unknown' : (r.error.status === 429 ? 'slow' : 'unavailable'); throw e;
      }
      return {};
    },
    signOut: async function () { meCache = undefined; await client().auth.signOut(); },
    list: async function (table, opt) {
      var q = client().from(table).select('*');
      if (opt && opt.eq) Object.keys(opt.eq).forEach(function (k) { q = q.eq(k, opt.eq[k]); });
      if (opt && opt.order) q = q.order(opt.order[0], { ascending: opt.order[1] !== false, nullsFirst: false });
      return wrap(await q);
    },
    insert: async function (table, row) { var r = await client().from(table).insert(row).select().maybeSingle(); return wrap(r); },
    update: async function (table, id, patch) { wrap(await client().from(table).update(patch).eq('id', id)); },
    updateMany: async function (table, ids, patch) { wrap(await client().from(table).update(patch).in('id', ids)); },
    remove: async function (table, id) { wrap(await client().from(table).delete().eq('id', id)); },
    reviewDeliverable: async function (id, status, feedback) { wrap(await client().rpc('review_deliverable', { p_id: id, p_status: status, p_feedback: feedback || '' })); },
    addReviewComment: async function (id, t, body) { return wrap(await client().rpc('add_review_comment', { p_deliverable: id, p_t: t, p_body: body })); },
    reviewPost: async function (id, status, note) { wrap(await client().rpc('review_post', { p_id: id, p_status: status, p_note: note || '' })); },
    getProposal: async function (token) { return wrap(await client().rpc('get_proposal', { p_token: token })); },
    signProposal: async function (token, name, sig) { return wrap(await client().rpc('sign_proposal', { p_token: token, p_name: name, p_signature: sig || '' })); },
    payInfo: async function () { return wrap(await client().rpc('pay_info')); },
    /* Card or bank payment through the owner's Stripe account (pays out to Bluevine). Returns { url } to the secure checkout page. */
    payInvoice: async function (id, token) {
      var r = await client().functions.invoke('pay', { body: token ? { proposal_token: token, return_to: location.href } : { invoice_id: id, return_to: location.href } });
      if (r.error) { var msg = r.error.message; try { var j = await r.error.context.json(); msg = j.error || msg; } catch (x) {} var e = new Error(msg); e.code = 'rejected'; throw e; }
      return r.data;
    },
    setNotify: async function (v) { wrap(await client().rpc('set_notify', { p_notify: v })); },
    resetCalToken: async function () { return wrap(await client().rpc('reset_cal_token')); },
    gcalStatus: async function () { return wrap(await client().rpc('gcal_status')) || { connected: false }; },
    gmailStatus: async function () { return wrap(await client().rpc('gmail_status')) || { connected: false }; },
    gmail: async function (action, extra) {
      var r = await client().functions.invoke('crm-mail', { body: Object.assign({ action: action }, extra || {}) });
      if (r.error) { var msg = r.error.message; try { var j = await r.error.context.json(); msg = j.error || msg; } catch (x) {} var e = new Error(msg); e.code = 'rejected'; throw e; }
      return r.data;
    },
    gcal: async function (action, extra) {
      var r = await client().functions.invoke('gcal', { body: Object.assign({ action: action }, extra || {}) });
      if (r.error) { var msg = r.error.message; try { var j = await r.error.context.json(); msg = j.error || msg; } catch (x) {} var e = new Error(msg); e.code = 'rejected'; throw e; }
      return r.data;
    },
    nextInvoiceNumber: async function () { return wrap(await client().rpc('next_invoice_number')); },
    crmPut: async function (key, rows) {
      var me = await Live.me(), now = new Date().toISOString();
      for (var i = 0; i < rows.length; i += 200) wrap(await client().from('crm_records').upsert(rows.slice(i, i + 200).map(function (r) { return { key: key, rec_id: r.rec_id, data: r.data, pos: r.pos || 0, updated_by: me && me.id, updated_at: now }; }), { onConflict: 'key,rec_id' }));
    },
    crmDel: async function (key, ids) { for (var i = 0; i < ids.length; i += 200) wrap(await client().from('crm_records').delete().eq('key', key).in('rec_id', ids.slice(i, i + 200))); },
    kvSet: async function (table, key, value) { var me = await Live.me(); wrap(await client().from(table).upsert({ key: key, value: value, updated_by: me && me.id, updated_at: new Date().toISOString() }, { onConflict: 'key' })); },
    watch: function (table, cb) {
      var ch = client().channel('latm-watch-' + table).on('postgres_changes', { event: '*', schema: (CFG.supabaseSchema || 'latm'), table: table }, function (pl) { cb(pl); }).subscribe();
      return function () { client().removeChannel(ch); };
    },
    realtime: function (onMessage, onPresence) {
      var ch = client().channel('latm-team');
      ch.on('postgres_changes', { event: '*', schema: (CFG.supabaseSchema || 'latm'), table: 'chat_messages' }, function (pl) { onMessage && onMessage(pl); });
      ch.on('presence', { event: 'sync' }, function () { var st = ch.presenceState(), ids = []; Object.keys(st).forEach(function (k) { st[k].forEach(function (x) { if (ids.indexOf(x.user_id) < 0) ids.push(x.user_id); }); }); onPresence && onPresence(ids); });
      ch.subscribe(async function (status) { if (status === 'SUBSCRIBED') { var me = await Live.me(); if (me) ch.track({ user_id: me.id }); } });
      return function () { client().removeChannel(ch); };
    },
    ai: async function (body) {
      var r = await client().functions.invoke('ai', { body: body });
      if (r.error) { var msg = r.error.message, st = 0; try { st = r.error.context.status; var j = await r.error.context.json(); msg = j.error || msg; } catch (x) {} var e = new Error(msg); e.code = st === 403 || st === 401 ? 'denied' : st === 409 || st === 429 || st === 400 ? 'rejected' : 'unavailable'; e.aiMessage = msg; throw e; }
      return r.data;
    },
    aiKeyStatus: async function () { var r = await client().rpc('ai_key_status'); return wrap(r); },
    nexusPairCode: async function (studio, name) { return wrap(await client().rpc('nexus_pair_code', { p_studio: !!studio, p_name: name || '' })); },
    nexusDevice: async function (id, studio, name) { wrap(await client().rpc('nexus_device_update', { p_id: id, p_studio: studio, p_name: name == null ? null : name })); },
    nexusRevoke: async function (id) { wrap(await client().rpc('nexus_device_revoke', { p_id: id })); },
    nexusLink: async function (nexusId, projectId) { wrap(await client().rpc('nexus_link_project', { p_nexus_id: nexusId, p_project_id: projectId || null })); },
    clientDeliveryStatus: async function () { return wrap(await client().rpc('client_delivery_status')) || []; },
    schemaVersion: async function () { try { return wrap(await client().rpc('schema_version')); } catch (e) { return 0; } },
    markSeen: async function () { try { return wrap(await client().rpc('mark_seen')); } catch (e) { return undefined; } },
    setClientUpdates: async function (on) { wrap(await client().rpc('set_client_updates', { p_on: on !== false })); },
    replyRequest: async function (id, body) { return wrap(await client().rpc('reply_request', { p_request: id, p_body: body })); },
    clientShoots: async function () { return wrap(await client().rpc('client_shoots')) || []; },
    setAiKey: async function (key) { wrap(await client().rpc('set_ai_key', { p_key: key })); },
    registerClient: async function (p) {
      var r = await client().functions.invoke('register-client', { body: Object.assign({ redirectTo: location.origin + location.pathname.replace(/[^/]*$/, '') + 'login.html' }, p) });
      if (r.error) throw r.error; if (r.data && r.data.error) throw new Error(r.data.error); return r.data;
    },
    invite: async function (p) {
      var r = await client().functions.invoke('invite-user', { body: Object.assign({ redirectTo: location.origin + location.pathname.replace(/[^/]*$/, '') + 'login.html' }, p) });
      if (r.error) { var msg = r.error.message; try { var j = await r.error.context.json(); msg = j.error || msg; } catch (x) {} var e = new Error(msg); e.code = /exist|registered/i.test(msg) ? 'exists' : 'unavailable'; throw e; }
      return r.data;
    }
  };

  P.DB = LIVE ? Live : Demo;
  P.live = LIVE;

  P.friendly = function (e) {
    var c = e && e.code;
    if (c === 'denied') return 'You do not have access to do that.';
    if (c === 'exists') return e.message || 'That already exists.';
    if (c === 'rejected') return 'That was not saved: ' + (e.message || 'a value was not accepted') + '.';
    if (c === 'unknown') return 'That email is not set up yet. Ask Look At This Media to invite you.';
    if (c === 'slow') return 'Too many tries. Wait a minute, then try again.';
    return 'Something went wrong. Check your connection and try again.';
  };

  /* Load Supabase only when live, then run the page. */
  P.ready = function (fn) {
    function go() { fn(); }
    if (!LIVE) { document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', go) : go(); return; }
    var s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js';
    s.onload = go;
    s.onerror = function () { document.body.innerHTML = '<p style="padding:24px">Could not load the sign-in service. Check your connection and reload.</p>'; };
    document.head.appendChild(s);
  };

  /* Pages call this first: sends anyone without the right role back to sign-in. */
  P.guard = async function (roles) {
    var me = await P.DB.me();
    if (!me) { location.replace('login.html'); return null; }
    if (me.active === false) { location.replace('login.html?noaccess=1'); return null; }
    if (roles.indexOf(me.role) < 0) { location.replace(me.role === 'client' ? 'client.html' : (me.role ? 'team.html' : 'login.html?noaccess=1')); return null; }
    return me;
  };
  P.signOut = async function () { await P.DB.signOut(); location.replace('login.html'); };

  /* Demo strip: says plainly that this is sample data and lets you switch sides. */
  P.demoBar = function (role) {
    if (LIVE) return '';
    var cur = demoRole() || 'team';
    var opts = [['team', 'Alex (owner)'], ['sam', 'Sam (producer)'], ['riley', 'Riley (editor)'], ['client', 'Jordan (client)'], ['u-client2', 'Priya (client, limited)']];
    return '<aside class="demo" aria-label="Preview notice"><span><b>Preview with sample data.</b> Nothing here is real or saved beyond this tab.</span>'
      + '<span class="viewas"><label for="demo-as">View as</label><select id="demo-as" data-demo-as>' + opts.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === cur ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></span>'
      + '<button type="button" data-demo-reset>Reset sample data</button></aside>';
  };
  document.addEventListener('change', function (e) {
    if (!e.target.matches('[data-demo-as]')) return;
    var v = e.target.value; Demo.signInDemo(v); location.href = v === 'client' || v === 'u-client2' ? 'client.html' : 'team.html';
  });
  document.addEventListener('click', function (e) {
    var sw = e.target.closest('[data-demo-switch]');
    if (sw) { Demo.signInDemo(sw.getAttribute('data-demo-switch')); location.href = sw.getAttribute('data-demo-switch') === 'client' ? 'client.html' : 'team.html'; }
    if (e.target.closest('[data-demo-reset]')) { Demo.reset(); location.reload(); }
    if (e.target.closest('[data-signout]')) P.signOut();
    /* the preview's sample data links to files that don't exist: say so instead of opening a "not found" page */
    var sl = !P.live && e.target.closest('a[href]');
    if (sl && /^https:\/\/(example\.com\/|(drive|docs)\.google\.com\/.*\bsample-)/.test(sl.getAttribute('href'))) { e.preventDefault(); P.toast('Sample link in the preview. In your portal it opens the real file.'); }
  });

  P.ICON = {
    overview: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
    leads: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v12H5.5L4 17.5z"/><path d="M8 9h8M8 12h5"/></svg>',
    projects: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="14" rx="2"/><path d="M9 6V4h6v2"/></svg>',
    schedule: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    clients: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/></svg>',
    files: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="6" rx="1.5"/><rect x="3" y="13" width="18" height="6" rx="1.5"/><path d="M7 8h.01M7 16h.01"/></svg>',
    deliveries: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/></svg>',
    invoices: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>',
    requests: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
    studio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="11" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/></svg>',
    ai: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.6L18.5 9.5 13.8 11.3 12 16l-1.8-4.7L5.5 9.5l4.7-1.9z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/></svg>',
    payouts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="6" width="19" height="13" rx="2"/><circle cx="12" cy="12.5" r="2.5"/><path d="M6 9.5h.01M18 15.5h.01"/></svg>',
    myday: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    crm: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="15" height="18" rx="2"/><circle cx="11.5" cy="10" r="2.5"/><path d="M7.5 17a4 4 0 0 1 8 0M19 7h2M19 12h2M19 17h2"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v10H9l-5 4z"/><path d="M8 9h8M8 12h5"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    hash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M9 4 7 20M17 4l-2 16M4 9h16M3 15h16"/></svg>',
    team: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M7.5 14h2M11 14h2M14.5 14h2M7.5 17.5h2M11 17.5h2"/></svg>',
    shoots: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5A1.5 1.5 0 0 1 4.5 7H7l1.5-2h7L17 7h2.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="13" height="10" rx="2"/><path d="M16 11l5-3v10l-5-3"/><path d="M7 5h5"/></svg>',
    crew: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="3"/><circle cx="16.5" cy="9" r="2.5"/><path d="M2.5 19a5.5 5.5 0 0 1 11 0M14 19a4.5 4.5 0 0 1 7.5-3.4"/></svg>',
    content: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
    proposals: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/><path d="M9.5 16.5c1.5-2 2.5 1 4 -1s1.5 1 2.5.5"/></svg>',
    profit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19V5M4 19h16"/><path d="M7 15l4-4 3 3 5-6"/><path d="M15 8h4v4"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/></svg>'
  };
})();
