/* Look At This Media · AI core.
   One file, used in two places: the browser (preview mode) and the "ai" Supabase function (live).
   It turns raw records into exact facts: pipeline, sales patterns, upsell targets, staff numbers, alerts.
   The AI model only explains these facts and suggests actions. It never has to invent a number.
   No dependencies. Plain ES5 so it runs anywhere. */
(function (root) {
  var C = {};
  C.VERSION = '1';

  /* Starting prices from the website, used when the CRM has no packages saved yet */
  C.DEFAULT_PACKAGES = [
    { name: 'Event Video', price: 750, unit: 'project', service: 'Media Production' },
    { name: 'Brand Film', price: 1300, unit: 'project', service: 'Media Production' },
    { name: 'Event Photography', price: 500, unit: 'project', service: 'Photography' },
    { name: 'Headshots', price: 600, unit: 'project', service: 'Photography' },
    { name: 'Podcast Episode', price: 1200, unit: 'episode', service: 'Podcasts' },
    { name: 'Social · Starter', price: 550, unit: 'month', service: 'Social Media' },
    { name: 'Social · Growth', price: 950, unit: 'month', service: 'Social Media' },
    { name: 'Content Day', price: 750, unit: 'day', service: 'Social Media' },
    { name: 'Brand Strategy', price: 0, unit: 'project', service: 'Brand Strategy' }
  ];
  C.SERVICES = ['Media Production', 'Photography', 'Podcasts', 'Social Media', 'Brand Strategy'];

  /* ---------- small helpers ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isoDay(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  C.TZ = 'America/Chicago';
  var dayFmt = null;
  /* A stored timestamp is UTC; the studio works in local days, so convert it to the studio's calendar day */
  function day(v) {
    if (!v) return ''; v = String(v); if (v.length <= 10) return v;
    var d = new Date(v); if (isNaN(d)) return v.slice(0, 10);
    try { dayFmt = dayFmt || new Intl.DateTimeFormat('en-CA', { timeZone: C.TZ, year: 'numeric', month: '2-digit', day: '2-digit' }); return dayFmt.format(d); } catch (e) { return isoDay(d); }
  }
  function addDays(iso, n) { var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoDay(d); }
  function diffDays(a, b) { return Math.round((new Date(day(b) + 'T12:00:00') - new Date(day(a) + 'T12:00:00')) / 864e5); }
  function hoursBetween(a, b) { return (new Date(b).getTime() - new Date(a).getTime()) / 36e5; }
  function money(n) { n = Math.round(Number(n) || 0); return '$' + n.toLocaleString('en-US'); }
  function pct(a, b) { return b ? Math.round(a / b * 100) : null; }
  function sum(list, f) { return list.reduce(function (s, x) { return s + (Number(f(x)) || 0); }, 0); }
  function by(list, f) { var m = {}; list.forEach(function (x) { var k = f(x); (m[k] = m[k] || []).push(x); }); return m; }
  function low(s) { return String(s || '').toLowerCase(); }
  function first(name) { return String(name || '').split(' ')[0]; }
  function arr(v) { return Array.isArray(v) ? v : []; }
  C.helpers = { isoDay: isoDay, addDays: addDays, diffDays: diffDays, money: money, pct: pct };

  /* Which service a deal, project, quote or task is about, from its words */
  function serviceOf(text) {
    var t = low(text);
    if (/podcast|episode/.test(t)) return 'Podcasts';
    if (/social|content day|reel|instagram|tiktok|posts/.test(t)) return 'Social Media';
    if (/brand|identity|logo|strategy/.test(t)) return 'Brand Strategy';
    if (/photo|headshot|portrait|gallery/.test(t)) return 'Photography';
    if (/video|film|production|event|recap|teaser/.test(t)) return 'Media Production';
    return null;
  }
  C.serviceOf = serviceOf;

  /* Normalise everything we were given into one shape */
  function norm(D) {
    var crm = D.crm || {};
    var now = D.now ? new Date(D.now) : new Date();
    var today = D.today || isoDay(now);
    var profiles = arr(D.profiles);
    var team = profiles.filter(function (u) { return u.role !== 'client' && u.active !== false; });
    var pk = arr(crm.packages).length ? arr(crm.packages).map(function (p) {
      var price = sum(arr(p.lineItems).filter(function (l) { return l.included !== false; }), function (l) { return l.price; });
      return { name: p.name, price: price, unit: (arr(p.lineItems)[0] || {}).unit || 'project', service: serviceOf(p.name + ' ' + (p.tagline || '') + ' ' + arr(p.bestFor).join(' ')) || 'Media Production' };
    }) : C.DEFAULT_PACKAGES;
    return {
      now: now, today: today, me: D.me || null, team: team, profiles: profiles,
      clients: arr(D.clients), projects: arr(D.projects), steps: arr(D.project_steps), inquiries: arr(D.inquiries),
      invoices: arr(D.invoices), requests: arr(D.requests), events: arr(D.studio_events), activity: arr(D.task_activity),
      chat: arr(D.chat_messages), notes: arr(D.planner_notes), insights: arr(D.ai_insights),
      contacts: arr(crm.contacts), deals: arr(crm.deals), tasks: arr(crm.tasks), meetings: arr(crm.meetings),
      quotes: arr(crm.quotes), submissions: arr(crm.submissions), crmNotes: arr(crm.notes), packages: pk
    };
  }
  C.norm = norm;
  function personName(N, id) { var u = N.profiles.filter(function (p) { return p.id === id; })[0]; return u ? (u.full_name || u.email) : ''; }
  function idForName(N, name) { var n = low(name); if (!n) return null; var u = N.team.filter(function (p) { var f = low(p.full_name); return f === n || first(f) === n || low(p.email) === n; })[0]; return u ? u.id : null; }
  function clientName(N, id) { var c = N.clients.filter(function (x) { return x.id === id; })[0]; return c ? c.name : ''; }
  var OPEN = function (d) { return d.stage !== 'Closed Won' && d.stage !== 'Closed Lost'; };

  /* ---------- 1. Facts: a compact, exact picture of the business right now ---------- */
  C.facts = function (D, opt) {
    var N = norm(D), t = N.today, wk = addDays(t, 7), monthStart = t.slice(0, 8) + '01';
    opt = opt || {};
    var open = N.deals.filter(OPEN);
    var stages = by(open, function (d) { return d.stage; });
    var byStage = {}; Object.keys(stages).forEach(function (k) { byStage[k] = { count: stages[k].length, value: sum(stages[k], function (d) { return d.value; }) }; });
    var wonM = N.deals.filter(function (d) { return d.stage === 'Closed Won' && day(d.stageChangedAt || d.closeDate) >= monthStart; });
    var lostM = N.deals.filter(function (d) { return d.stage === 'Closed Lost' && day(d.stageChangedAt || d.closeDate) >= monthStart; });
    var SLA = { Lead: 4, Qualified: 10, Proposal: 14, Negotiation: 21 };
    var atRisk = open.filter(function (d) { var age = d.stageChangedAt ? diffDays(d.stageChangedAt, t) : (d.daysInStage || 0); return age > (SLA[d.stage] || 14) || (d.closeDate && day(d.closeDate) < t); })
      .map(function (d) { return { deal: d.title, contact: d.contact, stage: d.stage, value: d.value, days_in_stage: d.stageChangedAt ? diffDays(d.stageChangedAt, t) : d.daysInStage, close_date: day(d.closeDate) || null, owner: personName(N, d.ownerId) || null }; });
    var closing = open.filter(function (d) { return d.closeDate && day(d.closeDate) >= t && day(d.closeDate) <= wk; }).map(function (d) { return { deal: d.title, value: d.value, stage: d.stage, close_date: day(d.closeDate) }; });
    var newLeads = N.inquiries.filter(function (q) { return q.status === 'new'; }).map(function (q) { return { name: q.name, company: q.company || null, wants: q.services, hours_waiting: Math.round(hoursBetween(q.created_at, N.now)), in_crm: !!q.in_crm }; });
    var crmOver = N.tasks.filter(function (k) { return !k.done && k.status !== 'done' && k.due && day(k.due) < t; });
    var stepOpen = N.steps.filter(function (s) { return s.status !== 'done'; });
    var stepLate = stepOpen.filter(function (s) { return s.due && s.due < t; });
    var stuck = stepOpen.filter(function (s) { return s.status === 'blocked'; }).map(function (s) { return { task: s.title, who: personName(N, s.assignee_id) || 'Unassigned', why: s.note || '' }; });
    var stale = stepOpen.filter(function (s) { return (s.status === 'review' || s.status === 'approval') && s.stage_changed_at && diffDays(s.stage_changed_at, t) >= 4; }).map(function (s) { return { task: s.title, status: s.status, days: diffDays(s.stage_changed_at, t), who: personName(N, s.assignee_id) || 'Unassigned' }; });
    var STALL = { shoot: 3, editing: 7, review: 4 };
    var active = N.projects.filter(function (p) { return p.stage !== 'delivered'; });
    var stalled = active.filter(function (p) { return STALL[p.stage] && p.stage_changed_at && diffDays(p.stage_changed_at, t) >= STALL[p.stage]; }).map(function (p) { return { project: p.title, client: clientName(N, p.client_id), stage: p.stage, days: diffDays(p.stage_changed_at, t) }; });
    var dueWeek = active.filter(function (p) { return p.due_date && p.due_date >= t && p.due_date <= wk; }).map(function (p) { return { project: p.title, client: clientName(N, p.client_id), due: p.due_date, stage: p.stage }; });
    var FREQ = { daily: 1, weekly: 7, 'bi-weekly': 14, monthly: 30, quarterly: 90 };
    var followups = N.contacts.filter(function (c) { var n = FREQ[c.contactFrequency]; return n && c.lastContact && addDays(day(c.lastContact), n) <= t && !(c.snoozedUntil && day(c.snoozedUntil) > t); }).map(function (c) { return { contact: c.name, company: c.company, last_touch: day(c.lastContact) }; });
    var overdueInv = N.invoices.filter(function (i) { return i.status === 'sent' && i.due_on && i.due_on < t; }).map(function (i) { return { invoice: i.number, client: clientName(N, i.client_id), amount: Number(i.amount), days_late: diffDays(i.due_on, t) }; });
    var lateByPerson = {};
    stepLate.forEach(function (s) { var k = personName(N, s.assignee_id) || 'Unassigned'; lateByPerson[k] = (lateByPerson[k] || 0) + 1; });
    crmOver.forEach(function (k) { var n = k.assignee || 'Unassigned'; lateByPerson[n] = (lateByPerson[n] || 0) + 1; });
    var out = {
      today: t,
      business: 'Look At This Media, a photo, video, podcast, social media and brand studio based in Oklahoma City.',
      pipeline: { open_deals: open.length, open_value: sum(open, function (d) { return d.value; }), weighted_value: Math.round(sum(open, function (d) { return (d.value || 0) * (d.probability || 0) / 100; })), by_stage: byStage, won_this_month: { count: wonM.length, value: sum(wonM, function (d) { return d.value; }) }, lost_this_month: lostM.length, closing_next_7_days: closing, at_risk: atRisk.slice(0, 12) },
      leads: { new_waiting: newLeads, unanswered_over_24h: newLeads.filter(function (q) { return q.hours_waiting > 24; }).length },
      work: { studio_open: stepOpen.length, studio_late: stepLate.length, stuck: stuck, waiting_too_long: stale, crm_tasks_overdue: crmOver.length, late_by_person: lateByPerson },
      projects: { active: active.length, due_next_7_days: dueWeek, stalled: stalled },
      follow_ups_due: followups.slice(0, 15),
      invoices_overdue: overdueInv,
      packages: N.packages.map(function (p) { return { name: p.name, starting_price: p.price, per: p.unit, service: p.service }; })
    };
    if (opt.forUser) out.you = C.myDay(D, opt.forUser);
    return out;
  };

  /* What one person has on their plate today */
  C.myDay = function (D, userId) {
    var N = norm(D), t = N.today, name = personName(N, userId);
    var mine = function (n) { var a = low(n), b = low(name); return a && (a === b || a === first(b)); };
    var steps = N.steps.filter(function (s) { return s.assignee_id === userId && s.status !== 'done'; });
    var tasks = N.tasks.filter(function (k) { return mine(k.assignee) && !k.done && k.status !== 'done'; });
    var item = function (title, due, kind, extra) { return Object.assign({ title: title, due: due || null, kind: kind }, extra || {}); };
    var list = steps.map(function (s) { return item(s.title, s.due, 'studio task', { status: s.status, stuck_on: s.status === 'blocked' ? s.note : undefined, priority: s.priority }); })
      .concat(tasks.map(function (k) { return item(k.title, day(k.due), 'CRM task', { contact: k.contact, priority: k.priority }); }));
    var overdue = list.filter(function (x) { return x.due && x.due < t; }), todayL = list.filter(function (x) { return x.due === t; }), soon = list.filter(function (x) { return x.due && x.due > t && x.due <= addDays(t, 3); });
    var meetings = N.meetings.filter(function (m) { return day(m.date) === t && m.status !== 'cancelled' && (arr(m.attendees).some(mine) || mine(m.owner)); }).map(function (m) { return { time: m.time, title: m.title, contact: m.contact }; });
    var deals = N.deals.filter(function (d) { return OPEN(d) && d.ownerId === userId; }).map(function (d) { return { deal: d.title, stage: d.stage, value: d.value, close_date: day(d.closeDate) || null }; });
    return { name: name, overdue: overdue, due_today: todayL, next_3_days: soon, meetings_today: meetings, open_deals_you_own: deals };
  };

  /* ---------- 2. Sales: what clients buy, together, and who is ready for more ---------- */
  C.sales = function (D) {
    var N = norm(D), t = N.today;
    var won = N.deals.filter(function (d) { return d.stage === 'Closed Won'; }), lost = N.deals.filter(function (d) { return d.stage === 'Closed Lost'; });
    /* Each client (by company or contact) and the services they have bought */
    var contactCo = {}; N.contacts.forEach(function (c) { contactCo[c.name] = c.company || c.name; });
    var buyers = {};
    function addBuy(who, svc, value, date, src) { if (!who || !svc) return; var b = buyers[who] = buyers[who] || { client: who, services: {}, value: 0, last: '', open: [] }; b.services[svc] = (b.services[svc] || 0) + 1; b.value += Number(value) || 0; var dd = day(date); if (dd > t) dd = t; if (dd > b.last) b.last = dd; }
    won.forEach(function (d) { addBuy(contactCo[d.contact] || d.contact, d.service ? serviceOf(d.service) || d.service : serviceOf(d.title), d.value, d.stageChangedAt || d.closeDate); });
    N.projects.forEach(function (p) { var who = clientName(N, p.client_id); if (who && !won.some(function (d) { return d.projectId === p.id; })) addBuy(who, p.service === 'Event coverage' ? 'Media Production' : p.service || serviceOf(p.title), p.value, p.created_at || p.shoot_date); });
    N.deals.filter(OPEN).forEach(function (d) { var who = contactCo[d.contact] || d.contact; var b = buyers[who]; if (b) b.open.push(d.title); });
    var list = Object.keys(buyers).map(function (k) { return buyers[k]; });
    /* Which services are bought together (lift: how much more likely than chance) */
    var nClients = list.length || 1, has = {}, pair = {};
    C.SERVICES.forEach(function (s) { has[s] = list.filter(function (b) { return b.services[s]; }).length; });
    list.forEach(function (b) { var s = Object.keys(b.services); for (var i = 0; i < s.length; i++) for (var j = 0; j < s.length; j++) if (i !== j) { var k = s[i] + '→' + s[j]; pair[k] = (pair[k] || 0) + 1; } });
    var pairs = Object.keys(pair).map(function (k) { var ab = k.split('→'), conf = pair[k] / (has[ab[0]] || 1), base = (has[ab[1]] || 0) / nClients; return { bought: ab[0], also_bought: ab[1], clients: pair[k], share: Math.round(conf * 100), lift: base ? Math.round(conf / base * 10) / 10 : null }; })
      .sort(function (a, b) { return b.clients - a.clients || b.share - a.share; });
    /* Average value per service and package prices, for estimates */
    var valBy = {}; won.forEach(function (d) { var s = (d.service && serviceOf(d.service)) || serviceOf(d.title); if (!s) return; (valBy[s] = valBy[s] || []).push(Number(d.value) || 0); });
    var avgBy = {}; Object.keys(valBy).forEach(function (s) { avgBy[s] = Math.round(sum(valBy[s], function (v) { return v; }) / valBy[s].length); });
    var priceBy = {}; N.packages.forEach(function (p) { if (p.price && (!priceBy[p.service] || p.price < priceBy[p.service].price)) priceBy[p.service] = p; });
    /* Upsell targets: clients missing a service that others like them buy, ranked by evidence and value */
    var targets = [], declined = {};
    lost.forEach(function (d) { if (diffDays(d.stageChangedAt || d.closeDate || t, t) <= 90) { var who = contactCo[d.contact] || d.contact, s2 = (d.service && serviceOf(d.service)) || serviceOf(d.title); declined[who + '|' + s2] = true; } });
    list.forEach(function (b) {
      var owned = Object.keys(b.services);
      C.SERVICES.forEach(function (s) {
        if (b.services[s] || declined[b.client + '|' + s]) return;
        var support = owned.map(function (o) { return pairs.filter(function (p) { return p.bought === o && p.also_bought === s; })[0]; }).filter(Boolean).sort(function (x, y) { return y.share - x.share; })[0];
        var monthly = s === 'Social Media';
        var est = monthly ? (priceBy[s] ? priceBy[s].price : 0) : (avgBy[s] || (priceBy[s] ? priceBy[s].price : 0));
        var reason = support ? support.share + '% of clients who bought ' + support.bought + ' also bought ' + s
          : s === 'Social Media' && (b.services['Media Production'] || b.services['Photography']) ? 'They already have photo or video content that can be cut into monthly posts'
          : s === 'Podcasts' && b.services['Media Production'] ? 'Video clients can repurpose interviews into a podcast'
          : s === 'Photography' && b.services['Media Production'] ? 'Stills from the same shoot day are a low-effort add-on'
          : null;
        if (!reason) return;
        var score = (support ? support.share : 30) + Math.min(40, b.value / 100) - (b.open.length ? 15 : 0) - Math.min(20, Math.max(0, diffDays(b.last || t, t) - 90) / 10);
        targets.push({ client: b.client, pitch: s, package: priceBy[s] ? priceBy[s].name : null, estimated_value: est, per: monthly ? 'month' : 'project', reason: reason, already_bought: owned, lifetime_value: b.value, last_purchase: b.last || null, open_deals: b.open, score: Math.round(score) });
      });
    });
    targets.sort(function (a, b) { return b.score - a.score; });
    /* Win rates */
    function rate(list2, keyFn) { var m = {}; list2.forEach(function (d) { var k = keyFn(d) || 'Not recorded'; m[k] = m[k] || { won: 0, lost: 0, value_won: 0 }; if (d.stage === 'Closed Won') { m[k].won++; m[k].value_won += Number(d.value) || 0; } else m[k].lost++; }); Object.keys(m).forEach(function (k) { m[k].win_rate = pct(m[k].won, m[k].won + m[k].lost); }); return m; }
    var closed = won.concat(lost);
    var srcOf = {}; N.contacts.forEach(function (c) { srcOf[c.name] = c.leadSource; });
    var daysToClose = won.filter(function (d) { return d.stageChangedAt && d.createdAt; }).map(function (d) { return diffDays(d.createdAt, d.stageChangedAt); });
    var quotes = N.quotes, signed = quotes.filter(function (q) { return q.portalSignedAt || q.status === 'accepted' || q.status === 'won'; });
    var discounts = quotes.filter(function (q) { return q.discount && q.discount.value; });
    return {
      today: t, clients_analysed: list.length, won_deals: won.length, lost_deals: lost.length,
      win_rate: pct(won.length, closed.length), average_won_value: won.length ? Math.round(sum(won, function (d) { return d.value; }) / won.length) : null,
      average_value_by_service: avgBy, win_rate_by_service: rate(closed, function (d) { return (d.service && serviceOf(d.service)) || serviceOf(d.title); }),
      win_rate_by_source: rate(closed, function (d) { return d.leadSource || srcOf[d.contact]; }), average_days_to_close: daysToClose.length ? Math.round(sum(daysToClose, function (x) { return x; }) / daysToClose.length) : null,
      bought_together: pairs.slice(0, 10), upsell_targets: targets.slice(0, 10),
      quotes: { total: quotes.length, signed: signed.length, with_discount: discounts.length },
      clients: list.sort(function (a, b) { return b.value - a.value; }).slice(0, 15).map(function (b) { return { client: b.client, services: Object.keys(b.services), lifetime_value: b.value, last_purchase: b.last || null, open_deals: b.open.length }; }),
      packages: N.packages.map(function (p) { return { name: p.name, starting_price: p.price, per: p.unit, service: p.service }; })
    };
  };

  /* ---------- 3. Team: exact work numbers per person over a window ---------- */
  C.team = function (D, days) {
    var N = norm(D), t = N.today; days = days || 14;
    var from = addDays(t, -days + 1), wk = addDays(t, 7);
    var inWin = function (iso) { var d = day(iso); return d && d >= from && d <= t; };
    var replyTasks = N.tasks.filter(function (k) { return /^reply to /i.test(k.title || ''); });
    return N.team.map(function (u) {
      var name = u.full_name || u.email, isMe = function (n) { var a = low(n), b = low(name); return a && (a === b || a === first(b)); };
      var steps = N.steps.filter(function (s) { return s.assignee_id === u.id; });
      var doneW = steps.filter(function (s) { return s.status === 'done' && inWin(s.done_at); });
      var onTime = doneW.filter(function (s) { return !s.due || day(s.done_at) <= s.due; });
      var open = steps.filter(function (s) { return s.status !== 'done'; });
      var late = open.filter(function (s) { return s.due && s.due < t; });
      var stuck = open.filter(function (s) { return s.status === 'blocked'; });
      var dueWeek = open.filter(function (s) { return s.due && s.due >= t && s.due <= wk; });
      var cycle = doneW.filter(function (s) { return s.created_at; }).map(function (s) { return Math.max(0, diffDays(s.created_at, s.done_at)); });
      var ctasks = N.tasks.filter(function (k) { return isMe(k.assignee); });
      var cDone = ctasks.filter(function (k) { return (k.done || k.status === 'done') && arr(k.statusHistory).some(function (h) { return h.status === 'done' && inWin(h.at); }); });
      var cOver = ctasks.filter(function (k) { return !k.done && k.status !== 'done' && k.due && day(k.due) < t; });
      var replies = replyTasks.filter(function (k) { return isMe(k.assignee) && (k.done || k.status === 'done'); }).map(function (k) {
        var q = N.inquiries.filter(function (i) { return low(k.title).indexOf(low(i.name)) >= 0; })[0]; var h = arr(k.statusHistory).filter(function (x) { return x.status === 'done'; })[0];
        return q && h ? Math.max(0, hoursBetween(q.created_at, h.at + (String(h.at).length === 10 ? 'T17:00:00' : ''))) : null;
      }).filter(function (x) { return x !== null; });
      var deals = N.deals.filter(function (d) { return d.ownerId === u.id; });
      var wonW = deals.filter(function (d) { return d.stage === 'Closed Won' && inWin(d.stageChangedAt || d.closeDate); });
      var moved = N.activity.filter(function (a) { return a.user_id === u.id && inWin(a.created_at); }).length;
      var posts = N.chat.filter(function (m) { return m.user_id === u.id && inWin(m.created_at); });
      var lastSeen = [].concat(N.activity.filter(function (a) { return a.user_id === u.id; }).map(function (a) { return a.created_at; }), posts.map(function (m) { return m.created_at; }), doneW.map(function (s) { return s.done_at; })).sort().pop() || null;
      var openCount = open.length + ctasks.filter(function (k) { return !k.done && k.status !== 'done'; }).length;
      var load = late.length * 2 + cOver.length * 2 + dueWeek.length;
      var flags = [];
      if (load >= 8) flags.push('Overloaded'); else if (load <= 2) flags.push('Has room');
      if (doneW.length >= 3 && pct(onTime.length, doneW.length) < 70) flags.push('Missing due dates');
      if (stuck.length) flags.push(stuck.length + ' stuck');
      if (cOver.length >= 3) flags.push('CRM follow-ups slipping');
      return {
        id: u.id, name: name, role: u.role === 'owner' ? 'Owner' : 'Team', window_days: days,
        studio_done: doneW.length, on_time_pct: pct(onTime.length, doneW.length), avg_days_to_finish: cycle.length ? Math.round(sum(cycle, function (x) { return x; }) / cycle.length * 10) / 10 : null,
        studio_open: open.length, studio_late: late.length, stuck: stuck.map(function (s) { return s.title + ': ' + (s.note || ''); }), due_next_7_days: dueWeek.length,
        crm_tasks_done: cDone.length, crm_tasks_overdue: cOver.length, lead_reply_hours: replies.length ? Math.round(sum(replies, function (x) { return x; }) / replies.length) : null,
        deals_open: deals.filter(OPEN).length, deals_won: wonW.length, value_won: sum(wonW, function (d) { return d.value; }),
        updates_logged: moved, chat_posts: posts.length, last_active: lastSeen, open_items: openCount, load_score: load, flags: flags
      };
    });
  };

  /* ---------- 4. Watch: things that need someone today ---------- */
  C.watch = function (D) {
    var F = C.facts(D), N = norm(D), out = [];
    function add(level, area, text, link) { out.push({ level: level, area: area, text: text, link: link || null }); }
    F.leads.new_waiting.filter(function (q) { return q.hours_waiting > 24; }).forEach(function (q) { add('high', 'Leads', q.name + (q.company ? ' (' + q.company + ')' : '') + ' asked about ' + q.wants + ' ' + Math.round(q.hours_waiting / 24) + ' day(s) ago and has no reply yet', '#leads'); });
    F.pipeline.at_risk.forEach(function (d) { add(d.value >= 1500 ? 'high' : 'med', 'Deals', d.deal + ' (' + money(d.value) + ') has sat in ' + d.stage + ' for ' + d.days_in_stage + ' days' + (d.close_date && d.close_date < F.today ? ', past its close date' : ''), 'crm/index.html#/sales/pipeline'); });
    F.work.stuck.forEach(function (s) { add('high', 'Studio', s.task + ' is stuck (' + s.who + '): ' + s.why, '#studio/table'); });
    F.work.waiting_too_long.forEach(function (s) { add('med', 'Studio', s.task + ' has waited ' + s.days + ' days in ' + (s.status === 'approval' ? 'client approval' : 'review'), '#studio/table'); });
    F.projects.stalled.forEach(function (p) { add('med', 'Projects', p.project + ' (' + p.client + ') has been in ' + p.stage + ' for ' + p.days + ' days', '#projects'); });
    Object.keys(F.work.late_by_person).forEach(function (n) { var c = F.work.late_by_person[n]; if (c >= 3) add('med', 'Team', n + ' has ' + c + ' overdue items', '#studio/team'); });
    F.invoices_overdue.forEach(function (i) { add(i.days_late > 14 ? 'high' : 'med', 'Money', i.client + ' owes ' + money(i.amount) + ' on ' + i.invoice + ', ' + i.days_late + ' days late', '#invoices'); });
    if (F.follow_ups_due.length >= 3) add('med', 'Clients', F.follow_ups_due.length + ' contacts are due a follow-up', 'crm/index.html#/contacts');
    var team = C.team(D, 7);
    team.filter(function (p) { return p.flags.indexOf('Overloaded') >= 0; }).forEach(function (p) { var room = team.filter(function (q) { return q.flags.indexOf('Has room') >= 0 && q.id !== p.id; }).map(function (q) { return first(q.name); }); add('med', 'Team', p.name + ' is overloaded' + (room.length ? '. ' + room.join(' and ') + ' has room' : ''), '#studio/team'); });
    var rank = { high: 0, med: 1 };
    return out.sort(function (a, b) { return rank[a.level] - rank[b.level]; });
  };

  /* ---------- 5. Prompts ---------- */
  var RULES = 'Rules: Use only the facts in the JSON. Never invent numbers, names or dates; if something is not in the data, say so. Be specific: name the deal, client, task or person. Prefer short bullet points and plain words. Money in US dollars. Do not mention that you were given JSON. Never describe the business as new.';
  C.prompt = function (feature, ctx) {
    ctx = ctx || {};
    var sys = 'You are the AI assistant inside the Look At This Media command center. ' + RULES, user = '';
    var J = function (o) { return JSON.stringify(o); };
    if (feature === 'ask') {
      sys += ' Answer the team member\'s question about the business. Keep it under 200 words unless they ask for detail.';
      user = 'Today is ' + (ctx.facts && ctx.facts.today) + '.\nFACTS:\n' + J(ctx.facts) + (ctx.sales ? '\nSALES:\n' + J(ctx.sales) : '') + (ctx.team ? '\nTEAM (owner only):\n' + J(ctx.team) : '') + (ctx.playbook ? '\nCURRENT SALES PLAYBOOK:\n' + ctx.playbook : '') + '\n\nQUESTION: ' + (ctx.question || '');
    } else if (feature === 'brief') {
      sys += ' Write a morning brief for one person. Structure: "Do first" (max 3 items, most urgent first, with why), "Watch out" (risks: overdue, stuck, deals slipping), "Quick wins" (1-2 follow-ups or upsells they could do today). Under 170 words. Talk to them as "you".';
      user = 'PERSON:\n' + J(ctx.you) + '\nBUSINESS FACTS:\n' + J(ctx.facts) + (ctx.targets ? '\nUPSELL IDEAS:\n' + J(ctx.targets) : '');
    } else if (feature === 'sales') {
      sys += ' You are the studio\'s sales coach. Update the SALES PLAYBOOK from the analysis. Keep what is still true in the previous playbook, change what the new numbers contradict, and add what is new. Sections: "What sells" (best services, values, win rates), "Bundles that work" (from bought_together), "Who to pitch next" (top 5 upsell targets: client, what to offer, the reason, rough value), "How to raise the sale" (3-5 concrete tactics tied to the data, like pairing, add-ons, timing), "Watch outs" (lost-deal patterns, discounts). Under 400 words. Say how confident you are when the data is thin (fewer than 5 won deals).';
      user = 'ANALYSIS:\n' + J(ctx.sales) + '\nPREVIOUS PLAYBOOK:\n' + (ctx.playbook || '(none yet)');
    } else if (feature === 'pitch') {
      sys += ' Draft a short, friendly email from the studio to an existing client suggesting one additional service. 90-140 words, a subject line first ("Subject: ..."), one clear next step, no pressure, no fake urgency, no made-up prices beyond the package starting price given. Sign off with the sender\'s first name.';
      user = 'TARGET:\n' + J(ctx.target) + '\nSENDER: ' + (ctx.sender || 'The team') + '\nRECENT WORK FOR THEM:\n' + J(ctx.history || []);
    } else if (feature === 'draft') {
      sys += ' Draft a short follow-up email for the team member to send. 70-130 words, "Subject: ..." first, warm and specific, one clear next step. Sign off with the sender\'s first name.';
      user = 'CONTEXT:\n' + J(ctx.context || {}) + '\nSENDER: ' + (ctx.sender || 'The team') + (ctx.note ? '\nWHAT THEY WANT TO SAY: ' + ctx.note : '');
    } else if (feature === 'caption') {
      sys += ' Write one social media caption for a client of the studio, in the client\'s voice (not the studio\'s). Match the platform: Instagram 1-3 short lines plus up to 5 relevant hashtags; TikTok a hook first and under 150 characters; LinkedIn 2-4 professional sentences, no hashtag pile; Facebook friendly and plain; YouTube Shorts a title-like line. Use the brief. Echo the tone of their recent captions without copying them. No made-up facts, prices or dates. Reply with the caption only.';
      user = 'CLIENT: ' + (ctx.client || '') + '\nPLATFORM: ' + (ctx.platform || 'Instagram') + '\nBRIEF: ' + (ctx.brief || '(none, write a warm general post)') + '\nTHEIR RECENT CAPTIONS:\n' + J(ctx.recent || []);
    } else if (feature === 'team') {
      sys += ' You coach the owner on running the team. For each person write 2-3 lines: what they did well (with numbers), what is slipping (with numbers), and one specific coaching suggestion or reassignment. Then a short "Team overall" section: balance of workload, who has room, and one process change. Be fair: low numbers can mean a light week, so check open items and due dates before judging. Under 350 words.';
      user = 'STAFF NUMBERS (last ' + ((ctx.team && ctx.team[0] && ctx.team[0].window_days) || 14) + ' days):\n' + J(ctx.team) + '\nBUSINESS FACTS:\n' + J(ctx.facts);
    } else if (feature === 'watch') {
      sys += ' Write today\'s watch report for the team chat. Start with one line on overall health. Then the alerts grouped by priority, each with who should act and the first step. Under 220 words. If there are no alerts, say so in one line.';
      user = 'ALERTS:\n' + J(ctx.alerts) + '\nFACTS:\n' + J(ctx.facts);
    } else if (feature === 'test') {
      sys = 'Reply with exactly: Connected.'; user = 'Test';
    }
    return { system: sys, user: user };
  };

  /* ---------- 5b. Build the context for a feature (same in the preview and on the server) ---------- */
  C.context = function (feature, D, me, body) {
    body = body || {};
    var clipS = function (x, n) { return String(x == null ? '' : x).slice(0, n); };
    var playbook = arr(D.ai_insights).filter(function (i) { return i.kind === 'playbook'; }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; })[0];
    var today = D.today, ctx = {}, title = '';
    if (feature === 'ask') {
      if (!String(body.question || '').trim()) return { error: 'Ask a question first.' };
      var hist = Array.isArray(body.history) ? body.history.slice(-6).map(function (h) { return (h.role === 'ai' ? 'Assistant' : 'Them') + ': ' + clipS(h.text, 800); }).join('\n') : '';
      ctx = { facts: C.facts(D, { forUser: me && me.id }), sales: C.sales(D), team: me && me.role === 'owner' ? C.team(D, 14) : undefined, playbook: playbook && playbook.body, asked: clipS(body.question, 300), question: clipS(body.question, 1500) + (hist ? '\n\nEARLIER IN THIS CHAT:\n' + hist : '') };
    } else if (feature === 'brief') {
      ctx = { you: C.myDay(D, me.id), facts: C.facts(D), targets: C.sales(D).upsell_targets.slice(0, 3) };
      title = 'Brief for ' + (me.full_name || me.email) + ' · ' + today;
    } else if (feature === 'sales') {
      ctx = { sales: C.sales(D), playbook: playbook && playbook.body };
      title = 'Sales playbook · ' + today;
    } else if (feature === 'pitch') {
      var tg = body.target || {}, t = C.sales(D).upsell_targets.filter(function (x) { return x.client === tg.client && x.pitch === tg.pitch; })[0];
      if (!t) return { error: 'That upsell idea is no longer on the list. Refresh and try again.' };
      var cids = arr(D.clients).filter(function (c) { return c.name === t.client; }).map(function (c) { return c.id; });
      ctx = { target: t, sender: me && me.full_name, history: arr(D.projects).filter(function (p) { return cids.indexOf(p.client_id) >= 0; }).map(function (p) { return { project: p.title, service: p.service, stage: p.stage }; }) };
    } else if (feature === 'draft') {
      var raw = JSON.stringify(body.context || {});
      ctx = { context: raw.length > 3000 ? raw.slice(0, 3000) + '…' : (body.context || {}), note: clipS(body.note, 600), sender: me && me.full_name };
    } else if (feature === 'caption') {
      var cl = arr(D.clients).filter(function (c) { return c.id === body.client_id; })[0];
      if (!cl) return { error: 'Pick the client first.' };
      ctx = { client: cl.name, platform: clipS(body.platform || 'Instagram', 40), brief: clipS(body.brief, 800),
        recent: arr(D.content_posts).filter(function (c) { return c.client_id === cl.id && c.caption; }).sort(function (a, b) { return (a.publish_on || '') < (b.publish_on || '') ? 1 : -1; }).slice(0, 5).map(function (c) { return { platform: c.platform, caption: clipS(c.caption, 400) }; }) };
    } else if (feature === 'team') {
      ctx = { team: C.team(D, Math.min(60, Math.max(7, Number(body.days) || 14))), facts: C.facts(D) };
      title = 'Team notes · ' + today;
    } else if (feature === 'watch') {
      ctx = { alerts: C.watch(D), facts: C.facts(D) };
      title = 'Watch · ' + today;
    }
    return { ctx: ctx, title: title };
  };
  C.FEATURE_FLAG = { ask: 'ask', brief: 'brief', sales: 'sales', pitch: 'sales', draft: 'drafts', caption: 'drafts', team: 'team', watch: 'watch', test: null };

  /* ---------- 6. Sample answers for the preview (no AI connected) ---------- */
  function bullets(list, f, none) { return list.length ? list.map(function (x) { return '- ' + f(x); }).join('\n') : '- ' + (none || 'Nothing here.'); }
  C.sample = function (feature, ctx) {
    var F = ctx.facts || {}, S = ctx.sales || {}, tag = '_Sample answer. Connect an AI provider in AI settings to get real answers._\n\n';
    if (feature === 'ask') {
      var q = low(ctx.asked || ctx.question);
      if (/upsell|up ?sell|more|raise|bundle|pitch/.test(q)) return tag + '**Best upsell chances right now**\n' + bullets((S.upsell_targets || []).slice(0, 4), function (x) { return '**' + x.client + '**: offer ' + x.pitch + (x.package ? ' (' + x.package + ', from ' + money(x.estimated_value) + (x.per === 'month' ? '/mo' : '') + ')' : '') + '. ' + x.reason + '.'; }, 'Not enough won deals yet to spot patterns.');
      if (/team|staff|who|behind|overload/.test(q) && ctx.team) return tag + '**Team this fortnight**\n' + bullets(ctx.team, function (p) { return '**' + p.name + '**: ' + p.studio_done + ' done' + (p.on_time_pct != null ? ' (' + p.on_time_pct + '% on time)' : '') + ', ' + p.studio_late + ' late, ' + p.due_next_7_days + ' due this week' + (p.flags.length ? '. ' + p.flags.join(', ') : ''); });
      return tag + '**Where things stand**\n- ' + (F.pipeline ? F.pipeline.open_deals + ' open deals worth ' + money(F.pipeline.open_value) + ' (' + money(F.pipeline.weighted_value) + ' weighted).' : '') + '\n- ' + (F.leads ? F.leads.new_waiting.length + ' new leads waiting' + (F.leads.unanswered_over_24h ? ', ' + F.leads.unanswered_over_24h + ' for more than a day.' : '.') : '') + '\n- ' + (F.work ? F.work.studio_late + ' studio tasks late and ' + F.work.stuck.length + ' stuck.' : '') + '\n\n**At risk**\n' + bullets(((F.pipeline || {}).at_risk || []).slice(0, 3), function (d) { return d.deal + ': ' + d.days_in_stage + ' days in ' + d.stage + '.'; }, 'No deals at risk.');
    }
    if (feature === 'brief') {
      var Y = ctx.you || {}, firstItems = (Y.overdue || []).concat(Y.due_today || []).slice(0, 3);
      return tag + '**Do first**\n' + bullets(firstItems, function (x) { return x.title + (x.due && x.due < F.today ? ' (overdue since ' + x.due + ')' : ' (due today)') + (x.stuck_on ? '. Stuck on: ' + x.stuck_on : ''); }, 'Nothing overdue or due today. Get ahead on this week.') + '\n\n**Watch out**\n' + bullets(((F.pipeline || {}).at_risk || []).slice(0, 2), function (d) { return d.deal + ' has been in ' + d.stage + ' ' + d.days_in_stage + ' days.'; }, 'No deals slipping.') + '\n\n**Quick win**\n' + bullets((ctx.targets || []).slice(0, 1), function (x) { return 'Pitch ' + x.pitch + ' to ' + x.client + '. ' + x.reason + '.'; }, 'Check in with one past client today.');
    }
    if (feature === 'sales') return tag + '**What sells**\n' + bullets(Object.keys(S.average_value_by_service || {}), function (k) { return k + ': average won deal ' + money(S.average_value_by_service[k]) + '.'; }, 'Not enough won deals yet.') + '\n\n**Bundles that work**\n' + bullets((S.bought_together || []).slice(0, 3), function (p) { return p.share + '% of ' + p.bought + ' clients also bought ' + p.also_bought + ' (' + p.clients + ' clients).'; }, 'No repeat bundles yet.') + '\n\n**Who to pitch next**\n' + bullets((S.upsell_targets || []).slice(0, 5), function (x) { return x.client + ': ' + x.pitch + (x.package ? ' (' + x.package + ')' : '') + '. ' + x.reason + '.'; }, 'No clear targets yet.') + '\n\n**How to raise the sale**\n- Offer stills with every video shoot day; the crew is already there.\n- Quote social content as a monthly add-on when delivering a film.\n- Follow up within a day of delivery, while the client is happiest.\n\n_Confidence: ' + ((S.won_deals || 0) < 5 ? 'low, only ' + (S.won_deals || 0) + ' won deals so far' : 'medium') + '._';
    if (feature === 'pitch') { var T = ctx.target || {}; return tag + 'Subject: An idea for ' + T.client + '\n\nHi there,\n\nIt has been great working with you on ' + ((T.already_bought || [])[0] || 'your recent project') + '. ' + (T.reason ? T.reason + '. ' : '') + 'We would love to help with ' + T.pitch + (T.package ? ' too. Our ' + T.package + ' starts at ' + money(T.estimated_value) + (T.per === 'month' ? ' a month' : '') : '') + '.\n\nWould a 15-minute call next week work to talk it through?\n\n' + first(ctx.sender || 'The team'); }
    if (feature === 'caption') { var b = String(ctx.brief || '').replace(/\s+/g, ' ').trim(), pl = ctx.platform || 'Instagram'; var line = b ? b.charAt(0).toUpperCase() + b.slice(1).replace(/[.!]?$/, '.') : 'Something good is brewing at ' + ctx.client + '.'; return tag + (pl === 'TikTok' ? 'Wait for it. ' + line : pl === 'LinkedIn' ? line + ' Proud of the team behind this one.' : line + (pl === 'Instagram' ? '\n\n#' + String(ctx.client || 'local').replace(/[^A-Za-z0-9]/g, '') + ' #OKC #SmallBusiness' : '')); }
    if (feature === 'draft') { var X = ctx.context || {}; return tag + 'Subject: Following up' + (X.deal ? ' on ' + X.deal : '') + '\n\nHi ' + first(X.contact || 'there') + ',\n\nThanks again for your time. ' + (ctx.note || 'I wanted to check in and see if you had any questions.') + '\n\nWould Thursday or Friday work for a quick call?\n\n' + first(ctx.sender || 'The team'); }
    if (feature === 'team') return tag + bullets(ctx.team || [], function (p) { return '**' + p.name + '**: ' + p.studio_done + ' tasks finished' + (p.on_time_pct != null ? ', ' + p.on_time_pct + '% on time' : '') + '. ' + (p.studio_late ? p.studio_late + ' late now. ' : 'Nothing late. ') + (p.flags.indexOf('Overloaded') >= 0 ? 'Move one task to someone with room.' : p.flags.indexOf('Has room') >= 0 ? 'Has room for one more task this week.' : 'Workload looks steady.'); }) + '\n\n**Team overall**\n- Clear stuck items first; they block delivery dates.\n- Assign unassigned tasks to whoever shows "Has room".';
    if (feature === 'watch') return tag + '**Today: ' + (ctx.alerts || []).length + ' thing(s) need attention.**\n' + bullets(ctx.alerts || [], function (a) { return (a.level === 'high' ? '**' + a.area + '**' : a.area) + ': ' + a.text; }, 'All clear.');
    if (feature === 'test') return 'Connected (sample).';
    return tag;
  };

  /* Tiny, safe formatter: **bold**, _italic_, "- " bullets, line breaks. Escapes everything else. */
  C.format = function (text) {
    var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var inline = function (s) { return esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|\s)_([^_]+)_(?=\s|$|[.,])/g, '$1<i>$2</i>'); };
    var out = '', inList = false;
    String(text || '').split(/\r?\n/).forEach(function (line) {
      var m = /^\s*(?:[-*•]|\d+\.)\s+(.*)$/.exec(line), h = /^#{1,4}\s+(.*)$/.exec(line);
      if (m) { if (!inList) { out += '<ul>'; inList = true; } out += '<li>' + inline(m[1]) + '</li>'; return; }
      if (inList) { out += '</ul>'; inList = false; }
      if (h) out += '<p><b>' + inline(h[1]) + '</b></p>';
      else if (line.trim()) out += '<p>' + inline(line) + '</p>';
    });
    if (inList) out += '</ul>';
    return out;
  };

  root.LATM_AI_CORE = C;
})(typeof globalThis !== 'undefined' ? globalThis : this);
