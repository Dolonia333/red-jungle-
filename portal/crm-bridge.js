/* Look At This Media · CRM bridge.
   Runs before the CRM app (portal/crm). Signs the person in with the command center, checks their CRM access,
   loads the team's shared CRM data and hands it to the app as window.LATM_CRM.
   Busy lists (contacts, deals, tasks, meetings…) are kept one record per row in crm_records, so two people editing different
   records never overwrite each other; settings stay whole in crm_store. Saves are debounced and only send what changed,
   and teammates' changes arrive live, record by record. */
(function () {
  var resolveReady;
  window.LATM_READY = new Promise(function (r) { resolveReady = r; });

  /* Collections that start empty for a real business. Settings-type keys keep the CRM's starter content. */
  var SHARED_STARTERS = { packages: 1, products: 1, automations: 1, emailTemplates: 1 };
  var DATA_KEYS = { quotas: 1, contacts: 1, deals: 1, notes: 1, tasks: 1, submissions: 1, quotes: 1, companies: 1, meetings: 1, auditLog: 1, emailLog: 1, commissions: 1, notifications: 1, comments: 1, noteBoards: 1, noteBoardChat: 1, directNotes: 1, contactGroups: 1, contactGroupMap: 1, goals: 1, teamRoster: 1, webhooks: 1 };

  function stop(title, body) {
    document.getElementById('root').innerHTML = '<div style="font:15px/1.5 Inter,system-ui,sans-serif;max-width:520px;margin:12vh auto;padding:24px;text-align:center;color:#1B2A24">'
      + '<h1 style="font-size:24px;margin:0 0 8px">' + title + '</h1><p style="color:#67736C;margin:0 0 20px">' + body + '</p>'
      + '<a href="../team.html" style="display:inline-flex;min-height:44px;align-items:center;padding:0 18px;border-radius:999px;background:#1D1D1F;color:#F5F5F7;text-decoration:none">Back to the command center</a></div>';
  }

  /* Small save indicator, bottom left */
  var pill;
  function status(text, sticky) {
    if (!pill) {
      pill = document.createElement('div'); pill.setAttribute('role', 'status');
      /* top centre: clear of the menu, the profile and the phone tab bar */
      pill.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:' + (matchMedia('(max-width: 768px)').matches ? '60px' : '12px') + ';z-index:2000;font:500 12px/1 Inter,system-ui,sans-serif;padding:8px 12px;border-radius:999px;background:#1B2A24;color:#F6F4EE;opacity:0;transition:opacity .2s;pointer-events:none';
      document.body.appendChild(pill);
    }
    pill.textContent = text; pill.style.opacity = '1';
    clearTimeout(pill._t); if (!sticky) pill._t = setTimeout(function () { pill.style.opacity = '0'; }, 1800);
  }

  /* Demo: sample dates move to around today and sample owners become the sample team. */
  function demoShift(key, init, me, team) {
    if (!Array.isArray(init)) return init;
    var base = new Date('2026-03-20T12:00:00'), now = new Date(); now.setHours(12, 0, 0, 0);
    var off = Math.round((now - base) / 864e5);
    function sh(v) { if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(v)) return v; var d = new Date(v.slice(0, 10) + 'T12:00:00'); d.setDate(d.getDate() + off); return d.toISOString().slice(0, 10) + v.slice(10); }
    var other = (team.filter(function (u) { return u.id !== me.id; })[0] || {}).full_name || 'Sam Rivera';
    var names = { 'John Doe': me.full_name, 'Jane Smith': other };
    return JSON.parse(JSON.stringify(init)).map(function (r) {
      ['due', 'date', 'closeDate', 'lastContact', 'createdAt', 'submittedAt'].forEach(function (f) { if (r[f]) r[f] = sh(r[f]); });
      if (r.assignee && names[r.assignee]) r.assignee = names[r.assignee];
      if (r.createdBy && names[r.createdBy]) r.createdBy = names[r.createdBy];
      return r;
    });
  }

  Portal.ready(async function () {
    var P = Portal, DB = P.DB;
    var me = await P.guard(['owner', 'team']); if (!me) return;
    if (!P.can(me, 'crm')) { stop('You do not have access to the CRM.', 'Ask the owner to turn it on for you under Team and access.'); return; }
    if (/^#\/portal\//.test(location.hash)) { stop('Quote links are not public yet.', 'Clients see quotes in their own portal for now.'); return; }

    var rows, recs, team;
    try {
      rows = await DB.list('crm_store'); recs = await DB.list('crm_records');
      team = (await DB.list('profiles')).filter(function (u) { return u.role !== 'client' && u.active !== false; });
      /* one time: whole lists from before move into one row per record */
      if (P.can(me, 'crm', 'edit')) { var added = await P.crmMigrate(DB, rows, recs); if (added) { recs = recs.concat(added); rows = await DB.list('crm_store'); } }
    } catch (e) { stop('The CRM could not load.', P.friendly(e)); return; }

    var map = {}, sent = {}, listeners = {}, timers = {}, pending = {}, canEdit = P.can(me, 'crm', 'edit');
    /* tells update.js not to reload while a change is waiting to save */
    try { Object.defineProperty(window, 'LATM_DIRTY', { configurable: true, get: function () { return Object.keys(timers).some(function (k) { return timers[k]; }) || Object.keys(inflight || {}).length > 0; } }); } catch (e) {}
    /* what the command center knows, for the CRM's proposal and client panels (only what this person may see) */
    var CC = { proposals: [], clients: [], projects: [], invoices: [], deliverables: [], project_steps: [] };
    try {
      var want = [['proposals', 'leads'], ['clients', 'clients'], ['projects', 'projects'], ['invoices', 'invoices'], ['deliverables', 'deliveries'], ['project_steps', 'projects']];
      var got = await Promise.all(want.map(function (w) { return P.can(me, w[1]) ? DB.list(w[0]).catch(function () { return []; }) : Promise.resolve([]); }));
      want.forEach(function (w, i) { CC[w[0]] = got[i] || []; });
    } catch (e) { /* panels stay empty */ }
    function lc(x) { return String(x || '').trim().toLowerCase(); }
    function clientFor(email, name) { var e = lc(email), n = lc(name); return CC.clients.filter(function (c) { return (e && lc(c.email) === e) || (n && (lc(c.contact_name) === n || lc(c.name) === n)); })[0] || null; }
    /* save everything still waiting (before leaving for the command center) */
    function flush() {
      Object.keys(timers).forEach(function (k) { if (timers[k] && pending[k]) { clearTimeout(timers[k]); timers[k] = null; pending[k](); } });
      return Promise.all(Object.keys(inflight).map(function (k) { return inflight[k]; }));
    }
    var inflight = {};
    var W = P.crmWriter(DB), REC = P.CRM_RECORD_KEYS, collected = P.crmCollect(rows, recs);
    Object.keys(collected).forEach(function (k) { map[k] = collected[k]; sent[k] = JSON.stringify(collected[k]); if (REC[k]) W.seed(k, collected[k]); });
    /* the email history on contacts comes from Gmail (crm-mail logs emails with CRM contacts), not from the CRM itself */
    var mailRows = [], gmail = { connected: false };
    try { mailRows = await DB.list('crm_email_log'); } catch (e) { mailRows = []; }
    try { gmail = (await DB.gmailStatus()) || { connected: false }; } catch (e) { gmail = { connected: false }; }
    function mailLog() {
      var cs = map.contacts || [];
      return mailRows.slice().sort(function (a, b) { return a.sent_at < b.sent_at ? 1 : -1; }).map(function (r, i) {
        var c = cs.filter(function (x) { return lc(x.email) === lc(r.contact_email); })[0] || {};
        return { id: 900000 + i, to: c.name || r.contact_name || r.contact_email, toEmail: r.contact_email, contactId: c.id != null ? c.id : -1, subject: (r.direction === 'in' ? 'Received: ' : '') + r.subject, sentAt: r.sent_at, opens: [], clicks: 0, tracked: false, body: r.snippet, direction: r.direction };
      });
    }
    map.emailLog = mailLog(); sent.emailLog = JSON.stringify(map.emailLog);

    window.LATM_ME = me;
    window.LATM_TEAM = team;
    var CRMCFG = (window.LATM_PORTAL || {}).crm || {};
    window.LATM_CRM = {
      live: P.live,
      /* which CRM features show here (crm-app/src/lib/features.ts); site.config.json "crm" */
      features: Object.assign({ edition: 'studio' }, CRMCFG),
      canEdit: canEdit,
      /* in the live portal automations run on the server for everyone (crm-mail, every 5 minutes); in the preview they run here */
      automationsOnServer: !!P.live,
      gmail: function () { return gmail; },
      /* Send from the person's own Gmail (Settings → Gmail). Returns { ok } or { message } when it cannot. */
      sendEmail: async function (m) {
        if (!canEdit) return { message: 'Sending needs Edit on the CRM.' };
        if (!gmail.connected) return { message: 'Connect Gmail in Settings first, or use your mail app.', needsGmail: true };
        try {
          await DB.gmail('send', { to: m.to, subject: m.subject, body: m.body, contact_name: m.contactName || '' });
          mailRows.push({ id: 'local-' + Date.now(), direction: 'out', contact_email: String(m.to).toLowerCase(), contact_name: m.contactName || '', subject: m.subject, snippet: String(m.body || '').replace(/\s+/g, ' ').slice(0, 200), sent_at: new Date().toISOString() });
          map.emailLog = mailLog(); (listeners.emailLog || []).forEach(function (cb) { cb(map.emailLog); });
          return { ok: true };
        } catch (er) { return { message: er.message || P.friendly(er) }; }
      },
      get: function (key, init) {
        if (key in map) return map[key];
        if (P.live && DATA_KEYS[key]) return Array.isArray(init) ? [] : (init && typeof init === 'object' ? {} : init);
        /* the command center reads these too (proposals use the packages), so the starter set is saved the first time */
        if (P.live && SHARED_STARTERS[key] && canEdit && init != null) setTimeout(function () { if (!(key in map)) window.LATM_CRM.set(key, init); }, 0);
        return P.live ? init : demoShift(key, init, me, team);
      },
      set: function (key, value) {
        map[key] = value;
        if (key === 'emailLog') return; /* comes from Gmail */
        if (!canEdit) { status('View only: changes are not saved'); return; }
        var json = JSON.stringify(value); if (json === sent[key]) return;
        clearTimeout(timers[key]); status('Saving…', true);
        pending[key] = function () {
          /* busy lists save only the records that changed; settings save whole */
          var p = (async function () { try { if (REC[key]) await W.save(key, value); else await DB.kvSet('crm_store', key, value); sent[key] = json; status('Saved'); } catch (e) { status('Not saved. ' + P.friendly(e), true); } })();
          inflight[key] = p; p.then(function () { if (inflight[key] === p) delete inflight[key]; });
          return p;
        };
        timers[key] = setTimeout(function () { timers[key] = null; pending[key](); }, 500);
      },
      subscribe: function (key, cb) {
        (listeners[key] = listeners[key] || []).push(cb);
        return function () { listeners[key] = (listeners[key] || []).filter(function (f) { return f !== cb; }); };
      },
      /* A teammate note from the CRM lands in their My Day */
      sendNote: async function (toName, text, related) {
        var to = team.filter(function (u) { return (u.full_name || u.email) === toName; })[0];
        if (!to || to.id === me.id) return;
        try { await DB.insert('planner_notes', { from_id: me.id, to_id: to.id, body: text, related: related || '', read: false }); status('Note sent to ' + toName + "'s My Day"); }
        catch (e) { status('Note not sent: ' + P.friendly(e)); }
      },
      /* One quoting system: a quote started in the CRM becomes a draft in the command center's Proposals
         (price it, send the link, the client signs and pays the deposit there). Opens it for review. */
      newProposal: async function (q) {
        if (!P.can(me, 'leads', 'edit')) return { message: 'Proposals need Edit on Leads. Ask the owner, or have someone with access make it.' };
        try {
          var items = (q.items || []).filter(function (x) { return x && x.label; });
          if (!items.length) {
            var pk = (map.packages || []).filter(function (k) { return q.service && lc(k.name) === lc(q.service); })[0];
            items = pk ? (pk.lineItems || []).filter(function (l) { return l.included !== false; }).map(function (l) { return { label: l.name, amount: Number(l.price) || 0 }; }) : [];
            if (!items.length) items = [{ label: q.title || 'Project', amount: Number(q.value) || 0 }];
          }
          var n = 1000; CC.proposals.concat(await DB.list('proposals')).forEach(function (p) { var m = /(\d+)$/.exec(p.number || ''); if (m) n = Math.max(n, +m[1]); });
          var biz = ((await DB.list('biz_settings').catch(function () { return []; })) || [])[0] || {};
          var leads = P.can(me, 'leads') ? await DB.list('inquiries') : [], e = lc(q.email);
          var lead = leads.filter(function (x) { return ['won', 'lost'].indexOf(x.status) < 0 && ((e && lc(x.email) === e) || lc(x.name) === lc(q.contact)); })[0];
          var c = clientFor(q.email, q.contact);
          var row = await DB.insert('proposals', { number: 'P-' + (n + 1), status: 'draft', title: q.title || 'Proposal', service: q.service || '', contact_name: q.contact || '', contact_email: q.email || '', company: q.company || '',
            items: items, total: Math.round(items.reduce(function (s2, x) { return s2 + (Number(x.amount) || 0); }, 0) * 100) / 100, deposit_pct: biz.deposit_pct != null ? biz.deposit_pct : 50,
            valid_until: P.addDays(P.today(), 14), terms: '', notes: 'Started in the CRM.' + (q.note ? '\n' + q.note : ''), inquiry_id: lead ? lead.id : null, client_id: c ? c.id : null });
          status('Draft ' + row.number + ' made. Opening Proposals…', true);
          await flush();
          location.href = '../team.html#proposals/' + row.id;
          return { number: row.number };
        } catch (er) { return { message: 'The proposal was not made: ' + P.friendly(er) }; }
      },
      proposalsFor: function (email, name) {
        var e = lc(email), n = lc(name), st = { draft: 'Draft', sent: 'Sent', signed: 'Signed', declined: 'Declined' };
        return CC.proposals.filter(function (p) { return (e && lc(p.contact_email) === e) || (n && lc(p.contact_name) === n); })
          .map(function (p) { return { number: p.number, title: p.title, status: st[p.status] || p.status, total: Number(p.total) || 0, url: '../team.html#proposals/' + p.id }; });
      },
      /* The same person as a client in the command center: their projects, money and deliveries */
      clientSummary: function (email, name) {
        var c = clientFor(email, name); if (!c) return null;
        var stages = { booked: 'Booked', shoot: 'Shoot day', editing: 'Editing', review: 'In review', delivered: 'Delivered' };
        var inv = CC.invoices.filter(function (i) { return i.client_id === c.id; });
        return { client: c.name, url: '../team.html#clients/' + c.id,
          projects: CC.projects.filter(function (p) { return p.client_id === c.id; }).map(function (p) { return { title: p.title, stage: stages[p.stage] || p.stage, url: '../team.html#projects/' + p.id }; }),
          open: inv.filter(function (i) { return i.status === 'sent'; }).reduce(function (s2, i) { return s2 + Number(i.amount || 0); }, 0),
          paid: inv.filter(function (i) { return i.status === 'paid'; }).reduce(function (s2, i) { return s2 + Number(i.amount || 0); }, 0),
          deliveries: CC.deliverables.filter(function (d) { return d.client_id === c.id; }).length };
      },
      /* A booked deal's project, as the Studio Board sees it: stage, steps done, and what's next (and who has it) */
      projectProgress: function (projectId) {
        var p = CC.projects.filter(function (x) { return x.id === projectId; })[0]; if (!p) return null;
        var stages = { booked: 'Booked', shoot: 'Shoot day', editing: 'Editing', review: 'In review', delivered: 'Delivered' };
        var steps = CC.project_steps.filter(function (st) { return st.project_id === p.id; }).sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); });
        var open = steps.filter(function (st) { return st.status !== 'done'; }), nx = open[0] || null;
        var who = nx && nx.assignee_id ? ((window.LATM_TEAM || []).filter(function (u) { return u.id === nx.assignee_id; })[0] || {}).full_name : '';
        return { title: p.title, stage: stages[p.stage] || p.stage, delivered: p.stage === 'delivered', done: steps.length - open.length, total: steps.length,
          next: nx ? { title: nx.title, who: who || '', due: nx.due || '', stuck: nx.status === 'blocked' } : null, due: p.due_date || '', url: '../team.html#projects/' + p.id };
      },
      /* Won deal: start the project in the command center (client found by name or email, else created) */
      onDealWon: async function (d) {
        if (!P.can(me, 'projects', 'edit')) return { message: 'Deal won. Ask someone with Projects access to start the project.' };
        try {
          var clients = await DB.list('clients'), key = (d.company || d.contact || '').toLowerCase();
          var c = clients.filter(function (x) { return (d.email && x.email && x.email.toLowerCase() === d.email.toLowerCase()) || x.name.toLowerCase() === key; })[0];
          if (!c) {
            if (!P.can(me, 'clients', 'edit')) return { message: 'Deal won. A new client needs to be added before the project can start.' };
            c = await DB.insert('clients', { name: d.company || d.contact, contact_name: d.contact, email: d.email || null, phone: d.phone || null });
          }
          var t = ((d.service || '') + ' ' + d.title).toLowerCase();
          var svc = /video|film|production/.test(t) ? 'Media Production' : /photo|headshot|portrait/.test(t) ? 'Photography' : /podcast/.test(t) ? 'Podcasts' : /social|content day/.test(t) ? 'Social Media' : /brand|identity/.test(t) ? 'Brand Strategy' : null;
          /* the lead this deal came from (by email, else name) is marked won, and linked to the project */
          var leads = P.can(me, 'leads') ? await DB.list('inquiries') : [], em = (d.email || '').toLowerCase();
          var lead = leads.filter(function (q) { return ['won', 'lost'].indexOf(q.status) < 0 && ((em && (q.email || '').toLowerCase() === em) || q.name === d.contact); })[0];
          /* already started (for example, its proposal was signed)? link to it instead of starting a second one */
          var same = (await DB.list('projects')).filter(function (p) { return p.client_id === c.id && p.stage !== 'delivered' && (p.title || '').toLowerCase() === (d.title || '').toLowerCase(); })[0];
          var proj = same || await DB.insert('projects', { client_id: c.id, title: d.title, service: svc, stage: 'booked', value: d.value || null, inquiry_id: lead ? lead.id : null });
          var n = 0; if (!same) { try { if (proj) n = await P.addStandardSteps(proj); } catch (e) {} }
          if (lead && P.can(me, 'leads', 'edit')) { try { await DB.update('inquiries', lead.id, { status: 'won' }); } catch (e) {} }
          var nx = same ? '' : await P.nexusAutoFolders(me, proj, c.name);
          var msg = same ? 'Deal won. It is linked to the project "' + proj.title + '" that was already started.' : 'Project "' + d.title + '" started in the command center' + (n ? ' with ' + n + ' steps to assign' : '') + (lead ? '. The lead is marked won.' : '');
          return { projectId: proj && proj.id, message: msg + (nx && !/\.$/.test(msg) ? '.' : '') + nx };
        } catch (e) { return { message: 'Deal won, but the project was not created: ' + P.friendly(e) }; }
      },
      /* The command center's AI (whichever provider the owner connected). Null when this person has no AI access. */
      ai: P.can(me, 'ai') ? async function (body) {
        try { var r = await DB.ai(body); return { text: r.text, sample: !!r.sample, model: r.model || '' }; }
        catch (e) { return { error: e.aiMessage || P.friendly(e) }; }
      } : null,
      shareToChat: async function (text) {
        try {
          var ch = (await DB.list('chat_channels')).filter(function (c) { return c.name === 'general'; })[0];
          if (!ch) throw new Error('No #general channel');
          await DB.insert('chat_messages', { channel_id: ch.id, user_id: me.id, body: text });
          status('Shared to #general');
        } catch (e) { status('Could not share: ' + P.friendly(e)); }
      }
    };

    /* Teammates' changes arrive live. A list you are still saving is left alone. */
    function push(key, value) { map[key] = value; sent[key] = JSON.stringify(value); (listeners[key] || []).forEach(function (cb) { cb(value); }); }
    DB.watch('crm_store', function (pl) {
      var n = pl.new; if (!n || !n.key || REC[n.key] || timers[n.key] || inflight[n.key]) return;
      if (JSON.stringify(n.value) === sent[n.key]) return;
      push(n.key, n.value);
    });
    DB.watch('crm_email_log', function (pl) { if (pl.new && pl.new.id && !mailRows.some(function (r) { return r.id === pl.new.id; })) { mailRows.push(pl.new); map.emailLog = mailLog(); (listeners.emailLog || []).forEach(function (cb) { cb(map.emailLog); }); } });
    /* one record changed: merge it into its list (added, changed or removed) */
    DB.watch('crm_records', function (pl) {
      var n = pl.new && pl.new.key ? pl.new : null, o = pl.old && pl.old.key ? pl.old : null, key = (n || o || {}).key;
      if (!key || !REC[key] || timers[key] || inflight[key]) return;
      var list = (map[key] || []).slice(), id = (n || o).rec_id, at = -1;
      list.forEach(function (x, i) { if (String(x && x.id != null ? x.id : 'i' + i) === id) at = i; });
      if (pl.eventType === 'DELETE' || !n) { if (at < 0) return; list.splice(at, 1); }
      else if (at >= 0) { if (JSON.stringify(list[at]) === JSON.stringify(n.data)) return; list[at] = n.data; }
      else list.push(n.data);
      W.seed(key, list); push(key, list);
    });
    if (!canEdit) setTimeout(function () { status('View only: you can look but not change anything', true); }, 800);
    resolveReady();
  });
})();
