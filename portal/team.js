/* Look At This Media · team command center */
Portal.ready(async function () {
  var P = Portal, DB = P.DB, esc = P.esc, money = P.money;
  var me = await P.guard(['owner', 'team']); if (!me) return;
  if (me.role === 'owner' && window.LATM_UPDATE) window.LATM_UPDATE.checkSchema(DB);
  P.$('#me-name').textContent = me.full_name || me.email;
  P.$('#me-role').textContent = me.role === 'owner' ? 'Owner' : P.presetName(me);
  P.$('#demo-slot').innerHTML = P.demoBar('team');
  var OWNER = me.role === 'owner';
  function can(area, need) { return P.can(me, area, need || 'view'); }
  /* View-only areas: forms open read-only and save buttons are left out. */
  function ro(area, body, foot) { return can(area, 'edit') ? [body, foot] : ['<fieldset disabled class="ro">' + body + '</fieldset><p class="muted">You can view this but not change it.</p>', '']; }
  function btn(area, html) { return can(area, 'edit') ? html : ''; }

  var S = {}, autoBusy = false;
  var TABLES = [['clients', 'clients'], ['inquiries', 'leads'], ['projects', 'projects'], ['deliverables', 'deliveries'], ['invoices', 'invoices'], ['requests', 'requests'], ['request_replies', 'requests'], ['addons', null], ['profiles', null], ['payout_jobs', 'payouts'], ['payout_settings', 'payouts'], ['chat_channels', 'chat'], ['chat_messages', 'chat'], ['crm_store', 'crm'], ['crm_records', 'crm'], ['planner_items', 'planner'], ['planner_notes', 'planner'], ['project_steps', 'projects'], ['studio_events', 'projects'], ['task_comments', 'projects'], ['task_activity', 'projects'], ['task_templates', 'projects'], ['drive_links', 'projects'], ['ai_config', 'ai'], ['ai_insights', 'ai'], ['ai_log', 'ai'],
    ['notifications', null], ['shoots', 'projects'], ['gear', 'projects'], ['gear_bookings', 'projects'], ['crew_members', 'projects'], ['availability', 'projects'], ['crew_rates', 'payouts'],
    ['content_posts', 'projects'], ['review_comments', 'deliveries'], ['proposals', 'leads'], ['expenses', 'payouts'], ['biz_settings', null],
    ['nexus_devices', 'files'], ['nexus_projects', 'files'], ['nexus_checkouts', 'files'], ['nexus_drives', 'files'], ['nexus_health', 'files'], ['nexus_commands', 'files']];
  async function load() {
    var res = await Promise.all(TABLES.map(function (t) { return (t[1] && !can(t[1])) ? Promise.resolve([]) : DB.list(t[0]).catch(function () { return []; }); }));
    TABLES.forEach(function (t, i) { S[t[0]] = res[i] || []; });
    if (can('crm', 'edit')) { try { var added = await P.crmMigrate(DB, S.crm_store, S.crm_records); if (added) { S.crm_records = S.crm_records.concat(added); S.crm_store = await DB.list('crm_store'); } } catch (e) { /* try again next load */ } }
    S.crm = P.crmCollect(S.crm_store, S.crm_records);
    Object.keys(P.CRM_RECORD_KEYS).forEach(function (k) { CRMW.seed(k, S.crm[k] || []); });
    try { await crmReconcile(); } catch (e) { /* the CRM catches up next time */ }
    // Website leads go straight to the CRM when the studio turns that on (site.config.json → crm.autoSendLeads).
    // The reply task goes to the owner, so a lead never waits on whoever happened to open the board first.
    var auto = ((window.LATM_PORTAL || {}).crm || {}).autoSendLeads;
    if (auto && can('crm', 'edit') && can('leads') && !autoBusy) {
      var fresh = S.inquiries.filter(function (q) { return !q.in_crm && q.status === 'new'; });
      if (fresh.length) { autoBusy = true; try { await sendLeadsToCrm(fresh, { quiet: true }); } catch (e) { /* the Add to CRM button still works */ } finally { autoBusy = false; } }
    }
  }
  /* Keep CRM deals in step with what happened in the command center, so the pipeline never says "Lead" for a signed job:
     proposal sent → the deal moves to Proposal; proposal signed → Closed Won, with its value and project (so winning it
     in the CRM later can't start a second project); lead marked lost → Closed Lost. Only moves deals forward. */
  var STAGE_ORDER = ['Lead', 'Qualified', 'Proposal', 'Negotiation', 'Closed Won', 'Closed Lost'];
  var CRMW = P.crmWriter(DB);
  async function crmReconcile() {
    if (!can('crm', 'edit') || !can('leads')) return;
    var deals = crm('deals');
    if (!deals.length) return;
    var contacts = crm('contacts');
    var t = P.today(), changed = false, out = deals.map(function (d) { return d; });
    function contactFor(name, email) { email = (email || '').toLowerCase(); return contacts.filter(function (c) { return (email && (c.email || '').toLowerCase() === email) || (name && c.name === name); })[0]; }
    function dealFor(c) {
      if (!c) return -1; var best = -1;
      out.forEach(function (d, i) { if (d.contact === c.name && (best < 0 || (['Closed Won', 'Closed Lost'].indexOf(out[best].stage) >= 0 && ['Closed Won', 'Closed Lost'].indexOf(d.stage) < 0))) best = i; });
      return best;
    }
    function move(i, stage, extra) {
      var d = out[i], cur = STAGE_ORDER.indexOf(d.stage);
      if (d.stage === 'Closed Won' || d.stage === 'Closed Lost') { if (extra && extra.projectId && !d.projectId && d.stage === 'Closed Won') { out[i] = Object.assign({}, d, { projectId: extra.projectId }); changed = true; } return; }
      if (stage !== 'Closed Lost' && STAGE_ORDER.indexOf(stage) <= cur && !extra) return;
      var nd = Object.assign({}, d, extra || {});
      if (d.stage !== stage && (STAGE_ORDER.indexOf(stage) > cur || stage === 'Closed Lost')) Object.assign(nd, { stage: stage, stageChangedAt: t, daysInStage: 0, probability: { Proposal: 50, 'Closed Won': 100, 'Closed Lost': 0 }[stage] });
      if (JSON.stringify(nd) !== JSON.stringify(d)) { out[i] = nd; changed = true; }
    }
    (S.proposals || []).forEach(function (p) {
      var q = p.inquiry_id ? S.inquiries.filter(function (x) { return x.id === p.inquiry_id; })[0] : null;
      var i = dealFor(contactFor(q ? q.name : p.contact_name, q ? q.email : p.contact_email)); if (i < 0) return;
      if (p.status === 'signed') move(i, 'Closed Won', { value: Number(p.total) || out[i].value, closeDate: P.localDay(p.signed_at) || t, projectId: p.project_id || out[i].projectId || undefined, proposal: p.number });
      else if (p.status === 'sent') move(i, 'Proposal', !out[i].value && p.total ? { value: Number(p.total), proposal: p.number } : null);
    });
    S.inquiries.forEach(function (q) { if (q.status === 'lost' && q.in_crm) { var i = dealFor(contactFor(q.name, q.email)); if (i >= 0) move(i, 'Closed Lost'); } });
    /* a project started straight from a lead (Make client and project) books that lead's deal, linked to the project.
       Only recent projects, and never one a deal is already linked to, so an old job can't close a repeat client's new deal. */
    var recent = P.addDays(t, -60);
    (S.projects || []).forEach(function (p) {
      if (!p.inquiry_id || !p.created_at || P.localDay(p.created_at) < recent || out.some(function (d) { return d.projectId === p.id; })) return;
      var q = S.inquiries.filter(function (x) { return x.id === p.inquiry_id; })[0]; if (!q) return;
      var i = dealFor(contactFor(q.name, q.email)); if (i < 0) return;
      move(i, 'Closed Won', { projectId: p.id, value: Number(p.value) || out[i].value || 0, closeDate: out[i].stage === 'Closed Won' ? out[i].closeDate : t });
    });
    /* whoever has booked work is a customer now (only Lead and Prospect are moved up; anything you set by hand stays) */
    var cOut = contacts.slice(), cChanged = false;
    out.forEach(function (d) {
      if (d.stage !== 'Closed Won') return;
      cOut.forEach(function (c, j) { if (c.name === d.contact && (!c.status || c.status === 'Lead' || c.status === 'Prospect')) { cOut[j] = Object.assign({}, c, { status: 'Customer' }); cChanged = true; } });
    });
    /* a project delivered in the last two weeks → one "check in about what's next" task for the owner, 30 days out */
    var tasks = crm('tasks'), tOut = null, owner = (S.profiles || []).filter(function (u) { return u.role === 'owner' && u.active !== false; })[0] || me, tid = Date.now();
    (S.projects || []).forEach(function (p) {
      if (p.stage !== 'delivered' || !p.stage_changed_at || P.localDay(p.stage_changed_at) < P.addDays(t, -14)) return;
      if ((tOut || tasks).some(function (x) { return x.fromProject === p.id; })) return;
      var c = client(p.client_id), ct = contactFor(c.contact_name, c.email) || contactFor(c.name, ''); if (!ct) return;
      var due = P.addDays(P.localDay(p.stage_changed_at), 30);
      (tOut = tOut || tasks.slice()).push({ id: tid++, title: 'Check in with ' + ct.name.split(' ')[0] + ' about their next project', description: '"' + p.title + '" was delivered on ' + P.date(P.localDay(p.stage_changed_at), true) + '. Ask how it landed and what is coming up.', contact: ct.name, due: due, priority: 'Medium', done: false, status: 'todo', assignee: owner.full_name, createdBy: 'Studio Board', createdAt: t, fromProject: p.id, subtasks: [], comments: [], statusHistory: [{ status: 'todo', at: t }] });
    });
    if (changed) await saveCrm('deals', out);
    if (cChanged) await saveCrm('contacts', cOut);
    if (tOut) await saveCrm('tasks', tOut);
  }
  function client(id) { return S.clients.filter(function (c) { return c.id === id; })[0] || { name: 'No client' }; }
  function project(id) { return S.projects.filter(function (p) { return p.id === id; })[0]; }
  function fail(e) { P.toast(P.friendly(e)); }

  /* ---------- navigation ---------- */
  var VIEWS = [['overview', 'Overview'], ['myday', 'My Day'], ['calendar', 'Calendar'], ['studio', 'Studio Board'], ['ai', 'AI assistant'], ['chat', 'Team chat'], ['leads', 'Leads'], ['proposals', 'Proposals'],
               ['projects', 'Projects'], ['shoots', 'Shoot days'], ['gear', 'Gear'], ['crew', 'Crew'], ['content', 'Social content'], ['schedule', 'Schedule'], ['clients', 'Clients'],
               ['deliveries', 'Deliveries'], ['files', 'Files and drives'], ['invoices', 'Invoices'], ['profit', 'Profit'], ['payouts', 'Payouts'], ['requests', 'Requests'], ['team', 'Team and access'], ['settings', 'Settings'], ['review', 'Video review']];
  /* the menu, in groups; '@' entries are separate pages */
  var GROUPS = [['', ['overview', 'myday', 'calendar', 'studio', 'chat', 'ai']], ['Sales', ['leads', 'proposals', '@crm']], ['Production', ['projects', 'shoots', 'gear', 'crew', 'content', 'deliveries', 'files']],
                ['Clients', ['clients', 'requests']], ['Money', ['invoices', 'profit', 'payouts']], ['Admin', ['team', 'settings']]];
  var AREA = { myday: 'planner', studio: 'projects', ai: 'ai', chat: 'chat', leads: 'leads', projects: 'projects', schedule: 'projects', clients: 'clients', deliveries: 'deliveries', invoices: 'invoices', requests: 'requests',
               calendar: 'projects', shoots: 'projects', gear: 'projects', crew: 'projects', content: 'projects', proposals: 'leads', profit: 'payouts', payouts: 'payouts', review: 'deliveries', files: 'files' };
  function allowed(v) { return !AREA[v] || can(AREA[v]); }
  function counts() {
    var o = OPS ? OPS.counts() : {};
    return {
      shoots: o.shoots || 0, content: o.content || 0, gear: o.gear || 0, notifications: o.notifications || 0,
      leads: S.inquiries.filter(function (q) { return q.status === 'new'; }).length,
      requests: S.requests.filter(function (r) { return r.status === 'open'; }).length,
      invoices: S.invoices.filter(function (i) { return P.invStatus(i) === 'overdue'; }).length,
      chat: unreadTotal(),
      studio: STUDIO && can('projects') ? STUDIO.unseen() : 0,
      myday: can('planner') ? (S.planner_notes || []).filter(function (n) { return n.to_id === me.id && !n.read; }).length + dayItems(P.today()).filter(function (x) { return x.overdue; }).length : 0
    };
  }
  function nav(cur) {
    var c = counts(); cur = cur === 'review' ? 'deliveries' : cur;
    function link(k) {
      if (k === '@crm') return can('crm') ? '<a class="navlink" href="crm/index.html">' + P.ICON.crm + 'CRM</a>' : '';
      if (!allowed(k)) return '';
      var n = c[k];
      return '<a class="navlink" href="#' + k + '"' + (k === cur ? ' aria-current="page"' : '') + '>' + (P.ICON[k] || '') + P.label(VIEWS, k) + (n ? '<span class="count" aria-label="' + n + ' need attention">' + n + '</span>' : '') + '</a>';
    }
    P.$('#nav').innerHTML = '<div class="navtools"><button class="searchbtn" type="button" data-search aria-label="Search ⌘K (Ctrl K on Windows)">' + (OPS ? OPS.icon.search : '') + '<span>Search</span><kbd>⌘K</kbd></button>' + (OPS ? OPS.bell() : '') + '</div>'
      + GROUPS.map(function (g) { var inner = g[1].map(link).join(''); return inner ? (g[0] ? '<span class="eyebrow">' + g[0] + '</span>' : '') + inner : ''; }).join('');
  }
  var curView = 'overview', curSub = '', OPS = null;
  /* phones: plain lists (Leads, Clients, Invoices...) turn into stacked cards; each cell carries its column name */
  function stackTables() {
    P.$$('#view .tablewrap > table:not([class])').forEach(function (t) {
      var heads = [].map.call(t.querySelectorAll('thead th'), function (h) { return h.textContent.trim(); });
      t.classList.add('stack');
      [].forEach.call(t.querySelectorAll('tbody tr'), function (tr) { [].forEach.call(tr.children, function (td, i) { if (heads[i] && i) td.setAttribute('data-label', heads[i]); }); });
    });
  }
  new MutationObserver(stackTables).observe(P.$('#view'), { childList: true, subtree: true });
  /* phones: the Menu button opens the whole grouped menu instead of the sideways strip */
  function navOpen(on) { document.body.classList.toggle('nav-open', !!on); var b = P.$('#navmore'); if (b) { b.setAttribute('aria-expanded', on ? 'true' : 'false'); b.textContent = on ? 'Close' : 'Menu'; } }
  document.addEventListener('click', function (e) {
    if (e.target.closest('#navmore')) { navOpen(!document.body.classList.contains('nav-open')); return; }
    if (document.body.classList.contains('nav-open') && (e.target.closest('#nav a, #nav button') || !e.target.closest('.side'))) navOpen(false);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.body.classList.contains('nav-open')) { navOpen(false); var b = P.$('#navmore'); if (b) b.focus(); } });
  function route() {
    var parts = location.hash.slice(1).split('/'), v = parts[0] || (OWNER || !can('planner') ? 'overview' : 'myday');
    if (v === 'schedule') { location.replace('#calendar'); return; }
    if (!VIEWS.some(function (x) { return x[0] === v; })) v = 'overview';
    curView = v; curSub = parts[1] || '';
    if (v === 'chat') chatPick(parts[1]);
    nav(v);
    document.body.classList.toggle('in-chat', v === 'chat' && allowed(v));
    if (OPS && OPS.unwire) OPS.unwire();
    P.$('#view').innerHTML = allowed(v) ? R[v]() : head(P.label(VIEWS, v)) + '<div class="card">' + empty('You do not have access to this area.', ' Ask the owner if you need it.') + '</div>';
    if (allowed(v) && AFTER[v]) AFTER[v]();
    /* links straight to one record (from the CRM, emails, the bell): #projects/<id>, #clients/<id>, #leads/<id>, #invoices/<id> */
    var opener = { projects: [openProject, 'projects'], clients: [openClient, 'clients'], leads: [openLead, 'inquiries'], invoices: [openInvoice, 'invoices'] }[v];
    if (curSub && opener && allowed(v) && (S[opener[1]] || []).some(function (r) { return r.id === curSub; })) { var sub0 = curSub; curSub = ''; try { history.replaceState(null, '', location.pathname + location.search + '#' + v); } catch (e) {} setTimeout(function () { opener[0](sub0); }, 0); }
    document.title = P.label(VIEWS, v) + ' · Command Center';
  }
  window.addEventListener('hashchange', function () { route(); P.$('#view').focus({ preventScroll: true }); window.scrollTo(0, 0); });
  async function refresh() { await load(); route(); }

  function head(title, sub, actions) {
    return '<div class="pagehead"><div><h1>' + esc(title) + '</h1>' + (sub ? '<p>' + sub + '</p>' : '') + '</div>' + (actions ? '<div class="toolbar">' + actions + '</div>' : '') + '</div>';
  }
  function empty(t, s) { return '<div class="empty"><b>' + esc(t) + '</b>' + esc(s || '') + '</div>'; }

  /* ---------- views ---------- */
  var R = {}, AFTER = {};

  R.overview = function () {
    var t = P.today(), month = t.slice(0, 7);
    var newLeads = S.inquiries.filter(function (q) { return q.status === 'new'; });
    var active = S.projects.filter(function (p) { return p.stage !== 'delivered'; });
    var dueWeek = active.filter(function (p) { var d = P.days(p.due_date); return d !== null && d >= 0 && d <= 7; });
    var outstanding = S.invoices.filter(function (i) { return i.status === 'sent'; }).reduce(function (s, i) { return s + Number(i.amount || 0); }, 0);
    var collected = S.invoices.filter(function (i) { return i.status === 'paid' && (i.paid_on || '').slice(0, 7) === month; }).reduce(function (s, i) { return s + Number(i.amount || 0); }, 0);
    var owed = S.payout_jobs.filter(function (j) { return !j.paid; }).reduce(function (s, j) { return s + Number(j.crew || 0); }, 0);
    var unreadN = unreadTotal();

    var needs = [];
    newLeads.forEach(function (q) { needs.push({ w: 0, html: '<li><span class="grow"><b>Reply to ' + esc(q.name) + (q.company ? ' · ' + esc(q.company) : '') + '</b><span>' + esc(q.services) + ' · came in ' + P.ago(q.created_at) + '</span></span><a class="btn ghost sm" href="#leads" data-open-lead="' + q.id + '">Open</a></li>' }); });
    S.requests.filter(function (r) { return r.status === 'open'; }).forEach(function (r) { needs.push({ w: 1, html: '<li><span class="grow"><b>' + esc(client(r.client_id).name) + ': ' + esc(r.body) + '</b><span>' + (r.kind === 'changes' ? 'Changes requested' : r.kind === 'addon' ? 'Add-on request' : r.kind === 'review' ? 'Review' : r.kind === 'new_project' ? 'New project request' : 'Client request') + ' · ' + P.ago(r.created_at) + '</span></span><a class="btn ghost sm" href="#requests">Open</a></li>' }); });
    S.invoices.filter(function (i) { return P.invStatus(i) === 'overdue'; }).forEach(function (i) { needs.push({ w: 2, html: '<li><span class="grow"><b>' + esc(client(i.client_id).name) + ' owes ' + money(i.amount) + '</b><span>' + esc(i.number) + ' · due ' + P.when(i.due_on).toLowerCase() + '</span></span><a class="btn ghost sm" href="#invoices">Open</a></li>' }); });
    (S.project_steps || []).filter(function (x) { return x.status === 'blocked'; }).forEach(function (x) { var p = project(x.project_id); if (!p) return; needs.push({ w: 1.5, html: '<li><span class="grow"><b>Stuck: ' + esc(x.title) + ' · ' + esc(p.title) + '</b><span>' + esc(x.note || 'No reason given') + (x.assignee_id ? ' · ' + esc(person(x.assignee_id).full_name || '') : '') + '</span></span><a class="btn ghost sm" href="#projects" data-open-project="' + p.id + '">Open</a></li>' }); });
    active.filter(stalled).forEach(function (p) { needs.push({ w: 2.5, html: '<li><span class="grow"><b>' + esc(p.title) + ' has been in ' + esc(stageName(p.stage)) + ' for ' + stalled(p) + ' days</b><span>' + esc(client(p.client_id).name) + ' · move it on or check what is holding it</span></span><a class="btn ghost sm" href="#projects" data-open-project="' + p.id + '">Open</a></li>' }); });
    dueWeek.forEach(function (p) { needs.push({ w: 3, html: '<li><span class="grow"><b>Deliver ' + esc(p.title) + '</b><span>' + esc(client(p.client_id).name) + ' · due ' + P.when(p.due_date).toLowerCase() + '</span></span><a class="btn ghost sm" href="#projects" data-open-project="' + p.id + '">Open</a></li>' }); });
    needs.sort(function (a, b) { return a.w - b.w; });

    var upcoming = S.projects.filter(function (p) { var d = P.days(p.shoot_date); return d !== null && d >= 0 && d <= 21; }).sort(function (a, b) { return a.shoot_date < b.shoot_date ? -1 : 1; });

    return head('Good ' + (new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening') + ', ' + esc((me.full_name || '').split(' ')[0] || 'team') + '.', 'Here is what needs you today.',
                (can('chat') ? '<a class="btn ghost" href="#chat">Team chat' + (unreadN ? ' · ' + unreadN + ' new' : '') + '</a>' : '') + (can('leads') ? '<a class="btn" href="#leads">View leads</a>' : ''))
      + '<div class="grid kpis">'
      + (can('leads') ? kpi(newLeads.length, 'New leads', '#leads') : '') + (can('projects') ? kpi(active.length, 'Active projects', '#projects') + kpi(dueWeek.length, 'Due in 7 days', '#calendar') : '')
      + (can('invoices') ? kpi(money(outstanding), 'Waiting to be paid', '#invoices') + kpi(money(collected), 'Collected this month', '#invoices') : '') + (can('payouts') ? kpi(money(owed), 'Crew owed', '#payouts/payout') : '')
      + '</div>'
      + '<div class="grid two">'
      + '<section class="card"><header><h2>Needs you</h2><span class="muted">' + needs.length + ' item' + (needs.length === 1 ? '' : 's') + '</span></header>'
      + (needs.length ? '<ul class="list">' + needs.slice(0, 8).map(function (n) { return n.html; }).join('') + '</ul>' : empty('All clear.', ' Nothing is waiting on you.')) + '</section>'
      + '<section class="card"><header><h2>Coming up</h2><a class="muted" href="#calendar">Calendar</a></header>'
      + (upcoming.length ? '<ul class="list">' + upcoming.slice(0, 6).map(function (p) { return '<li><span class="badge line">' + esc(P.date(p.shoot_date, true)) + '</span><span class="grow"><b>' + esc(p.title) + '</b><span>' + esc(client(p.client_id).name) + (p.location ? ' · ' + esc(p.location) : '') + '</span></span></li>'; }).join('') + '</ul>' : empty('No shoots in the next three weeks.')) + '</section>'
      + '</div>'
      + (NEXUS && can('files') ? '<div style="margin-top:18px">' + NEXUS.overviewCard() + '</div>' : '')
      + (can('projects') ? '<section style="margin-top:18px"><div class="pagehead" style="margin-bottom:12px"><h2 style="font-size:20px">Pipeline</h2><a class="muted" href="#projects">All projects</a></div>' + board() + '</section>' : '');
  };
  function kpi(v, l, href) { return '<a class="kpi" href="' + href + '"><b>' + v + '</b><span>' + esc(l) + '</span></a>'; }
  /* ---------- production steps ---------- */
  function stepsOf(pid) { return (S.project_steps || []).filter(function (s) { return s.project_id === pid; }).sort(function (a, b) { return (a.sort || 0) - (b.sort || 0) || (a.created_at < b.created_at ? -1 : 1); }); }
  function stepLate(s) { return s.status !== 'done' && s.due && s.due < P.today(); }
  function stalled(p) { var lim = P.STALL[p.stage]; if (!lim || !p.stage_changed_at) return 0; var d = Math.floor((Date.now() - new Date(p.stage_changed_at).getTime()) / 864e5); return d >= lim ? d : 0; }
  function crew() { return S.profiles.filter(function (u) { return u.role !== 'client' && u.active !== false && P.can(u, 'projects'); }); }
  function stageName(k) { return P.label(P.STAGES, k); }
  function board() {
    var drag = can('projects', 'edit');
    return '<div class="board" data-board>' + P.STAGES.map(function (s) {
      var items = S.projects.filter(function (p) { return p.stage === s[0]; }), older = 0;
      if (s[0] === 'delivered') { var keep = items.filter(function (p) { return !p.stage_changed_at || (Date.now() - new Date(p.stage_changed_at).getTime()) < 30 * 864e5; }); older = items.length - keep.length; items = keep; }
      return '<div class="col" data-stage="' + s[0] + '"><h3>' + esc(s[1]) + '<span>' + items.length + '</span></h3>' + items.map(function (p) {
        var st = stepsOf(p.id), done = st.filter(function (x) { return x.status === 'done'; }).length;
        var open = st.filter(function (x) { return x.status !== 'done'; });
        var who = []; open.forEach(function (x) { if (x.assignee_id && who.indexOf(x.assignee_id) < 0) who.push(x.assignee_id); });
        var stuck = open.filter(function (x) { return x.status === 'blocked'; }).length, late = open.filter(stepLate).length, stall = stalled(p);
        var flags = (stuck ? '<em class="flag stuck">Stuck</em>' : '') + (late ? '<em class="flag late">' + late + ' late</em>' : '') + (stall ? '<em class="flag stall">' + stall + 'd in stage</em>' : '');
        return '<button class="tile" type="button"' + (drag ? ' draggable="true"' : '') + ' data-open-project="' + p.id + '"><b>' + esc(p.title) + '</b><span>' + esc(client(p.client_id).name) + (p.due_date ? ' · due ' + esc(P.date(p.due_date, true)) : '') + '</span>'
          + (st.length ? '<span class="tprog" aria-label="' + done + ' of ' + st.length + ' steps done"><i style="width:' + Math.round(done / st.length * 100) + '%"></i></span><span class="tmeta"><span>' + done + '/' + st.length + ' steps</span><span class="avs">' + who.slice(0, 3).map(function (id) { return avatar(person(id)); }).join('') + '</span></span>' : '')
          + (flags ? '<span class="flags">' + flags + '</span>' : '') + '</button>';
      }).join('') + (older ? '<a class="muted older" href="#projects" data-proj-view="list">' + older + ' delivered earlier</a>' : '') + '</div>';
    }).join('') + '</div>';
  }
  /* Drag a card to another column to change its stage */
  function wireBoard() {
    var b = P.$('[data-board]'); if (!b || !can('projects', 'edit')) return;
    var dragId = null;
    b.addEventListener('dragstart', function (e) { var t = e.target.closest('[data-open-project]'); if (!t) return; dragId = t.dataset.openProject; t.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', dragId); } catch (er) {} });
    b.addEventListener('dragend', function (e) { var t = e.target.closest('.tile'); if (t) t.classList.remove('dragging'); P.$$('.col.over', b).forEach(function (c) { c.classList.remove('over'); }); });
    b.addEventListener('dragover', function (e) { var c = e.target.closest('.col'); if (!c || !dragId) return; e.preventDefault(); P.$$('.col.over', b).forEach(function (x) { if (x !== c) x.classList.remove('over'); }); c.classList.add('over'); });
    b.addEventListener('drop', async function (e) {
      var c = e.target.closest('.col'); if (!c || !dragId) return; e.preventDefault();
      var p = project(dragId), to = c.dataset.stage; dragId = null; if (!p || p.stage === to) { route(); return; }
      var from = p.stage; p.stage = to; p.stage_changed_at = new Date().toISOString(); route();
      try {
        await DB.update('projects', p.id, { stage: to });
        var left = stepsOf(p.id).filter(function (x) { return x.status !== 'done'; }).length;
        P.toast(p.title + ' moved to ' + stageName(to) + (to === 'delivered' && left ? '. ' + left + ' step' + (left === 1 ? ' is' : 's are') + ' still open' : ''));
        if (to === 'delivered') refresh(); // lets the CRM pick it up (a check-in task for what's next)
      } catch (er) { p.stage = from; route(); fail(er); }
    });
  }
  AFTER.overview = function () { wireBoard(); };
  AFTER.projects = function () { wireBoard(); };

  /* Leads */
  var leadFilter = 'open';
  R.leads = function () {
    var rows = S.inquiries.slice().sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; })
      .filter(function (q) { return leadFilter === 'all' ? true : leadFilter === 'open' ? ['won', 'lost'].indexOf(q.status) < 0 : q.status === leadFilter; });
    var notInCrm = S.inquiries.filter(function (q) { return !q.in_crm && ['won', 'lost'].indexOf(q.status) < 0; });
    var crmOk = can('crm', 'edit');
    return head('Leads', 'Every inquiry from the website lands here, with the page and campaign it came from.' + (crmOk ? ' Send them to the CRM to quote, follow up and track the deal.' : ''),
      (crmOk && notInCrm.length ? '<button class="btn" type="button" data-crm-all>Send ' + notInCrm.length + ' to the CRM</button>' : '') + '<div class="who three" role="group" aria-label="Show">' + [['open', 'Open'], ['won', 'Won'], ['all', 'All']].map(function (f) { return '<button type="button" data-lead-filter="' + f[0] + '" aria-pressed="' + (leadFilter === f[0]) + '">' + f[1] + '</button>'; }).join('') + '</div>')
      + (rows.length ? '<div class="tablewrap"><table><thead><tr><th>Name</th><th>Wants</th><th>Date</th><th>Came in</th><th>Status</th>' + (can('crm') ? '<th>CRM</th>' : '') + '</tr></thead><tbody>' + rows.map(function (q) {
        return '<tr class="rowlink" data-open-lead="' + q.id + '" tabindex="0"><td><b style="font-weight:500">' + esc(q.name) + '</b><span class="sub">' + esc(q.company || q.email) + '</span></td><td>' + esc(q.services) + (q.nonprofit === 'Yes' ? '<span class="sub">Nonprofit</span>' : '') + '</td><td>' + (q.event_date ? esc(P.date(q.event_date)) : '<span class="muted">' + esc(q.timeframe || '—') + '</span>') + '</td><td>' + P.ago(q.created_at) + (q.utm_source ? '<span class="sub">via ' + esc(q.utm_source) + '</span>' : '') + '</td><td>' + P.badge(q.status, P.label(P.LEAD, q.status)) + '</td>' + (can('crm') ? '<td>' + (q.in_crm ? '<a class="badge ok" href="crm/index.html#/intake" style="text-decoration:none">In CRM</a>' : (crmOk ? '<button class="btn ghost sm" type="button" data-crm-lead="' + q.id + '">Add to CRM</button>' : '<span class="muted">Not yet</span>')) + '</td>' : '') + '</tr>';
      }).join('') + '</tbody></table></div>' : '<div class="card">' + empty('No leads here.', ' New inquiries from the website will appear automatically.') + '</div>');
  };
  function openLead(id) {
    var q = S.inquiries.filter(function (x) { return x.id === id; })[0]; if (!q) return;
    var body = '<div style="display:flex;gap:8px;flex-wrap:wrap">' + P.badge(q.status, P.label(P.LEAD, q.status)) + (q.nonprofit === 'Yes' ? '<span class="badge line">Nonprofit</span>' : '') + '</div>'
      + '<dl class="facts"><dt>Email</dt><dd><a href="mailto:' + esc(q.email) + '">' + esc(q.email) + '</a></dd><dt>Company</dt><dd>' + esc(q.company || '—') + '</dd><dt>Wants</dt><dd>' + esc(q.services) + '</dd><dt>Date</dt><dd>' + (q.event_date ? esc(P.date(q.event_date)) : '—') + '</dd><dt>Timeframe</dt><dd>' + esc(q.timeframe || '—') + '</dd><dt>Sent from</dt><dd>' + esc(q.sent_from || '—') + '</dd><dt>Campaign</dt><dd>' + esc([q.utm_source, q.utm_medium, q.utm_campaign].filter(Boolean).join(' · ') || '—') + '</dd><dt>Received</dt><dd>' + esc(new Date(q.created_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })) + '</dd></dl>'
      + '<div class="quote">' + esc(q.message) + '</div>'
      + P.form([{ name: 'status', label: 'Status', type: 'select', options: P.LEAD, wide: true }], q);
    if (!can('leads', 'edit')) { P.drawer(q.name, ro('leads', body, '')[0]); return; }
    P.drawer(q.name, body, '<a class="btn ghost" href="mailto:' + esc(q.email) + '?subject=' + encodeURIComponent('Your ' + (q.services || 'project') + ' inquiry') + '">Reply by email</a>' + (can('crm', 'edit') && !q.in_crm ? '<button class="btn ghost" type="button" data-act="crm">Add to CRM</button>' : '') + '<button class="btn ghost" type="button" data-act="proposal">Make proposal</button><button class="btn ghost" type="button" data-act="convert">Make client and project</button><button class="btn" type="button" data-act="save">Save</button>', function (d) {
      d.addEventListener('click', async function (e) {
        var a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'save') { try { await DB.update('inquiries', q.id, { status: d.querySelector('[name=status]').value }); P.closeDrawer(); P.toast('Lead updated'); refresh(); } catch (er) { fail(er); } }
        if (a.dataset.act === 'convert') convertLead(q);
        if (a.dataset.act === 'proposal') { P.closeDrawer(true); location.hash = '#proposals'; setTimeout(function () { OPS.newProposalFromLead(q.id); }, 0); }
        if (a.dataset.act === 'crm') { P.closeDrawer(); sendLeadsToCrm([q]); }
      });
    });
  }
  /* Website lead → CRM: contact (no duplicates), deal at Lead, a "reply" task for you, and an intake entry for quoting */
  async function sendLeadsToCrm(list, opt) {
    opt = opt || {};
    var t = P.today(), n = 0, owner = (S.profiles || []).filter(function (p) { return p.role === 'owner'; })[0] || me;
    function get(k) { return crm(k).slice(); }
    var contacts = get('contacts'), deals = get('deals'), tasks = get('tasks'), subs = get('submissions'), id = Date.now();
    list.forEach(function (q) {
      var name = q.name, email = (q.email || '').toLowerCase(), source = q.utm_source ? q.utm_source.charAt(0).toUpperCase() + q.utm_source.slice(1) : 'Website';
      var c = contacts.filter(function (x) { return (email && (x.email || '').toLowerCase() === email) || x.name === name; })[0];
      if (!c) { c = { id: id++, name: name, company: q.company || '', email: q.email || '', phone: '', status: 'Lead', tags: (q.services || '').split(', ').filter(Boolean), score: 50, lastContact: (q.created_at || t).slice(0, 10), interactions: 1, leadSource: source, contactFrequency: 'weekly' }; contacts.push(c); }
      var title = (q.services || 'New project') + ' · ' + (q.company || q.name);
      if (!deals.some(function (d) { return d.contact === c.name && ['Closed Won', 'Closed Lost'].indexOf(d.stage) < 0; }))
        deals.push({ id: id++, title: title, contact: c.name, value: 0, stage: 'Lead', probability: 10, closeDate: q.event_date || '', daysInStage: 0, health: 'good', ownerId: owner.id, stageChangedAt: t, leadSource: source });
      tasks.push({ id: id++, title: 'Reply to ' + name + ' about ' + (q.services || 'their inquiry'), description: q.message || '', contact: c.name, due: t, priority: 'High', done: false, status: 'todo', assignee: owner.full_name, createdBy: opt.quiet ? 'Website' : me.full_name, createdAt: t, subtasks: [], comments: [], statusHistory: [{ status: 'todo', at: t }] });
      subs.unshift({ id: id++, clientName: name, clientEmail: q.email || '', company: q.company || '', submittedAt: (q.created_at || t).slice(0, 10), status: 'new', assignedTo: owner.full_name, teamNote: '', quoteId: null,
        answers: { 'What do you need?': (q.services || '').split(', ').filter(Boolean), 'Date or deadline': q.event_date || '', 'How soon are you looking to get started?': q.timeframe || '', 'Tell us about the project': q.message || '', 'Nonprofit': q.nonprofit || 'No', 'Came from': [q.sent_from, q.utm_source, q.utm_campaign].filter(Boolean).join(' · ') } });
      n++;
    });
    try {
      await saveCrm('contacts', contacts); await saveCrm('deals', deals); await saveCrm('tasks', tasks); await saveCrm('submissions', subs);
      await DB.updateMany('inquiries', list.map(function (q) { return q.id; }), { in_crm: true });
      if (opt.quiet) { list.forEach(function (q) { q.in_crm = true; }); return; }
      P.toast(n === 1 ? list[0].name + ' is in the CRM, with a reply task for you' : n + ' leads sent to the CRM'); refresh();
    } catch (er) { if (opt.quiet) throw er; fail(er); }
  }
  function convertLead(q) {
    var F = [{ name: 'client_name', label: 'Client name', required: true, value: q.company || q.name, wide: true }, { name: 'contact_name', label: 'Contact', value: q.name }, { name: 'email', label: 'Email', type: 'email', value: q.email },
             { name: 'title', label: 'Project title', required: true, value: (q.services || 'Project') + (q.company ? ' · ' + q.company : ''), wide: true },
             { name: 'service', label: 'Service', type: 'select', options: P.SERVICES, value: (q.services || '').split(', ')[0] }, { name: 'value', label: 'Value ($)', type: 'number' },
             { name: 'shoot_date', label: 'Shoot date', type: 'date', value: q.event_date || '' }, { name: 'due_date', label: 'Due date', type: 'date' }];
    P.drawer('New client and project', P.form(F), '<button class="btn" type="button" data-act="go">Create</button>', function (d) {
      d.querySelector('[data-act=go]').addEventListener('click', async function () {
        var v = P.readForm(d, F); if (!v) return;
        try {
          var existing = S.clients.filter(function (c) { return (c.email && c.email === v.email) || c.name.toLowerCase() === v.client_name.toLowerCase(); })[0];
          var c = existing || await DB.insert('clients', { name: v.client_name, contact_name: v.contact_name, email: v.email });
          var np = await DB.insert('projects', { client_id: c.id, title: v.title, service: v.service, stage: 'booked', shoot_date: v.shoot_date, due_date: v.due_date, value: v.value, inquiry_id: q.id });
          if (np) await P.addStandardSteps(np);
          await DB.update('inquiries', q.id, { status: 'won' });
          P.closeDrawer(); P.toast(existing ? 'Project added to ' + c.name : 'Client and project created'); location.hash = '#projects'; refresh();
        } catch (er) { fail(er); }
      });
    });
  }

  /* Projects */
  var projView = 'board';
  R.projects = function () {
    return head('Projects', can('projects', 'edit') ? 'Drag a card to change its stage. Open a project to assign its steps. Clients see the stage on their portal.' : 'Every project and its steps. Tick off the steps assigned to you.',
      '<div class="who three" role="group" aria-label="View"><button type="button" data-proj-view="board" aria-pressed="' + (projView === 'board') + '">Board</button><button type="button" data-proj-view="list" aria-pressed="' + (projView === 'list') + '">List</button><button type="button" data-goto="#studio/team">Workload</button></div>' + btn('projects', '<button class="btn" type="button" data-new="project">New project</button>'))
      + (projView === 'board' ? '<h2 class="sr">Pipeline by stage</h2>' + board() : projTable(S.projects));
  };
  function projTable(rows) {
    if (!rows.length) return '<div class="card">' + empty('No projects yet.', ' Turn a lead into a project, or add one.') + '</div>';
    return '<div class="tablewrap"><table><thead><tr><th>Project</th><th>Service</th><th>Shoot</th><th>Due</th><th>Stage</th><th>Steps</th><th class="num">Value</th></tr></thead><tbody>' + rows.slice().sort(function (a, b) { return (a.due_date || 'z') < (b.due_date || 'z') ? -1 : 1; }).map(function (p) {
      return '<tr class="rowlink" tabindex="0" data-open-project="' + p.id + '"><td><b style="font-weight:500">' + esc(p.title) + '</b><span class="sub">' + esc(client(p.client_id).name) + '</span></td><td>' + esc(p.service || '—') + '</td><td>' + esc(P.date(p.shoot_date)) + '</td><td>' + esc(P.date(p.due_date)) + '</td><td>' + P.badge(p.stage, P.label(P.STAGES, p.stage)) + '</td><td>' + (function () { var st = stepsOf(p.id); if (!st.length) return '—'; var d = st.filter(function (x) { return x.status === 'done'; }).length, b = st.some(function (x) { return x.status === 'blocked'; }); return d + '/' + st.length + (b ? ' · <b>stuck</b>' : ''); })() + '</td><td class="num">' + (p.value ? money(p.value) : '—') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  var PF = function () { return [
    { name: 'title', label: 'Title', required: true, wide: true },
    { name: 'client_id', label: 'Client', type: 'select', options: S.clients.map(function (c) { return [c.id, c.name]; }), required: true },
    { name: 'service', label: 'Service', type: 'select', options: P.SERVICES },
    { name: 'stage', label: 'Stage', type: 'select', options: P.STAGES, help: 'The client sees this on their portal.' },
    { name: 'value', label: 'Value ($)', type: 'number' },
    { name: 'shoot_date', label: 'Shoot date', type: 'date' }, { name: 'due_date', label: 'Delivery due', type: 'date' },
    { name: 'location', label: 'Location', wide: true }]; };
  function openProject(id) {
    var p = id ? project(id) : null;
    if (id && !p) return;
    if (!id && !S.clients.length) { P.toast('Add a client first'); location.hash = '#clients'; return; }
    var F = PF();
    var extra = '';
    if (p) extra += stepsCard(p);
    if (p && can('projects')) { var shs = (S.shoots || []).filter(function (x) { return x.project_id === p.id; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      extra += '<div class="card" style="padding:16px"><header role="none"><h2 style="font-size:16px">Shoot days</h2>' + (can('projects', 'edit') ? '<button class="btn ghost sm" type="button" data-act="plan-shoot">Plan a shoot day</button>' : '') + '</header>' + (shs.length ? '<ul class="list">' + shs.map(function (x) { return '<li><span class="grow"><b>' + esc(x.title) + '</b><span>' + esc(P.date(x.date, true)) + (x.call_time ? ' · call ' + esc(P.clock(x.call_time)) : '') + '</span></span><a class="btn ghost sm" href="#shoots/' + x.id + '" data-close-go>Open</a></li>'; }).join('') + '</ul>' : '<p class="muted">No shoot day pack yet.</p>') + '</div>'; }
    if (p && can('projects')) {
      var fl = (S.drive_links || []).filter(function (l) { return l.project_id === p.id; }), fo = P.FOLDER_SLOTS.map(function (f) { return [f, fl.filter(function (l) { return l.slot === f[0]; })[0]]; }).filter(function (x) { return x[1]; });
      var ho = fl.filter(function (l) { return l.slot === 'handoff'; }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; })[0];
      extra += '<div class="card" style="padding:16px"><header role="none"><h2 style="font-size:16px">Drive folders</h2><a class="btn ghost sm" href="#studio/files" data-close-drawer>All files</a></header>'
        + (fo.length ? '<div class="fslots">' + fo.map(function (x) { return '<span class="fslot set' + (x[0][0] === (P.STAGE_SLOT[p.stage] || [])[0] ? ' cur' : '') + '"><a href="' + esc(x[1].url) + '" target="_blank" rel="noopener" data-drive-link>' + esc(x[0][1]) + '</a></span>'; }).join('') + '</div>' : '<p class="muted">No folders linked yet. Set them up under Studio Board → Files.</p>')
        + (ho ? '<p class="muted small" style="margin-top:8px">Last hand-off: ' + esc(ho.title || 'a note') + ', ' + esc(P.ago(ho.created_at)) + '.</p>' : '') + '</div>';
    }
    if (p && NEXUS && can('files')) extra += NEXUS.projectCard(p);
    if (p) {
      var dl = S.deliverables.filter(function (d) { return d.project_id === p.id; });
      var inv = S.invoices.filter(function (i) { return i.project_id === p.id; });
      extra += '<div class="card" style="padding:16px"><header role="none"><h2 style="font-size:16px">Deliveries</h2><button class="btn ghost sm" type="button" data-act="add-deliv">Add delivery</button></header>' + (dl.length ? '<ul class="list">' + dl.map(function (d) { return '<li><span class="grow"><b>' + esc(d.title) + '</b><span>' + esc(d.kind || '') + (d.client_feedback ? ' · “' + esc(d.client_feedback) + '”' : '') + '</span></span>' + P.badge(d.status, d.status === 'changes' ? 'Changes asked' : d.status === 'approved' ? 'Approved' : 'Ready') + '</li>'; }).join('') + '</ul>' : '<p class="muted">Nothing delivered yet.</p>') + '</div>'
        + '<div class="card" style="padding:16px"><header role="none"><h2 style="font-size:16px">Invoices</h2><button class="btn ghost sm" type="button" data-act="add-inv">Add invoice</button></header>' + (inv.length ? '<ul class="list">' + inv.map(function (i) { var st = P.invStatus(i); return '<li><span class="grow"><b>' + esc(i.number) + ' · ' + money(i.amount) + '</b><span>' + (i.due_on ? 'Due ' + esc(P.date(i.due_on)) : 'Not sent') + '</span></span>' + P.badge(st, st[0].toUpperCase() + st.slice(1)) + '</li>'; }).join('') + '</ul>' : '<p class="muted">No invoices yet.</p>') + '</div>';
    }
    var rp = ro('projects', P.form(F, p || { stage: 'booked' }), (p ? '<button class="btn ghost" type="button" data-act="del">Delete</button>' : '') + '<button class="btn" type="button" data-act="save">' + (p ? 'Save' : 'Create project') + '</button>');
    if (!can('deliveries', 'edit')) extra = extra.replace('<button class="btn ghost sm" type="button" data-act="add-deliv">Add delivery</button>', '');
    if (!can('invoices', 'edit')) extra = extra.replace('<button class="btn ghost sm" type="button" data-act="add-inv">Add invoice</button>', '');
    if (!can('invoices')) extra = extra.replace(/<div class="card" style="padding:16px"><header role="none"><h2 style="font-size:16px">Invoices[\s\S]*$/, '');
    var newHelp = p ? '' : '<p class="muted">Standard steps for the service are added for you. Assign them once the project is created.</p>';
    P.drawer(p ? p.title : 'New project', (p ? extra + '<h3 class="drawer-sub">Details</h3>' + rp[0] : rp[0] + newHelp), rp[1], function (d) {
      if (p) wireSteps(d, p);
      if (p && NEXUS && can('files')) NEXUS.wireProject(d, p);
      d.addEventListener('click', async function (e) {
        var a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'save') {
          var v = P.readForm(d, F); if (!v) return;
          try {
            if (p) { await DB.update('projects', p.id, v); P.closeDrawer(); P.toast('Project saved'); refresh(); }
            else { var np = await DB.insert('projects', v); var n = np ? await P.addStandardSteps(np) : 0; P.closeDrawer(); P.toast('Project created' + (n ? ' with ' + n + ' steps' : '')); await refresh(); if (np) openProject(np.id); }
          } catch (er) { fail(er); }
        }
        if (a.dataset.act === 'del') {
          if (!a.dataset.armed) { a.dataset.armed = '1'; a.textContent = 'Click again to delete'; a.classList.add('danger-confirm'); setTimeout(function () { delete a.dataset.armed; a.textContent = 'Delete'; a.classList.remove('danger-confirm'); }, 4000); return; }
          try { await DB.remove('projects', p.id); P.closeDrawer(); P.toast('Project deleted'); refresh(); } catch (er) { fail(er); }
        }
        if (a.dataset.act === 'add-deliv') openDeliverable(null, p.id);
        if (a.dataset.act === 'plan-shoot') { P.closeDrawer(true); OPS.planShoot(p.id); }
        if (a.dataset.act === 'add-inv') openInvoice(null, p.id);
      });
    });
  }

  /* Steps panel inside a project */
  function canStep(x) { return can('projects', 'edit') || (x.assignee_id === me.id && can('projects')); }
  function stepsCard(p) {
    var st = stepsOf(p.id), done = st.filter(function (x) { return x.status === 'done'; }).length, edit = can('projects', 'edit'), people = crew();
    function row(x) {
      var late = stepLate(x), mine = canStep(x), u = x.assignee_id ? person(x.assignee_id) : null;
      var meta = edit
        ? '<span class="stepmeta"><label class="sr" for="sa-' + x.id + '">Who</label><select class="mini-sel" id="sa-' + x.id + '" data-step-assignee="' + x.id + '"><option value="">Unassigned</option>' + people.map(function (v) { return '<option value="' + v.id + '"' + (v.id === x.assignee_id ? ' selected' : '') + '>' + esc(v.full_name || v.email) + '</option>'; }).join('') + '</select><label class="sr" for="sd-' + x.id + '">Due</label><input class="mini-date" type="date" id="sd-' + x.id + '" data-step-due="' + x.id + '" value="' + esc(x.due || '') + '"></span>'
        : '<span>' + (u ? esc(u.full_name || u.email) : 'Unassigned') + (x.due ? ' · due ' + esc(P.date(x.due, true)) : '') + '</span>';
      return '<li class="pstep ' + x.status + (late ? ' late' : '') + '" data-step="' + x.id + '"><input type="checkbox" class="tick" data-step-done="' + x.id + '" aria-label="' + esc(x.title) + ' done"' + (x.status === 'done' ? ' checked' : '') + (mine ? '' : ' disabled') + '>'
        + '<span class="grow"><b>' + (STUDIO ? '<button type="button" class="linkbtn steptitle" data-step-open="' + x.id + '">' + esc(x.title) + '</button>' : esc(x.title)) + (late ? ' <em class="flag late">late</em>' : '') + (['doing', 'review', 'approval'].indexOf(x.status) >= 0 ? ' <em class="flag stall">' + esc(P.label(P.STEP_STATUS, x.status)) + '</em>' : '') + '</b>' + meta + (x.status === 'blocked' ? '<span class="stuck-note">Stuck: ' + esc(x.note || 'no reason given') + '</span>' : '') + '</span>'
        + '<span class="stepact">' + (mine && x.status !== 'done' ? (x.status === 'blocked' ? '<button class="btn quiet sm" type="button" data-step-unstick="' + x.id + '">Unstuck</button>' : '<button class="btn quiet sm" type="button" data-step-stuck="' + x.id + '">Stuck</button>') : '') + (edit ? '<button class="btn quiet sm" type="button" data-step-del="' + x.id + '" aria-label="Remove ' + esc(x.title) + '">✕</button>' : '') + '</span></li>';
    }
    var tpl = P.STEP_TEMPLATES[p.service];
    return '<div class="card stepcard" style="padding:16px" data-steps-card="' + p.id + '"><header role="none"><h2 style="font-size:16px">Steps</h2><span class="muted">' + (st.length ? done + ' of ' + st.length + ' done' : 'None yet') + '</span></header>'
      + (st.length ? '<span class="tprog big"><i style="width:' + Math.round(done / st.length * 100) + '%"></i></span><ul class="list steplist">' + st.map(row).join('') + '</ul>' : '<p class="muted">Break the work into steps so everyone knows who is doing what, by when.</p>')
      + (edit ? '<form class="stepadd" data-step-add="' + p.id + '"><label class="sr" for="na-' + p.id + '">New step</label><input id="na-' + p.id + '" name="stitle" placeholder="Add a step, e.g. Color grade" autocomplete="off"><label class="sr" for="nw-' + p.id + '">Who</label><select class="mini-sel" id="nw-' + p.id + '" name="swho"><option value="">Unassigned</option>' + people.map(function (v) { return '<option value="' + v.id + '">' + esc(v.full_name || v.email) + '</option>'; }).join('') + '</select><label class="sr" for="nd-' + p.id + '">Due</label><input class="mini-date" type="date" id="nd-' + p.id + '" name="sdue"><button class="btn sm" type="submit">Add</button></form>'
        + (!st.length && tpl ? '<button class="btn ghost sm" type="button" data-step-template="' + p.id + '" style="margin-top:10px">Add the standard ' + esc(p.service) + ' steps</button>' : '') : '')
      + '</div>';
  }
  async function reloadSteps() { try { S.project_steps = await DB.list('project_steps'); } catch (e) {} }
  function wireSteps(d, p) {
    async function redraw() {
      await reloadSteps();
      var c = d.querySelector('[data-steps-card]'); if (c) { var w = document.createElement('div'); w.innerHTML = stepsCard(p); c.replaceWith(w.firstChild); }
      route();
    }
    async function save(id, patch, msg) { try { await DB.update('project_steps', id, patch); if (msg) P.toast(msg); await redraw(); } catch (er) { fail(er); await redraw(); } }
    d.addEventListener('change', function (e) {
      var t = e.target;
      if (t.dataset.stepDone) save(t.dataset.stepDone, { status: t.checked ? 'done' : 'todo' }, t.checked ? 'Step done' : null);
      else if (t.dataset.stepAssignee !== undefined) { var who = t.value || null; save(t.dataset.stepAssignee, { assignee_id: who }, who ? 'Assigned to ' + (person(who).full_name || '') : 'Unassigned'); }
      else if (t.dataset.stepDue !== undefined) save(t.dataset.stepDue, { due: t.value || null });
    });
    d.addEventListener('submit', async function (e) {
      var f = e.target.closest('[data-step-add]'); if (!f) return; e.preventDefault();
      var title = f.stitle.value.trim(); if (!title) { f.stitle.focus(); return; }
      try { await DB.insert('project_steps', { project_id: p.id, title: title, assignee_id: f.swho.value || null, due: f.sdue.value || null, status: 'todo', sort: stepsOf(p.id).length }); await redraw(); var n = d.querySelector('[data-step-add] input[name=stitle]'); if (n) n.focus(); } catch (er) { fail(er); }
    });
    d.addEventListener('click', async function (e) {
      var t;
      if ((t = e.target.closest('[data-step-open]'))) { P.closeDrawer(true); STUDIO.openTask(t.dataset.stepOpen); }
      else if ((t = e.target.closest('[data-step-template]'))) { try { var n = await P.addStandardSteps(p); P.toast(n + ' steps added. Assign them below.'); await redraw(); } catch (er) { fail(er); } }
      else if ((t = e.target.closest('[data-step-del]'))) { try { await DB.remove('project_steps', t.dataset.stepDel); await redraw(); } catch (er) { fail(er); } }
      else if ((t = e.target.closest('[data-step-unstick]'))) save(t.dataset.stepUnstick, { status: 'doing', note: '' }, 'Back on track');
      else if ((t = e.target.closest('[data-step-stuck]'))) {
        var li = t.closest('li'); if (li.querySelector('.stuckform')) return;
        var f = document.createElement('form'); f.className = 'stuckform';
        f.innerHTML = '<label class="sr" for="why-' + t.dataset.stepStuck + '">What is blocking it?</label><input id="why-' + t.dataset.stepStuck + '" name="why" placeholder="What is blocking it?" required autocomplete="off"><button class="btn sm" type="submit">Flag it</button><button class="btn quiet sm" type="button" data-cancel>Cancel</button>';
        li.querySelector('.grow').appendChild(f); f.why.focus();
        f.addEventListener('click', function (ev) { if (ev.target.closest('[data-cancel]')) f.remove(); });
        f.addEventListener('submit', async function (ev) {
          ev.preventDefault(); ev.stopPropagation(); var why = f.why.value.trim(); if (!why) { f.why.focus(); P.toast('Say why first'); return; }
          var x = (S.project_steps || []).filter(function (s) { return s.id === t.dataset.stepStuck; })[0];
          await save(t.dataset.stepStuck, { status: 'blocked', note: why }, null);
          var told = await tellOwners('Stuck on "' + (x ? x.title : 'a step') + '": ' + why, p.title);
          P.toast(told ? 'Flagged. The owner has a note in My Day.' : 'Flagged as stuck');
        });
      }
    });
  }
  /* A stuck step lands in the owner's My Day */
  async function tellOwners(text, related) {
    if (!can('planner', 'edit')) return false;
    var owners = S.profiles.filter(function (u) { return u.role === 'owner' && u.active !== false && u.id !== me.id; }), n = 0;
    for (var i = 0; i < owners.length; i++) { try { await DB.insert('planner_notes', { from_id: me.id, to_id: owners[i].id, body: text, related: related || '', read: false }); n++; } catch (e) {} }
    return n > 0;
  }

  /* Schedule */
  R.schedule = function () {
    var ev = [];
    S.projects.forEach(function (p) {
      if (p.shoot_date && P.days(p.shoot_date) >= -1) ev.push({ d: p.shoot_date, t: 'Shoot', p: p });
      if (p.due_date && p.stage !== 'delivered' && P.days(p.due_date) >= -14) ev.push({ d: p.due_date, t: 'Delivery due', p: p });
    });
    ev.sort(function (a, b) { return a.d < b.d ? -1 : 1; });
    var groups = {};
    ev.forEach(function (e) { var n = P.days(e.d), k = n < 0 ? 'Past due' : n <= 6 ? 'This week' : n <= 13 ? 'Next week' : 'Later'; (groups[k] = groups[k] || []).push(e); });
    var order = ['Past due', 'This week', 'Next week', 'Later'].filter(function (k) { return groups[k]; });
    return head('Schedule', 'Shoots and delivery dates across every project.')
      + (order.length ? order.map(function (k) {
        return '<section class="card" style="margin-bottom:14px"><header><h2>' + k + '</h2></header><ul class="list">' + groups[k].map(function (e) {
          return '<li><span class="badge ' + (e.t === 'Shoot' ? 'hold' : 'line') + '" style="min-width:110px;justify-content:center">' + esc(P.date(e.d, true)) + '</span><span class="grow"><b>' + e.t + ': ' + esc(e.p.title) + '</b><span>' + esc(client(e.p.client_id).name) + (e.p.location && e.t === 'Shoot' && e.p.location !== client(e.p.client_id).name ? ' · ' + esc(e.p.location) : '') + ' · ' + P.when(e.d) + '</span></span><button class="btn ghost sm" type="button" data-open-project="' + e.p.id + '">Open</button></li>';
        }).join('') + '</ul></section>';
      }).join('') : '<div class="card">' + empty('Nothing scheduled.', ' Add shoot and delivery dates to projects to see them here.') + '</div>');
  };

  /* Clients */
  R.clients = function () {
    return head('Clients', 'Invite a client to their portal so they can follow projects, get deliveries and pay invoices.', btn('clients', '<button class="btn" type="button" data-new="client">Add client</button>'))
      + (S.clients.length ? '<div class="tablewrap"><table><thead><tr><th>Client</th><th>Contact</th><th>Projects</th><th class="num">Billed</th><th>Portal</th></tr></thead><tbody>' + S.clients.slice().sort(function (a, b) { return a.name < b.name ? -1 : 1; }).map(function (c) {
        var proj = S.projects.filter(function (p) { return p.client_id === c.id; }), billed = S.invoices.filter(function (i) { return i.client_id === c.id && i.status !== 'draft'; }).reduce(function (s, i) { return s + Number(i.amount || 0); }, 0);
        var hasAccess = S.profiles.some(function (u) { return u.client_id === c.id; });
        return '<tr class="rowlink" tabindex="0" data-open-client="' + c.id + '"><td><b style="font-weight:500">' + esc(c.name) + '</b></td><td>' + esc(c.contact_name || '—') + '<span class="sub">' + esc(c.email || '') + '</span></td><td>' + proj.length + ' (' + proj.filter(function (p) { return p.stage !== 'delivered'; }).length + ' active)</td><td class="num">' + money(billed) + '</td><td>' + (hasAccess ? P.badge('ok', 'Has access') : '<span class="badge line">Not invited</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="card">' + empty('No clients yet.', ' Add one, or turn a lead into a client.') + '</div>');
  };
  var CF = [{ name: 'name', label: 'Client or company name', required: true, wide: true }, { name: 'contact_name', label: 'Contact name' }, { name: 'email', label: 'Contact email', type: 'email' }, { name: 'phone', label: 'Phone', type: 'tel' }];
  function openClient(id) {
    var c = id ? S.clients.filter(function (x) { return x.id === id; })[0] : null;
    var users = c ? S.profiles.filter(function (u) { return u.client_id === c.id; }) : [];
    var extra = c ? '<div class="card" style="padding:16px"><header role="none"><h2 style="font-size:16px">Portal access</h2>' + btn('clients', '<button class="btn ghost sm" type="button" data-act="invite">Invite to portal</button>') + '</header>' + (users.length ? '<ul class="list">' + users.map(function (u) { return '<li><span class="grow"><b>' + esc(u.full_name || u.email) + '</b><span>' + esc(u.email) + '</span></span>' + P.badge('ok', 'Has access') + '</li>'; }).join('') + '</ul>' : '<p class="muted">No one at ' + esc(c.name) + ' can sign in yet.</p>') + '</div>' : '';
    /* the same client in the CRM: contact, deals and where they stand */
    if (c && can('crm')) {
      var em = (c.email || '').toLowerCase(), ct = crm('contacts').filter(function (x) { return (em && (x.email || '').toLowerCase() === em) || x.name === c.contact_name || x.name === c.name; })[0];
      var dl = ct ? crm('deals').filter(function (d) { return d.contact === ct.name; }) : [];
      extra += '<div class="card" style="padding:16px"><header role="none"><h2 style="font-size:16px">In the CRM</h2>' + (ct ? '<a class="btn ghost sm" href="crm/index.html#/contacts">Open CRM</a>' : '') + '</header>'
        + (ct ? '<p class="muted" style="margin:0 0 8px">' + esc(ct.name) + (ct.lastContact ? ' · last touch ' + esc(P.date(ct.lastContact.slice(0, 10), true)) : '') + '</p>' + (dl.length ? '<ul class="list">' + dl.map(function (d) { return '<li><span class="grow"><b>' + esc(d.title) + '</b><span>' + esc(P.crmStage(d.stage)) + (d.nextStep && ['Closed Won', 'Closed Lost'].indexOf(d.stage) < 0 ? ' · next: ' + esc(d.nextStep) : '') + '</span></span><span class="mono">' + P.money(d.value || 0) + '</span></li>'; }).join('') + '</ul>' : '<p class="muted">No deals.</p>')
          : '<p class="muted">Not in the CRM yet.</p>') + '</div>';
    }
    var rc = ro('clients', P.form(CF, c || {}), '<button class="btn" type="button" data-act="save">' + (c ? 'Save' : 'Add client') + '</button>');
    P.drawer(c ? c.name : 'Add client', rc[0] + extra, rc[1], function (d) {
      d.addEventListener('click', async function (e) {
        var a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'save') { var v = P.readForm(d, CF); if (!v) return; try { if (c) await DB.update('clients', c.id, v); else await DB.insert('clients', v); P.closeDrawer(); P.toast(c ? 'Client saved' : 'Client added'); refresh(); } catch (er) { fail(er); } }
        if (a.dataset.act === 'invite') openInvite('client', c);
      });
    });
  }
  function openInvite(role, c) {
    var F = [{ name: 'full_name', label: 'Name', required: true, value: c ? c.contact_name : '' }, { name: 'email', label: 'Email', type: 'email', required: true, value: c ? c.email : '' }];
    if (role !== 'client') F.push({ name: 'role', label: 'Access', type: 'select', wide: true, value: 'Producer',
      options: P.PRESETS.team.map(function (x) { return [x[0], 'Team · ' + x[0]]; }).concat([['owner', 'Owner: everything, including access for others']]),
      help: 'You can fine-tune each area afterwards on Team and access.' });
    P.drawer(role === 'client' ? 'Invite to ' + c.name + '’s portal' : 'Invite a team member', P.form(F) + '<p class="muted">They get an email with a sign-in link. ' + (role === 'client' ? 'They will only ever see ' + esc(c.name) + '’s projects, deliveries and invoices.' : 'They only see the areas their access level allows.') + '</p>',
      '<button class="btn" type="button" data-act="send">Send invite</button>', function (d) {
      d.querySelector('[data-act=send]').addEventListener('click', async function (e) {
        var v = P.readForm(d, F); if (!v) return;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) { var er = d.querySelector('[data-err]'); er.textContent = 'Enter a valid email.'; er.hidden = false; return; }
        e.target.disabled = true; e.target.textContent = 'Sending…';
        var preset = role === 'client' ? null : P.PRESETS.team.filter(function (x) { return x[0] === v.role; })[0];
        try { await DB.invite({ email: v.email.toLowerCase(), full_name: v.full_name, role: role === 'client' ? 'client' : (v.role === 'owner' ? 'owner' : 'team'), client_id: c ? c.id : null, permissions: preset ? preset[1] : (role === 'client' ? P.CLIENT_DEFAULT : {}) }); P.closeDrawer(); P.toast(P.live ? 'Invite sent to ' + v.email : 'Preview: invite recorded (no email in preview)'); refresh(); }
        catch (x) { e.target.disabled = false; e.target.textContent = 'Send invite'; var er2 = d.querySelector('[data-err]'); er2.textContent = P.friendly(x); er2.hidden = false; }
      });
    });
  }

  /* Deliveries */
  R.deliveries = function () {
    var rows = S.deliverables.slice().sort(function (a, b) { return (a.delivered_at || '') < (b.delivered_at || '') ? 1 : -1; });
    return head('Deliveries', 'Links you share here appear on the client’s portal, where they can approve or ask for changes.', btn('deliveries', '<button class="btn" type="button" data-new="deliverable">Add delivery</button>'))
      + (rows.length ? '<div class="tablewrap"><table><thead><tr><th>Delivery</th><th>Project</th><th>Delivered</th><th>Client says</th><th>Video notes</th></tr></thead><tbody>' + rows.map(function (d) {
        var p = project(d.project_id) || {};
        var notes = (S.review_comments || []).filter(function (c) { return c.deliverable_id === d.id && (c.version || 1) === (d.version || 1) && !c.resolved; }).length;
        return '<tr class="rowlink" tabindex="0" data-open-deliv="' + d.id + '"><td><b style="font-weight:500">' + esc(d.title) + '</b><span class="sub">' + esc(d.kind || '') + (d.video_url ? ' · version ' + (d.version || 1) : '') + '</span></td><td>' + esc(p.title || '—') + '<span class="sub">' + esc(client(d.client_id).name) + '</span></td><td>' + esc(P.date(d.delivered_at)) + '</td><td>' + P.badge(d.status, d.status === 'changes' ? 'Changes asked' : d.status === 'approved' ? 'Approved' : 'Waiting') + (d.client_feedback ? '<span class="sub">“' + esc(d.client_feedback) + '”</span>' : '') + '</td>'
          + '<td>' + (d.video_url ? '<a class="btn ghost sm" href="#review/' + d.id + '">' + (notes ? notes + ' open note' + (notes === 1 ? '' : 's') : 'Review') + '</a>' : '<span class="muted">—</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="card">' + empty('Nothing delivered yet.') + '</div>');
  };
  function openDeliverable(id, projectId) {
    var d0 = id ? S.deliverables.filter(function (x) { return x.id === id; })[0] : { project_id: projectId || '', delivered_at: P.today(), kind: 'Photos' };
    if (!id && !S.projects.length) { P.toast('Add a project first'); return; }
    var F = [{ name: 'title', label: 'Title', required: true, wide: true, placeholder: 'Event photos (64)' },
             { name: 'project_id', label: 'Project', type: 'select', required: true, options: S.projects.map(function (p) { return [p.id, p.title + ' · ' + client(p.client_id).name]; }), wide: true },
             { name: 'kind', label: 'Type', type: 'select', options: ['Photos', 'Film', 'Clips', 'Audio', 'Files'] }, { name: 'delivered_at', label: 'Delivered on', type: 'date' },
             { name: 'url', label: 'Link (gallery, Drive, Frame.io…)', type: 'url', required: true, wide: true, placeholder: 'https://' },
             { name: 'video_url', label: 'Video file for review (optional)', type: 'url', wide: true, placeholder: 'https://…/film.mp4', help: 'A direct .mp4 or .mov link (for example from Supabase Storage or a Dropbox direct link). The client can then play it in their portal and leave notes pinned to moments.' }];
    var rd = ro('deliveries', P.form(F, d0), (id ? '<button class="btn ghost" type="button" data-act="del">Delete</button>' : '') + '<button class="btn" type="button" data-act="save">' + (id ? 'Save' : 'Deliver to client') + '</button>');
    P.drawer(id ? 'Delivery' : 'Add delivery', rd[0], rd[1], function (d) {
      d.addEventListener('click', async function (e) {
        var a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'save') { var v = P.readForm(d, F); if (!v) return; v.client_id = (project(v.project_id) || {}).client_id; if (!id) { v.status = 'ready'; v.client_feedback = ''; } v.video_url = v.video_url || null;
          if (v.video_url && P.live && !/^https:\/\//i.test(v.video_url)) { var ve = d.querySelector('[data-err]'); ve.textContent = 'The video link must start with https://'; ve.hidden = false; return; }
          try { if (id) await DB.update('deliverables', id, v); else await DB.insert('deliverables', v); P.closeDrawer(); P.toast(id ? 'Delivery saved' : 'Delivered. The client can see it now'); refresh(); } catch (er) { fail(er); } }
        if (a.dataset.act === 'del') { if (!a.dataset.armed) { a.dataset.armed = 1; a.textContent = 'Click again to delete'; return; } try { await DB.remove('deliverables', id); P.closeDrawer(); refresh(); } catch (er) { fail(er); } }
      });
    });
  }

  /* Invoices */
  R.invoices = function () {
    var rows = S.invoices.slice().sort(function (a, b) { return (a.issued_on || '9') < (b.issued_on || '9') ? 1 : -1; });
    var out = rows.filter(function (i) { return i.status === 'sent'; }).reduce(function (s, i) { return s + Number(i.amount || 0); }, 0);
    return head('Invoices', 'Track what is owed. Clients see sent and paid invoices, with your payment link, on their portal. ' + money(out) + ' is waiting to be paid.', btn('invoices', '<button class="btn" type="button" data-new="invoice">New invoice</button>'))
      + (rows.length ? '<div class="tablewrap"><table><thead><tr><th>Invoice</th><th>Client</th><th>Issued</th><th>Due</th><th>Status</th><th class="num">Amount</th></tr></thead><tbody>' + rows.map(function (i) {
        var st = P.invStatus(i);
        return '<tr class="rowlink" tabindex="0" data-open-inv="' + i.id + '"><td><span class="mono">' + esc(i.number) + '</span></td><td>' + esc(client(i.client_id).name) + '<span class="sub">' + esc((project(i.project_id) || {}).title || '') + '</span></td><td>' + esc(P.date(i.issued_on)) + '</td><td>' + esc(P.date(i.due_on)) + '</td><td>' + P.badge(st, st[0].toUpperCase() + st.slice(1)) + '</td><td class="num">' + money(i.amount) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="card">' + empty('No invoices yet.') + '</div>');
  };
  function nextNumber() { var n = S.invoices.map(function (i) { var m = /(\d+)$/.exec(i.number || ''); return m ? +m[1] : 1000; }); return 'LATM-' + (Math.max.apply(null, n.concat([1000])) + 1); }
  function openInvoice(id, projectId, preset) {
    var i0 = id ? S.invoices.filter(function (x) { return x.id === id; })[0] : { number: nextNumber(), status: 'draft', project_id: projectId || '', issued_on: P.today(), due_on: P.addDays(P.today(), 14) };
    if (!id && preset) Object.assign(i0, preset.row);
    if (!id && !S.clients.length) { P.toast('Add a client first'); return; }
    if (i0.project_id && !i0.client_id) i0.client_id = (project(i0.project_id) || {}).client_id;
    var F = [{ name: 'number', label: 'Invoice number', required: true }, { name: 'amount', label: 'Amount ($)', type: 'number', required: true },
             { name: 'client_id', label: 'Client', type: 'select', required: true, options: S.clients.map(function (c) { return [c.id, c.name]; }) },
             { name: 'project_id', label: 'Project', type: 'select', options: [['', 'None']].concat(S.projects.map(function (p) { return [p.id, p.title]; })) },
             { name: 'status', label: 'Status', type: 'select', options: [['draft', 'Draft: only the team sees it'], ['sent', 'Sent'], ['paid', 'Paid']], wide: true },
             { name: 'memo', label: 'What it is for (the client sees this)', wide: true, placeholder: 'For example: Add-ons: captions, vertical clips' },
             { name: 'issued_on', label: 'Issued', type: 'date' }, { name: 'due_on', label: 'Due', type: 'date' },
             { name: 'pay_url', label: 'Payment link for this invoice (optional)', type: 'url', wide: true, placeholder: 'https://', help: 'Leave blank to use online checkout or your Bluevine payment link from Settings. The client always gets a Pay now button.' }];
    var ri = ro('invoices', P.form(F, i0), (id ? '<button class="btn ghost" type="button" data-act="del">Delete</button>' : '') + '<button class="btn" type="button" data-act="save">Save</button>');
    var hist = id ? '<p class="muted small">' + (i0.kind === 'deposit' ? 'Deposit from a signed proposal. ' : '') + (i0.paid_via ? 'Paid via ' + esc(i0.paid_via) + '. ' : '') + ((i0.reminders || []).length ? 'Reminders sent: ' + i0.reminders.map(function (r) { return r.day + ' days late (' + esc(P.date(P.localDay(r.at), true)) + ')'; }).join(', ') + '.' : '') + '</p>' : '';
    P.drawer(id ? 'Invoice ' + i0.number : 'New invoice', (preset && preset.note ? '<p class="muted" style="margin-top:0">' + preset.note + '</p>' : '') + ri[0] + hist, ri[1], function (d) {
      d.addEventListener('click', async function (e) {
        var a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'save') { var v = P.readForm(d, F); if (!v) return; if (!v.project_id) v.project_id = null;
          v.paid_on = v.status === 'paid' ? (i0.paid_on || P.today()) : null;
          v.memo = (v.memo || '').slice(0, 300);
          try { if (id) await DB.update('invoices', id, v); else await DB.insert('invoices', v);
            if (!id && preset && preset.after) await preset.after(v);
            P.closeDrawer(); P.toast(!id && preset && preset.done ? preset.done(v) : 'Invoice saved'); refresh(); } catch (er) { fail(er); } }
        if (a.dataset.act === 'del') { if (i0.status === 'paid') { P.toast('Paid invoices are kept for your records'); return; } if (!a.dataset.armed) { a.dataset.armed = 1; a.textContent = 'Click again to delete'; return; } try { await DB.remove('invoices', id); P.closeDrawer(); refresh(); } catch (er) { fail(er); } }
      });
    });
  }

  /* Requests */
  R.requests = function () {
    var rr = S.request_replies || [];
    function thread(r) { return rr.filter(function (x) { return x.request_id === r.id; }).sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; }); }
    var rows = S.requests.slice().sort(function (a, b) { return (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || (a.created_at < b.created_at ? 1 : -1); });
    return head('Requests', 'Messages, change requests, add-ons and reviews clients send from their portal. Your replies show up in their portal.')
      + (rows.length ? '<div class="card"><ul class="list">' + rows.map(function (r) {
        var t = thread(r), l = t[t.length - 1], waiting = r.status === 'open' && r.kind !== 'review' && (!l || l.from_client);
        var billable = r.kind === 'addon' && r.status === 'open' && can('invoices', 'edit');
        var quote = r.kind === 'review' ? '<span class="req-items"><i>' + (r.can_quote ? 'OK to quote' : 'Private, not for quoting') + '</i></span>' : '';
        var adds = quote + ((r.items || []).length ? '<span class="req-items">' + r.items.map(function (a) { return '<i>' + esc(a.name) + (a.price_from != null ? ' · from ' + money(a.price_from) : '') + '</i>'; }).join('') + '</span>' : '');
        return '<li><span class="grow"><b style="white-space:normal">' + esc(r.body) + '</b>' + adds + '<span>' + esc(client(r.client_id).name) + (r.project_id && project(r.project_id) ? ' · ' + esc(project(r.project_id).title) : '') + ' · ' + (r.kind === 'changes' ? 'Changes' : r.kind === 'new_project' ? 'New project' : r.kind === 'addon' ? 'Add-on request' : r.kind === 'review' ? 'Review' : 'Message') + ' · ' + P.ago(r.created_at)
          + (l ? ' · ' + t.length + (t.length === 1 ? ' reply' : ' replies') + ', last from ' + esc(l.from_client ? 'the client' : (l.author_name || 'the team').split(' ')[0]) : '') + '</span></span>'
          + (waiting ? P.badge('open', 'Needs a reply') : '')
          + (billable ? '<button class="btn ghost sm" type="button" data-bill="' + r.id + '">Add to invoice</button>' : '')
          + '<button class="btn ' + (waiting && can('requests', 'edit') ? '' : 'ghost ') + 'sm" type="button" data-thread="' + r.id + '">' + (can('requests', 'edit') ? 'Reply' : 'Read') + '<span class="sr"> to ' + esc(client(r.client_id).name) + '</span></button>'
          + (r.status === 'open' ? (can('requests', 'edit') ? '<button class="btn ghost sm" type="button" data-done="' + r.id + '">Mark done</button>' : '') : P.badge('done', 'Done')) + '</li>';
      }).join('') + '</ul></div>' : '<div class="card">' + empty('No requests.', ' When a client asks for something from their portal, it shows up here.') + '</div>');
  };
  /* an add-on request becomes an invoice: client, project, what it is for and the listed prices are filled in */
  function billAddon(rid) {
    var r = S.requests.filter(function (x) { return x.id === rid; })[0]; if (!r) return;
    var items = r.items || [], priced = items.filter(function (a) { return a.price_from != null; }), sum = priced.reduce(function (n, a) { return n + Number(a.price_from); }, 0);
    var names = items.map(function (a) { return a.name; }).join(', ');
    openInvoice(null, r.project_id || '', {
      row: { client_id: r.client_id, project_id: r.project_id || '', amount: priced.length ? sum : '', memo: ('Add-ons' + (names ? ': ' + names : '')).slice(0, 300), status: 'draft' },
      note: 'From ' + esc(client(r.client_id).name) + '’s add-on request. ' + (!items.length ? 'They described what they want in their message, so set the price.' : priced.length === items.length ? 'The amount is the total of your listed starting prices. Change it to the price you agreed.' : priced.length ? 'The amount only covers the add-ons with a listed price. Add the rest.' : 'None of these have a listed price, so set the amount.') + ' Saved as a draft unless you set it to Sent.',
      after: async function (v) { if (v.status !== 'draft' && can('requests', 'edit')) { await DB.replyRequest(rid, 'Your add-ons are confirmed. Invoice ' + v.number + ' is in your portal under Invoices.'); await DB.update('requests', rid, { status: 'done' }); } },
      done: function (v) { return v.status === 'draft' ? 'Draft invoice saved. Set it to Sent when the price is agreed.' : 'Invoice sent, and the client was told'; }
    });
  }
  function openThread(id) {
    var r = S.requests.filter(function (x) { return x.id === id; })[0]; if (!r) return;
    var t = (S.request_replies || []).filter(function (x) { return x.request_id === id; }).sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; });
    var c = client(r.client_id), edit = can('requests', 'edit');
    function msg(who, body, at, mine) { return '<li style="display:flex;flex-direction:column;gap:4px;' + (mine ? 'align-items:flex-end' : '') + '"><span class="muted" style="font-size:12px">' + esc(who) + ' · ' + P.ago(at) + '</span><div style="padding:10px 14px;border-radius:16px;white-space:pre-wrap;overflow-wrap:anywhere;max-width:92%;' + (mine ? 'background:var(--graphite);color:var(--mist)' : 'background:var(--raised)') + '">' + esc(body) + '</div></li>'; }
    var body = '<p class="muted" style="margin-top:0">' + esc(c.name) + (r.project_id && project(r.project_id) ? ' · ' + esc(project(r.project_id).title) : '') + '. The client sees your reply in their portal.</p>'
      + ((r.items || []).length ? '<div style="margin:0 0 14px"><b style="font-weight:500">Add-ons asked for</b><ul style="margin:6px 0 0;padding-left:18px">' + r.items.map(function (a) { return '<li>' + esc(a.name) + (a.price_from != null ? ' <span class="muted">(from ' + money(a.price_from) + ')</span>' : ' <span class="muted">(you quote)</span>') + '</li>'; }).join('') + '</ul>'
        + '<p class="muted small" style="margin:6px 0 0">Reply with the details and price, then use <b>Add to invoice</b> on the request. For a bigger addition, send a proposal from Proposals.</p></div>' : '')
      + '<ol style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:12px">' + msg(c.name, r.body, r.created_at, false) + t.map(function (x) { return msg(x.from_client ? (x.author_name || c.name) : (x.author_name || 'Team'), x.body, x.created_at, !x.from_client); }).join('') + '</ol>'
      + (edit ? '<div class="field wide" style="margin-top:16px"><label for="thread-reply">Your reply</label><textarea id="thread-reply" rows="4"></textarea></div><p class="err" data-err hidden></p>' : '');
    P.drawer('Conversation', body, edit ? '<button class="btn" type="button" data-act="send">Send reply</button>' + (r.status === 'open' ? '<button class="btn ghost" type="button" data-act="senddone">Send and mark done</button>' : '') : '', function (dr) {
      if (!edit) return;
      function go(done) { return async function (ev) {
        var ta = dr.querySelector('#thread-reply'), v = ta.value.trim(), x = dr.querySelector('[data-err]');
        if (!v) { x.textContent = 'Write a reply first.'; x.hidden = false; ta.focus(); return; }
        ev.target.disabled = true;
        try { await DB.replyRequest(id, v); if (done) await DB.update('requests', id, { status: 'done' }); P.closeDrawer(); P.toast(done ? 'Replied and marked done' : 'Reply sent'); refresh(); }
        catch (er) { ev.target.disabled = false; x.textContent = P.friendly(er); x.hidden = false; }
      }; }
      dr.querySelector('[data-act=send]').addEventListener('click', go(false));
      var sd = dr.querySelector('[data-act=senddone]'); if (sd) sd.addEventListener('click', go(true));
    });
  }

  /* My Day: one person's day, pulled from the CRM and the command center */
  var dayPick = null;
  function crm(key) { var v = (S.crm || {})[key]; return Array.isArray(v) ? v : []; }
  function isMine(name) { if (!name) return false; var n = String(name).toLowerCase(), full = (me.full_name || '').toLowerCase(); return n === full || n === full.split(' ')[0] || n === (me.email || '').toLowerCase(); }
  var FREQ = { daily: 1, weekly: 7, 'bi-weekly': 14, monthly: 30, quarterly: 90 };
  function dayItems(day) {
    var today = P.today(), isToday = day === today, out = [];
    crm('tasks').forEach(function (t) {
      if (t.done || t.status === 'done' || !isMine(t.assignee) || !t.due) return;
      var due = t.due.slice(0, 10);
      if (due === day || (isToday && due < today)) out.push({ kind: 'task', id: t.id, title: t.title, sub: (t.contact ? t.contact + ' · ' : '') + (t.priority || '') + ' priority', due: due, overdue: due < today, href: 'crm/index.html' });
    });
    (S.project_steps || []).forEach(function (x) {
      if (x.status === 'done' || x.assignee_id !== me.id || !x.due) return;
      var p = x.project_id ? project(x.project_id) : null; if (x.project_id && (!p || p.stage === 'delivered')) return;
      var cn = x.client_id ? client(x.client_id).name : p ? client(p.client_id).name : 'Internal';
      if (x.due === day || (isToday && x.due < today)) out.push({ kind: 'step', id: x.id, pid: p ? p.id : '', title: x.title + (p ? ' · ' + p.title : ''), sub: cn + (x.status === 'blocked' ? ' · stuck: ' + (x.note || '') : x.status !== 'todo' ? ' · ' + P.label(P.STEP_STATUS, x.status).toLowerCase() : ''), due: x.due, overdue: x.due < today, stuck: x.status === 'blocked' });
    });
    /* the next step on CRM deals you own (Sales → Pipeline) */
    crm('deals').forEach(function (d) {
      if (d.ownerId !== me.id || !d.nextStep || !d.nextStepDue || d.stage === 'Closed Won' || d.stage === 'Closed Lost') return;
      if (d.nextStepDue === day || (isToday && d.nextStepDue < today)) out.push({ kind: 'deal', id: d.id, title: d.nextStep, sub: 'Next step on ' + d.title + (d.contact ? ' · ' + d.contact : ''), due: d.nextStepDue, overdue: d.nextStepDue < today, href: 'crm/index.html#/sales/pipeline' });
    });
    (S.studio_events || []).forEach(function (e) {
      if (e.kind !== 'followup' || e.done || e.created_by !== me.id) return;
      if (e.date === day || (isToday && e.date < today)) out.push({ kind: 'fup', id: e.id, title: e.title, sub: 'Follow-up', due: e.date, overdue: e.date < today });
    });
    (S.planner_items || []).forEach(function (i) {
      if (i.done || !i.date) return;
      if (i.date === day || (isToday && i.date < today)) out.push({ kind: 'todo', id: i.id, title: i.title, sub: 'Your to-do', due: i.date, overdue: i.date < today });
    });
    S.projects.forEach(function (p) {
      if (p.due_date === day && p.stage !== 'delivered') out.push({ kind: 'delivery', id: p.id, title: 'Deliver ' + p.title, sub: client(p.client_id).name, due: day });
    });
    var rank = { step: 0, task: 1, deal: 1, fup: 2, todo: 3, delivery: 4 };
    return out.sort(function (a, b) { return (b.overdue ? 1 : 0) - (a.overdue ? 1 : 0) || rank[a.kind] - rank[b.kind]; });
  }
  function daySchedule(day) {
    var ev = [];
    crm('meetings').forEach(function (m) {
      if (m.date !== day || m.status === 'cancelled') return;
      var mine = (m.attendees || []).some(isMine) || isMine(m.owner);
      ev.push({ time: m.time || '', title: m.title, sub: (m.contact || '') + (m.duration ? ' · ' + m.duration + ' min' : '') + (mine ? '' : ' · team'), url: m.meetingUrl || '', mine: mine });
    });
    (S.studio_events || []).forEach(function (e) {
      if (e.kind !== 'meeting') return;
      var hit = e.date === day || (e.repeat === 'weekly' && day > e.date && Math.round((new Date(day + 'T12:00:00') - new Date(e.date + 'T12:00:00')) / 864e5) % 7 === 0);
      if (hit) ev.push({ time: e.time || '', title: (e.repeat ? '↻ ' : '') + e.title, sub: 'Studio Board' + (e.notes ? ' · ' + e.notes : ''), url: '', mine: true });
    });
    S.projects.forEach(function (p) { if (p.shoot_date === day) ev.push({ time: '', title: 'Shoot: ' + p.title, sub: client(p.client_id).name + (p.location ? ' · ' + p.location : ''), shoot: true, mine: true }); });
    return ev.sort(function (a, b) { return (a.time || '99') < (b.time || '99') ? -1 : 1; });
  }
  function followUps(day) {
    return crm('contacts').filter(function (c) { var n = FREQ[c.contactFrequency]; return n && c.lastContact && P.addDays(c.lastContact.slice(0, 10), n) <= day; })
      .map(function (c) { return { id: c.id, name: c.name, company: c.company, last: c.lastContact.slice(0, 10), every: c.contactFrequency }; });
  }
  function closing() {
    var t = P.today(), end = P.addDays(t, 7);
    return crm('deals').filter(function (d) { return d.closeDate && d.closeDate.slice(0, 10) <= end && d.stage !== 'Closed Won' && d.stage !== 'Closed Lost'; });
  }
  function weekStrip(sel) {
    var t = P.today(), out = '';
    for (var i = -1; i < 6; i++) {
      var d = P.addDays(t, i), n = dayItems(d).filter(function (x) { return !x.overdue || d === t; }).length + daySchedule(d).length;
      var dt = new Date(d + 'T12:00:00');
      out += '<button class="wday' + (d === sel ? ' on' : '') + (d === t ? ' today' : '') + '" type="button" data-day="' + d + '" aria-pressed="' + (d === sel) + '"><span>' + dt.toLocaleDateString('en-US', { weekday: 'short' }) + '</span><b>' + dt.getDate() + '</b><i>' + (n ? n + ' item' + (n === 1 ? '' : 's') : 'Free') + '</i></button>';
    }
    return '<div class="week" role="group" aria-label="Pick a day">' + out + '</div>';
  }
  R.myday = function () {
    var t = P.today(), day = dayPick || t, isToday = day === t;
    var items = dayItems(day), sched = daySchedule(day), fu = can('crm') ? followUps(day) : [], deals = can('crm') ? closing() : [];
    var overdue = items.filter(function (x) { return x.overdue; });
    var inbox = (S.planner_notes || []).filter(function (n) { return n.to_id === me.id; }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });
    var unread = inbox.filter(function (n) { return !n.read; }).length;
    var dt = new Date(day + 'T12:00:00');
    var newLeads = S.inquiries.filter(function (q) { return q.status === 'new'; }).length, openReq = S.requests.filter(function (r) { return r.status === 'open'; }).length;
    function itemRow(x) {
      var chip = { fup: '<span class="src">Follow-up</span>', step: '<span class="src">' + (x.stuck ? 'Stuck' : 'Studio task') + '</span>', task: '<span class="src">CRM task</span>', deal: '<span class="src">Deal next step</span>', todo: '<span class="src">To-do</span>', delivery: '<span class="src">Delivery</span>' }[x.kind];
      var box = x.kind === 'delivery' ? '<span class="dot-k" aria-hidden="true"></span>' : '<input type="checkbox" class="tick" data-tick="' + x.kind + ':' + x.id + '" aria-label="Mark ' + esc(x.title) + ' done"' + ((x.kind === 'task' || x.kind === 'deal') && !can('crm', 'edit') ? ' disabled' : '') + '>';
      return '<li class="pitem' + (x.overdue ? ' late' : '') + '">' + box + '<span class="grow"><b style="white-space:normal">' + esc(x.title) + '</b><span>' + chip + esc(x.sub) + (x.overdue ? ' · was due ' + esc(P.date(x.due, true)) : '') + '</span></span>'
        + (x.kind === 'task' ? '<a class="btn quiet sm" href="crm/index.html#/schedule/tasks">Open</a>' : x.kind === 'deal' ? '<a class="btn quiet sm" href="crm/index.html#/sales/pipeline">Pipeline</a>' : x.kind === 'step' ? '<button class="btn quiet sm" type="button" data-open-task="' + x.id + '">Open</button>' : x.kind === 'fup' ? '<a class="btn quiet sm" href="#studio/calendar">Calendar</a>' : x.kind === 'delivery' ? '<a class="btn quiet sm" href="#projects" data-open-project="' + x.id + '">Open</a>' : '<button class="btn quiet sm" type="button" data-del-todo="' + x.id + '" aria-label="Remove ' + esc(x.title) + '">Remove</button>') + '</li>';
    }
    return head(isToday ? 'Good ' + (new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening') + ', ' + esc((me.full_name || '').split(' ')[0] || 'there') + '.' : dt.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
        (isToday ? dt.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) + '. ' : '') + 'Your tasks, meetings and follow-ups in one place.',
        '<button class="btn ghost" type="button" data-send-note>Send a note</button>' + (can('chat', 'edit') ? '<button class="btn" type="button" data-standup>Post my update</button>' : ''))
      + weekStrip(day)
      + (isToday && overdue.length ? '<div class="nudge" role="status"><span><b>' + overdue.length + ' overdue.</b> Move ' + (overdue.length === 1 ? 'it' : 'them all') + ' to today and start fresh?</span><button class="btn sm" type="button" data-move-today>Move to today</button></div>' : '')
      + '<div class="grid two">'
      + '<section class="card"><header><h2>' + (isToday ? 'Focus' : 'Due this day') + '</h2><span class="muted">' + items.length + '</span></header>'
      + (can('planner', 'edit') ? '<form class="quickadd" data-quickadd><label class="sr" for="qa">Add a to-do</label><input id="qa" name="title" autocomplete="off" placeholder="Add a to-do for ' + (isToday ? 'today' : esc(dt.toLocaleDateString('en-US', { weekday: 'long' }))) + '…"><button class="btn sm" type="submit">Add</button></form>' : '')
      + (items.length ? '<ul class="list">' + items.map(itemRow).join('') + '</ul>' : empty(isToday ? 'Nothing due today.' : 'Nothing due.', ' Add a to-do, or enjoy the space.'))
      + '</section>'
      + '<div style="display:flex;flex-direction:column;gap:14px;min-width:0">'
      + (AIX && can('ai') ? (function () { var b = AIX.brief(); return '<section class="card aicoach"><header><h2>AI coach</h2><a class="muted" href="#ai/coach">More</a></header>' + (b ? '<div class="aitext clamp">' + window.LATM_AI_CORE.format(b.body) + '</div><div class="btnrow"><a class="btn ghost sm" href="#ai/coach">Read all</a><button class="btn quiet sm" type="button" data-myday-brief>Refresh</button></div>' : '<p class="muted">Get a short plan for today: what to do first, what is slipping, and one quick win.</p><div class="btnrow"><button class="btn sm" type="button" data-myday-brief>Get today\'s brief</button></div>') + '</section>'; })() : '')
      + (OPS && can('projects') ? (function () { var sh = OPS.myShoots(7); return sh.length ? '<section class="card"><header><h2>Your shoots</h2><a class="muted" href="#shoots">All shoot days</a></header><ul class="list">' + sh.map(function (x) { return '<li><span class="badge hold" style="min-width:74px;justify-content:center">' + esc(P.date(x.date, true).split(', ')[0]) + '</span><span class="grow"><b>' + esc(x.title) + '</b><span>' + (x.call_time ? 'Call ' + esc(P.clock(x.call_time)) + ' · ' : '') + esc(x.location || '') + '</span></span><a class="btn ghost sm" href="#shoots/' + x.id + '">Open</a></li>'; }).join('') + '</ul></section>' : ''; })() : '')
      + '<section class="card"><header><h2>Schedule</h2>' + (can('crm') ? '<a class="muted" href="crm/index.html#/schedule/calendar">CRM calendar</a>' : '') + '</header>'
      + (sched.length ? '<ul class="list">' + sched.map(function (e) { return '<li><span class="badge ' + (e.shoot ? 'hold' : 'line') + '" style="min-width:74px;justify-content:center">' + (e.time ? esc(fmtTime(e.time)) : e.shoot ? 'Shoot' : 'All day') + '</span><span class="grow"><b style="white-space:normal">' + esc(e.title) + '</b><span>' + esc(e.sub) + '</span></span>' + (e.url ? '<a class="btn quiet sm" href="' + esc(e.url) + '" target="_blank" rel="noopener">Join</a>' : '') + '</li>'; }).join('') + '</ul>' : empty('No meetings or shoots.'))
      + '</section>'
      + (can('crm') ? '<section class="card"><header><h2>Follow-ups due</h2><span class="muted">From CRM contacts</span></header>'
        + (fu.length ? '<ul class="list">' + fu.map(function (c) { return '<li><span class="grow"><b>' + esc(c.name) + '</b><span>' + esc(c.company || '') + ' · last touch ' + esc(P.date(c.last, true)) + ' · follow up ' + esc({ daily: 'daily', weekly: 'weekly', 'bi-weekly': 'every 2 weeks', monthly: 'monthly', quarterly: 'quarterly' }[c.every] || c.every) + '</span></span>' + (can('crm', 'edit') ? '<button class="btn ghost sm" type="button" data-touched="' + c.id + '">Mark contacted</button>' : '') + '</li>'; }).join('') + '</ul>' : empty('Everyone is up to date.')) + '</section>' : '')
      + '<section class="card"><header><h2>Notes for you</h2>' + (unread ? '<span class="badge alert">' + unread + ' new</span>' : '') + '</header>'
      + (inbox.length ? '<ul class="list">' + inbox.slice(0, 6).map(function (n) { var u = person(n.from_id); return '<li class="' + (n.read ? '' : 'unread') + '">' + avatar(u) + '<span class="grow"><b style="white-space:normal;font-weight:' + (n.read ? 400 : 600) + '">' + esc(n.body) + '</b><span>' + esc(u.full_name || u.email) + (n.related ? ' · ' + esc(n.related) : '') + ' · ' + P.ago(n.created_at) + '</span></span><button class="btn quiet sm" type="button" data-reply="' + n.from_id + '">Reply</button>' + (n.read ? '' : '<button class="btn ghost sm" type="button" data-read-note="' + n.id + '">Got it</button>') + '</li>'; }).join('') + '</ul>' : empty('No notes yet.', ' Teammates can send you notes from their My Day.'))
      + '</section></div></div>'
      + '<div class="grid kpis" style="margin-top:14px">'
      + (can('crm') ? kpi(deals.length, 'Deals closing this week', 'crm/index.html#/sales/pipeline') : '')
      + (can('leads') ? kpi(newLeads, 'New leads waiting', '#leads') : '') + (can('requests') ? kpi(openReq, 'Client requests open', '#requests') : '')
      + (can('chat') ? kpi(unreadTotal(), 'Unread in Team chat', '#chat') : '') + '</div>';
  };
  function fmtTime(t) { var m = /^(\d{1,2}):(\d{2})/.exec(t); if (!m) return t; var h = +m[1]; return (h % 12 || 12) + ':' + m[2] + (h < 12 ? ' AM' : ' PM'); }
  async function saveCrm(key, list) {
    S.crm = S.crm || {}; S.crm[key] = list;
    await CRMW.save(key, list);
  }
  async function tick(ref, el) {
    var parts = ref.split(':'), kind = parts[0], id = parts.slice(1).join(':');
    try {
      if (kind === 'task') {
        var list = crm('tasks').map(function (t) { return String(t.id) === id ? Object.assign({}, t, { done: true, status: 'done', statusHistory: (t.statusHistory || []).concat([{ status: 'done', at: P.today() }]) }) : t; });
        await saveCrm('tasks', list);
      } else if (kind === 'deal') {
        /* done: the deal now asks for its next step (flagged in the CRM until someone adds one) */
        await saveCrm('deals', crm('deals').map(function (d) { return String(d.id) === id ? Object.assign({}, d, { nextStep: '', nextStepDue: '', lastStepDone: P.today() }) : d; }));
      } else if (kind === 'step') await DB.update('project_steps', id, { status: 'done', note: '' });
      else if (kind === 'fup') await DB.update('studio_events', id, { done: true });
      else await DB.update('planner_items', id, { done: true });
      var li = el.closest('li'); li.classList.add('gone'); P.toast('Done. Nice work.'); setTimeout(refresh, 350);
    } catch (er) { el.checked = false; fail(er); }
  }
  async function moveToToday() {
    var t = P.today(), late = dayItems(t).filter(function (x) { return x.overdue; });
    try {
      var tIds = late.filter(function (x) { return x.kind === 'task'; }).map(function (x) { return String(x.id); });
      if (tIds.length) {
        if (!can('crm', 'edit')) throw Object.assign(new Error(''), { code: 'denied' });
        await saveCrm('tasks', crm('tasks').map(function (k) { return tIds.indexOf(String(k.id)) >= 0 ? Object.assign({}, k, { due: t }) : k; }));
      }
      var dIds = late.filter(function (x) { return x.kind === 'deal'; }).map(function (x) { return String(x.id); });
      if (dIds.length && can('crm', 'edit')) await saveCrm('deals', crm('deals').map(function (k) { return dIds.indexOf(String(k.id)) >= 0 ? Object.assign({}, k, { nextStepDue: t }) : k; }));
      var steps = late.filter(function (x) { return x.kind === 'step'; }).map(function (x) { return x.id; });
      if (steps.length) await DB.updateMany('project_steps', steps, { due: t });
      var todo = late.filter(function (x) { return x.kind === 'todo'; }).map(function (x) { return x.id; });
      if (todo.length) await DB.updateMany('planner_items', todo, { date: t });
      P.toast(late.length + ' moved to today'); refresh();
    } catch (er) { fail(er); }
  }
  async function touched(id) {
    try { await saveCrm('contacts', crm('contacts').map(function (c) { return String(c.id) === String(id) ? Object.assign({}, c, { lastContact: P.today(), interactions: (c.interactions || 0) + 1 }) : c; })); P.toast('Follow-up logged in the CRM'); refresh(); }
    catch (er) { fail(er); }
  }
  function openTodo() {
    var F = [{ name: 'title', label: 'To-do', required: true, wide: true, placeholder: 'Call Chris about the gala shot list' }, { name: 'date', label: 'Day', type: 'date', value: dayPick || P.today() }];
    P.drawer('Add a to-do', P.form(F) + '<p class="muted">Only you see your to-dos.</p>', '<button class="btn" type="button" data-act="add">Add</button>', function (d) {
      d.querySelector('[data-act=add]').addEventListener('click', async function () {
        var v = P.readForm(d, F); if (!v) return;
        try { await DB.insert('planner_items', { user_id: me.id, title: v.title, date: v.date || P.today(), done: false }); P.closeDrawer(); P.toast('Added to your day'); refresh(); } catch (er) { fail(er); }
      });
      d.querySelector('[name=title]').addEventListener('keydown', function (e) { if (e.key === 'Enter') d.querySelector('[data-act=add]').click(); });
    });
  }
  /* Standup: what I finished, what is next, what is stuck. Posted to a chat channel. */
  function standupText() {
    var t = P.today(), since = Date.now() - 36 * 36e5, y = P.addDays(t, -1);
    var did = (S.project_steps || []).filter(function (x) { return x.status === 'done' && x.done_by === me.id && x.done_at && new Date(x.done_at).getTime() >= since; }).map(function (x) { var p = project(x.project_id); return x.title + (p ? ' (' + p.title + ')' : ''); });
    crm('tasks').forEach(function (k) { if (isMine(k.assignee) && (k.done || k.status === 'done') && (k.statusHistory || []).some(function (h) { return h.status === 'done' && (h.at || '').slice(0, 10) >= y; })) did.push(k.title); });
    var next = dayItems(t).map(function (x) { return x.title; });
    var stuck = (S.project_steps || []).filter(function (x) { return x.status === 'blocked' && x.assignee_id === me.id; }).map(function (x) { var p = project(x.project_id); return x.title + (p ? ' (' + p.title + ')' : '') + ': ' + (x.note || ''); });
    function list(a, none) { return a.length ? a.slice(0, 8).map(function (s) { return '• ' + s; }).join('\n') : none; }
    return 'Update from ' + ((me.full_name || '').split(' ')[0] || 'me') + '\n\nDone:\n' + list(did, '• Nothing finished yet') + '\n\nToday:\n' + list(next, '• Open for whatever is needed') + '\n\nStuck:\n' + list(stuck, '• Nothing');
  }
  function openStandup() {
    var ch = chans().filter(function (c) { return !c.members || c.members.indexOf(me.id) >= 0 || OWNER; });
    if (!ch.length) { P.toast('No chat channel to post to'); return; }
    var F = [{ name: 'channel', label: 'Post to', type: 'select', options: ch.map(function (c) { return [c.id, '#' + c.name]; }), value: (ch.filter(function (c) { return c.name === 'general'; })[0] || ch[0]).id, wide: true },
             { name: 'body', label: 'Your update', type: 'textarea', required: true, wide: true, value: standupText() }];
    P.drawer('Post my update', P.form(F) + '<p class="muted">Filled in from your steps, CRM tasks and to-dos. Edit anything before you post.</p>', '<button class="btn" type="button" data-act="post">Post update</button>', function (d) {
      var ta = d.querySelector('textarea'); if (ta) ta.rows = 14;
      d.querySelector('[data-act=post]').addEventListener('click', async function () {
        var v = P.readForm(d, F); if (!v) return;
        try { var row = await DB.insert('chat_messages', { channel_id: v.channel, user_id: me.id, body: v.body }); if (row && !S.chat_messages.some(function (m) { return m.id === row.id; })) S.chat_messages.push(row); P.closeDrawer(); P.toast('Update posted'); } catch (er) { fail(er); }
      });
    });
  }
  function openNote(to) {
    var team = S.profiles.filter(function (u) { return u.role !== 'client' && u.active !== false && u.id !== me.id; });
    if (!team.length) { P.toast('No teammates to send to yet'); return; }
    var F = [{ name: 'to_id', label: 'To', type: 'select', options: team.map(function (u) { return [u.id, u.full_name || u.email]; }), value: to || team[0].id, wide: true },
             { name: 'body', label: 'Note', type: 'textarea', required: true, wide: true },
             { name: 'related', label: 'About (optional)', placeholder: 'A project, client or meeting', wide: true }];
    P.drawer('Send a note', P.form(F) + '<p class="muted">It lands in their My Day under Notes for you.</p>', '<button class="btn" type="button" data-act="send">Send note</button>', function (d) {
      d.querySelector('[data-act=send]').addEventListener('click', async function () {
        var v = P.readForm(d, F); if (!v) return;
        try { await DB.insert('planner_notes', { from_id: me.id, to_id: v.to_id, body: v.body, related: v.related || '', read: false }); P.closeDrawer(); P.toast('Note sent to ' + (person(v.to_id).full_name || 'your teammate')); refresh(); } catch (er) { fail(er); }
      });
    });
  }

  /* Team and access: the owner decides what each sign-in can see and do */
  function lvCell(lv) {
    var t = { none: 'None', view: 'View', edit: 'Edit' }[lv] || 'None';
    return '<span class="lvl ' + (lv || 'none') + '">' + t + '</span>';
  }
  R.team = function () {
    var team = S.profiles.filter(function (u) { return u.role !== 'client'; }).sort(function (a, b) { return (a.role === 'owner' ? 0 : 1) - (b.role === 'owner' ? 0 : 1) || ((a.full_name || '') < (b.full_name || '') ? -1 : 1); });
    var cl = S.profiles.filter(function (u) { return u.role === 'client'; });
    function who(u) { return '<b style="font-weight:500">' + esc(u.full_name || u.email) + (u.id === me.id ? ' (you)' : '') + '</b><span class="sub">' + esc(P.presetName(u)) + (u.role === 'client' ? ' · ' + esc(client(u.client_id).name) : '') + '</span>'; }
    function signin(u) { return u.active === false ? P.badge('draft', 'Turned off') : P.badge('ok', 'Can sign in'); }
    var tTable = '<div class="tablewrap"><table class="matrix"><thead><tr><th>Person</th>' + P.TEAM_AREAS.map(function (a) { return '<th>' + esc(a[1]) + '</th>'; }).join('') + '<th>Sign-in</th></tr></thead><tbody>'
      + team.map(function (u) {
        var pm = P.perms(u), click = OWNER && u.id !== me.id;
        return '<tr' + (click ? ' class="rowlink" tabindex="0" data-edit-access="' + u.id + '"' : '') + '><td>' + who(u) + '</td>' + P.TEAM_AREAS.map(function (a) { return '<td>' + lvCell(pm[a[0]]) + '</td>'; }).join('') + '<td>' + signin(u) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    var cTable = cl.length ? '<div class="tablewrap"><table class="matrix"><thead><tr><th>Person</th>' + P.CLIENT_AREAS.map(function (a) { return '<th>' + esc(a[1]) + '</th>'; }).join('') + '<th>Sign-in</th></tr></thead><tbody>'
      + cl.map(function (u) {
        var pm = P.perms(u);
        return '<tr' + (OWNER ? ' class="rowlink" tabindex="0" data-edit-access="' + u.id + '"' : '') + '><td>' + who(u) + '</td>' + P.CLIENT_AREAS.map(function (a) { return '<td>' + lvCell(pm[a[0]]) + '</td>'; }).join('') + '<td>' + signin(u) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="card">' + empty('No client logins yet.', ' Invite a client from their page under Clients.') + '</div>';
    return head('Team and access', OWNER ? 'Choose what each person can see and do. Click a person to change their access. The database enforces it, so a hidden area is truly off limits.' : 'Who can sign in and what they can do. Only the owner can change access.',
      OWNER ? '<button class="btn" type="button" data-new="teammate">Invite team member</button>' : '')
      + '<h2 class="subhead">Team</h2>' + tTable
      + '<h2 class="subhead">Client logins</h2>' + cTable
      + '<div class="card" style="margin-top:18px"><header><h2>What the levels mean</h2></header><ul class="list"><li>' + lvCell('none') + '<span class="grow"><span>No access: the area is hidden and the database refuses it.</span></span></li><li>' + lvCell('view') + '<span class="grow"><span>They can open and read it, but every form is locked.</span></span></li><li>' + lvCell('edit') + '<span class="grow"><span>They can add, change and delete.</span></span></li></ul></div>';
  };

  function openAccess(id) {
    var u = S.profiles.filter(function (x) { return x.id === id; })[0]; if (!u || !OWNER || u.id === me.id) return;
    var isClient = u.role === 'client', areas = isClient ? P.CLIENT_AREAS : P.TEAM_AREAS, pm = P.perms(u), presets = P.PRESETS[isClient ? 'client' : 'team'];
    var body = '<p class="muted">' + esc(u.email) + (isClient ? ' · ' + esc(client(u.client_id).name) : '') + '</p>'
      + (isClient ? '' : '<div class="field"><label for="acc-role">Role</label><select id="acc-role"><option value="team"' + (u.role === 'team' ? ' selected' : '') + '>Team member: the areas below</option><option value="owner"' + (u.role === 'owner' ? ' selected' : '') + '>Owner: everything, including access for others</option></select></div>')
      + '<div class="presets" role="group" aria-label="Quick presets"><span class="eyebrow">Start from</span>' + presets.map(function (p, i) { return '<button class="btn ghost sm" type="button" data-preset="' + i + '">' + esc(p[0]) + '</button>'; }).join('') + '</div>'
      + '<div class="areas" id="acc-areas">' + areas.map(function (a) {
        var lvls = a[3] || ['none', 'view', 'edit'];
        return '<fieldset class="area"><legend><b>' + esc(a[1]) + '</b><span>' + esc(a[2]) + '</span></legend><div class="seg">' + lvls.map(function (l) {
          var idx = 'acc-' + a[0] + '-' + l;
          return '<input type="radio" id="' + idx + '" name="acc-' + a[0] + '" value="' + l + '"' + (pm[a[0]] === l ? ' checked' : '') + '><label for="' + idx + '">' + P.label(P.LEVELS, l) + '</label>';
        }).join('') + '</div></fieldset>';
      }).join('') + '</div>'
      + '<label class="check"><input type="checkbox" id="acc-active"' + (u.active === false ? '' : ' checked') + '> Can sign in</label>'
      + '<p class="err" data-err hidden></p>';
    P.drawer('Access · ' + (u.full_name || u.email), body, '<button class="btn" type="button" data-act="save">Save access</button>', function (d) {
      function syncOwner() { var o = d.querySelector('#acc-role'); var off = o && o.value === 'owner'; d.querySelector('#acc-areas').classList.toggle('off', !!off); P.$$('#acc-areas input', d).forEach(function (i) { i.disabled = !!off; }); }
      var rs = d.querySelector('#acc-role'); if (rs) rs.addEventListener('change', syncOwner); syncOwner();
      d.addEventListener('click', async function (e) {
        var pr = e.target.closest('[data-preset]');
        if (pr) { var set = presets[+pr.dataset.preset][1]; Object.keys(set).forEach(function (k) { var r = d.querySelector('[name="acc-' + k + '"][value="' + set[k] + '"]'); if (r) r.checked = true; }); P.toast(presets[+pr.dataset.preset][0] + ' applied. Save to keep it.'); return; }
        if (!e.target.closest('[data-act=save]')) return;
        var perms = {}; areas.forEach(function (a) { var c = d.querySelector('[name="acc-' + a[0] + '"]:checked'); perms[a[0]] = c ? c.value : 'none'; });
        var patch = { permissions: perms, active: d.querySelector('#acc-active').checked };
        if (rs) patch.role = rs.value;
        try { await DB.update('profiles', u.id, patch); P.closeDrawer(); P.toast('Access saved for ' + (u.full_name || u.email)); refresh(); }
        catch (er) { var x = d.querySelector('[data-err]'); x.textContent = P.friendly(er); x.hidden = false; }
      });
    });
  }

  /* Team chat: channels, messages, who is online */
  var chatCur = null, online = [me.id];
  var READ_KEY = 'latm-chat-read-' + me.id, lastRead = {};
  try { lastRead = JSON.parse(localStorage.getItem(READ_KEY) || '{}'); } catch (e) {}
  function readMark(ch) { lastRead[ch] = new Date().toISOString(); try { localStorage.setItem(READ_KEY, JSON.stringify(lastRead)); } catch (e) {} }
  function since(ch) { return lastRead[ch] || new Date(Date.now() - 6 * 36e5).toISOString(); }
  function unread(ch) { return (S.chat_messages || []).filter(function (m) { return m.channel_id === ch && m.user_id !== me.id && m.created_at > since(ch); }).length; }
  function unreadTotal() { return (S.chat_channels || []).reduce(function (n, c) { return n + unread(c.id); }, 0); }
  function person(id) { return S.profiles.filter(function (u) { return u.id === id; })[0] || { full_name: 'Former member' }; }
  function chans() { return (S.chat_channels || []).slice().sort(function (a, b) { return (a.members ? 1 : 0) - (b.members ? 1 : 0) || (a.created_at < b.created_at ? -1 : 1); }); }
  function chatPick(id) { var list = chans(); chatCur = (list.filter(function (c) { return c.id === id; })[0] || list[0] || {}).id || null; }
  var AV = ['#1D1D1F', '#6B5F54', '#1E5C42', '#5E5246', '#424245'];
  function avatar(u) { var n = 0, k = String(u.id || u.full_name); for (var i = 0; i < k.length; i++) n += k.charCodeAt(i); return '<span class="av" aria-hidden="true" style="background:' + AV[n % AV.length] + '">' + esc(P.initials(u.full_name || u.email)) + '</span>'; }
  function fmt(body) {
    var mine = ((me.full_name || '').split(' ')[0] || '').toLowerCase();
    return esc(body).replace(/https?:\/\/[^\s<]+/g, function (u) { return '<a href="' + u + '" target="_blank" rel="noopener">' + u + '</a>'; })
      .replace(/(^|\s)@([A-Za-z]+)/g, function (m, sp, n) { return sp + '<span class="mention' + (n.toLowerCase() === mine ? ' me' : '') + '">@' + n + '</span>'; })
      .replace(/\n/g, '<br>');
  }
  function dayLabel(iso) { var n = P.days(iso.slice(0, 10)); return n === 0 ? 'Today' : n === -1 ? 'Yesterday' : P.date(iso.slice(0, 10)); }
  function timeOf(iso) { return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); }
  function localDay(iso) { var d = new Date(iso); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function msgsHTML() {
    var list = (S.chat_messages || []).filter(function (m) { return m.channel_id === chatCur; }).sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; });
    if (!list.length) return '<div class="empty"><b>No messages yet.</b>Say hello to get this channel started.</div>';
    var out = '', prev = null, day = '';
    list.forEach(function (m) {
      var d = localDay(m.created_at);
      if (d !== day) { out += '<div class="dayline" role="separator"><span>' + esc(dayLabel(d)) + '</span></div>'; day = d; prev = null; }
      var cont = prev && prev.user_id === m.user_id && (new Date(m.created_at) - new Date(prev.created_at)) < 6 * 60e3;
      var u = person(m.user_id), del = (m.user_id === me.id || OWNER) ? '<button class="msg-del" type="button" data-del-msg="' + m.id + '" aria-label="Delete message">Delete</button>' : '';
      out += cont
        ? '<div class="msg cont"><time datetime="' + m.created_at + '">' + timeOf(m.created_at) + '</time><div class="mbody"><p>' + fmt(m.body) + '</p></div>' + del + '</div>'
        : '<div class="msg">' + avatar(u) + '<div class="mbody"><div class="meta"><b>' + esc(u.full_name || u.email) + '</b><time datetime="' + m.created_at + '">' + timeOf(m.created_at) + '</time></div><p>' + fmt(m.body) + '</p></div>' + del + '</div>';
      prev = m;
    });
    return out;
  }
  function peopleHTML() {
    var team = S.profiles.filter(function (u) { return u.role !== 'client' && u.active !== false && P.can(u, 'chat', 'view'); });
    var on = team.filter(function (u) { return online.indexOf(u.id) >= 0; }), off = team.filter(function (u) { return online.indexOf(u.id) < 0; });
    function row(u, isOn) { return '<li class="' + (isOn ? 'on' : '') + '">' + avatar(u) + '<span>' + esc(u.full_name || u.email) + '<small>' + (isOn ? 'Online' : 'Away') + '</small></span></li>'; }
    return '<h2>Online · ' + on.length + '</h2><ul>' + on.map(function (u) { return row(u, true); }).join('') + '</ul>' + (off.length ? '<h2>Away · ' + off.length + '</h2><ul>' + off.map(function (u) { return row(u, false); }).join('') + '</ul>' : '');
  }
  function renderPeople() { var el = P.$('#people'); if (el) el.innerHTML = peopleHTML(); }
  R.chat = function () {
    var list = chans(), ch = list.filter(function (c) { return c.id === chatCur; })[0];
    var canPost = can('chat', 'edit');
    return '<div class="chat">'
      + '<aside class="chans" aria-label="Channels"><div class="chans-head"><h1>Team chat</h1>' + (canPost ? '<button class="btn quiet sm" type="button" data-new-channel aria-label="New channel">New</button>' : '') + '</div><nav aria-label="Channel list"></nav>'
      + '</aside>'
      + (ch ? '<section class="thread" aria-label="' + esc(ch.name) + '"><header class="thread-head"><h2>' + (ch.members ? P.ICON.lock : P.ICON.hash) + esc(ch.name) + '</h2><p>' + esc(ch.topic || '') + (ch.members ? ' · ' + ch.members.length + ' members' : '') + '</p></header>'
        + '<div class="msgs" id="msgs" role="log" aria-live="polite" tabindex="0">' + msgsHTML() + '</div>'
        + (canPost ? '<form class="composer" id="composer"><label class="sr" for="chat-input">Message ' + esc(ch.name) + '</label><textarea id="chat-input" rows="1" placeholder="Message #' + esc(ch.name) + '" maxlength="4000"></textarea><button class="btn sm" type="submit">Send</button></form><p class="hint">Enter to send, Shift + Enter for a new line. Type @ and a name to mention someone.</p>'
          : '<p class="composer ro-note">You can read this chat but not post. Ask the owner for edit access.</p>') + '</section>'
        : '<section class="thread"><div class="empty"><b>No channels yet.</b></div></section>')
      + '<aside class="people" id="people" aria-label="People">' + peopleHTML() + '</aside></div>';
  };
  function paintMsgs(stick) { var el = P.$('#msgs'); if (!el) return; var atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 80; el.innerHTML = msgsHTML(); if (stick || atEnd) el.scrollTop = el.scrollHeight; }
  AFTER.chat = function () {
    var el = P.$('#msgs'); if (el) el.scrollTop = el.scrollHeight;
    if (chatCur) { readMark(chatCur); nav('chat'); }
    paintChans();
    var f = P.$('#composer'); if (!f) return;
    var ta = P.$('#chat-input');
    function grow() { ta.style.height = 'auto'; ta.style.height = Math.min(160, ta.scrollHeight) + 'px'; }
    ta.addEventListener('input', grow);
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); f.requestSubmit(); } });
    f.addEventListener('submit', async function (e) {
      e.preventDefault(); var body = ta.value.trim(); if (!body) { ta.focus(); return; }
      ta.value = ''; grow();
      try {
        var row = await DB.insert('chat_messages', { channel_id: chatCur, user_id: me.id, body: body });
        if (row && !S.chat_messages.some(function (m) { return m.id === row.id; })) S.chat_messages.push(row);
        readMark(chatCur); paintMsgs(true);
      } catch (er) { ta.value = body; grow(); fail(er); }
    });
    if (window.matchMedia('(pointer: fine)').matches) ta.focus();
  };
  function onChatEvent(pl) {
    var n = pl.new || {}, o = pl.old || {};
    if (pl.eventType === 'INSERT' && !S.chat_messages.some(function (m) { return m.id === n.id; })) S.chat_messages.push(n);
    if (pl.eventType === 'DELETE') S.chat_messages = S.chat_messages.filter(function (m) { return m.id !== o.id; });
    if (pl.eventType === 'UPDATE') S.chat_messages.forEach(function (m) { if (m.id === n.id) Object.assign(m, n); });
    if (curView === 'chat') { if (n.channel_id === chatCur) readMark(chatCur); paintMsgs(false); }
    nav(curView);
    if (curView === 'chat') paintChans();
  }
  function paintChans() {
    var el = P.$('.chans nav'); if (!el) return;
    el.innerHTML = chans().map(function (c) { var n = c.id === chatCur ? 0 : unread(c.id); return '<a class="chan" href="#chat/' + c.id + '"' + (c.id === chatCur ? ' aria-current="page"' : '') + '>' + (c.members ? P.ICON.lock : P.ICON.hash) + '<span>' + esc(c.name) + '</span>' + (n ? '<span class="count" aria-label="' + n + ' unread">' + n + '</span>' : '') + '</a>'; }).join('');
  }
  async function delMsg(id) {
    try { await DB.remove('chat_messages', id); S.chat_messages = S.chat_messages.filter(function (m) { return m.id !== id; }); paintMsgs(false); } catch (er) { fail(er); }
  }
  function openChannel() {
    var team = S.profiles.filter(function (u) { return u.role !== 'client' && u.active !== false; });
    var F = [{ name: 'name', label: 'Channel name', required: true, placeholder: 'client-launches', wide: true }, { name: 'topic', label: 'What it is for', wide: true }];
    var priv = OWNER ? '<label class="check"><input type="checkbox" id="ch-private"> Private: only the people I pick</label><fieldset class="pick" id="ch-members" disabled><legend class="sr">Members</legend>' + team.map(function (u) { return '<label class="check"><input type="checkbox" value="' + u.id + '"' + (u.id === me.id ? ' checked disabled' : '') + '> ' + esc(u.full_name || u.email) + '</label>'; }).join('') + '</fieldset>' : '<p class="muted">Everyone with chat access will see this channel.</p>';
    P.drawer('New channel', P.form(F) + priv, '<button class="btn" type="button" data-act="make">Create channel</button>', function (d) {
      var pv = d.querySelector('#ch-private'); if (pv) pv.addEventListener('change', function () { d.querySelector('#ch-members').disabled = !pv.checked; });
      d.querySelector('[data-act=make]').addEventListener('click', async function () {
        var v = P.readForm(d, F); if (!v) return;
        var name = v.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
        if (!name) { var er = d.querySelector('[data-err]'); er.textContent = 'Use letters or numbers in the name.'; er.hidden = false; return; }
        var members = pv && pv.checked ? P.$$('#ch-members input:checked', d).map(function (i) { return i.value; }) : null;
        try { var row = await DB.insert('chat_channels', { name: name, topic: v.topic || '', members: members, created_by: me.id }); P.closeDrawer(); P.toast('#' + name + ' created'); await load(); location.hash = '#chat/' + (row ? row.id : ''); }
        catch (x) { var er2 = d.querySelector('[data-err]'); er2.textContent = P.friendly(x); er2.hidden = false; }
      });
    });
  }

  /* ---------- events ---------- */
  document.addEventListener('click', async function (e) {
    var t;
    if ((t = e.target.closest('[data-crm-lead]'))) { var q0 = S.inquiries.filter(function (x) { return x.id === t.dataset.crmLead; })[0]; if (q0) sendLeadsToCrm([q0]); }
    else if (e.target.closest('[data-crm-all]')) sendLeadsToCrm(S.inquiries.filter(function (q) { return !q.in_crm && ['won', 'lost'].indexOf(q.status) < 0; }));
    else if ((t = e.target.closest('[data-open-lead]'))) { e.preventDefault(); if (location.hash !== '#leads') location.hash = '#leads'; openLead(t.dataset.openLead); }
    else if ((t = e.target.closest('[data-open-project]'))) { e.preventDefault(); openProject(t.dataset.openProject); }
    else if ((t = e.target.closest('[data-open-client]'))) openClient(t.dataset.openClient);
    else if ((t = e.target.closest('[data-open-deliv]'))) openDeliverable(t.dataset.openDeliv);
    else if ((t = e.target.closest('[data-open-inv]'))) openInvoice(t.dataset.openInv);
    else if ((t = e.target.closest('[data-new]'))) { var k = t.dataset.new; if (k === 'project') openProject(null); if (k === 'client') openClient(null); if (k === 'deliverable') openDeliverable(null); if (k === 'invoice') openInvoice(null); if (k === 'teammate') openInvite('team', null); }
    else if ((t = e.target.closest('[data-lead-filter]'))) { leadFilter = t.dataset.leadFilter; route(); }
    else if ((t = e.target.closest('[data-proj-view]'))) { projView = t.dataset.projView; route(); }
    else if ((t = e.target.closest('[data-goto]'))) location.hash = t.dataset.goto;
    else if ((t = e.target.closest('[data-edit-access]'))) openAccess(t.dataset.editAccess);
    else if ((t = e.target.closest('[data-day]'))) { dayPick = t.dataset.day === P.today() ? null : t.dataset.day; route(); }
    else if (e.target.closest('[data-move-today]')) moveToToday();
    else if ((t = e.target.closest('[data-touched]'))) touched(t.dataset.touched);
    else if (e.target.closest('[data-add-todo]')) openTodo();
    else if (e.target.closest('[data-standup]')) openStandup();
    else if ((t = e.target.closest('[data-myday-brief]'))) { t.disabled = true; t.textContent = 'Writing…'; var rb = AIX ? await AIX.run({ feature: 'brief' }) : null; if (rb) refresh(); else { t.disabled = false; t.textContent = 'Get today\'s brief'; } }
    else if ((t = e.target.closest('[data-open-task]'))) { if (STUDIO) STUDIO.openTask(t.dataset.openTask); }
    else if (e.target.closest('[data-send-note]')) openNote();
    else if ((t = e.target.closest('[data-reply]'))) openNote(t.dataset.reply);
    else if ((t = e.target.closest('[data-read-note]'))) { try { await DB.update('planner_notes', t.dataset.readNote, { read: true }); refresh(); } catch (er) { fail(er); } }
    else if ((t = e.target.closest('[data-del-todo]'))) { try { await DB.remove('planner_items', t.dataset.delTodo); refresh(); } catch (er) { fail(er); } }
    else if ((t = e.target.closest('[data-new-channel]'))) openChannel();
    else if ((t = e.target.closest('[data-del-msg]'))) delMsg(t.dataset.delMsg);
    else if ((t = e.target.closest('[data-bill]'))) billAddon(t.dataset.bill);
    else if ((t = e.target.closest('[data-thread]'))) openThread(t.dataset.thread);
    else if ((t = e.target.closest('[data-done]'))) { try { await DB.update('requests', t.dataset.done, { status: 'done' }); P.toast('Marked done'); refresh(); } catch (er) { fail(er); } }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.matches('tr.rowlink')) e.target.click(); });
  document.addEventListener('submit', async function (e) {
    var f = e.target.closest('[data-quickadd]'); if (!f) return; e.preventDefault();
    var title = f.title.value.trim(); if (!title) { f.title.focus(); return; }
    try { await DB.insert('planner_items', { user_id: me.id, title: title, date: dayPick || P.today(), done: false }); await refresh(); var n = P.$('#qa'); if (n) n.focus(); P.toast('Added'); } catch (er) { fail(er); }
  });

  document.addEventListener('change', function (e) { if (e.target.matches('[data-tick]') && e.target.checked) tick(e.target.dataset.tick, e.target); });

  /* Studio Board (studio.js) */
  async function postChat(text, channel) {
    var ch = (S.chat_channels || []).filter(function (c) { return c.name === (channel || 'general'); })[0];
    if (!ch || !can('chat', 'edit')) { P.toast('Team chat is not available to you'); return false; }
    try { var row = await DB.insert('chat_messages', { channel_id: ch.id, user_id: me.id, body: text }); if (row && !S.chat_messages.some(function (m) { return m.id === row.id; })) S.chat_messages.push(row); return true; } catch (er) { fail(er); return false; }
  }
  var STUDIO = window.LATM_STUDIO ? window.LATM_STUDIO({ P: P, DB: DB, S: S, me: me, OWNER: OWNER, can: can, project: project, person: person, crm: crm, saveCrm: saveCrm, head: head, empty: empty, avatar: avatar,
    fail: fail, refresh: refresh, route: route, openProject: openProject, tellOwners: tellOwners, postChat: postChat, curView: function () { return curView; } }) : null;
  /* AI assistant (ai.js + ai-core.js) */
  async function addCrmTask(t) {
    var list = crm('tasks').slice(), today = P.today();
    list.push({ id: Date.now(), title: t.title, description: t.description || '', contact: t.contact || '', due: today, priority: 'Medium', done: false, status: 'todo', assignee: me.full_name, createdBy: me.full_name, createdAt: today, subtasks: [], comments: [], statusHistory: [{ status: 'todo', at: today }] });
    await saveCrm('tasks', list);
  }
  var AIX = window.LATM_AI && window.LATM_AI_CORE ? window.LATM_AI({ P: P, DB: DB, S: S, me: me, can: can, head: head, empty: empty, kpi: kpi, avatar: avatar, person: person, fail: fail, refresh: refresh, route: route, addCrmTask: addCrmTask, curView: function () { return curView; } }) : null;
  R.ai = function () { return AIX ? AIX.render(curSub) : head('AI assistant') + '<div class="card">' + empty('The AI assistant did not load.') + '</div>'; };
  AFTER.ai = function () { if (AIX) AIX.after(); };
  R.studio = function () { return STUDIO ? STUDIO.render(curSub) : head('Studio Board') + '<div class="card">' + empty('The Studio Board did not load.') + '</div>'; };
  /* Payout Desk (paydesk.js): only for the owner and people given Payouts access */
  var PAYDESK = window.LATM_PAYDESK ? window.LATM_PAYDESK({ P: P, DB: DB, S: S, me: me, can: can, head: head, empty: empty, refresh: refresh, route: route }) : null;
  R.payouts = function () { return PAYDESK ? PAYDESK.render(curSub) : head('Payouts') + '<div class="card">' + empty('The Payout Desk did not load.') + '</div>'; };
  AFTER.payouts = function () { if (PAYDESK) PAYDESK.after(); };
  /* Files and drives (nexus.js): what Nexus reports from the studio computers, and requests for the studio PC */
  var NEXUS = window.LATM_NEXUS ? window.LATM_NEXUS({ P: P, DB: DB, S: S, me: me, can: can, head: head, empty: empty, refresh: refresh, route: route }) : null;
  R.files = function () { return NEXUS ? NEXUS.render(curSub) : head('Files and drives') + '<div class="card">' + empty('This part did not load.') + '</div>'; };
  AFTER.files = function () { if (NEXUS) NEXUS.after(curSub); };
  /* Operations (ops.js): calendar, shoot days, gear, crew, social content, proposals, profit, settings, review, bell and search */
  OPS = window.LATM_OPS ? window.LATM_OPS({ P: P, DB: DB, S: S, me: me, can: can, head: head, empty: empty, kpi: kpi, ro: ro, crm: crm, project: project, person: person, client: client,
    fail: fail, refresh: refresh, route: route, nav: function () { nav(curView); }, curView: function () { return curView; }, postChat: postChat,
    openProject: openProject, openClient: openClient, openLead: openLead, openInvoice: openInvoice, openTask: STUDIO ? STUDIO.openTask : null }) : null;
  ['calendar', 'shoots', 'gear', 'crew', 'content', 'proposals', 'profit', 'settings', 'review'].forEach(function (v) {
    R[v] = function () { return OPS ? OPS.render(v, curSub) : head(P.label(VIEWS, v)) + '<div class="card">' + empty('This part did not load.') + '</div>'; };
    AFTER[v] = function () { if (OPS) OPS.after(v, curSub); };
  });
  if (P.live) DB.watch('notifications', function () { refresh(); });
  AFTER.studio = function () { if (STUDIO) STUDIO.after(); };
  /* the studio computer's reports and finished requests show up without a reload (the preview's stand-in studio PC too) */
  if (can('files')) ['nexus_commands', 'nexus_projects', 'nexus_checkouts', 'nexus_devices'].forEach(function (t) {
    var tm = 0; DB.watch(t, function () { clearTimeout(tm); tm = setTimeout(function () { if (!P.$('.drawer.in') && (curView === 'files' || curView === 'overview')) refresh(); else if (curView === 'files' || curView === 'overview') load(); }, 400); });
  });
  if (P.live && can('projects')) DB.watch('project_steps', function () { if (!P.$('.drawer.in') && (curView === 'studio' || curView === 'myday' || curView === 'projects')) refresh(); });

  await refresh();
  if (can('crm')) { DB.watch('crm_store', function () { if (curView === 'myday' && !P.$('#drawer')) refresh(); }); DB.watch('crm_records', function () { if ((curView === 'myday' || curView === 'studio') && !P.$('#drawer')) refresh(); }); }
  if (can('chat')) DB.realtime(onChatEvent, function (ids) { online = ids.concat([me.id]); if (curView === 'chat') renderPeople(); });
  if (P.live) setInterval(function () { if (!document.hidden && !P.$('#drawer') && curView !== 'chat') refresh(); }, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && !P.$('#drawer') && curView !== 'chat') refresh(); });
});
