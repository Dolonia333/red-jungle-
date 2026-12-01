/* Look At This Media · AI assistant screens in the command center.
   Ask · Coach · Sales coach · Team (owner) · Watch · Settings (owner).
   Exact numbers come from ai-core.js (the same code the server uses). The AI provider the owner picks
   writes the words: answers, briefs, the sales playbook, coaching notes, pitches and watch reports.
   team.js calls LATM_AI(ctx) once and routes #ai/<tab> here. */
window.LATM_AI = function (X) {
  var P = X.P, DB = X.DB, S = X.S, me = X.me, esc = P.esc, C = window.LATM_AI_CORE;
  function can(a, n) { return X.can(a, n); }
  function OWN() { return me.role === 'owner'; }
  function EDIT() { return can('ai', 'edit'); }
  var TABS = [['ask', 'Ask'], ['coach', 'Coach'], ['sales', 'Sales coach'], ['team', 'Team'], ['watch', 'Watch'], ['settings', 'Settings']];
  function tabs() { return TABS.filter(function (t) { return (t[0] !== 'team' && t[0] !== 'settings') || OWN(); }); }
  var ui = { tab: 'ask', chat: [], busy: false, teamDays: 14, keyStatus: null };
  var PROVIDERS = [['anthropic', 'Claude (Anthropic)'], ['openai', 'ChatGPT (OpenAI)'], ['google', 'Gemini (Google)'], ['openai_compatible', 'Other: OpenAI-compatible (OpenRouter, Groq, Mistral, your own server)']];
  var MODEL_HINTS = { anthropic: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'], openai: [], google: [], openai_compatible: [] };
  var MODEL_PH = { anthropic: 'claude-sonnet-5-5', openai: 'The model name from your OpenAI dashboard', google: 'The model name from Google AI Studio', openai_compatible: 'The model name your provider lists' };

  /* ---------- data ---------- */
  function cfg() { return (S.ai_config || [])[0] || null; }
  function D() {
    var crm = S.crm || P.crmCollect(S.crm_store, S.crm_records);
    return { today: P.today(), me: me, profiles: S.profiles, clients: S.clients, projects: S.projects, project_steps: S.project_steps, inquiries: S.inquiries, invoices: S.invoices, requests: S.requests, studio_events: S.studio_events, task_activity: S.task_activity, chat_messages: S.chat_messages, ai_insights: S.ai_insights, crm: crm };
  }
  function latest(kind, filter) { return (S.ai_insights || []).filter(function (i) { return i.kind === kind && (!filter || filter(i)); }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; })[0]; }
  function status() {
    var c = cfg();
    if (!P.live) return { kind: 'preview', text: 'Preview: answers are samples built from the sample data. In the live portal they come from the AI you connect.' };
    if (!c) return { kind: 'off', text: 'AI is not available to you.' };
    if (!c.enabled) return { kind: 'off', text: OWN() ? 'AI is off. Connect a provider in Settings, then turn it on.' : 'AI is off. The owner can turn it on.' };
    return { kind: 'on', text: 'Connected to ' + P.label(PROVIDERS, c.provider).split(' (')[0] + (c.model ? ' · ' + c.model : '') };
  }
  async function run(body) {
    try { return await DB.ai(body); }
    catch (e) { P.toast(e.aiMessage || (e.code === 'denied' ? 'You do not have access to that.' : P.friendly(e))); return null; }
  }
  function answer(res) {
    return '<div class="aitext">' + C.format(res.text) + '</div><div class="aimeta">' + (res.sample ? 'Sample answer · preview' : esc(res.model || '')) + (res.log_id ? '<span class="rate" role="group" aria-label="Was this useful?"><button type="button" class="btn quiet sm" data-ai-rate="1" data-log="' + res.log_id + '" aria-label="Useful">👍</button><button type="button" class="btn quiet sm" data-ai-rate="-1" data-log="' + res.log_id + '" aria-label="Not useful">👎</button></span>' : '') + '<button type="button" class="btn quiet sm" data-ai-copy>Copy</button></div>';
  }
  function money(n) { return P.money(n); }

  /* ---------- header ---------- */
  function header() {
    var st = status();
    return X.head('AI assistant', 'Ask about the business, get your daily brief, find upsells and see what needs attention. Numbers are exact; the AI explains them.', '')
      + '<p class="aistatus s-' + st.kind + '" role="status"><i aria-hidden="true"></i>' + esc(st.text) + (st.kind === 'off' && OWN() ? ' <a href="#ai/settings">Open Settings</a>' : '') + '</p>'
      + '<nav class="sbtabs" aria-label="AI views">' + tabs().map(function (t) { return '<a href="#ai/' + t[0] + '"' + (ui.tab === t[0] ? ' aria-current="page"' : '') + '>' + t[1] + '</a>'; }).join('') + '</nav>';
  }

  /* ---------- Ask ---------- */
  var CHIPS = ['What should I focus on today?', 'Which deals are at risk and why?', 'Who should we upsell next?', 'What changed this week?', 'Which leads are still waiting on a reply?'];
  function ask() {
    var chips = CHIPS.concat(OWN() ? ['How is the team doing?'] : []);
    return '<div class="card aichat"><div class="aithread" id="ai-thread" aria-live="polite">'
      + (ui.chat.length ? ui.chat.map(function (m) { return m.role === 'me' ? '<div class="aimsg me"><p>' + esc(m.text) + '</p></div>' : '<div class="aimsg ai">' + (m.res ? answer(m.res) : '<p class="muted">' + esc(m.text) + '</p>') + '</div>'; }).join('') : '<p class="muted">Ask anything about leads, deals, projects, tasks, clients or the team. It answers from your live data and only sees what your access allows.</p>')
      + (ui.busy ? '<div class="aimsg ai"><p class="muted thinking">Thinking…</p></div>' : '') + '</div>'
      + '<div class="aichips">' + chips.map(function (q) { return '<button type="button" class="btn ghost sm" data-ai-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join('') + '</div>'
      + '<form class="aiask" data-ai-ask><label class="sr" for="ai-q">Your question</label><textarea id="ai-q" name="q" rows="2" placeholder="Ask a question, e.g. What should we pitch to Acme Coffee next?"></textarea><button class="btn" type="submit"' + (ui.busy ? ' disabled' : '') + '>Ask</button></form>'
      + (ui.chat.length ? '<button type="button" class="linkbtn" data-ai-clear>Start a new conversation</button>' : '') + '</div>';
  }
  async function sendQ(q) {
    q = String(q || '').trim(); if (!q || ui.busy) return;
    var history = ui.chat.filter(function (m) { return m.res || m.role === 'me'; }).map(function (m) { return { role: m.role === 'me' ? 'me' : 'ai', text: m.role === 'me' ? m.text : m.res.text }; });
    ui.chat.push({ role: 'me', text: q }); ui.busy = true; X.route(); scrollThread();
    var res = await run({ feature: 'ask', question: q, history: history });
    ui.busy = false; ui.chat.push(res ? { role: 'ai', res: res } : { role: 'ai', text: 'No answer. ' + (cfg() && !cfg().enabled && P.live ? 'AI is turned off.' : 'Try again.') });
    X.route(); scrollThread(); var t = P.$('#ai-q'); if (t) t.focus();
  }
  function scrollThread() { var th = P.$('#ai-thread'); if (th) th.scrollTop = th.scrollHeight; }

  /* ---------- Coach ---------- */
  function coach() {
    var d = D(), mine = C.myDay(d, me.id), stats = C.team(d, 14).filter(function (p) { return p.id === me.id; })[0] || {};
    var brief = latest('brief', function (i) { return i.audience === me.id && P.localDay(i.created_at) === P.today(); });
    var list = function (a, f, none) { return a.length ? '<ul class="list">' + a.map(f).join('') + '</ul>' : X.empty(none); };
    return '<div class="grid two"><section class="card"><header><h2>Your brief</h2>' + (brief ? '<span class="muted">' + P.ago(brief.created_at) + '</span>' : '') + '</header>'
      + (brief ? '<div class="aitext">' + C.format(brief.body) + '</div>' : '<p class="muted">A short plan for your day: what to do first, what is slipping, and one quick win.</p>')
      + '<div class="btnrow"><button class="btn" type="button" data-ai-brief>' + (brief ? 'Refresh my brief' : 'Get my brief') + '</button></div></section>'
      + '<div class="stack"><section class="card"><header><h2>Today</h2><span class="muted">' + (mine.overdue.length + mine.due_today.length) + ' due</span></header>'
      + list(mine.overdue.concat(mine.due_today), function (x) { return '<li><span class="grow"><b style="white-space:normal">' + esc(x.title) + '</b><span>' + esc(x.kind) + (x.due < P.today() ? ' · overdue since ' + esc(P.date(x.due, true)) : ' · due today') + (x.stuck_on ? ' · stuck: ' + esc(x.stuck_on) : '') + '</span></span></li>'; }, 'Nothing overdue or due today.')
      + '</section><section class="card"><header><h2>Your last 14 days</h2><span class="muted">Only you and the owner see this</span></header><div class="minikpis">'
      + mk(stats.studio_done, 'tasks finished') + mk(stats.on_time_pct == null ? '—' : stats.on_time_pct + '%', 'on time') + mk(stats.studio_late, 'late now') + mk(stats.crm_tasks_done, 'CRM tasks done') + mk(stats.deals_won ? stats.deals_won + ' · ' + money(stats.value_won) : 0, 'deals won')
      + '</div>' + (stats.flags && stats.flags.length ? '<p class="muted">' + esc(stats.flags.join(' · ')) + '</p>' : '') + '</section></div></div>';
  }
  function mk(v, l) { return '<div class="mk"><b>' + esc(String(v == null ? 0 : v)) + '</b><span>' + esc(l) + '</span></div>'; }

  /* ---------- Sales coach ---------- */
  function sales() {
    var s = C.sales(D()), pb = latest('playbook'), nPb = (S.ai_insights || []).filter(function (i) { return i.kind === 'playbook'; }).length;
    var rateRows = function (m) { return Object.keys(m).map(function (k) { return '<tr><td>' + esc(k) + '</td><td class="num">' + m[k].won + '</td><td class="num">' + m[k].lost + '</td><td class="num">' + (m[k].win_rate == null ? '—' : m[k].win_rate + '%') + '</td><td class="num">' + money(m[k].value_won) + '</td></tr>'; }).join(''); };
    return '<div class="grid kpis">' + X.kpi(s.win_rate == null ? '—' : s.win_rate + '%', 'Win rate', '#ai/sales') + X.kpi(s.average_won_value ? money(s.average_won_value) : '—', 'Average won deal', '#ai/sales') + X.kpi(s.won_deals, 'Deals won so far', '#ai/sales') + X.kpi(s.average_days_to_close == null ? '—' : s.average_days_to_close + ' days', 'Lead to won', '#ai/sales') + '</div>'
      + '<section class="card" style="margin-top:14px"><header><h2>Who to pitch next</h2><span class="muted">From what similar clients bought</span></header>'
      + (s.upsell_targets.length ? '<div class="tablewrap flat" tabindex="0" role="region" aria-label="Who to pitch next"><table><thead><tr><th>Client</th><th>Offer</th><th>Why</th><th class="num">Value</th><th><span class="sr">Action</span></th></tr></thead><tbody>' + s.upsell_targets.slice(0, 8).map(function (t, i) {
          return '<tr><td><b style="font-weight:500">' + esc(t.client) + '</b><span class="sub">Has: ' + esc(t.already_bought.join(', ')) + '</span></td><td>' + esc(t.pitch) + (t.package ? '<span class="sub">' + esc(t.package) + '</span>' : '') + '</td><td>' + esc(t.reason) + (t.open_deals.length ? '<span class="sub">Already talking: ' + esc(t.open_deals.join(', ')) + '</span>' : '') + '</td><td class="num">' + (t.estimated_value ? money(t.estimated_value) + (t.per === 'month' ? '/mo' : '') : '—') + '</td><td><button class="btn ghost sm" type="button" data-ai-pitch="' + i + '">Draft pitch</button></td></tr>';
        }).join('') + '</tbody></table></div>' : X.empty('No upsell ideas yet.', ' They appear once a few clients have bought more than one thing.'))
      + '</section>'
      + '<div class="grid two" style="margin-top:14px"><section class="card"><header><h2>Sales playbook</h2><span class="muted">' + (pb ? 'Version ' + nPb + ' · ' + P.ago(pb.created_at) : 'Not written yet') + '</span></header>'
      + (pb ? '<div class="aitext">' + C.format(pb.body) + '</div>' : '<p class="muted">The AI studies your won and lost deals, what clients buy together and how you price, then writes a playbook. Each update builds on the last one, so it gets sharper as you sell more.</p>')
      + (EDIT() ? '<div class="btnrow"><button class="btn" type="button" data-ai-playbook>' + (pb ? 'Update the playbook' : 'Write the playbook') + '</button></div>' : '') + '</section>'
      + '<div class="stack"><section class="card"><header><h2>Bought together</h2></header>' + (s.bought_together.length ? '<ul class="list">' + s.bought_together.slice(0, 6).map(function (p) { return '<li><span class="grow"><b>' + esc(p.bought) + ' → ' + esc(p.also_bought) + '</b><span>' + p.share + '% of ' + esc(p.bought) + ' clients also bought it (' + p.clients + ')</span></span></li>'; }).join('') + '</ul>' : X.empty('No repeat clients yet.')) + '</section>'
      + '<section class="card"><header><h2>Win rate</h2></header><div class="tablewrap flat" tabindex="0" role="region" aria-label="Win rate"><table><thead><tr><th>By service</th><th class="num">Won</th><th class="num">Lost</th><th class="num">Rate</th><th class="num">Value</th></tr></thead><tbody>' + rateRows(s.win_rate_by_service) + '<tr class="subhead"><th colspan="5" scope="colgroup">By lead source</th></tr>' + rateRows(s.win_rate_by_source) + '</tbody></table></div></section></div></div>';
  }

  /* ---------- Team (owner) ---------- */
  function team() {
    if (!OWN()) return '<div class="card">' + X.empty('Only the owner sees team numbers.') + '</div>';
    var rows = C.team(D(), ui.teamDays), notes = latest('team');
    var pc = function (v) { return v == null ? '—' : v + '%'; };
    return '<div class="pagehead" style="margin:0 0 10px"><span class="muted">Work records in the portal only: tasks, CRM tasks, deals and updates. Each person sees their own numbers on Coach.</span><div class="who three" role="group" aria-label="Period">' + [7, 14, 30].map(function (n) { return '<button type="button" data-ai-days="' + n + '" aria-pressed="' + (ui.teamDays === n) + '">' + n + ' days</button>'; }).join('') + '</div></div>'
      + '<div class="tablewrap" tabindex="0" role="region" aria-label="Team numbers"><table class="aiteam"><thead><tr><th>Person</th><th class="num">Finished</th><th class="num">On time</th><th class="num">Avg days</th><th class="num">Late now</th><th class="num">Stuck</th><th class="num">CRM overdue</th><th class="num">Lead reply</th><th class="num">Won</th><th>Notes</th></tr></thead><tbody>'
      + rows.map(function (p) { return '<tr><td><span class="who-cell">' + X.avatar(X.person(p.id)) + '<b style="font-weight:500">' + esc(p.name) + '</b></span></td><td class="num">' + p.studio_done + '</td><td class="num">' + pc(p.on_time_pct) + '</td><td class="num">' + (p.avg_days_to_finish == null ? '—' : p.avg_days_to_finish) + '</td><td class="num">' + (p.studio_late ? '<b>' + p.studio_late + '</b>' : 0) + '</td><td class="num">' + (p.stuck.length ? '<b>' + p.stuck.length + '</b>' : 0) + '</td><td class="num">' + (p.crm_tasks_overdue ? '<b>' + p.crm_tasks_overdue + '</b>' : 0) + '</td><td class="num">' + (p.lead_reply_hours == null ? '—' : p.lead_reply_hours + 'h') + '</td><td class="num">' + (p.deals_won ? p.deals_won + ' · ' + money(p.value_won) : 0) + '</td><td>' + (p.flags.map(function (f) { return '<span class="badge ' + (/Overloaded|slipping|Missing/.test(f) ? 'hold' : /room/.test(f) ? 'ok' : 'line') + '">' + esc(f) + '</span>'; }).join(' ') || '<span class="muted">Steady</span>') + '</td></tr>'; }).join('')
      + '</tbody></table></div>'
      + '<section class="card" style="margin-top:14px"><header><h2>Coaching notes</h2><span class="muted">' + (notes ? P.ago(notes.created_at) : 'Private to you') + '</span></header>'
      + (notes ? '<div class="aitext">' + C.format(notes.body) + '</div>' : '<p class="muted">The AI reads these numbers and writes what each person did well, what is slipping, and one suggestion each, plus how to balance the work.</p>')
      + '<div class="btnrow"><button class="btn" type="button" data-ai-team>' + (notes ? 'Refresh coaching notes' : 'Write coaching notes') + '</button></div></section>';
  }

  /* ---------- Watch ---------- */
  function watch() {
    var alerts = C.watch(D()), reports = (S.ai_insights || []).filter(function (i) { return i.kind === 'watch'; }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });
    return '<div class="grid two"><section class="card"><header><h2>Needs attention now</h2><span class="muted">' + alerts.length + '</span></header>'
      + (alerts.length ? '<ul class="list">' + alerts.map(function (a) { return '<li><span class="badge ' + (a.level === 'high' ? 'alert' : 'hold') + '" style="min-width:64px;justify-content:center">' + esc(a.area) + '</span><span class="grow"><b style="white-space:normal;font-weight:400">' + esc(a.text) + '</b></span>' + (a.link ? '<a class="btn quiet sm" href="' + esc(a.link) + '">Open</a>' : '') + '</li>'; }).join('') + '</ul>' : X.empty('All clear.', ' Nothing is slipping right now.'))
      + '<div class="btnrow"><button class="btn ghost" type="button" data-ai-watch>Write a summary</button>' + (EDIT() ? '<button class="btn" type="button" data-ai-watch-post>Write and post to #ai</button>' : '') + '</div>'
      + '<div id="ai-watch-out"></div></section>'
      + '<section class="card"><header><h2>Watch reports</h2><span class="muted">' + (cfg() && cfg().watch_daily ? 'Daily report is on' : 'Daily report is off') + '</span></header>'
      + (reports.length ? '<ul class="list">' + reports.slice(0, 8).map(function (r) { return '<li><span class="grow"><b>' + esc(r.title || 'Watch report') + '</b><span>' + ((r.data && r.data.alerts) ? r.data.alerts.length + ' alerts · ' : '') + P.ago(r.created_at) + '</span></span><button class="btn quiet sm" type="button" data-ai-show="' + r.id + '">Read</button></li>'; }).join('') + '</ul>' : X.empty('No reports yet.', OWN() ? ' Turn on the daily report in Settings, or post one now.' : ''))
      + '</section></div>';
  }

  /* ---------- Settings (owner) ---------- */
  function settings() {
    if (!OWN()) return '<div class="card">' + X.empty('Only the owner can change AI settings.') + '</div>';
    var c = cfg() || {}, f = c.features || {}, ks = ui.keyStatus, prov = c.provider || 'anthropic';
    var month = P.today().slice(0, 8) + '01', logs = (S.ai_log || []).filter(function (l) { return P.localDay(l.created_at) >= month; });
    var used = logs.reduce(function (s, l) { return s + (l.input_tokens || 0) + (l.output_tokens || 0); }, 0);
    var byPerson = {}; logs.forEach(function (l) { var k = l.user_id || 'schedule'; byPerson[k] = byPerson[k] || { n: 0, tok: 0, err: 0 }; byPerson[k].n++; byPerson[k].tok += (l.input_tokens || 0) + (l.output_tokens || 0); if (!l.ok) byPerson[k].err++; });
    var feats = [['ask', 'Ask'], ['brief', 'Daily brief'], ['sales', 'Sales coach and pitches'], ['team', 'Team coaching notes'], ['watch', 'Watch reports'], ['drafts', 'Email drafts in the CRM']];
    return '<form class="card aiset" data-ai-settings>'
      + '<header><h2>Connect an AI</h2></header>'
      + '<label class="check"><input type="checkbox" name="enabled"' + (c.enabled ? ' checked' : '') + '> Turn AI on for the team</label>'
      + '<div class="formgrid">'
      + '<div class="field"><label for="ai-prov">Provider</label><select id="ai-prov" name="provider">' + PROVIDERS.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === prov ? ' selected' : '') + '>' + esc(p[1]) + '</option>'; }).join('') + '</select></div>'
      + '<div class="field"><label for="ai-model">Model</label><input id="ai-model" name="model" value="' + esc(c.model || '') + '" placeholder="' + esc(MODEL_PH[prov]) + '" list="ai-models" autocomplete="off"><datalist id="ai-models">' + (MODEL_HINTS[prov] || []).map(function (m) { return '<option value="' + m + '">'; }).join('') + '</datalist><span class="help">Use the exact model name from your provider. Test the connection after saving.</span></div>'
      + '<div class="field wide" id="ai-base-f"' + (prov === 'openai_compatible' ? '' : ' hidden') + '><label for="ai-base">Base URL</label><input id="ai-base" name="base_url" value="' + esc(c.base_url || '') + '" placeholder="https://openrouter.ai/api/v1"><span class="help">The address that ends before /chat/completions.</span></div>'
      + '<div class="field wide"><label for="ai-key">API key</label><div class="keyrow"><input id="ai-key" name="key" type="password" autocomplete="off" placeholder="' + (ks && ks.has_key ? 'Saved' + (ks.last4 ? ': ends in ' + esc(ks.last4) : '') + '. Paste a new key to replace it.' : 'Paste your API key') + '"><button class="btn ghost" type="button" data-ai-key="save">Save key</button>' + (ks && ks.has_key ? '<button class="btn quiet" type="button" data-ai-key="clear">Remove</button>' : '') + '</div><span class="help">Stored on the server. Nobody, including you, can read it back from the portal.</span></div>'
      + '<div class="field"><label for="ai-limit">Monthly limit (tokens)</label><input id="ai-limit" name="monthly_token_limit" type="number" min="0" step="100000" value="' + esc(c.monthly_token_limit || 0) + '"><span class="help">Used this month: ' + used.toLocaleString('en-US') + '. Work stops at the limit until next month. 0 means no limit.</span></div>'
      + '<div class="field"><span class="flabel">Daily watch report</span><label class="check"><input type="checkbox" name="watch_daily"' + (c.watch_daily ? ' checked' : '') + '> Post a report to #ai every weekday morning</label><span class="help">Needs the schedule from the setup guide.</span></div>'
      + '</div><fieldset class="aifeats"><legend>Features the team can use</legend>' + feats.map(function (x) { return '<label class="check"><input type="checkbox" name="f-' + x[0] + '"' + (f[x[0]] !== false ? ' checked' : '') + '> ' + x[1] + '</label>'; }).join('') + '</fieldset>'
      + '<div class="btnrow"><button class="btn" type="submit">Save settings</button><button class="btn ghost" type="button" data-ai-test>Test connection</button><span id="ai-test-out" class="muted" role="status"></span></div>'
      + '<p class="muted">Who can use it is set per person under Team and access (AI assistant: None, View or Edit). Team coaching notes and these settings are owner-only.</p></form>'
      + '<section class="card" style="margin-top:14px"><header><h2>Usage this month</h2><span class="muted">' + logs.length + ' requests</span></header>'
      + (logs.length ? '<div class="tablewrap flat"><table><thead><tr><th>Who</th><th class="num">Requests</th><th class="num">Tokens</th><th class="num">Failed</th></tr></thead><tbody>' + Object.keys(byPerson).map(function (k) { var u = k === 'schedule' ? { full_name: 'Daily schedule' } : X.person(k); return '<tr><td>' + esc(u.full_name || u.email || '') + '</td><td class="num">' + byPerson[k].n + '</td><td class="num">' + byPerson[k].tok.toLocaleString('en-US') + '</td><td class="num">' + byPerson[k].err + '</td></tr>'; }).join('') + '</tbody></table></div>' : X.empty('Nothing used yet this month.'))
      + ((S.ai_log || []).filter(function (l) { return !l.ok; }).length ? '<h3 class="drawer-sub">Recent problems</h3><ul class="list">' + (S.ai_log || []).filter(function (l) { return !l.ok; }).slice(-4).reverse().map(function (l) { return '<li><span class="grow"><b style="white-space:normal;font-weight:400">' + esc(l.error) + '</b><span>' + esc(l.feature) + ' · ' + P.ago(l.created_at) + '</span></span></li>'; }).join('') + '</ul>' : '')
      + '</section>';
  }

  /* ---------- drawers ---------- */
  function showText(title, res, extraFoot, onReady) {
    P.drawer(title, answer(res), extraFoot || '', function (d) { wireAnswer(d, res); if (onReady) onReady(d); });
  }
  function wireAnswer(root, res) {
    root.addEventListener('click', async function (e) {
      var a = e.target.closest('[data-ai-copy]'); if (a) { try { await navigator.clipboard.writeText(res.text.replace(/^_Sample answer[^\n]*\n\n/, '')); P.toast('Copied'); } catch (er) { P.toast('Copy is blocked here. Select the text instead.'); } }
    });
  }
  async function pitch(i) {
    var t = C.sales(D()).upsell_targets[i]; if (!t) return;
    P.toast('Drafting a pitch to ' + t.client + '…');
    var res = await run({ feature: 'pitch', target: { client: t.client, pitch: t.pitch } }); if (!res) return;
    showText('Pitch: ' + t.pitch + ' for ' + t.client, res, can('crm', 'edit') ? '<button class="btn" type="button" data-act="task">Add as a CRM task for me</button>' : '', function (d) {
      var b = d.querySelector('[data-act=task]'); if (!b) return;
      b.addEventListener('click', async function () { try { await X.addCrmTask({ title: 'Pitch ' + t.pitch + ' to ' + t.client, description: res.text, contact: t.client }); P.closeDrawer(); P.toast('Task added to your CRM tasks'); } catch (er) { X.fail(er); } });
    });
  }

  /* ---------- render + events ---------- */
  function render(sub) {
    if (sub && tabs().some(function (t) { return t[0] === sub; })) ui.tab = sub; else if (sub) ui.tab = 'ask';
    if (ui.tab === 'settings' && ui.keyStatus === null) { ui.keyStatus = false; DB.aiKeyStatus().then(function (k) { ui.keyStatus = k || { has_key: false }; if (X.curView() === 'ai') X.route(); }).catch(function () {}); }
    var body = ui.tab === 'ask' ? ask() : ui.tab === 'coach' ? coach() : ui.tab === 'sales' ? sales() : ui.tab === 'team' ? team() : ui.tab === 'watch' ? watch() : settings();
    return '<div class="aiview">' + header() + '<div class="aibody">' + body + '</div></div>';
  }
  function after() { scrollThread(); }

  document.addEventListener('submit', async function (e) {
    var f = e.target; if (!f.closest('.aiview')) return;
    if (f.matches('[data-ai-ask]')) { e.preventDefault(); var q = f.q.value; if (!q.trim()) { f.q.focus(); P.toast('Type a question first'); return; } f.q.value = ''; sendQ(q); }
    if (f.matches('[data-ai-settings]')) {
      e.preventDefault();
      var feats = {}; ['ask', 'brief', 'sales', 'team', 'watch', 'drafts'].forEach(function (k) { feats[k] = f['f-' + k].checked; });
      var patch = { enabled: f.enabled.checked, provider: f.provider.value, model: f.model.value.trim(), base_url: f.base_url ? f.base_url.value.trim() : '', monthly_token_limit: Math.max(0, parseInt(f.monthly_token_limit.value, 10) || 0), watch_daily: f.watch_daily.checked, features: feats };
      if (patch.enabled && !patch.model) { P.toast('Add a model name first'); f.model.focus(); return; }
      if (patch.provider === 'openai_compatible' && patch.enabled && !/^https?:\/\//.test(patch.base_url)) { P.toast('Add the base URL'); f.base_url.focus(); return; }
      try { await DB.update('ai_config', 1, patch); P.toast('AI settings saved'); X.refresh(); } catch (er) { X.fail(er); }
    }
  });
  document.addEventListener('keydown', function (e) { if (e.target.id === 'ai-q' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); var v = e.target.value; e.target.value = ''; sendQ(v); } });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'ai-prov') { var v = e.target.value, b = P.$('#ai-base-f'); if (b) b.hidden = v !== 'openai_compatible'; var m = P.$('#ai-model'); if (m) m.placeholder = MODEL_PH[v]; var dl = P.$('#ai-models'); if (dl) dl.innerHTML = (MODEL_HINTS[v] || []).map(function (x) { return '<option value="' + x + '">'; }).join(''); }
  });
  document.addEventListener('click', async function (e) {
    if (!e.target.closest('.aiview')) return;
    var a;
    if ((a = e.target.closest('[data-ai-q]'))) sendQ(a.dataset.aiQ);
    else if (e.target.closest('[data-ai-clear]')) { ui.chat = []; X.route(); }
    else if ((a = e.target.closest('[data-ai-rate]'))) { try { await DB.update('ai_log', a.dataset.log, { rating: +a.dataset.aiRate }); a.parentNode.innerHTML = '<span class="muted">Thanks</span>'; } catch (er) { X.fail(er); } }
    else if ((a = e.target.closest('[data-ai-copy]'))) { var txt = a.closest('.aimsg, .card'); var m = txt && txt.querySelector('.aitext'); try { await navigator.clipboard.writeText(m ? m.innerText : ''); P.toast('Copied'); } catch (er) { P.toast('Copy is blocked here. Select the text instead.'); } }
    else if (e.target.closest('[data-ai-brief]')) { a = e.target.closest('[data-ai-brief]'); a.disabled = true; a.textContent = 'Writing your brief…'; var r = await run({ feature: 'brief' }); if (r) { await X.refresh(); } else { a.disabled = false; a.textContent = 'Get my brief'; } }
    else if ((a = e.target.closest('[data-ai-pitch]'))) pitch(+a.dataset.aiPitch);
    else if ((a = e.target.closest('[data-ai-playbook]'))) { a.disabled = true; a.textContent = 'Studying your sales…'; var r2 = await run({ feature: 'sales', save: true }); if (r2) { P.toast('Playbook updated'); await X.refresh(); } else { a.disabled = false; a.textContent = 'Update the playbook'; } }
    else if ((a = e.target.closest('[data-ai-team]'))) { a.disabled = true; a.textContent = 'Writing notes…'; var r3 = await run({ feature: 'team', days: ui.teamDays }); if (r3) await X.refresh(); else { a.disabled = false; a.textContent = 'Write coaching notes'; } }
    else if ((a = e.target.closest('[data-ai-days]'))) { ui.teamDays = +a.dataset.aiDays; X.route(); }
    else if (e.target.closest('[data-ai-watch]') || e.target.closest('[data-ai-watch-post]')) {
      var post = !!e.target.closest('[data-ai-watch-post]'); a = e.target.closest('button'); a.disabled = true;
      var r4 = await run({ feature: 'watch', post: post }); a.disabled = false;
      if (r4) { if (post) { P.toast('Posted to #ai'); await X.refresh(); } else { var o = P.$('#ai-watch-out'); if (o) { o.innerHTML = '<div class="card inset">' + answer(r4) + '</div>'; } } }
    }
    else if ((a = e.target.closest('[data-ai-show]'))) { var ins = (S.ai_insights || []).filter(function (i) { return i.id === a.dataset.aiShow; })[0]; if (ins) P.drawer(ins.title || 'Report', '<div class="aitext">' + C.format(ins.body) + '</div>', ''); }
    else if ((a = e.target.closest('[data-ai-key]'))) {
      var inp = P.$('#ai-key'), clear = a.dataset.aiKey === 'clear';
      if (!clear && !inp.value.trim()) { inp.focus(); P.toast('Paste the key first'); return; }
      try { await DB.setAiKey(clear ? '' : inp.value.trim()); inp.value = ''; ui.keyStatus = await DB.aiKeyStatus(); P.toast(clear ? 'Key removed' : 'Key saved'); X.route(); } catch (er) { X.fail(er); }
    }
    else if (e.target.closest('[data-ai-test]')) {
      var out = P.$('#ai-test-out'); if (out) out.textContent = 'Testing…';
      try { var r5 = await DB.ai({ feature: 'test' }); if (out) out.textContent = r5.sample ? 'The preview cannot reach AI providers. In the live portal this checks your key and model.' : 'Connected: ' + (r5.model || '') + ' replied.'; }
      catch (er) { if (out) out.textContent = 'Not connected: ' + (er.aiMessage || P.friendly(er)); }
    }
  });

  return { render: render, after: after, brief: function () { return latest('brief', function (i) { return i.audience === me.id && P.localDay(i.created_at) === P.today(); }); }, run: run };
};
