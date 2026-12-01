/* Look At This Media · client portal. Row-level security means every list here already holds only this client's rows. */
Portal.ready(async function () {
  var P = Portal, DB = P.DB, esc = P.esc, money = P.money;
  var me = await P.guard(['client']); if (!me) return;
  P.$('#demo-slot').innerHTML = P.demoBar('client');

  var S = {};
  async function load() {
    var t = ['clients', 'projects', 'deliverables', 'invoices', 'requests', 'request_replies', 'content_posts', 'review_comments', 'addons'];
    var r = await Promise.all(t.map(function (x) { return DB.list(x).catch(function () { return []; }); }));
    t.forEach(function (x, i) { S[x] = r[i] || []; });
    S.client = S.clients[0] || { name: '' };
    /* delivery status from the studio's files (Nexus): status only, never folder names or files */
    S.dstat = can('deliveries') && DB.clientDeliveryStatus ? await DB.clientDeliveryStatus().catch(function () { return []; }) : [];
    /* when and where each shoot is: no crew, shot lists or internal notes ever reach the client */
    S.shoots = can('projects') && DB.clientShoots ? await DB.clientShoots().catch(function () { return []; }) : [];
    /* last visit, kept with the account so "New" follows them across devices (falls back to this browser) */
    if (!S._seenAsked && DB.markSeen) { S._seenAsked = 1; var prev = await DB.markSeen().catch(function () { return undefined; }); if (prev !== undefined) S.sinceDb = prev || new Date(Date.now() - 3 * 864e5).toISOString(); }
    if (!S.pay && can('invoices')) S.pay = await DB.payInfo().catch(function () { return null; }) || {};
  }
  function project(id) { return S.projects.filter(function (p) { return p.id === id; })[0]; }
  function can(a, n) { return P.can(me, a, n || 'view'); }
  function byId(list, id) { return list.filter(function (x) { return x.id === id; })[0]; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  /* which replies this person has already seen (this browser only; a convenience, not a record) */
  var SEEN_KEY = 'latm-client-seen-' + me.id, seen = {};
  try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}') || {}; } catch (e) { seen = {}; }
  function markSeen(id) { seen[id] = new Date().toISOString(); try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch (e) {} }
  function thread(q) { return S.request_replies.filter(function (r) { return r.request_id === q.id; }).sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; }); }
  function lastReply(q) { var t = thread(q); return t[t.length - 1]; }
  function unread(q) { var l = lastReply(q); return !!(l && !l.from_client && (!seen[q.id] || seen[q.id] < l.created_at)); }

  var TABS = [['home', 'Overview', 'Home'], ['deliveries', 'Deliveries', 'Deliveries'], ['content', 'Social posts', 'Posts'], ['invoices', 'Invoices', 'Invoices'], ['messages', 'Messages', 'Messages']]
    .filter(function (t) { return t[0] === 'home' || can(t[0]); });
  var ICON = {
    home: '<path d="M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-4.5v-5.5h-5V21H5a1 1 0 0 1-1-1z"/>',
    deliveries: '<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m10.5 9.5 4 2.5-4 2.5z"/>',
    content: '<rect x="4.5" y="4.5" width="15" height="15" rx="4"/><circle cx="12" cy="12" r="3.4"/>',
    invoices: '<path d="M6.5 3.5h11v17l-2.75-1.6L12 20.5l-2.75-1.6L6.5 20.5z"/><path d="M9.5 8.5h5M9.5 12h5"/>',
    messages: '<path d="M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-4 3.5V16.5h.5a2 2 0 0 1-2-2z"/>'
  };
  function counts() {
    return {
      deliveries: can('deliveries', 'edit') ? S.deliverables.filter(function (d) { return d.status === 'ready'; }).length : 0,
      invoices: S.invoices.filter(function (i) { return i.status === 'sent'; }).length,
      content: can('content', 'edit') ? S.content_posts.filter(function (c) { return c.status === 'review'; }).length : 0,
      messages: S.requests.filter(unread).length
    };
  }
  function tabs(cur) {
    var n = counts(), list = TABS.filter(function (t) { return t[0] !== 'content' || S.content_posts.length; });
    function badge(k) { return n[k] ? '<span class="cnt" aria-label="' + n[k] + ' waiting">' + n[k] + '</span>' : ''; }
    P.$('#tabs').innerHTML = list.map(function (t) { return '<a href="#' + t[0] + '"' + (t[0] === cur ? ' aria-current="page"' : '') + '>' + t[1] + badge(t[0]) + '</a>'; }).join('');
    P.$('#bnav').innerHTML = list.map(function (t) {
      return '<a href="#' + t[0] + '"' + (t[0] === cur ? ' aria-current="page"' : '') + '><span class="ico"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[t[0]] + '</svg>' + badge(t[0]) + '</span><span>' + t[2] + '</span></a>';
    }).join('');
  }
  function route() {
    var parts = location.hash.slice(1).split('/'), v = parts[0] || 'home', id = parts[1], anchor = /^home-/.test(v) ? v : '';
    if (anchor) v = 'home';
    var html, cur = v, title;
    if (v === 'review' && can('deliveries') && id) { cur = 'deliveries'; html = reviewPage(id); title = 'Review'; }
    else if (v === 'project' && id) { cur = 'home'; html = projectPage(id); title = (project(id) || {}).title || 'Project'; }
    else if (v === 'invoice' && can('invoices') && id) { cur = 'invoices'; html = invoicePage(id); title = 'Invoice'; }
    else if (v === 'messages' && can('messages') && id) { cur = 'messages'; html = threadPage(id); title = 'Conversation'; }
    else {
      if (!R[v] || !TABS.some(function (t) { return t[0] === v; })) v = 'home';
      cur = v; html = R[v](); title = P.label(TABS, v);
    }
    tabs(cur); whoami(); P.$('#view').innerHTML = html;
    if (v === 'review' && RV) RV.wire(P.$('#view .rv') || P.$('#view'));
    document.title = title + ' · Look At This Media';
    return anchor;
  }
  window.addEventListener('hashchange', function () {
    var a = route(), el = a && document.getElementById(a);
    if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); return; }
    P.$('#view').focus({ preventScroll: true }); window.scrollTo(0, 0);
  });
  /* who's signed in, in the header */
  function whoami() {
    var el = P.$('#cp-me'); if (!el || el.dataset.on) return; el.dataset.on = '1';
    el.outerHTML = '<button type="button" class="cp-me" id="cp-me" data-on="1" data-account><span class="sr">Your account: </span><span class="av" aria-hidden="true">' + esc(initials(me.full_name || me.email)) + '</span><span class="nm"><b>' + esc(me.full_name || me.email || '') + '</b><span>' + esc(S.client.name || '') + '</span></span></button>';
  }
  function openAccount() {
    var on = !me.notify || me.notify.updates !== false;
    P.drawer('Your account', '<dl class="cp-facts"><div><dt>Name</dt><dd>' + esc(me.full_name || '') + '</dd></div><div><dt>Email</dt><dd>' + esc(me.email || '') + '</dd></div><div><dt>Company</dt><dd>' + esc(S.client.name || '') + '</dd></div></dl>'
      + '<label class="check" style="margin-top:18px"><input type="checkbox" id="acc-updates"' + (on ? ' checked' : '') + '> Email me when there’s something new</label>'
      + '<p class="muted small" style="margin:2px 0 0">A short email when a delivery is ready, when we reply to you, or when an invoice is sent. Each one links straight to it here.</p>'
      + '<p class="muted small" style="margin:18px 0 0">Need to change your name or email, or add a teammate? Send us a message and we’ll update it.</p>',
      '<button class="btn ghost" type="button" data-signout>Sign out</button>', function (dr) {
        dr.querySelector('#acc-updates').addEventListener('change', async function (ev) {
          var t = ev.target;
          try { await DB.setClientUpdates(t.checked); me.notify = Object.assign({}, me.notify, { updates: t.checked }); P.toast(t.checked ? 'Update emails are on' : 'Update emails are off'); }
          catch (er) { t.checked = !t.checked; P.toast(P.friendly(er)); }
        });
      });
  }
  async function refresh() { await load(); route(); }

  /* ---------- pieces ---------- */
  function steps(stage) {
    var idx = P.STAGES.map(function (s) { return s[0]; }).indexOf(stage);
    return '<ol class="steps" aria-label="Progress: ' + esc(P.label(P.STAGES, stage)) + '">' + P.STAGES.map(function (s, i) {
      var cls = i < idx || stage === 'delivered' ? 'done' : i === idx ? 'now' : '';
      return '<li class="' + cls + '"' + (i === idx ? ' aria-current="step"' : '') + '><i></i><b>' + esc(s[1]) + '</b></li>';
    }).join('') + '</ol>';
  }
  var STAGE_NOTE = {
    booked: 'You’re on the calendar. We’ll confirm the plan with you before the day.',
    shoot: 'Shoot day is here or close. We bring the crew and gear; you bring the people.',
    editing: 'We’re editing now. You’ll get a link here as soon as it’s ready.',
    review: 'Your work is ready. Approve it, or tell us what to change.',
    delivered: 'All done. Your files stay available here.'
  };
  /* a short, practical prep list per service; ticks are remembered in this browser only */
  var PREP = {
    'Photography': ['Send us the list of people and a rough schedule', 'Solid colors photograph best; one extra top is plenty', 'Pick a room with space for a backdrop and a power outlet', 'Tell us if anyone would like a private spot'],
    'Media Production': ['Share the agenda or run of show', 'Name one point person for the day', 'List the must-get moments and people', 'Send logos, music or brand rules we should follow'],
    'Podcasts': ['Send episode topics and guest names', 'Choose a quiet room away from air vents', 'Hosts and guests: solid colors, no tiny patterns', 'Have water ready for everyone on mic'],
    'Social Media': ['Invite us as a manager on your accounts', 'Send brand guidelines, logos and photos', 'Flag launches and dates coming up'],
    'Brand Strategy': ['Gather your current logos, fonts and examples', 'List a few brands you admire, and competitors', 'Decide who signs off on decisions']
  };
  var PREP_KEY = 'latm-client-prep-' + me.id, prep = {};
  try { prep = JSON.parse(localStorage.getItem(PREP_KEY) || '{}') || {}; } catch (e) { prep = {}; }

  function shootFor(pid) { return S.shoots.filter(function (s) { return s.project_id === pid && P.days(s.date) >= 0; })[0] || S.shoots.filter(function (s) { return s.project_id === pid; }).slice(-1)[0]; }
  function when(s) { return esc(P.date(s.date, true)) + (s.call_time ? ' · ' + esc(P.clock(s.call_time)) + (s.wrap_time ? '–' + esc(P.clock(s.wrap_time)) : '') : ''); }
  function mapLink(s) { var q = s.address || s.location; return q ? '<a class="btn ghost sm" href="https://www.google.com/maps/search/?api=1&amp;query=' + encodeURIComponent(q) + '" target="_blank" rel="noopener">Directions<span class="sr"> (opens in a new tab)</span></a>' : ''; }

  function delivRow(d, showProject) {
    var p = project(d.project_id) || {};
    var actions = d.status === 'ready' && can('deliveries', 'edit')
      ? '<button class="btn ' + (d.video_url ? 'ghost ' : '') + 'sm" type="button" data-approve="' + d.id + '">Approve<span class="sr"> ' + esc(d.title) + '</span></button><button class="btn ghost sm" type="button" data-changes="' + d.id + '">Ask for changes<span class="sr"> to ' + esc(d.title) + '</span></button>'
      : P.badge(d.status, d.status === 'approved' ? 'Approved' : d.status === 'ready' ? 'Ready for review' : 'Changes on the way');
    var meta = [showProject && p.title ? esc(p.title) : '', d.kind ? esc(d.kind) : '', 'version ' + (d.version || 1), 'delivered ' + esc(P.date(d.delivered_at))].filter(Boolean).join(' · ');
    return '<div class="deliv"><span class="grow"><b>' + esc(d.title) + '</b><span>' + meta + '</span>'
      + (d.client_feedback && d.status === 'changes' ? '<span class="said">You asked for: “' + esc(d.client_feedback) + '”</span>' : '') + '</span>'
      + (d.video_url ? '<a class="btn ' + (d.status === 'ready' ? '' : 'ghost ') + 'sm" href="#review/' + d.id + '">' + (can('deliveries', 'edit') && d.status !== 'approved' ? 'Watch and comment' : 'Watch') + '<span class="sr"> ' + esc(d.title) + '</span></a>' : '')
      + (d.url ? '<a class="btn ghost sm" href="' + esc(d.url) + '" target="_blank" rel="noopener">' + (d.video_url ? 'Download' : 'Open files') + '<span class="sr"> for ' + esc(d.title) + ' (opens in a new tab)</span></a>' : '') + actions + '</div>';
  }
  function invLabel(i) { return i.kind === 'deposit' ? 'Deposit' : 'Invoice'; }
  function invRow(i, showProject) {
    var st = P.invStatus(i), p = project(i.project_id) || {};
    return '<div class="deliv"><span class="grow"><b><span class="mono">' + esc(i.number) + '</span> · ' + money(i.amount) + '</b><span>' + [invLabel(i), showProject && p.title ? esc(p.title) : '', i.status === 'paid' ? 'paid ' + esc(P.date(i.paid_on)) : 'due ' + esc(P.date(i.due_on))].filter(Boolean).join(' · ') + '</span></span>'
      + P.badge(st, st === 'overdue' ? 'Past due' : st === 'sent' ? 'Due' : 'Paid')
      + '<a class="btn ghost sm" href="#invoice/' + i.id + '">View<span class="sr"> ' + esc(i.number) + '</span></a>'
      + (i.status === 'sent' ? payButton(i) : '') + '</div>';
  }
  /* Pay now: the invoice's own link, else online checkout (Stripe → Bluevine), else the Bluevine payment link, else ask us */
  function payButton(i, big) {
    var pay = S.pay || {}, sz = big ? '' : ' sm';
    if (i.pay_url) return '<a class="btn' + sz + '" href="' + esc(i.pay_url) + '" target="_blank" rel="noopener">Pay now</a>';
    if (pay.online_pay || !P.live) return '<button class="btn' + sz + '" type="button" data-pay="' + i.id + '">Pay now</button>';
    if (pay.default_pay_url) return '<a class="btn' + sz + '" href="' + esc(pay.default_pay_url) + '" target="_blank" rel="noopener" data-pay-link="' + esc(i.number) + '">Pay now</a>';
    return '<a class="btn ghost' + sz + '" href="#messages" data-ask-pay="' + esc(i.number) + '">How to pay</a>';
  }
  function threadRow(q, inProject) {
    var l = lastReply(q), p = project(q.project_id), u = unread(q), n = thread(q).length;
    var state = u ? P.badge('ready', 'New reply') : q.status === 'done' ? P.badge('done', 'Done') : l && !l.from_client ? P.badge('booked', 'Replied') : P.badge('review', 'Waiting on us');
    var head = q.kind === 'addon' && (q.items || []).length ? 'Add-on request: ' + q.items.map(function (a) { return a.name; }).join(', ') : q.body;
    return '<li class="' + (u ? 'unread' : '') + '"><a class="row" href="#messages/' + q.id + '"><span class="grow"><b>' + esc(head) + '</b><span>'
      + [l ? (l.from_client ? 'You' : esc((l.author_name || 'Look At This Media').split(' ')[0])) + ': ' + esc(l.body.slice(0, 80)) : 'Sent ' + P.ago(q.created_at), p && !inProject ? esc(p.title) : '', n ? plural(n, 'reply', 'replies') : ''].filter(Boolean).join(' · ')
      + '</span></span>' + state + '</a></li>';
  }
  /* ---------- add-ons: extras a client can ask to add to a project ---------- */
  function canAdd() { return can('messages', 'edit') && S.addons.length > 0; }
  function addonsFor(p) {
    var svc = (p && p.service) || '', all = S.addons.slice().sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); });
    var fit = all.filter(function (a) { return !(a.services || []).length || a.services.indexOf(svc) >= 0; });
    return { fit: fit, other: all.filter(function (a) { return fit.indexOf(a) < 0; }) };
  }
  function priceFrom(a) { return a.price_from != null && a.price_from !== '' ? 'From ' + money(a.price_from) : ''; }
  function addBtn(pid, cls, label) { return canAdd() ? '<button class="btn ' + (cls || 'ghost') + '" type="button" data-addons="' + (pid || '') + '">' + (label || 'Add to this project') + '</button>' : ''; }
  function itemChips(q) {
    var it = q.items || []; if (!it.length) return '';
    return '<ul class="cp-items">' + it.map(function (a) { return '<li>' + esc(a.name) + (a.price_from != null ? ' <span>' + esc(priceFrom(a)) + '</span>' : '') + '</li>'; }).join('') + '</ul>';
  }
  var KIND = { message: 'Question or note', changes: 'Changes', new_project: 'New project', addon: 'Add-on request', review: 'Your review' };

  function section(title, inner, extra) { return '<section class="card cp-sec"' + (extra || '') + '><header><h2>' + title + '</h2></header>' + inner + '</section>'; }

  /* ---------- keeping up: what changed, and since when ---------- */
  /* last visit (this browser only): anything newer than the visit before this one is marked New */
  var VISIT_KEY = 'latm-client-visit-' + me.id, since;
  (function () {
    var v = {}, now = Date.now();
    try { v = JSON.parse(localStorage.getItem(VISIT_KEY) || '{}') || {}; } catch (e) { v = {}; }
    if (!v.last) v.prev = new Date(now - 3 * 864e5).toISOString();
    else if (now - new Date(v.last).getTime() > 30 * 6e4) v.prev = v.last;
    v.last = new Date(now).toISOString(); since = v.prev;
    try { localStorage.setItem(VISIT_KEY, JSON.stringify(v)); } catch (e) {}
  })();
  function ts(x) { return !x ? '' : String(x).length <= 10 ? String(x).slice(0, 10) + 'T12:00:00' : String(x); }
  function rel(x) {
    if (!x) return '';
    var d;
    if (String(x).length > 10) { var hrs = (Date.now() - new Date(x).getTime()) / 36e5; if (hrs < 1) return 'Just now'; if (hrs < 20) return Math.round(hrs) + (Math.round(hrs) === 1 ? ' hour ago' : ' hours ago'); d = -P.days(new Date(new Date(x).getTime() - new Date().getTimezoneOffset() * 6e4).toISOString()); }
    else d = -P.days(x); return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 7 ? d + ' days ago' : P.date(x);
  }
  var WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
  function word(n) { return WORDS[n] || String(n); }
  /* every update a client can see, newest first. Only rows this client can already read; nothing internal. */
  function activity(pid) {
    var out = [], now = new Date().toISOString(), today = P.today();
    function add(at, k, h, sub, href, p) { if (at && ts(at) <= now.slice(0, 19) + 'Z' && (!pid || p === pid)) out.push({ at: at, k: k, h: h, s: sub, href: href, p: p }); }
    if (can('deliveries')) S.deliverables.forEach(function (d) {
      if (d.delivered_at) add(d.delivered_at, 'Delivery', esc(d.title) + ' is ready', [(project(d.project_id) || {}).title ? esc(project(d.project_id).title) : '', 'version ' + (d.version || 1)].filter(Boolean).join(' · '), d.video_url ? '#review/' + d.id : '#project/' + d.project_id, d.project_id);
    });
    if (can('messages')) S.requests.forEach(function (q) {
      thread(q).filter(function (r) { return !r.from_client; }).forEach(function (r) {
        add(r.created_at, 'Reply', esc((r.author_name || 'The team').split(' ')[0]) + ' replied', '“' + esc(r.body.slice(0, 80)) + (r.body.length > 80 ? '…' : '') + '”', '#messages/' + q.id, q.project_id);
      });
    });
    if (can('invoices')) S.invoices.forEach(function (i) {
      if (i.issued_on && i.status !== 'draft') add(i.issued_on, 'Invoice', invLabel(i) + ' ' + esc(i.number) + ' sent', money(i.amount) + (i.due_on ? ' · due ' + esc(P.date(i.due_on)) : ''), '#invoice/' + i.id, i.project_id);
      if (i.paid_on && i.status === 'paid') add(i.paid_on, 'Paid', 'Payment received, thank you', esc(i.number) + ' · ' + money(i.amount), '#invoice/' + i.id, i.project_id);
    });
    if (can('projects')) {
      S.projects.forEach(function (p) { if (p.stage_changed_at) add(p.stage_changed_at, 'Progress', esc(p.title) + ' moved to ' + esc(P.label(P.STAGES, p.stage)), esc(STAGE_NOTE[p.stage] || ''), '#project/' + p.id, p.id); });
      S.shoots.forEach(function (x) { if (x.date && x.date < today) add(x.date, 'Shoot', 'Shoot day wrapped', esc((project(x.project_id) || {}).title || x.title || ''), '#project/' + x.project_id, x.project_id); });
    }
    if (can('content')) S.content_posts.forEach(function (c) { if (c.status === 'posted' && c.publish_on && c.publish_on <= today) add(c.publish_on, 'Posted', 'Posted on ' + esc(c.platform || 'your channels'), esc((c.caption || c.body || '').slice(0, 70)), '#content', c.project_id); });
    return out.sort(function (a, b) { return ts(a.at) < ts(b.at) ? 1 : -1; });
  }
  function isNew(e) { var c = S.sinceDb || since; return c && new Date(ts(e.at)).getTime() > new Date(c).getTime(); }
  function feed(list, n) {
    if (!list.length) return '<div class="empty">Updates show up here as your projects move along.</div>';
    return '<ol class="cp-feed">' + list.slice(0, n || list.length).map(function (e) {
      return '<li' + (isNew(e) ? ' class="new"' : '') + '><a href="' + e.href + '"><span class="dot" aria-hidden="true"></span><span class="grow"><span class="k">' + e.k + (isNew(e) ? ' <em>New</em>' : '') + '</span><b>' + e.h + '</b>' + (e.s ? '<span>' + e.s + '</span>' : '') + '</span><time datetime="' + esc(ts(e.at)) + '">' + esc(rel(e.at)) + '</time></a></li>';
    }).join('') + '</ol>';
  }
  function needsFor(pid) {
    var n = 0;
    if (can('deliveries', 'edit')) n += S.deliverables.filter(function (d) { return d.project_id === pid && d.status === 'ready'; }).length;
    if (can('invoices')) n += S.invoices.filter(function (i) { return i.project_id === pid && i.status === 'sent'; }).length;
    return n;
  }
  function initials(name) { return (name || '').split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase() || '·'; }

  /* ---------- pages ---------- */
  var R = {};
  R.home = function () {
    var first = (me.full_name || '').split(' ')[0];
    var active = S.projects.filter(function (p) { return p.stage !== 'delivered'; }).sort(function (a, b) { return (a.due_date || 'z') < (b.due_date || 'z') ? -1 : 1; });
    var done = S.projects.filter(function (p) { return p.stage === 'delivered'; });
    var todo = [];
    S.deliverables.filter(function (d) { return d.status === 'ready' && can('deliveries', 'edit'); }).forEach(function (d) {
      var p = project(d.project_id) || {};
      todo.push({ k: 'Review', h: esc(d.title), s: [esc(p.title || ''), 'version ' + (d.version || 1), 'approve it or ask for changes'].filter(Boolean).join(' · '), a: d.video_url ? '<a class="btn sm" href="#review/' + d.id + '">Watch and comment</a>' : '<a class="btn sm" href="#project/' + d.project_id + '">Review</a>' });
    });
    var posts = S.content_posts.filter(function (c) { return c.status === 'review'; }).length;
    if (posts && can('content', 'edit')) todo.push({ k: 'Approve', h: plural(posts, 'social post') + ' waiting for your OK', s: 'We never post anything you haven’t approved', a: '<a class="btn sm" href="#content">Review posts</a>' });
    var open = can('invoices') ? S.invoices.filter(function (i) { return i.status === 'sent'; }) : [];
    open.forEach(function (i) {
      var late = P.invStatus(i) === 'overdue';
      todo.push({ k: late ? 'Past due' : 'Pay', h: money(i.amount) + ' · ' + esc(i.number), s: invLabel(i) + ' · ' + (late ? 'was due ' : 'due ') + esc(P.date(i.due_on)), a: payButton(i) });
    });
    S.requests.filter(unread).forEach(function (q) { var l = lastReply(q); todo.push({ k: 'Reply', h: esc((l.author_name || 'The team').split(' ')[0]) + ' replied', s: '“' + esc(l.body.slice(0, 90)) + (l.body.length > 90 ? '…' : '') + '”', a: '<a class="btn ghost sm" href="#messages/' + q.id + '">Read</a>' }); });
    var upcoming = can('projects') ? S.shoots.filter(function (s) { return P.days(s.date) >= 0; })[0] : null;
    var acts = activity(), fresh = acts.filter(isNew).length;
    var latest = can('deliveries') ? S.deliverables.slice().sort(function (a, b) { return (a.delivered_at || '') < (b.delivered_at || '') ? 1 : -1; })[0] : null;
    var due = open.reduce(function (s, i) { return s + Number(i.amount || 0); }, 0);

    var h = new Date().getHours(), hi = h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
    var line = (todo.length ? (todo.length === 1 ? 'One thing needs you' : word(todo.length) + ' things need you') : 'Everything is on track')
      + (fresh ? (todo.length ? ', and ' : '. ') + (fresh === 1 ? (todo.length ? 'there’s one update' : 'There’s one update') : (todo.length ? 'there are ' : 'There are ') + word(fresh).toLowerCase() + ' updates') + ' since your last visit.' : todo.length ? '. The rest is moving along.' : '.');
    function stat(href, label, big, sub) { return '<a class="cp-stat" href="' + href + '"><span class="l">' + label + '</span><b>' + big + '</b><span class="s">' + sub + '</span></a>'; }
    var stats = [
      stat('#home-needs', 'Needs you', todo.length ? word(todo.length) : 'All clear', todo.length ? 'waiting on you' : 'nothing to do right now'),
      can('projects') ? stat(upcoming ? '#project/' + upcoming.project_id : '#home-projects', 'Next shoot', upcoming ? esc(P.date(upcoming.date, true)) : 'None booked', upcoming ? esc((project(upcoming.project_id) || {}).title || upcoming.title || '') : 'ask us about the next one') : '',
      can('deliveries') ? stat(latest ? (latest.video_url ? '#review/' + latest.id : '#deliveries') : '#deliveries', 'Latest delivery', latest ? esc(latest.title) : 'Coming soon', latest ? esc(rel(latest.delivered_at)) : 'your files land here') : '',
      can('invoices') ? stat('#invoices', 'Balance due', due ? money(due) : '$0', open.length ? plural(open.length, 'open invoice') : 'all paid up') : stat('#home-projects', 'Active projects', word(active.length), active.length ? 'in progress' : 'ready when you are')
    ].filter(Boolean).join('');
    var hero = '<section class="cp-hero" aria-labelledby="hi"><div class="in">'
      + '<div class="cp-hero-top"><div><span class="eyebrow">' + esc(S.client.name) + ' · ' + esc(new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })) + '</span>'
      + '<h1 id="hi">' + hi + (first ? ', ' + esc(first) : '') + '.</h1><p class="lede">' + line + '</p></div>'
      + '<div class="btnrow">' + (S.projects.length ? addBtn('', 'onlight', 'Add to a project') : '') + (can('messages', 'edit') ? '<a class="btn light" href="#messages">Message us</a><a class="btn ghost" href="#messages" data-book-meeting="">Book a meeting</a>' : '') + '</div></div>'
      + '<div class="cp-stats">' + stats + '</div></div></section>';

    var needs = section('Needs you' + (todo.length ? ' <span class="cnt">' + todo.length + '</span>' : ''), todo.length
        ? '<ul class="todo">' + todo.map(function (t) { return '<li><span class="tk">' + t.k + '</span><span class="grow"><b>' + t.h + '</b><span>' + t.s + '</span></span><span class="act">' + t.a + '</span></li>'; }).join('') + '</ul>'
        : '<div class="empty"><b>You’re all caught up.</b>When there’s something to review, approve or pay, it shows up here.</div>', ' id="home-needs" tabindex="-1"');
    var projects = can('projects') ? '<h2 class="cp-h" id="home-projects" tabindex="-1">Your projects</h2><div class="grid cp-projects">' + (active.length ? active.map(function (p) {
        var s = shootFor(p.id), nd = S.deliverables.filter(function (d) { return d.project_id === p.id; }).length, nn = needsFor(p.id);
        return '<a class="project" href="#project/' + p.id + '"><div class="head"><div><span class="eyebrow">' + esc(p.service || '') + '</span><h3>' + esc(p.title) + '</h3></div><span class="tags">' + (nn ? '<span class="badge alert">' + plural(nn, 'thing') + ' for you</span>' : '') + P.badge(p.stage, P.label(P.STAGES, p.stage)) + '</span></div>'
          + steps(p.stage) + '<p class="now"><span>Now</span>' + esc(STAGE_NOTE[p.stage] || '') + '</p>'
          + '<div class="next">' + (s ? '<span>Shoot <b>' + esc(P.date(s.date, true)) + '</b></span>' : p.shoot_date ? '<span>Shoot <b>' + esc(P.date(p.shoot_date, true)) + '</b></span>' : '') + (p.due_date ? '<span>Delivery by <b>' + esc(P.date(p.due_date, true)) + '</b></span>' : '') + (nd ? '<span><b>' + plural(nd, 'delivery', 'deliveries') + '</b></span>' : '') + '<span class="go">Open project ›</span></div></a>';
      }).join('') : '<div class="card"><div class="empty"><b>No active projects.</b>Ready for the next one? Tell us what you have in mind.' + (can('messages', 'edit') ? '<a class="btn sm" style="margin-top:12px" href="#messages" data-rebook="">Start a new project</a>' : '') + '</div></div>') + '</div>'
      + (done.length ? section('Finished', '<ul class="list">' + done.map(function (p) { return '<li><a class="row" href="#project/' + p.id + '"><span class="grow"><b>' + esc(p.title) + '</b><span>' + esc(p.service || '') + (can('messages', 'edit') && !S.requests.some(function (q) { return q.kind === 'review' && q.project_id === p.id; }) ? ' · tell us how it went' : '') + '</span></span>' + P.badge('delivered', 'Delivered') + '</a></li>'; }).join('') + '</ul>', ' style="margin-top:14px"') : '') : '';

    var team = [];
    S.request_replies.forEach(function (r) { if (!r.from_client && r.author_name && team.indexOf(r.author_name) < 0) team.push(r.author_name); });
    var side = '<section class="card cp-sec cp-new"><header><h2>What’s new' + (fresh ? ' <span class="cnt">' + fresh + ' new</span>' : '') + '</h2></header>' + feed(acts, 7) + '</section>'
      + (upcoming ? '<a class="cp-next" href="#project/' + upcoming.project_id + '"><span class="eyebrow">Next shoot · ' + (P.days(upcoming.date) === 0 ? 'today' : P.days(upcoming.date) === 1 ? 'tomorrow' : 'in ' + P.days(upcoming.date) + ' days') + '</span><b>' + esc((project(upcoming.project_id) || {}).title || upcoming.title) + '</b><span>' + when(upcoming) + (upcoming.location ? '<br>' + esc(upcoming.location) : '') + '</span><span class="more">Details and how to get ready ›</span></a>' : '')
      + (can('messages') ? '<section class="card cp-sec cp-team"><header><h2>Your team</h2></header>'
        + (team.length ? '<ul class="cp-people">' + team.slice(0, 3).map(function (n) { return '<li><span class="av" aria-hidden="true">' + esc(initials(n)) + '</span><span><b>' + esc(n) + '</b><span>Look At This Media</span></span></li>'; }).join('') + '</ul>' : '')
        + '<p class="muted small" style="margin:' + (team.length ? '12px' : '0') + ' 0 0">Questions, changes or something new? Send a message and we’ll reply right here.</p>'
        + (can('messages', 'edit') ? '<div class="btnrow" style="margin-top:14px"><a class="btn sm" href="#messages">Message us</a>' + (S.projects.length ? addBtn('', 'ghost sm', 'Add to a project') : '') + '</div>' : '') + '</section>' : '');

    return hero + '<div class="cp-home"><div class="cp-col">' + needs + projects + '</div><aside class="cp-col cp-side" aria-label="Updates">' + side + '</aside></div>';
  };

  function projectPage(id) {
    var p = project(id);
    if (!p) return '<a class="back" href="#home">‹ Overview</a><div class="card"><div class="empty"><b>That project is not here.</b><a href="#home">Back to the overview</a></div></div>';
    var s = shootFor(id), dl = S.deliverables.filter(function (d) { return d.project_id === id; }).sort(function (a, b) { return (a.delivered_at || '') < (b.delivered_at || '') ? 1 : -1; });
    var inv = S.invoices.filter(function (i) { return i.project_id === id; }), msgs = S.requests.filter(function (q) { return q.project_id === id; }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });
    var ds = (S.dstat || []).filter(function (x) { return x.project_id === id; })[0];
    var list = PREP[p.service] || [], ticks = prep[id] || [];
    var left = ''
      + (s ? section(P.days(s.date) < 0 ? 'Shoot day' : 'Your shoot day', '<dl class="cp-facts"><div><dt>When</dt><dd>' + when(s) + '</dd></div>' + (s.location ? '<div><dt>Where</dt><dd>' + esc(s.location) + (s.address ? '<span>' + esc(s.address) + '</span>' : '') + '</dd></div>' : '') + (s.parking ? '<div><dt>Parking</dt><dd>' + esc(s.parking) + '</dd></div>' : '') + '</dl>'
          + '<div class="btnrow" style="margin-top:14px">' + mapLink(s) + (can('messages', 'edit') ? '<a class="btn ghost sm" href="#messages" data-ask-project="' + id + '">Ask about the day</a>' : '') + '</div>') : '')
      + (list.length && (p.stage === 'booked' || p.stage === 'shoot') ? section('Getting ready', '<p class="muted small" style="margin:0 0 6px">A few things that make the day go smoothly. Tick them off as you go.</p><ul class="prep">' + list.map(function (t, i) { var on = ticks.indexOf(i) >= 0; return '<li><label class="check"><input type="checkbox" data-prep="' + id + '" data-i="' + i + '"' + (on ? ' checked' : '') + '><span>' + esc(t) + '</span></label></li>'; }).join('') + '</ul>') : '');
    var mine = S.requests.filter(function (q) { return q.kind === 'review' && q.project_id === id; })[0];
    var after = p.stage === 'delivered' && can('messages', 'edit') ? (mine
        ? section('Your review', '<blockquote class="cp-quote">' + esc(mine.body) + '</blockquote><p class="muted small" style="margin:10px 0 0">Thank you. ' + (mine.can_quote ? 'You said we can quote this.' : 'We’ll keep this between us.') + '</p>')
        : section('How did we do?', '<form id="review" data-project="' + id + '" novalidate><p class="muted small" style="margin:0 0 10px">A sentence or two about working with us means a lot, and it goes straight to the team.</p>'
            + '<label class="sr" for="rv-body">Your review</label><textarea id="rv-body" name="body" rows="4" maxlength="1500" placeholder="What was it like, and how did it turn out?"></textarea>'
            + '<label class="check" style="margin-top:6px;font-weight:400"><input type="checkbox" name="can_quote"> You can quote this on your website and social media</label>'
            + '<p class="err" data-err hidden></p><div style="margin-top:10px"><button class="btn sm" type="submit">Send review</button></div></form>'))
      + section('Ready for the next one?', '<p class="muted small" style="margin:0 0 12px">Tell us what you have in mind and we’ll send over a plan and a price.</p><a class="btn sm" href="#messages" data-rebook="' + id + '">Start a new project</a>') : '';
    var right = after
      + (can('deliveries') ? section('Deliveries', (dl.length ? dl.map(function (d) { return delivRow(d, false); }).join('') : '<div class="empty">Your files will appear here as soon as they’re ready.</div>')
          + (ds && (ds.status === 'delivered' || ds.status === 'archived') && p.stage === 'delivered' ? '<p class="muted small" style="margin:12px 0 0">Final files delivered' + (ds.delivered_at ? ' ' + esc(P.date(ds.delivered_at.slice(0, 10))) : '') + '.</p>' : '')) : '')
      + (can('invoices') && inv.length ? section('Invoices', inv.map(function (i) { return invRow(i, false); }).join('')) : '')
      + (canAdd() ? (function () { var f = addonsFor(p).fit.slice(0, 3); return section('Add more to this project', '<p class="muted small" style="margin:0 0 10px">Want a little more? Pick what you’d like and we’ll confirm the details and price before anything changes.</p>'
          + (f.length ? '<ul class="cp-items">' + f.map(function (a) { return '<li>' + esc(a.name) + '</li>'; }).join('') + '</ul>' : '') + '<div style="margin-top:12px">' + addBtn(id, '', 'See add-ons') + '</div>'); })() : '')
      + (can('messages') ? section('Messages', (msgs.length ? '<ul class="list threads">' + msgs.map(function (q) { return threadRow(q, true); }).join('') + '</ul>' : '<div class="empty">No messages about this project yet.</div>') + (can('messages', 'edit') ? '<div style="margin-top:12px"><a class="btn ghost sm" href="#messages" data-ask-project="' + id + '">Message about this project</a></div>' : '')) : '');
    var tl = activity(id);
    left += section('Timeline', feed(tl, 8) + (tl.length > 8 ? '<p class="muted small" style="margin:10px 0 0">Showing the latest 8 updates.</p>' : ''));
    var nd = dl.length, nn = needsFor(id);
    var facts = [s ? ['Shoot', esc(P.date(s.date, true))] : p.shoot_date ? ['Shoot', esc(P.date(p.shoot_date, true))] : null,
      p.due_date ? ['Delivery by', esc(P.date(p.due_date, true))] : null,
      p.location ? ['Where', esc(p.location)] : null,
      can('deliveries') ? ['Deliveries', nd ? String(nd) : 'None yet'] : null].filter(Boolean);
    return '<section class="cp-hero cp-phero" aria-labelledby="ptitle"><div class="in">'
      + '<a class="back" href="#home">‹ Overview</a>'
      + '<div class="cp-hero-top"><div><span class="eyebrow">' + esc(p.service || 'Project') + '</span><h1 id="ptitle">' + esc(p.title) + '</h1>'
      + '<p class="lede">' + esc(STAGE_NOTE[p.stage] || '') + '</p></div>'
      + '<div class="cp-headact">' + (nn ? '<span class="badge onlight">' + plural(nn, 'thing') + ' for you</span>' : '') + P.badge(p.stage, P.label(P.STAGES, p.stage)) + '</div></div>'
      + steps(p.stage)
      + '<dl class="cp-pfacts">' + facts.map(function (f) { return '<div><dt>' + f[0] + '</dt><dd>' + f[1] + '</dd></div>'; }).join('') + '</dl>'
      + '<div class="btnrow">' + (can('messages', 'edit') ? '<a class="btn light" href="#messages" data-ask-project="' + id + '">Message about this project</a>' : '') + addBtn(id, 'onlight') + '</div>'
      + '</div></section>'
      + '<div class="cp-cols">' + '<div class="cp-col">' + left + '</div>' + '<div class="cp-col">' + right + '</div></div>';
  }

  R.deliveries = function () {
    var groups = {}, order = [];
    S.deliverables.slice().sort(function (a, b) { return (a.status === 'ready' ? 0 : 1) - (b.status === 'ready' ? 0 : 1) || ((a.delivered_at || '') < (b.delivered_at || '') ? 1 : -1); })
      .forEach(function (d) { var k = d.project_id || ''; if (!groups[k]) { groups[k] = []; order.push(k); } groups[k].push(d); });
    var edit = can('deliveries', 'edit'), waiting = edit ? S.deliverables.filter(function (d) { return d.status === 'ready'; }).length : 0;
    return '<div class="hello"><div><h1>Deliveries</h1><p class="muted" style="margin-top:8px">' + (waiting ? plural(waiting, 'delivery is', 'deliveries are') + ' waiting for you. ' : '') + (edit ? 'Watch, view or download your files, then approve them or tell us what to change.' : 'Watch, view or download your files.') + '</p></div></div>'
      + (order.length ? order.map(function (k) {
        var p = project(k);
        return '<section class="card cp-sec"><header class="split"><h2>' + esc(p ? p.title : 'Other files') + '</h2>' + (p ? '<a class="small" href="#project/' + p.id + '">Project ›</a>' : '') + '</header>' + groups[k].map(function (d) { return delivRow(d, false); }).join('') + '</section>';
      }).join('') : '<section class="card"><div class="empty"><b>Nothing here yet.</b>Your photos, films and files will appear here as soon as they’re ready.</div></section>');
  };

  R.invoices = function () {
    var open = S.invoices.filter(function (i) { return i.status === 'sent'; }), paid = S.invoices.filter(function (i) { return i.status === 'paid'; });
    var due = open.reduce(function (s, i) { return s + Number(i.amount || 0); }, 0), paidSum = paid.reduce(function (s, i) { return s + Number(i.amount || 0); }, 0);
    return '<div class="hello"><div><h1>Invoices</h1><p class="muted" style="margin-top:8px">Pay securely from any invoice, or view it to print or save a copy. Questions about a bill? Send us a message.</p></div></div>'
      + '<div class="grid kpis cp-sum"><div class="kpi"><b>' + money(due) + '</b><span>To pay' + (open.length ? ' · ' + plural(open.length, 'invoice') : '') + '</span></div><div class="kpi"><b>' + money(paidSum) + '</b><span>Paid so far</span></div></div>'
      + section('To pay', open.length ? open.map(function (i) { return invRow(i, true); }).join('') : '<div class="empty"><b>You’re all paid up.</b>Thank you.</div>')
      + (paid.length ? section('Paid', paid.map(function (i) { return invRow(i, true); }).join(''), ' style="margin-top:14px"') : '');
  };

  function invoicePage(id) {
    var i = byId(S.invoices, id);
    if (!i) return '<a class="back" href="#invoices">‹ Invoices</a><div class="card"><div class="empty"><b>That invoice is not here.</b><a href="#invoices">Back to invoices</a></div></div>';
    var p = project(i.project_id) || {}, st = P.invStatus(i);
    return '<div class="cp-invtop"><a class="back" href="#invoices">‹ Invoices</a><div class="btnrow" style="margin:0">' + (i.status === 'sent' ? payButton(i, true) : '') + '<button class="btn ghost" type="button" data-print>Print or save as PDF</button></div></div>'
      + '<article class="cp-inv">'
      + '<header><div class="brandline"><img src="latm-badge.png" alt=""><span class="wordmark">Look At This Media</span></div><div class="ttl"><span class="eyebrow">' + invLabel(i) + '</span><h1 class="mono">' + esc(i.number) + '</h1>' + P.badge(st, st === 'overdue' ? 'Past due' : st === 'sent' ? 'Due' : 'Paid') + '</div></header>'
      + '<dl class="meta"><div><dt>Billed to</dt><dd>' + esc(S.client.name || '') + '</dd></div><div><dt>Issued</dt><dd>' + esc(P.date(i.issued_on)) + '</dd></div><div><dt>' + (i.status === 'paid' ? 'Paid' : 'Due') + '</dt><dd>' + esc(P.date(i.status === 'paid' ? i.paid_on : i.due_on)) + '</dd></div></dl>'
      + '<table><thead><tr><th scope="col">Description</th><th scope="col" class="num">Amount</th></tr></thead><tbody><tr><td><b>' + esc(p.title || 'Services') + '</b>' + (p.service ? '<span>' + esc(p.service) + (i.kind === 'deposit' ? ' · deposit to hold the date' : '') + '</span>' : '') + (i.memo ? '<span>' + esc(i.memo) + '</span>' : '') + '</td><td class="num">' + money(i.amount) + '</td></tr></tbody>'
      + '<tfoot><tr><th scope="row">' + (i.status === 'paid' ? 'Paid' : 'Total due') + '</th><td class="num">' + money(i.amount) + '</td></tr></tfoot></table>'
      + '<footer>' + (i.status === 'paid' ? 'Paid ' + esc(P.date(i.paid_on)) + (i.paid_via ? ' by ' + esc(i.paid_via) : '') + '. Thank you.' : 'Due ' + esc(P.date(i.due_on)) + '. Pay online with the Pay now button, or put ' + esc(i.number) + ' in the note if you pay another way.') + '<span>Look At This Media · Based in Oklahoma City.</span></footer>'
      + '</article>';
  }

  R.content = function () {
    var RANK = { review: 0, changes: 1, approved: 2, scheduled: 2, posted: 3 };
    var rows = S.content_posts.slice().sort(function (a, b) { return (RANK[a.status] || 0) - (RANK[b.status] || 0) || ((a.publish_on || '9') < (b.publish_on || '9') ? (a.status === 'posted' ? 1 : -1) : (a.status === 'posted' ? -1 : 1)); });
    var LABEL = { review: 'Waiting for you', approved: 'Approved', changes: 'Changes on the way', scheduled: 'Scheduled', posted: 'Posted' };
    var waiting = rows.filter(function (c) { return c.status === 'review'; }).length, edit = can('content', 'edit');
    return '<div class="hello"><div><h1>Social posts</h1><p class="muted" style="margin-top:8px">' + (waiting ? plural(waiting, 'post is', 'posts are') + ' waiting for you. ' : '') + (edit ? 'Approve a post, or tell us what to change. We never post anything you haven’t approved.' : 'What’s planned for your channels.') + '</p></div></div>'
      + (rows.length ? '<section class="posts">' + rows.map(function (c) {
        var st = { review: 'hold', approved: 'ok', changes: 'hold', scheduled: 'ok', posted: 'ok' }[c.status];
        return '<article class="post" style="cursor:default"><span class="ptop"><span class="badge ' + st + '">' + esc(LABEL[c.status] || P.label(P.POST_STATUS, c.status)) + '</span><span class="muted">' + esc(c.platform) + '</span></span>'
          + (c.media_url ? '<a class="muted small" href="' + esc(c.media_url) + '" target="_blank" rel="noopener">See the image or video</a>' : '')
          + '<p style="margin:0;white-space:pre-wrap">' + esc(c.caption) + '</p><span class="muted">' + (c.publish_on ? esc(P.date(c.publish_on, true)) + (c.publish_time ? ' at ' + esc(P.clock(c.publish_time)) : '') : 'Date to be set') + '</span>'
          + (c.status === 'changes' && c.client_note ? '<span class="cnote">You asked for: “' + esc(c.client_note) + '” We’ll send it back for your OK.</span>' : '')
          + (edit && ['review', 'changes', 'approved'].indexOf(c.status) >= 0 ? '<div class="btnrow" style="margin-top:4px">' + (c.status === 'review' ? '<button class="btn sm" type="button" data-post-ok="' + c.id + '">Approve<span class="sr"> this ' + esc(c.platform) + ' post</span></button>' : '') + '<button class="btn ghost sm" type="button" data-post-change="' + c.id + '">' + (c.status === 'changes' ? 'Edit my note' : 'Ask for changes') + '</button></div>' : '')
          + '</article>';
      }).join('') + '</section>' : '<section class="card"><div class="empty"><b>No posts to review.</b>When we plan posts for you, they show up here for your OK.</div></section>');
  };

  R.messages = function () {
    var rows = S.requests.slice().sort(function (a, b) { var la = (lastReply(a) || a).created_at, lb = (lastReply(b) || b).created_at; return la < lb ? 1 : -1; });
    var F = [{ name: 'kind', label: 'What is this about?', type: 'select', options: [['message', 'A question or note'], ['changes', 'Changes to a delivery'], ['new_project', 'A new project']] },
             { name: 'project_id', label: 'Project', type: 'select', options: [['', 'No specific project']].concat(S.projects.map(function (p) { return [p.id, p.title]; })) },
             { name: 'body', label: 'Message', type: 'textarea', required: true, wide: true }];
    R._F = F;
    return '<div class="hello"><div><h1>Messages</h1><p class="muted" style="margin-top:8px">Ask a question, request a change or start something new. The team sees it right away and replies here.</p></div>' + (S.projects.length ? addBtn('', 'ghost', 'Add to a project') : '') + '</div>'
      + '<div class="cp-cols cp-msgs">'
      + '<div class="cp-col">' + section('Conversations', rows.length ? '<ul class="list threads">' + rows.map(function (q) { return threadRow(q); }).join('') + '</ul>' : '<div class="empty"><b>No messages yet.</b>Anything you send shows up here, with our replies.</div>') + '</div>'
      + '<div class="cp-col">' + (can('messages', 'edit') ? section('New message', '<form id="req" novalidate>' + P.form(F, { kind: S._kind || 'message', project_id: S._proj || '', body: S._draft || '' }) + '<div style="margin-top:14px"><button class="btn" type="submit">Send</button></div></form>') : section('Messages', '<div class="empty"><b>You can read messages but not send them.</b>Ask the person who set up your account to change that.</div>')) + '</div>'
      + '</div>';
  };

  function threadPage(id) {
    var q = byId(S.requests, id);
    if (!q) return '<a class="back" href="#messages">‹ Messages</a><div class="card"><div class="empty"><b>That conversation is not here.</b><a href="#messages">Back to messages</a></div></div>';
    markSeen(q.id);
    var p = project(q.project_id), t = thread(q);
    function bubble(from, who, body, at) { return '<li class="' + (from ? 'me' : 'them') + '"><span class="cp-who">' + esc(who) + ' · ' + esc(P.ago(at)) + '</span><div class="bub">' + esc(body) + '</div></li>'; }
    return '<a class="back" href="#messages">‹ Messages</a>'
      + '<div class="hello"><div><span class="eyebrow">' + esc(KIND[q.kind] || 'Message') + (p ? ' · ' + esc(p.title) : '') + '</span><h1 style="margin-top:8px;font-size:clamp(26px,3.4vw,36px)">Conversation</h1></div>' + (q.status === 'done' ? P.badge('done', 'Done') : t.length && !t[t.length - 1].from_client ? P.badge('booked', 'Replied') : P.badge('review', 'Waiting on us')) + '</div>'
      + (q.kind === 'addon' && (q.items || []).length ? '<section class="card cp-sec" style="margin-bottom:14px"><header><h2>You asked to add</h2></header>' + itemChips(q) + '<p class="muted small" style="margin:10px 0 0">Nothing changes on your project or invoice until we’ve confirmed the details and price with you.</p></section>' : '')
      + '<section class="card cp-thread"><ol class="bubbles">' + bubble(true, q.created_by && q.created_by !== me.id ? 'Someone on your team' : 'You', q.body, q.created_at)
      + t.map(function (r) { return bubble(r.from_client, r.from_client ? (r.author_id === me.id ? 'You' : r.author_name || 'Someone on your team') : (r.author_name || 'Look At This Media') + ' · Look At This Media', r.body, r.created_at); }).join('') + '</ol>'
      + (t.length && !t[t.length - 1].from_client ? '' : '<p class="muted small" style="margin:6px 0 0">We usually reply within one business day.</p>')
      + (can('messages', 'edit') ? '<form id="reply" class="cp-reply" data-id="' + q.id + '" novalidate><label class="sr" for="reply-body">Reply</label><textarea id="reply-body" name="body" rows="3" placeholder="' + (q.status === 'done' ? 'Write back to reopen this conversation' : 'Write a reply') + '" required></textarea><p class="err" data-err hidden></p><div><button class="btn" type="submit">Send reply</button></div></form>' : '')
      + '</section>';
  }

  /* Video review */
  var RV = null;
  function reviewPage(id) {
    var d = byId(S.deliverables, id);
    if (!d) return '<a class="back" href="#deliveries">‹ Deliveries</a><div class="card"><div class="empty"><b>That delivery is not here.</b><a href="#deliveries">Back to deliveries</a></div></div>';
    var edit = can('deliveries', 'edit') && d.status !== 'approved';
    RV = window.LATM_REVIEW({ P: P, deliverable: d, comments: function () { return S.review_comments; }, canComment: edit, canResolve: false, isClient: true,
      add: async function (t, body) { var r = await DB.addReviewComment(d.id, t, body); S.review_comments.push(r); } });
    var p = project(d.project_id) || {};
    return '<a class="back" href="#deliveries">‹ Deliveries</a><div class="hello"><div><span class="eyebrow">' + esc(p.title || '') + ' · version ' + (d.version || 1) + '</span><h1 style="margin-top:8px">' + esc(d.title) + '</h1><p class="muted" style="margin-top:8px">' + (edit ? 'Play it, pause where something should change and leave a note. It’s pinned to that moment. When you’re happy, approve it.' : d.status === 'approved' ? 'You approved this. Thank you.' : 'Notes on this version.') + '</p></div>'
      + (d.status === 'ready' && can('deliveries', 'edit') ? '<div class="btnrow" style="margin:0"><button class="btn" type="button" data-approve="' + d.id + '">Approve</button><button class="btn ghost" type="button" data-send-notes="' + d.id + '">Send my notes</button></div>' : P.badge(d.status, d.status === 'approved' ? 'Approved' : d.status === 'changes' ? 'Changes on the way' : 'Ready')) + '</div>'
      + RV.html();
  }

  /* ---------- actions ---------- */
  document.addEventListener('input', function (e) { if (e.target.closest('#req')) { var f = e.target.form; S._draft = f.body.value; S._kind = f.kind.value; S._proj = f.project_id.value; } });
  document.addEventListener('change', function (e) {
    var t = e.target.closest('[data-prep]'); if (!t) return;
    var id = t.dataset.prep, i = +t.dataset.i, l = (prep[id] || []).filter(function (x) { return x !== i; });
    if (t.checked) l.push(i); prep[id] = l; try { localStorage.setItem(PREP_KEY, JSON.stringify(prep)); } catch (er) {}
  });
  document.addEventListener('submit', async function (e) {
    var b;
    if (e.target.id === 'req') {
      e.preventDefault();
      var v = P.readForm(e.target, R._F); if (!v) return;
      if (!v.project_id) v.project_id = null;
      b = e.target.querySelector('[type=submit]'); b.disabled = true; b.textContent = 'Sending…';
      try { var row = await DB.insert('requests', Object.assign(v, { status: 'open' })); S._draft = ''; S._kind = ''; S._proj = ''; P.toast('Sent. We’ll get back to you soon.'); await load(); if (row && row.id) location.hash = '#messages/' + row.id; else route(); }
      catch (er) { b.disabled = false; b.textContent = 'Send'; var x = e.target.querySelector('[data-err]'); x.textContent = P.friendly(er); x.hidden = false; }
    } else if (e.target.id === 'review') {
      e.preventDefault();
      var body = e.target.body.value.trim(), ex = e.target.querySelector('[data-err]');
      if (!body) { ex.textContent = 'Write a sentence or two first.'; ex.hidden = false; e.target.body.focus(); return; }
      b = e.target.querySelector('[type=submit]'); b.disabled = true; b.textContent = 'Sending…';
      try { await DB.insert('requests', { kind: 'review', project_id: e.target.dataset.project, body: body.slice(0, 1500), can_quote: e.target.can_quote.checked, status: 'open' }); P.toast('Thank you. That means a lot.'); refresh(); }
      catch (er) { b.disabled = false; b.textContent = 'Send review'; ex.textContent = P.friendly(er); ex.hidden = false; }
    } else if (e.target.id === 'reply') {
      e.preventDefault();
      var f = e.target, body = f.body.value.trim(), err = f.querySelector('[data-err]');
      if (!body) { err.textContent = 'Write a reply first.'; err.hidden = false; f.body.focus(); return; }
      b = f.querySelector('[type=submit]'); b.disabled = true; b.textContent = 'Sending…';
      try { await DB.replyRequest(f.dataset.id, body); P.toast('Sent'); await refresh(); var ta = P.$('#reply-body'); if (ta) ta.focus(); }
      catch (er) { b.disabled = false; b.textContent = 'Send reply'; err.textContent = P.friendly(er); err.hidden = false; }
    }
  });
  function openAddons(pid) {
    var list = S.projects.slice().sort(function (a, b) { return (a.stage === 'delivered') - (b.stage === 'delivered'); });
    var p = project(pid) || (list.length === 1 ? list[0] : null);
    function card(a) {
      var pr = priceFrom(a);
      return '<li><label class="cp-addon"><input type="checkbox" name="addon" value="' + esc(a.id) + '"><span><b>' + esc(a.name) + '</b>' + (a.description ? '<span>' + esc(a.description) + '</span>' : '') + '</span>' + (pr ? '<em>' + esc(pr) + '</em>' : '') + '</label></li>';
    }
    function lists(proj) {
      var g = addonsFor(proj);
      return (g.fit.length ? '<ul class="cp-addons">' + g.fit.map(card).join('') + '</ul>' : '')
        + (g.other.length ? '<details class="cp-more"' + (g.fit.length ? '' : ' open') + '><summary>' + (g.fit.length ? 'More add-ons' : 'Add-ons') + '</summary><ul class="cp-addons">' + g.other.map(card).join('') + '</ul></details>' : '');
    }
    var body = '<p class="muted" style="margin-top:0">Pick what you’d like to add. We’ll confirm the details and the price with you before anything changes, and nothing is charged until you agree.</p>'
      + (pid ? '' : '<div class="field"><label for="ao-project">Which project?</label><select id="ao-project">' + list.map(function (x) { return '<option value="' + esc(x.id) + '"' + (p && x.id === p.id ? ' selected' : '') + '>' + esc(x.title) + (x.stage === 'delivered' ? ' (delivered)' : '') + '</option>'; }).join('') + '</select></div>')
      + '<fieldset class="cp-fs"><legend class="sr">Add-ons</legend><div id="ao-lists">' + lists(p || list[0]) + '</div></fieldset>'
      + '<div class="field" style="margin-top:12px"><label for="ao-note">Anything else? <span class="muted">(optional)</span></label><textarea id="ao-note" rows="3" placeholder="Tell us more, or ask for something that isn’t on the list"></textarea></div>'
      + '<p class="err" data-err hidden></p>';
    P.drawer(p && pid ? 'Add to ' + p.title : 'Add to a project', body, '<span class="muted small" id="ao-count" aria-live="polite">Nothing picked yet</span><button class="btn" type="button" data-act="send">Send to the team</button>', function (dr) {
      var sel = dr.querySelector('#ao-project');
      function count() {
        var n = dr.querySelectorAll('input[name=addon]:checked').length;
        dr.querySelector('#ao-count').textContent = n ? plural(n, 'add-on') + ' picked' : 'Nothing picked yet';
      }
      if (sel) sel.addEventListener('change', function () { dr.querySelector('#ao-lists').innerHTML = lists(project(sel.value)); count(); });
      dr.addEventListener('change', function (ev) { if (ev.target.name === 'addon') { count(); dr.querySelector('[data-err]').hidden = true; } });
      dr.querySelector('#ao-note').addEventListener('input', function () { dr.querySelector('[data-err]').hidden = true; });
      dr.querySelector('[data-act=send]').addEventListener('click', async function (ev) {
        var proj = project(sel ? sel.value : pid) || p, err = dr.querySelector('[data-err]');
        var picked = [].slice.call(dr.querySelectorAll('input[name=addon]:checked')).map(function (x) { return byId(S.addons, x.value); }).filter(Boolean);
        var note = dr.querySelector('#ao-note').value.trim();
        if (!picked.length && !note) { err.textContent = 'Pick an add-on, or tell us what you’d like.'; err.hidden = false; return; }
        var text = (picked.length ? 'I’d like to add: ' + picked.map(function (a) { return a.name; }).join(', ') + '.' : 'I’d like to add something to this project.') + (note ? '\n\n' + note : '');
        ev.target.disabled = true; ev.target.textContent = 'Sending…';
        try {
          var row = await DB.insert('requests', { kind: 'addon', project_id: proj ? proj.id : null, body: text.slice(0, 5000), items: picked.map(function (a) { return { id: a.id }; }), status: 'open' });
          P.closeDrawer(); P.toast('Sent. We’ll confirm the details and price with you.');
          await load(); if (row && row.id) location.hash = '#messages/' + row.id; else route();
        } catch (er) { ev.target.disabled = false; ev.target.textContent = 'Send to the team'; err.textContent = P.friendly(er); err.hidden = false; }
      });
    });
  }

  document.addEventListener('click', async function (e) {
    var ad = e.target.closest('[data-addons]');
    if (ad) { openAddons(ad.dataset.addons); return; }
    if (e.target.closest('[data-account]')) { openAccount(); return; }
    var rb = e.target.closest('[data-rebook]');
    if (rb) { var rp = project(rb.dataset.rebook); S._kind = 'new_project'; S._proj = ''; S._draft = rp ? 'We’d like to book another project like ' + rp.title + '.\n\nWhat we have in mind: ' : 'We’d like to start a new project.\n\nWhat we have in mind: '; return; }
    var t;
    if ((t = e.target.closest('[data-print]'))) { window.print(); }
    else if ((t = e.target.closest('[data-ask-project]'))) { S._kind = 'message'; S._proj = t.dataset.askProject; }
    else if ((t = e.target.closest('[data-approve]'))) {
      t.disabled = true;
      try { await DB.reviewDeliverable(t.dataset.approve, 'approved', ''); P.toast('Approved. Thank you!'); refresh(); } catch (er) { t.disabled = false; P.toast(P.friendly(er)); }
    } else if ((t = e.target.closest('[data-changes]'))) {
      var id = t.dataset.changes, d = byId(S.deliverables, id);
      var F = [{ name: 'feedback', label: 'What should we change?', type: 'textarea', required: true, wide: true }];
      P.drawer('Ask for changes', '<p class="muted">On <b style="color:var(--graphite)">' + esc(d.title) + '</b>. Be as specific as you like: timestamps, photo numbers, anything.</p>' + P.form(F), '<button class="btn" type="button" data-act="send">Send to the team</button>', function (dr) {
        dr.querySelector('[data-act=send]').addEventListener('click', async function (ev) {
          var v = P.readForm(dr, F); if (!v) return; ev.target.disabled = true;
          try { await DB.reviewDeliverable(id, 'changes', v.feedback); P.closeDrawer(); P.toast('Sent. We’ll make the changes.'); refresh(); }
          catch (er) { ev.target.disabled = false; var x = dr.querySelector('[data-err]'); x.textContent = P.friendly(er); x.hidden = false; }
        });
      });
    } else if ((t = e.target.closest('[data-ask-pay]'))) { S._kind = 'message'; S._proj = ''; S._draft = 'How can I pay invoice ' + t.dataset.askPay + '?'; }
    else if ((t = e.target.closest('[data-pay-link]'))) { if ((S.pay || {}).pay_note) P.toast('Put ' + t.dataset.payLink + ' in the payment note so we can match it.'); }
    else if ((t = e.target.closest('[data-pay]'))) {
      var inv = byId(S.invoices, t.dataset.pay);
      if (!P.live) {
        P.drawer('Pay ' + inv.number, '<p>In the live portal this opens a secure card or bank checkout for <b>' + money(inv.amount) + '</b>, and the money goes to the Look At This Media Bluevine account. The invoice then marks itself paid.</p><p class="muted">This is the preview, so no money moves. Try it to see what happens next.</p>',
          '<button class="btn" type="button" data-act="fake">Pay ' + money(inv.amount) + ' (preview)</button>', function (dr) {
            dr.querySelector('[data-act=fake]').addEventListener('click', async function (ev) { ev.target.disabled = true; try { await DB.payInvoice(inv.id); P.closeDrawer(); P.toast('Paid. Thank you!'); refresh(); } catch (er) { ev.target.disabled = false; P.toast(P.friendly(er)); } });
          });
        return;
      }
      t.disabled = true; t.textContent = 'Opening checkout…';
      try { var r = await DB.payInvoice(inv.id); if (r && r.url) location.href = r.url; else throw new Error('No checkout'); }
      catch (er) { t.disabled = false; t.textContent = 'Pay now'; P.toast((er && er.message) || 'Checkout is not available right now. Send us a message.'); }
    }
    else if ((t = e.target.closest('[data-post-ok]'))) { t.disabled = true; try { await DB.reviewPost(t.dataset.postOk, 'approved', ''); P.toast('Approved. Thank you!'); refresh(); } catch (er) { t.disabled = false; P.toast(P.friendly(er)); } }
    else if ((t = e.target.closest('[data-post-change]'))) {
      var pid = t.dataset.postChange, post = byId(S.content_posts, pid);
      var F2 = [{ name: 'note', label: 'What should we change?', type: 'textarea', required: true, wide: true, value: post.status === 'changes' ? post.client_note : '' }];
      P.drawer('Changes to this ' + post.platform + ' post', '<div class="quote">' + esc(post.caption) + '</div>' + P.form(F2), '<button class="btn" type="button" data-act="send">Send</button>', function (dr) {
        dr.querySelector('[data-act=send]').addEventListener('click', async function (ev) { var v = P.readForm(dr, F2); if (!v) return; ev.target.disabled = true;
          try { await DB.reviewPost(pid, 'changes', v.note); P.closeDrawer(); P.toast('Sent. We’ll update it.'); refresh(); } catch (er) { ev.target.disabled = false; var x = dr.querySelector('[data-err]'); x.textContent = P.friendly(er); x.hidden = false; } });
      });
    }
    else if ((t = e.target.closest('[data-send-notes]'))) {
      var did = t.dataset.sendNotes, dv = byId(S.deliverables, did);
      var mine = S.review_comments.filter(function (c) { return c.deliverable_id === did && (c.version || 1) === (dv.version || 1) && c.from_client && !c.resolved; });
      if (!mine.length) { P.toast('Add a note on the video first, or approve it.'); return; }
      t.disabled = true;
      try { await DB.reviewDeliverable(did, 'changes', mine.length + ' note' + (mine.length === 1 ? '' : 's') + ' on the video: ' + mine.map(function (c) { return P.mmss(c.t) + ' ' + c.body; }).join(' · ').slice(0, 1800)); P.toast('Sent. We’ll get on it.'); location.hash = '#deliveries'; refresh(); }
      catch (er) { t.disabled = false; P.toast(P.friendly(er)); }
    }
  });

  if (/[?&]paid=1/.test(location.search)) P.toast('Payment received. Thank you!');
  await refresh();
  document.addEventListener('visibilitychange', function () {
    if (document.hidden || P.$('#drawer') || /^#review\//.test(location.hash)) return;
    if (document.activeElement && /TEXTAREA|INPUT|SELECT/.test(document.activeElement.tagName)) return;
    var ta = P.$('#reply-body'); if (ta && ta.value.trim()) return;
    refresh();
  });
});


  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-book-meeting]');
    if (!b) return;
    e.preventDefault();
    var body = 'I would like to book a meeting to talk through a project.';
    location.hash = '#messages';
    setTimeout(function () {
      var ta = document.querySelector('#req textarea[name=body], #req [name=body]');
      var kind = document.querySelector('#req [name=kind]');
      if (kind) kind.value = 'message';
      if (ta) ta.value = body;
    }, 50);
  });
