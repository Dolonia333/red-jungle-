/* Look At This Media · Payout Desk (command center, #payouts).
   Only the owner and people given Payouts access see it: the menu hides it, and the database refuses pay data to everyone else.
   Log a job → pay is worked out from the rates and saved with the job (changing a rate later never rewrites what someone was
   owed). Payout → what to pay each person on the 1st and the 15th. The month → where the money went. Rates & team → owner only. */
window.LATM_PAYDESK = function (X) {
  var P = X.P, DB = X.DB, S = X.S, me = X.me, esc = P.esc, money = P.money;
  function can(n) { return X.can('payouts', n); }
  var OWNER = me.role === 'owner';

  /* ---------- reference data ---------- */
  var PKGS = {
    photo: { name: 'Event Photography', disc: false, crew: { people: 1, level: 1, post: ['photo'] } },
    es: { name: 'Essentials', disc: false, crew: { people: 1, level: 1, post: ['photo', 'hl'] } },
    st: { name: 'Standard', disc: true, crew: { people: 1, level: 2, post: ['photo', 'hl'] } },
    we: { name: 'Whole Event', disc: true, crew: { people: 2, level: 2, post: ['photo', 'hl'] } },
    fr: { name: 'Whole Event + Full Record', disc: true, crew: { people: 2, level: 2, post: ['photo', 'hl', 'fr'] } },
    head: { name: 'Headshots / portraits', disc: true, crew: { people: 1, level: 2, post: ['photo'] } },
    film: { name: 'Interview / brand film', disc: true, crew: { people: 2, level: 2, post: ['int'] } },
    social: { name: 'Content day', disc: true, crew: { people: 1, level: 2, post: ['content'] } },
    pod: { name: 'Podcast', disc: true, crew: { people: 1, level: 2, post: ['content'] } },
    retainer: { name: 'Retainer / other income', custom: true },
    other: { name: 'Other (enter the amount)', custom: true }
  };
  var PKG_ORDER = ['photo', 'es', 'st', 'we', 'fr', 'head', 'film', 'social', 'pod', 'retainer', 'other'];
  var DURN = { 1: 'One hour', 2: 'Two hours', 4: 'Half day, up to 4 hrs', 8: 'Full day, up to 8 hrs' };
  var TIERS = [['list', 'Standard (list)', 0], ['np', 'Nonprofit, 25% off', 0.25]];
  var CALLS = [['short', 'Short call, up to 2 hrs'], ['half', 'Half-day call, up to 4 hrs'], ['full', 'Full-day call, up to 8 hrs']];
  var POSTS = [['photo', 'Photo edit (full set)'], ['hl', 'Speaker / highlight film'], ['hlSimple', 'Highlight film, simplified'], ['fr', 'Full session edit'],
               ['int', 'Interview or brand film'], ['cut', 'Vertical cutdowns, set of 3'], ['raw', 'Raw session files'], ['archive', 'Extended archive'], ['content', 'Content day edit']];
  var SPLIT = [['overhead', 'Overhead %', 'gear, software, insurance'], ['tax', 'Tax reserve %', 'separate account'], ['owner', 'Owner pay %', 'your draw'], ['retained', 'Retained %', 'buffer'], ['ceiling', 'Crew cost ceiling %', '']];
  var DEFAULTS = {
    call: { short: [125, 150, 175], half: [175, 200, 250], full: [450, 525, 650] },
    post: { photo: [100, 100, 125], hl: [150, 175, 200], hlSimple: [125, 140, 150], fr: [0, 300, 350], int: [0, 350, 450], cut: [120, 120, 140], raw: [0, 0, 0], archive: [0, 0, 0], content: [250, 275, 300] },
    split: { overhead: 15, tax: 10, owner: 20, retained: 5, ceiling: 50 },
    pkgs: { photo: { 1: 500, 2: 700, 4: 1000, 8: 1800 }, es: { 1: 750, 2: 900 }, st: { 1: 1100, 2: 1350 }, we: { 1: 1600, 2: 2100, 4: 2700, 8: 3900 }, fr: { 1: 2200, 2: 2700 },
            head: { 4: 1800, 8: 3000 }, film: { 4: 1800, 8: 3500 }, social: { 4: 750, 8: 1400 }, pod: { 2: 1200, 8: 2600 } }
  };
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  /* the owner's saved rates (payout_settings 'desk'), on top of the defaults so a new rate type always has a value */
  function rates() {
    var row = (S.payout_settings || []).filter(function (r) { return r.key === 'desk'; })[0], v = (row && row.value) || {}, R = clone(DEFAULTS);
    ['call', 'post', 'split'].forEach(function (k) { Object.assign(R[k], v[k] || {}); });
    Object.keys(v.pkgs || {}).forEach(function (k) { if (R.pkgs[k]) R.pkgs[k] = Object.assign({}, R.pkgs[k], v.pkgs[k]); });
    return R;
  }
  function callRate(R, k, lv) { var a = R.call[k]; return a ? Number(a[lv - 1] || 0) : 0; }
  function postRate(R, k, lv) { var a = R.post[k]; return a ? Number(a[lv - 1] || 0) : 0; }
  function label(list, k) { return ((list.filter(function (x) { return x[0] === k; })[0]) || ['', k])[1]; }

  /* everyone who can be paid: the team, plus crew from Crew (freelancers) */
  function people() {
    var n = (S.profiles || []).filter(function (u) { return u.role !== 'client' && u.active !== false; }).map(function (u) { return u.full_name || u.email; });
    (S.crew_members || []).forEach(function (c) { if (c.name && n.indexOf(c.name) < 0) n.push(c.name); });
    return n.length ? n : [me.full_name || 'Me'];
  }

  /* ---------- pay periods: the 1st (pays through the end of last month) and the 15th (pays through the 14th) ---------- */
  function defaultCutoff() {
    var t = P.today(), d = new Date(t + 'T12:00:00');
    if (d.getDate() <= 14) { var e = new Date(d.getFullYear(), d.getMonth(), 0, 12); return e.getFullYear() + '-' + String(e.getMonth() + 1).padStart(2, '0') + '-' + String(e.getDate()).padStart(2, '0'); }
    return t.slice(0, 8) + '14';
  }
  var ui = { cutoff: defaultCutoff(), month: P.today().slice(0, 7) };
  function jobs() { return S.payout_jobs || []; }
  function owed() { return jobs().filter(function (j) { return !j.paid && j.date <= ui.cutoff; }); }
  function byPerson(list) {
    var m = {};
    list.forEach(function (j) { ((j.payload && j.payload.lines) || []).forEach(function (l) {
      var k = l.who || 'Unassigned'; m[k] = m[k] || { who: k, amount: 0, jobs: {}, items: [] };
      m[k].amount += Number(l.amount || 0); m[k].jobs[j.id] = 1; m[k].items.push(j.client + ' ' + P.date(j.date, true));
    }); });
    return Object.keys(m).map(function (k) { m[k].count = Object.keys(m[k].jobs).length; return m[k]; }).sort(function (a, b) { return b.amount - a.amount; });
  }
  function verdict(rev, crew, ceil) {
    if (rev <= 0) return ['line', 'No revenue yet'];
    var pct = crew / rev * 100;
    return pct <= ceil ? ['ok', 'Clears'] : pct <= ceil + 15 ? ['hold', 'Thin'] : ['alert', 'Doesn’t pay'];
  }

  /* ---------- screens ---------- */
  var TABS = [['log', 'Log a job', 2], ['payout', 'Payout', 1], ['month', 'The month', 1], ['rates', 'Rates & team', 1]];
  function render(sub) {
    var tabsOk = TABS.filter(function (t) { return can(t[2] === 2 ? 'edit' : 'view'); });
    var tab = tabsOk.some(function (t) { return t[0] === sub; }) ? sub : tabsOk[0][0];
    ui.tab = tab;
    var owedNow = owed().reduce(function (s, j) { return s + Number(j.crew || 0); }, 0);
    var head = X.head('Payout Desk', 'Log each job as it happens. On the 1st and the 15th, it tells you exactly what to pay each person and what stays in the business. Only people with Payouts access can see this.',
      '<span class="badge line">Internal</span>');
    var tabs = '<nav class="sbtabs" aria-label="Payout Desk">' + tabsOk.map(function (t) { return '<a href="#payouts/' + t[0] + '"' + (t[0] === tab ? ' aria-current="page"' : '') + '>' + t[1] + (t[0] === 'payout' && owedNow ? ' <span class="count" aria-label="' + money(owedNow) + ' owed">' + money(owedNow) + '</span>' : '') + '</a>'; }).join('') + '</nav>';
    var body = tab === 'log' ? logView() : tab === 'payout' ? payoutView() : tab === 'month' ? monthView() : ratesView();
    return head + tabs + '<div class="paydesk" data-tab="' + tab + '">' + body + '</div>';
  }

  /* Log a job */
  function opts(list, val) { return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(val) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); }
  function projOptions() {
    return (S.projects || []).slice().sort(function (a, b) { return (b.shoot_date || '') < (a.shoot_date || '') ? -1 : 1; })
      .map(function (p) { var c = (S.clients || []).filter(function (x) { return x.id === p.client_id; })[0]; return [p.id, p.title + (c ? ' · ' + c.name : '')]; });
  }
  function logView() {
    return '<div class="grid two pd-log">'
      + '<div>'
      + '<section class="card"><header><h2>The booking</h2></header><div class="formgrid">'
      + '<div class="field"><label for="pd-date">Date</label><input id="pd-date" type="date" value="' + esc(P.today()) + '"></div>'
      + '<div class="field"><label for="pd-client">Client</label><input id="pd-client" list="pd-clients" autocomplete="off" placeholder="Client name"><datalist id="pd-clients">' + (S.clients || []).map(function (c) { return '<option value="' + esc(c.name) + '">'; }).join('') + '</datalist></div>'
      + '<div class="field wide"><label for="pd-proj">Project <span class="muted">(counts toward its profit)</span></label><select id="pd-proj"><option value="">Not tied to a project</option>' + opts(projOptions(), '') + '</select></div>'
      + '<div class="field"><label for="pd-pkg">Package</label><select id="pd-pkg">' + opts(PKG_ORDER.map(function (k) { return [k, PKGS[k].name]; }), 'we') + '</select></div>'
      + '<div class="field" id="pd-durw"><label for="pd-dur">Time on site</label><select id="pd-dur"></select></div>'
      + '<div class="field" id="pd-tierw"><label for="pd-tier">Client rate</label><select id="pd-tier">' + opts(TIERS.map(function (t) { return [t[0], t[1]]; }), 'list') + '</select></div>'
      + '<div class="field"><label for="pd-rev">You invoice ($)</label><input id="pd-rev" type="number" min="0" step="25" inputmode="decimal"></div>'
      + '<div class="field"><label for="pd-photos">Photos delivered</label><input id="pd-photos" type="number" min="0" step="1" inputmode="numeric" placeholder="e.g. 25"></div>'
      + '</div><p class="muted" id="pd-revhint" style="margin:8px 0 0;font-size:14px"></p></section>'
      + '<section class="card"><header><h2>Who was on site</h2></header><div class="lines" id="pd-onsite"></div><button class="btn ghost sm" type="button" data-pd-add="onsite" style="margin-top:10px">Add person</button></section>'
      + '<section class="card"><header><h2>Post-production</h2></header><div class="lines" id="pd-post"></div><button class="btn ghost sm" type="button" data-pd-add="post" style="margin-top:10px">Add edit</button></section>'
      + '</div>'
      + '<div><section class="card pd-sum" aria-live="polite"><header><h2>What this job does</h2></header>'
      + '<dl class="pd-tot"><div><dt>You invoice</dt><dd id="pd-srev">$0</dd></div><div><dt>Crew pay</dt><dd id="pd-screw">$0</dd></div><div><dt>Left</dt><dd id="pd-sleft">$0</dd></div><div><dt>Crew share</dt><dd id="pd-spct">—</dd></div></dl>'
      + '<p style="margin:12px 0 0"><span class="badge line" id="pd-verdict">No revenue yet</span> <span class="muted" id="pd-ceil" style="font-size:13px"></span></p>'
      + '<p class="err" id="pd-err" hidden></p>'
      + '<div class="btnrow" style="margin-top:16px"><button class="btn" type="button" data-pd-save>Save job</button><button class="btn ghost" type="button" data-pd-clear>Clear</button></div>'
      + '<p class="muted" style="font-size:13px;margin-top:12px">Pay is saved with the job, so changing a rate later never rewrites what someone was already owed.</p></section></div>'
      + '</div>';
  }
  var lid = 0;
  function lineHTML(kind, l) {
    var names = people(), who = l.who && names.indexOf(l.who) < 0 ? '__other' : (l.who || names[0]), n = 'pd-' + (++lid);
    return '<div class="payline pd-line" data-pd-line="' + kind + '">'
      + '<div class="field"><label for="' + n + '-who">Person</label><select id="' + n + '-who" data-k="who">' + opts(names.map(function (n) { return [n, n]; }).concat([['__other', 'Someone else…']]), who) + '</select>'
      + '<input data-k="other" placeholder="Name" aria-label="Name of the person"' + (who === '__other' ? ' value="' + esc(l.who || '') + '"' : ' hidden') + ' style="margin-top:6px"></div>'
      + (kind === 'onsite' ? '<div class="field"><label for="' + n + '-c">Call</label><select id="' + n + '-c" data-k="call">' + opts(CALLS, l.call || 'half') + '</select></div>'
                           : '<div class="field"><label for="' + n + '-c">Deliverable</label><select id="' + n + '-c" data-k="item">' + opts(POSTS, l.item || 'hl') + '</select></div>')
      + '<div class="field"><label for="' + n + '-lv">Level</label><select id="' + n + '-lv" data-k="level">' + opts([[1, 'L1'], [2, 'L2'], [3, 'L3']], l.level || 2) + '</select></div>'
      + '<div class="field"><span class="pd-lab" id="' + n + '-p">Pay</span><output data-k="amt" class="pd-amt" aria-labelledby="' + n + '-p">$0</output></div>'
      + '<button class="x" type="button" data-pd-rm aria-label="Remove this line">×</button></div>';
  }

  /* Payout */
  function payoutView() {
    var list = owed(), later = jobs().filter(function (j) { return !j.paid && j.date > ui.cutoff; }), ppl = byPerson(list);
    var total = list.reduce(function (s, j) { return s + Number(j.crew || 0); }, 0), month = P.today().slice(0, 7);
    var paidMonth = jobs().filter(function (j) { return j.paid && (j.paid_at || '').slice(0, 7) === month; }).reduce(function (s, j) { return s + Number(j.crew || 0); }, 0);
    return '<div class="grid kpis"><div class="kpi"><b>' + money(total) + '</b><span>Owed through ' + esc(P.date(ui.cutoff, true)) + '</span></div>'
      + '<div class="kpi"><b>' + money(later.reduce(function (s, j) { return s + Number(j.crew || 0); }, 0)) + '</b><span>Owed next period</span></div>'
      + '<div class="kpi"><b>' + money(paidMonth) + '</b><span>Paid out this month</span></div></div>'
      + '<section class="card"><header><h2>Who to pay</h2><div class="field" style="margin:0;min-width:180px"><label for="pd-cutoff">Pay through</label><input id="pd-cutoff" type="date" value="' + esc(ui.cutoff) + '"></div></header>'
      + (ppl.length ? '<ul class="list">' + ppl.map(function (p) { var it = p.items.filter(function (v, i, a) { return a.indexOf(v) === i; }); return '<li><span class="grow"><b>' + esc(p.who) + '</b><span>' + p.count + ' job' + (p.count === 1 ? '' : 's') + ' · ' + esc(it.slice(0, 3).join(', ') + (it.length > 3 ? '…' : '')) + '</span></span><b>' + money(p.amount) + '</b></li>'; }).join('') + '</ul>'
        + '<div class="total"><span class="muted">Total to pay out</span><b>' + money(total) + '</b></div>'
        : X.empty('Nobody is owed through this date.', ' Every job up to ' + P.date(ui.cutoff, true) + ' has been paid out.'))
      + '</section>'
      + (list.length ? '<section class="card"><header><h2>Jobs in this payout</h2></header><ul class="list">' + list.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).map(function (j) { return '<li><button type="button" class="linkrow" data-pd-job="' + esc(j.id) + '"><span class="grow"><b>' + esc(j.client) + '</b><span>' + esc(P.date(j.date, true)) + ' · ' + esc((j.payload && j.payload.pkgName) || '—') + '</span></span></button><span class="mono">' + money(j.revenue) + ' in · <b>' + money(j.crew) + '</b> out</span></li>'; }).join('') + '</ul>'
        + (can('edit') ? '<div class="btnrow" style="margin-top:14px;justify-content:flex-end"><button class="btn" type="button" data-pd-payrun>Mark ' + list.length + ' job' + (list.length === 1 ? '' : 's') + ' paid</button></div><p class="muted" style="font-size:13px">Pay these amounts first (Venmo, Zelle, payroll), then mark them paid. Paid jobs are locked so the record stays true.</p>' : '')
        + '</section>' : '');
  }

  /* The month */
  function monthsPresent() { var set = {}; jobs().forEach(function (j) { if (j.date) set[j.date.slice(0, 7)] = 1; }); set[P.today().slice(0, 7)] = 1; return Object.keys(set).sort().reverse(); }
  function monthName(m) { return new Date(m + '-15T12:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); }
  function monthData(m) {
    var R = rates(), sp = R.split, list = jobs().filter(function (j) { return (j.date || '').slice(0, 7) === m; });
    var rev = list.reduce(function (s, j) { return s + Number(j.revenue || 0); }, 0), crew = list.reduce(function (s, j) { return s + Number(j.crew || 0); }, 0);
    var oh = rev * sp.overhead / 100, tax = rev * sp.tax / 100, own = rev * sp.owner / 100, ret = rev * sp.retained / 100;
    return { R: R, sp: sp, list: list, rev: rev, crew: crew, oh: oh, tax: tax, own: own, ret: ret, surplus: rev - crew - oh - tax - own - ret };
  }
  function monthView() {
    var months = monthsPresent(); if (months.indexOf(ui.month) < 0) ui.month = months[0];
    var M = monthData(ui.month), sp = M.sp;
    var parts = [['Crew', M.crew, 'Everyone who shot or edited', 'var(--graphite)'], ['Overhead', M.oh, sp.overhead + '% · gear, software, insurance', 'var(--fg2)'],
                 ['Tax reserve', M.tax, sp.tax + '% · separate account', 'var(--silver)'], ['Owner pay', M.own, sp.owner + '% · your draw', 'var(--muted)'], ['Retained', M.ret, sp.retained + '% · buffer', 'var(--line)']];
    return '<section class="card"><div class="btnrow" style="align-items:end"><div class="field" style="margin:0;min-width:200px"><label for="pd-month">Month</label><select id="pd-month">' + opts(months.map(function (m) { return [m, monthName(m)]; }), ui.month) + '</select></div>'
      + '<button class="btn ghost" type="button" data-pd-csv' + (M.list.length ? '' : ' disabled') + '>Export CSV</button></div></section>'
      + '<section class="card"><header><h2>Where the money goes</h2><span class="muted">' + money(M.rev) + ' invoiced</span></header>'
      + (M.rev > 0 ? '<div class="pd-meter" role="img" aria-label="' + esc(parts.map(function (p) { return p[0] + ' ' + money(p[1]); }).join(', ')) + '">' + parts.map(function (p) { return '<i style="width:' + Math.max(0, Math.min(100, 100 * p[1] / M.rev)) + '%;background:' + p[3] + '"></i>'; }).join('') + '</div>' : '')
      + '<div class="pd-split">' + parts.map(function (p) { return '<div><b>' + money(p[1]) + '</b><span class="k">' + esc(p[0]) + '</span><span>' + esc(p[2]) + '</span></div>'; }).join('')
      + '<div><b>' + money(M.surplus) + '</b><span class="k">' + (M.surplus < 0 ? 'Shortfall' : 'Surplus') + '</span><span>' + (M.surplus < 0 ? 'Crew ran over its share' : 'Stays in operating') + '</span></div></div>'
      + (M.rev > 0 && M.surplus < 0 ? '<div class="notice" style="margin:14px 0 0"><b>Crew took more than the split allows.</b> ' + money(M.rev) + ' invoiced, ' + money(M.crew) + ' to crew (' + Math.round(100 * M.crew / M.rev) + '%). Overhead, tax, owner pay and retained need ' + money(M.oh + M.tax + M.own + M.ret) + ', so the month is ' + money(-M.surplus) + ' short. Either owner pay takes the hit, or the next jobs need a better margin.</div>' : '')
      + '</section>'
      + '<section class="card"><header><h2>Jobs</h2><span class="muted">' + M.list.length + '</span></header>'
      + (M.list.length ? '<div class="tablewrap"><table><thead><tr><th>Date</th><th>Client</th><th>Package</th><th class="num">Invoiced</th><th class="num">Crew</th><th class="num">Left</th><th>Crew share</th><th>Status</th></tr></thead><tbody>'
        + M.list.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).map(function (j) {
          var rv = Number(j.revenue || 0), cr = Number(j.crew || 0), v = verdict(rv, cr, sp.ceiling);
          return '<tr class="rowlink" tabindex="0" data-pd-job="' + esc(j.id) + '"><td>' + esc(P.date(j.date, true)) + '</td><td>' + esc(j.client) + '</td><td>' + esc((j.payload && j.payload.pkgName) || '—') + '</td><td class="num">' + money(rv) + '</td><td class="num">' + money(cr) + '</td><td class="num">' + money(rv - cr) + '</td><td>' + (rv > 0 ? '<span class="badge ' + v[0] + '">' + Math.round(100 * cr / rv) + '%</span>' : '—') + '</td><td>' + (j.paid ? P.badge('paid', 'Paid') : P.badge(j.date <= ui.cutoff ? 'sent' : 'draft', j.date <= ui.cutoff ? 'Owed' : 'Next period')) + '</td></tr>';
        }).join('') + '</tbody></table></div>'
        : X.empty('Nothing logged this month.'))
      + '</section>';
  }

  /* Rates & team */
  function ratesView() {
    var R = rates(), dis = OWNER ? '' : ' disabled';
    function grid(rows, path) {
      return '<div class="pd-rates"><span></span><span class="hd">L1</span><span class="hd">L2</span><span class="hd">L3</span>' + rows.map(function (r) {
        return '<span class="lb" id="pd-l-' + path + '-' + r[0] + '">' + esc(r[1]) + '</span>' + [0, 1, 2].map(function (i) { return '<input type="number" min="0" step="5" inputmode="decimal" aria-labelledby="pd-l-' + path + '-' + r[0] + '" aria-label="L' + (i + 1) + '" data-pd-rate="' + path + '.' + r[0] + '.' + i + '" value="' + esc(R[path][r[0]][i]) + '"' + dis + '>'; }).join('');
      }).join('') + '</div>';
    }
    var pk = PKG_ORDER.filter(function (k) { return !PKGS[k].custom; });
    var t = R.split.overhead + R.split.tax + R.split.owner + R.split.retained;
    return (OWNER ? '' : '<div class="notice">Only the owner can change rates. You can see them here.</div>')
      + '<section class="card"><header><h2>Who can be paid</h2><a class="btn ghost sm" href="#crew">Crew</a></header><p class="muted" style="margin:0 0 10px">Everyone on the team, plus the freelancers in Crew. Add a freelancer there and they appear here. For a one-off, pick “Someone else…” when you log the job.</p><p>' + people().map(function (n) { return '<span class="badge line" style="margin:0 6px 6px 0">' + esc(n) + '</span>'; }).join('') + '</p></section>'
      + '<section class="card"><header><h2>On site, per call</h2></header>' + grid(CALLS, 'call') + '</section>'
      + '<section class="card"><header><h2>Post-production, per deliverable</h2></header>' + grid(POSTS, 'post') + '</section>'
      + '<section class="card"><header><h2>The split</h2></header><div class="pd-rates two">' + SPLIT.map(function (s) { return '<span class="lb" id="pd-l-split-' + s[0] + '">' + esc(s[1]) + (s[2] ? '<small class="muted"> · ' + esc(s[2]) + '</small>' : '') + '</span><input type="number" min="0" max="100" step="1" aria-labelledby="pd-l-split-' + s[0] + '" data-pd-rate="split.' + s[0] + '" value="' + esc(R.split[s[0]]) + '"' + dis + '>'; }).join('') + '</div>'
      + '<p class="muted" id="pd-splitsum" style="margin:12px 0 0;font-size:14px">' + esc(splitSum(R.split)) + '</p></section>'
      + '<section class="card"><header><h2>Package prices (list)</h2></header><div class="pd-rates four"><span></span>' + [1, 2, 4, 8].map(function (d) { return '<span class="hd">' + esc(d === 4 ? 'Half day' : d === 8 ? 'Full day' : d + ' hr' + (d > 1 ? 's' : '')) + '</span>'; }).join('')
      + pk.map(function (k) { return '<span class="lb" id="pd-l-pkg-' + k + '">' + esc(PKGS[k].name) + (PKGS[k].disc ? '' : '<small class="muted"> · no discounts</small>') + '</span>' + [1, 2, 4, 8].map(function (d) { var has = R.pkgs[k][d] != null; return has ? '<input type="number" min="0" step="25" aria-labelledby="pd-l-pkg-' + k + '" aria-label="' + esc(DURN[d]) + '" data-pd-rate="pkgs.' + k + '.' + d + '" value="' + esc(R.pkgs[k][d]) + '"' + dis + '>' : '<span class="muted pd-na" aria-hidden="true">—</span>'; }).join(''); }).join('') + '</div></section>'
      + (OWNER ? '<div class="btnrow"><button class="btn" type="button" data-pd-saverates>Save rates</button><button class="btn ghost" type="button" data-pd-reset>Reset to defaults</button></div><p class="muted" style="font-size:13px">Changing a rate only affects jobs logged from now on.</p>' : '');
  }
  function splitSum(sp) {
    var t = Number(sp.overhead) + Number(sp.tax) + Number(sp.owner) + Number(sp.retained);
    return 'Overhead, tax, owner pay and retained come to ' + t + '% of revenue, leaving ' + (100 - t) + '% for crew. Your crew ceiling is ' + sp.ceiling + '%' + (t + Number(sp.ceiling) > 100 ? '. These add up to more than 100%, so a job at the ceiling will not fund the rest.' : '.');
  }

  /* ---------- behaviour ---------- */
  function after() {
    var box = P.$('.paydesk'); if (!box) return;
    if (box.dataset.tab === 'log') wireLog(box);
    box.addEventListener('click', onClick);
    box.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.matches('tr.rowlink')) e.target.click(); });
    box.addEventListener('change', function (e) {
      if (e.target.id === 'pd-cutoff' && e.target.value) { ui.cutoff = e.target.value; X.route(); var c = P.$('#pd-cutoff'); if (c) c.focus(); }
      if (e.target.id === 'pd-month') { ui.month = e.target.value; X.route(); var m = P.$('#pd-month'); if (m) m.focus(); }
    });
    if (box.dataset.tab === 'rates' && OWNER) box.addEventListener('input', function (e) {
      if (e.target.matches('[data-pd-rate^="split."]')) { var sp = {}; P.$$('[data-pd-rate^="split."]', box).forEach(function (el) { sp[el.dataset.pdRate.split('.')[1]] = Number(el.value || 0); }); P.$('#pd-splitsum').textContent = splitSum(sp); }
    });
  }
  function wireLog(box) {
    var R = rates(), $ = function (id) { return box.querySelector('#' + id); };
    function pkg() { return PKGS[$('pd-pkg').value]; }
    function syncPkg(keepRev) {
      var p = pkg(), k = $('pd-pkg').value;
      $('pd-durw').hidden = !!p.custom; $('pd-tierw').hidden = !!p.custom || !p.disc;
      if (!p.custom) {
        var prices = R.pkgs[k] || {}, prev = $('pd-dur').value;
        $('pd-dur').innerHTML = opts(Object.keys(prices).map(function (d) { return [d, DURN[d] + ' · ' + money(prices[d])]; }), prices[prev] != null ? prev : Object.keys(prices)[0]);
      }
      if (!keepRev) suggest();
      preset();
    }
    function suggest() {
      var p = pkg(), hint = $('pd-revhint');
      if (p.custom) { $('pd-rev').value = ''; hint.textContent = 'Enter the amount you are invoicing for this.'; recalc(); return; }
      var base = Number((R.pkgs[$('pd-pkg').value] || {})[$('pd-dur').value] || 0), tier = p.disc ? $('pd-tier').value : 'list';
      var cut = (TIERS.filter(function (t) { return t[0] === tier; })[0] || ['', '', 0])[2], rev = Math.round(base * (1 - cut));
      $('pd-rev').value = rev;
      hint.textContent = cut ? 'List is ' + money(base) + '. At this rate, ' + money(rev) + '. Change the figure if you agreed something else.' : (p.disc ? 'List rate. Change the figure if you agreed something else.' : 'One rate for everyone: ' + p.name + ' is not discounted.');
      recalc();
    }
    function preset() {
      var p = pkg(); $('pd-onsite').innerHTML = ''; $('pd-post').innerHTML = '';
      if (!p.custom) {
        var dur = Number($('pd-dur').value), call = dur >= 8 ? 'full' : dur >= 4 ? 'half' : dur <= 1 ? 'short' : 'half', names = people();
        for (var i = 0; i < p.crew.people; i++) $('pd-onsite').insertAdjacentHTML('beforeend', lineHTML('onsite', { call: call, level: p.crew.level, who: names[i] || names[0] }));
        p.crew.post.forEach(function (it) { $('pd-post').insertAdjacentHTML('beforeend', lineHTML('post', { item: it, level: p.crew.level, who: names[0] })); });
      }
      recalc();
    }
    function lines() {
      return P.$$('[data-pd-line]', box).map(function (el) {
        var kind = el.dataset.pdLine, sel = el.querySelector('[data-k=who]'), other = el.querySelector('[data-k=other]');
        var who = sel.value === '__other' ? other.value.trim() : sel.value, lv = Number(el.querySelector('[data-k=level]').value) || 1, l;
        if (kind === 'onsite') { var c = el.querySelector('[data-k=call]').value; l = { who: who, kind: 'onsite', call: c, level: lv, label: label(CALLS, c) + ' · L' + lv, amount: callRate(R, c, lv) }; }
        else { var it = el.querySelector('[data-k=item]').value; l = { who: who, kind: 'post', item: it, level: lv, label: label(POSTS, it) + ' · L' + lv, amount: postRate(R, it, lv) }; }
        el.querySelector('[data-k=amt]').textContent = money(l.amount);
        return l;
      });
    }
    function recalc() {
      var rev = Number($('pd-rev').value || 0), ls = lines(), crew = ls.reduce(function (s, l) { return s + l.amount; }, 0), v = verdict(rev, crew, R.split.ceiling);
      $('pd-srev').textContent = money(rev); $('pd-screw').textContent = money(crew); $('pd-sleft').textContent = money(rev - crew);
      $('pd-spct').textContent = rev > 0 ? Math.round(crew / rev * 100) + '%' : '—';
      var b = $('pd-verdict'); b.className = 'badge ' + v[0]; b.textContent = v[1];
      $('pd-ceil').textContent = rev > 0 ? 'Crew ceiling is ' + R.split.ceiling + '% of the invoice.' : '';
      return { rev: rev, lines: ls, crew: crew };
    }
    $('pd-pkg').addEventListener('change', function () { syncPkg(false); });
    $('pd-dur').addEventListener('change', function () { suggest(); preset(); });
    $('pd-tier').addEventListener('change', suggest);
    $('pd-rev').addEventListener('input', recalc);
    $('pd-proj').addEventListener('change', function (e) {
      var p = (S.projects || []).filter(function (x) { return x.id === e.target.value; })[0]; if (!p) return;
      var c = (S.clients || []).filter(function (x) { return x.id === p.client_id; })[0];
      if (c && !$('pd-client').value) $('pd-client').value = c.name;
      if (!$('pd-date').value || $('pd-date').value === P.today()) { if (p.shoot_date) $('pd-date').value = p.shoot_date; }
    });
    box.addEventListener('change', function (e) {
      if (e.target.matches('[data-k=who]')) { var o = e.target.parentNode.querySelector('[data-k=other]'); o.hidden = e.target.value !== '__other'; if (!o.hidden) o.focus(); }
      if (e.target.closest('[data-pd-line]')) recalc();
    });
    box.addEventListener('click', async function (e) {
      var a;
      if ((a = e.target.closest('[data-pd-add]'))) { var host = $(a.dataset.pdAdd === 'onsite' ? 'pd-onsite' : 'pd-post'); host.insertAdjacentHTML('beforeend', lineHTML(a.dataset.pdAdd, { level: 2, who: people()[0] })); host.lastElementChild.querySelector('select').focus(); recalc(); }
      else if ((a = e.target.closest('[data-pd-rm]'))) { a.closest('[data-pd-line]').remove(); recalc(); }
      else if (e.target.closest('[data-pd-clear]')) { $('pd-client').value = ''; $('pd-photos').value = ''; $('pd-proj').value = ''; $('pd-date').value = P.today(); $('pd-err').hidden = true; syncPkg(false); }
      else if ((a = e.target.closest('[data-pd-save]'))) {
        var d = recalc(), err = $('pd-err'), client = $('pd-client').value.trim(), ls = d.lines.filter(function (l) { return l.amount > 0 || l.who; });
        err.hidden = true;
        if (!client) { err.textContent = 'Add the client.'; err.hidden = false; $('pd-client').focus(); return; }
        if (!d.rev && !d.crew) { err.textContent = 'Nothing to save yet: add what you invoiced or who worked it.'; err.hidden = false; return; }
        if (ls.some(function (l) { return !l.who; })) { err.textContent = 'Add a name for “Someone else”.'; err.hidden = false; var o = P.$$('[data-k=other]', box).filter(function (x) { return !x.hidden && !x.value.trim(); })[0]; if (o) o.focus(); return; }
        if (d.rev < 0) { err.textContent = 'The invoice amount can’t be negative.'; err.hidden = false; return; }
        var p = pkg(), photos = parseInt($('pd-photos').value, 10);
        a.disabled = true; a.textContent = 'Saving…';
        try {
          await DB.insert('payout_jobs', { date: $('pd-date').value || P.today(), client: client, project_id: $('pd-proj').value || null, revenue: d.rev, crew: d.crew, paid: false, paid_at: null,
            payload: { pkg: $('pd-pkg').value, pkgName: p.name, dur: p.custom ? null : Number($('pd-dur').value), tier: (p.custom || !p.disc) ? 'list' : $('pd-tier').value, photos: isNaN(photos) ? null : photos, lines: ls.map(function (l) { return { who: l.who, label: l.label, amount: l.amount, kind: l.kind, level: l.level }; }) } });
          P.toast('Job saved: ' + money(d.crew) + ' to crew'); await X.refresh();
        } catch (x) { a.disabled = false; a.textContent = 'Save job'; err.textContent = P.friendly(x); err.hidden = false; }
      }
    });
    syncPkg(false);
  }

  async function onClick(e) {
    var a;
    if ((a = e.target.closest('[data-pd-job]'))) openJob(a.dataset.pdJob);
    else if (e.target.closest('[data-pd-payrun]')) openPayRun();
    else if (e.target.closest('[data-pd-csv]')) exportCsv();
    else if (e.target.closest('[data-pd-reset]')) { if (!OWNER) return; P.$$('[data-pd-rate]').forEach(function (el) { var p = el.dataset.pdRate.split('.'); el.value = p[0] === 'split' ? DEFAULTS.split[p[1]] : DEFAULTS[p[0]][p[1]][p[2]]; }); var sp = clone(DEFAULTS.split); P.$('#pd-splitsum').textContent = splitSum(sp); P.toast('Defaults filled in. Save rates to keep them.'); }
    else if ((a = e.target.closest('[data-pd-saverates]'))) {
      if (!OWNER) return;
      var R = rates(), bad = null;
      P.$$('[data-pd-rate]').forEach(function (el) {
        var p = el.dataset.pdRate.split('.'), v = Number(el.value);
        if (el.value === '' || isNaN(v) || v < 0 || (p[0] === 'split' && v > 100)) { bad = bad || el; return; }
        if (p[0] === 'split') R.split[p[1]] = v; else if (p[0] === 'pkgs') R.pkgs[p[1]][p[2]] = v; else R[p[0]][p[1]][Number(p[2])] = v;
      });
      if (bad) { bad.focus(); P.toast(bad.dataset.pdRate.indexOf('split.') === 0 ? 'Percentages must be between 0 and 100.' : 'Rates must be 0 or more.'); return; }
      a.disabled = true; a.textContent = 'Saving…';
      try { await DB.kvSet('payout_settings', 'desk', R); P.toast('Rates saved. New jobs use them from now on.'); await X.refresh(); }
      catch (x) { a.disabled = false; a.textContent = 'Save rates'; P.toast(P.friendly(x)); }
    }
  }

  function openJob(id) {
    var j = jobs().filter(function (x) { return x.id === id; })[0]; if (!j) return;
    var pl = j.payload || {}, ls = pl.lines || [], proj = (S.projects || []).filter(function (x) { return x.id === j.project_id; })[0];
    var rv = Number(j.revenue || 0), cr = Number(j.crew || 0), v = verdict(rv, cr, rates().split.ceiling);
    var body = '<dl class="facts"><dt>Date</dt><dd>' + esc(P.date(j.date)) + '</dd><dt>Client</dt><dd>' + esc(j.client) + '</dd><dt>Project</dt><dd>' + (proj ? esc(proj.title) : '<span class="muted">Not tied to a project</span>') + '</dd>'
      + '<dt>Package</dt><dd>' + esc(pl.pkgName || '—') + (pl.dur ? ' · ' + esc(DURN[pl.dur] || '') : '') + (pl.tier && pl.tier !== 'list' ? ' · ' + esc(label(TIERS, pl.tier)) : '') + '</dd>'
      + (pl.photos != null ? '<dt>Photos</dt><dd>' + esc(pl.photos) + ' delivered</dd>' : '')
      + '<dt>Invoiced</dt><dd>' + money(rv) + '</dd><dt>Left</dt><dd>' + money(rv - cr) + (rv > 0 ? ' <span class="badge ' + v[0] + '">' + esc(v[1]) + ' · ' + Math.round(cr / rv * 100) + '% crew</span>' : '') + '</dd>'
      + '<dt>Status</dt><dd>' + (j.paid ? 'Paid ' + esc(P.date(j.paid_at)) : 'Owed') + '</dd></dl>'
      + '<div class="card" style="padding:16px"><header><h2 style="font-size:16px">Crew pay</h2></header><ul class="list">' + ls.map(function (l) { return '<li><span class="grow"><b>' + esc(l.who) + '</b><span>' + esc(l.label) + '</span></span><b>' + money(l.amount) + '</b></li>'; }).join('') + '</ul><div class="total"><span class="muted">Total</span><b>' + money(cr) + '</b></div></div>'
      + (j.paid ? '<p class="muted">Paid jobs are locked so your pay records stay accurate.</p>' : can('edit') && (S.projects || []).length ? '<div class="field" style="margin-top:12px"><label for="pd-link">Tie to a project</label><select id="pd-link"><option value="">Not tied to a project</option>' + opts(projOptions(), j.project_id || '') + '</select><span class="help">So this crew pay counts toward that project’s profit.</span></div>' : '');
    P.drawer(j.client + ' · ' + P.date(j.date, true), body, (j.paid || !can('edit')) ? '' : '<button class="btn ghost" type="button" data-act="del">Delete job</button>', function (d) {
      var lp = d.querySelector('#pd-link'); if (lp) lp.addEventListener('change', async function () { try { await DB.update('payout_jobs', j.id, { project_id: lp.value || null }); j.project_id = lp.value || null; P.toast('Saved'); } catch (x) { P.toast(P.friendly(x)); } });
      var b = d.querySelector('[data-act=del]'); if (!b) return;
      b.addEventListener('click', async function () {
        if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Click again to delete'; b.classList.add('danger-confirm'); setTimeout(function () { delete b.dataset.armed; b.textContent = 'Delete job'; b.classList.remove('danger-confirm'); }, 4000); return; }
        try { await DB.remove('payout_jobs', j.id); P.closeDrawer(); P.toast('Job deleted'); X.refresh(); } catch (x) { P.toast(P.friendly(x)); }
      });
    });
  }
  function openPayRun() {
    var list = owed(), ppl = byPerson(list), total = list.reduce(function (s, j) { return s + Number(j.crew || 0); }, 0);
    P.drawer('Confirm pay run', '<p>Pay these amounts first (Venmo, Zelle, payroll), then mark the jobs paid here.</p><div class="card" style="padding:16px"><ul class="list">' + ppl.map(function (p) { return '<li><span class="grow"><b>' + esc(p.who) + '</b></span><b>' + money(p.amount) + '</b></li>'; }).join('') + '</ul><div class="total"><span class="muted">' + list.length + ' job' + (list.length === 1 ? '' : 's') + ' through ' + esc(P.date(ui.cutoff)) + '</span><b>' + money(total) + '</b></div></div><p class="muted">Once marked paid, these jobs are locked.</p>',
      '<button class="btn ghost" type="button" data-close>Cancel</button><button class="btn" type="button" data-act="go">Mark all paid</button>', function (d) {
      d.querySelector('[data-act=go]').addEventListener('click', async function (e) {
        e.target.disabled = true; e.target.textContent = 'Saving…';
        /* one request for the whole batch, so it all saves or none of it does */
        try { await DB.updateMany('payout_jobs', list.map(function (j) { return j.id; }), { paid: true, paid_at: new Date().toISOString() }); P.closeDrawer(); P.toast(list.length + ' job' + (list.length === 1 ? '' : 's') + ' marked paid'); X.refresh(); }
        catch (x) { e.target.disabled = false; e.target.textContent = 'Mark all paid'; P.toast(P.friendly(x)); }
      });
    });
  }
  function exportCsv() {
    var M = monthData(ui.month); if (!M.list.length) { P.toast('Nothing logged this month.'); return; }
    var rows = [['Date', 'Client', 'Package', 'Invoiced', 'Crew', 'Left', 'Photos', 'Paid', 'Crew lines']];
    M.list.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (j) {
      var pl = j.payload || {};
      rows.push([j.date, j.client, pl.pkgName || '', Number(j.revenue || 0), Number(j.crew || 0), Number(j.revenue || 0) - Number(j.crew || 0), pl.photos == null ? '' : pl.photos, j.paid ? 'Yes' : 'No', (pl.lines || []).map(function (l) { return l.who + ': ' + l.label + ' $' + l.amount; }).join('; ')]);
    });
    /* a cell starting with = + - @ is treated as a formula by spreadsheets, so it is written as text */
    var csv = rows.map(function (r) { return r.map(function (c) { var s = String(c); if (/^[=+\-@]/.test(s) && typeof c !== 'number') s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'LATM-payouts-' + ui.month + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    P.toast('Downloaded ' + a.download);
  }

  function owedTotal() { return owed().reduce(function (s, j) { return s + Number(j.crew || 0); }, 0); }
  return { render: render, after: after, owed: owedTotal, rates: rates, people: people, PKGS: PKGS, DEFAULTS: DEFAULTS };
};
