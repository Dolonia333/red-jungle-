/* Look At This Media · Files and drives (command center, #files). What Nexus reports from the studio's computers:
   editing projects and their folders, who has which project checked out, drives, backups and the weekly report.
   People with Edit on Files can ask the studio computer (the always-on PC with the NAS) to make project folders, check a
   project out or in for someone, make delivery copies, tick a checklist step or change a due date. Requests wait in
   nexus_commands until that computer picks them up (about every 30 seconds); nothing here reaches into a computer.
   The owner connects computers under Computers. Rows: nexus_* (schema.sql). */
window.LATM_NEXUS = function (X) {
  var P = X.P, DB = X.DB, S = X.S, me = X.me, esc = P.esc;
  var OWNER = me.role === 'owner';
  function can(n) { return X.can('files', n); }
  var TABS = [['projects', 'Projects'], ['checkouts', 'Check-outs'], ['drives', 'Drives and backups'], ['requests', 'Requests'], ['computers', 'Computers']];
  var KIND = { create_project: 'Make project folders', checkout: 'Check out', checkin: 'Check in', deliver: 'Make delivery copies', mark_delivered: 'Mark delivered',
               checklist_toggle: 'Checklist step', set_due: 'Change due date', link_portal: 'Link to a portal project' };
  var STATUS = { queued: ['hold', 'Waiting'], running: ['hold', 'Running'], done: ['ok', 'Done'], failed: ['alert', 'Could not finish'], cancelled: ['line', 'Cancelled'] };

  /* ---------- data ---------- */
  function devices() { return (S.nexus_devices || []).filter(function (d) { return !d.revoked_at; }); }
  function studio() { return P.nexusStudio(S.nexus_devices); }
  function online(d) { return P.nexusOnline(d); }
  function projects() { return (S.nexus_projects || []).slice().sort(function (a, b) { return (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || ((a.due || '9') < (b.due || '9') ? -1 : 1); }); }
  function nproj(id) { return (S.nexus_projects || []).filter(function (n) { return n.id === id; })[0]; }
  function cmds() { return (S.nexus_commands || []).slice().sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; }); }
  function pending(kind, test) { return cmds().filter(function (c) { return c.kind === kind && (c.status === 'queued' || c.status === 'running') && (!test || test(c)); }); }
  function templates() { var d = studio(); return ((d && d.info) || {}).templates || []; }
  function portalProject(id) { return (S.projects || []).filter(function (p) { return p.id === id; })[0]; }
  function clientName(id) { return ((S.clients || []).filter(function (c) { return c.id === id; })[0] || {}).name || ''; }
  function people() {
    var n = {}; (S.profiles || []).forEach(function (u) { if (u.role !== 'client' && u.active !== false && u.full_name) n[u.full_name] = 1; });
    (S.nexus_projects || []).forEach(function (p) { (p.team || []).forEach(function (x) { if (x) n[x] = 1; }); });
    return Object.keys(n).sort();
  }
  function gb(b) { return b == null ? '' : b >= 1e12 ? (b / 1e12).toFixed(1).replace(/\.0$/, '') + ' TB' : Math.round(b / 1e9) + ' GB'; }
  function when(s) { if (!s) return ''; var t = String(s).replace(' ', 'T'); var d = new Date(t.length <= 16 ? t + ':00' : t); return isNaN(d) ? String(s) : P.ago(d.toISOString()); }
  function fail(e) { P.toast(e && e.code === 'rejected' && e.message ? e.message : P.friendly(e)); }

  /* Ask the studio computer to do something */
  async function ask(kind, args, portalId, done) {
    var d = studio();
    if (!d) { P.toast('No studio computer is connected yet. The owner connects one under Files and drives › Computers.'); return null; }
    try {
      var row = await DB.insert('nexus_commands', { kind: kind, args: args, portal_project_id: portalId || null });
      P.toast(online(d) ? 'Sent to ' + d.name + '. It usually starts within a minute.' : d.name + ' is offline. It will do this when it is back.');
      if (done) done(row);
      await X.refresh();
      return row;
    } catch (e) { fail(e); return null; }
  }

  /* ---------- page ---------- */
  function banner() {
    var d = studio();
    if (!d) return '<div class="card nx-banner"><b>No studio computer connected.</b> ' + (OWNER ? '<a href="#files/computers">Connect the studio PC</a> so requests from here have somewhere to run.' : 'Ask the owner to connect the studio PC in Files and drives › Computers.') + '</div>';
    if (!online(d)) return '<div class="card nx-banner"><b>' + esc(d.name) + ' is offline</b> (last seen ' + esc(d.last_seen ? P.ago(d.last_seen).toLowerCase() : 'never') + '). Requests wait until it is back. What you see below is from its last report.</div>';
    return '<p class="muted small nx-online"><span class="dot ok" aria-hidden="true"></span>' + esc(d.name) + ' is online and runs requests' + (d.last_error ? ' · last problem: ' + esc(d.last_error) : '') + '.</p>';
  }
  function render(sub) {
    var tabsOk = TABS.filter(function (t) { return t[0] !== 'computers' || OWNER; });
    var tab = tabsOk.some(function (t) { return t[0] === sub; }) ? sub : 'projects';
    var failed = cmds().filter(function (c) { return c.status === 'failed' && c.requested_by === me.id && Date.now() - new Date(c.done_at || c.created_at).getTime() < 864e5; }).length;
    var head = X.head('Files and drives', 'Editing projects, check-outs, drives and backups, as Nexus reports them from the studio computers.' + (can('edit') ? ' Ask the studio PC to make folders, check projects out or in, or make delivery copies.' : ''),
      can('edit') && tab === 'projects' ? '<button class="btn" type="button" data-nx="new">Make project folders</button>' : '');
    var tabs = '<nav class="sbtabs" aria-label="Files and drives">' + tabsOk.map(function (t) { return '<a href="#files/' + t[0] + '"' + (t[0] === tab ? ' aria-current="page"' : '') + '>' + t[1] + (t[0] === 'requests' && failed ? ' <span class="count" aria-label="' + failed + ' could not finish">' + failed + '</span>' : '') + '</a>'; }).join('') + '</nav>';
    var body = tab === 'checkouts' ? checkoutsView() : tab === 'drives' ? drivesView() : tab === 'requests' ? requestsView() : tab === 'computers' ? computersView() : projectsView();
    return head + tabs + banner() + '<div class="nexus" data-tab="' + tab + '">' + body + '</div>';
  }

  function progress(p) { var cl = p.checklist || [], n = cl.filter(function (c) { return c.done; }).length; return cl.length ? n + ' of ' + cl.length : ''; }
  function projectsView() {
    var list = projects(), wait = pending('create_project');
    var rows = list.map(function (p) {
      var pp = p.portal_project_id && portalProject(p.portal_project_id), late = p.status === 'active' && p.due && p.due < P.today();
      return '<tr class="rowlink" tabindex="0" data-nx-open="' + esc(p.id) + '"><td><b>' + esc(p.title || p.name) + '</b><span class="muted small block">' + esc(p.client || '') + (p.template_name ? ' · ' + esc(p.template_name) : '') + '</span></td>'
        + '<td>' + P.badge(p.status === 'active' ? 'editing' : p.status === 'delivered' ? 'delivered' : 'lost', p.status === 'active' ? 'Active' : p.status === 'delivered' ? 'Delivered' : 'Archived') + '</td>'
        + '<td>' + (p.due ? (late ? '<b>Late</b> · ' : '') + esc(P.date(p.due)) : '<span class="muted">—</span>') + '</td><td>' + esc(progress(p)) + '</td>'
        + '<td class="nx-where">' + esc(p.where_short || '') + (p.here_on ? '<span class="muted small block">On ' + esc(p.here_on) + '</span>' : '<span class="muted small block">Not on a connected computer right now</span>') + '</td>'
        + '<td>' + (pp ? '<a href="#projects/' + esc(pp.id) + '">' + esc(pp.title) + '</a>' : '<span class="muted">Not linked</span>') + '</td></tr>';
    }).join('');
    return (wait.length ? '<div class="card nx-wait"><b>Being made:</b> ' + wait.map(function (c) { return esc((c.args || {}).title || 'a project') + ' <span class="muted">(' + esc(STATUS[c.status][1].toLowerCase()) + ', asked by ' + esc(c.requested_name) + ')</span>'; }).join(', ') + '</div>' : '')
      + '<div class="card">' + (list.length ? '<div class="tablewrap"><table><thead><tr><th scope="col">Project</th><th scope="col">Status</th><th scope="col">Due</th><th scope="col">Checklist</th><th scope="col">Folder</th><th scope="col">Portal project</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : X.empty('No Nexus projects yet.', can('edit') ? ' Make project folders here, or in Nexus on any connected computer.' : ' They show up here once Nexus makes project folders.')) + '</div>';
  }

  function checkoutsView() {
    var list = (S.nexus_checkouts || []).slice().sort(function (a, b) { return (b.is_out ? 1 : 0) - (a.is_out ? 1 : 0) || a.name.localeCompare(b.name); });
    return '<p class="muted">An editing project is checked out to one person at a time, so two people never save over each other. Checking out here marks it as theirs; they open it on their own computer.</p>'
      + '<div class="card">' + (list.length ? '<ul class="list">' + list.map(function (c) {
        var busy = pending('checkout', function (x) { return x.args && x.args.key === c.key; }).concat(pending('checkin', function (x) { return x.args && x.args.key === c.key; }))[0];
        return '<li><span class="grow"><b>' + esc(c.name) + '</b><span>' + esc(c.editor || '') + (c.where_short ? ' · ' + esc(c.where_short) : '') + '</span>'
          + (c.is_out ? '<span>Checked out by <b>' + esc(c.who) + '</b>' + (c.machine ? ' on ' + esc(c.machine) : '') + (c.since ? ', ' + esc(when(c.since).toLowerCase()) : '') + '</span>' : '<span>Available</span>')
          + (c.clash ? '<span class="nx-clash">' + esc(c.clash) + '</span>' : '') + ((c.history || []).length ? '<span class="muted small">Last: v' + esc(String(c.history[c.history.length - 1].v || '')) + ' ' + esc(c.history[c.history.length - 1].note || '') + '</span>' : '') + '</span>'
          + (busy ? P.badge('review', STATUS[busy.status][1]) : can('edit') ? (c.is_out ? '<button class="btn ghost sm" type="button" data-nx="checkin" data-key="' + esc(c.key) + '">Check in</button>' : '') + '<button class="btn ghost sm" type="button" data-nx="checkout" data-key="' + esc(c.key) + '">' + (c.is_out ? 'Give to…' : 'Check out') + '</button>' : P.badge(c.is_out ? 'review' : 'done', c.is_out ? 'Out' : 'Available'))
          + '</li>';
      }).join('') + '</ul>' : X.empty('Nothing to check out yet.', ' Editing projects (Premiere, Resolve, Final Cut, CapCut) in the team folder show up here.')) + '</div>';
  }

  function drivesView() {
    var dr = (S.nexus_drives || []).slice().sort(function (a, b) { return (b.mounted ? 1 : 0) - (a.mounted ? 1 : 0) || a.name.localeCompare(b.name); });
    var hs = (S.nexus_health || []).slice().sort(function (a, b) { return a.updated_at < b.updated_at ? 1 : -1; });
    var h = hs.filter(function (x) { return x.backups && x.backups.when; })[0], r = hs.filter(function (x) { return x.report && x.report.when; })[0];
    var drives = '<div class="card"><header role="none"><h2>Drives</h2></header>' + (dr.length ? '<ul class="list">' + dr.map(function (d) {
      var pct = d.total_bytes ? Math.round(100 * (d.total_bytes - (d.free_bytes || 0)) / d.total_bytes) : null;
      return '<li><span class="grow"><b>' + esc(d.name) + '</b><span>' + (d.mounted ? 'Connected to ' + esc(d.on_computer || 'a computer') : d.holder ? 'With ' + esc(d.holder) : 'Not connected') + (d.seen && !d.mounted ? ' · last seen ' + esc(when(d.seen).toLowerCase()) : '') + (d.note ? ' · ' + esc(d.note) : '') + '</span>'
        + (pct != null ? '<span class="nx-bar" role="img" aria-label="' + pct + '% full"><i style="width:' + Math.min(100, pct) + '%"></i></span><span class="muted small">' + esc(gb(d.free_bytes)) + ' free of ' + esc(gb(d.total_bytes)) + '</span>' : '') + '</span>'
        + P.badge(d.mounted ? 'done' : 'lost', d.mounted ? 'Connected' : 'Away') + '</li>';
    }).join('') + '</ul>' : X.empty('No drives reported yet.')) + '</div>';
    var backups = '<div class="card"><header role="none"><h2>Backups</h2></header>' + (h ? '<p><b>' + (h.backups.damaged || h.backups.missing ? 'Needs a look' : 'Healthy') + '</b> · checked ' + esc(when(h.backups.when).toLowerCase()) + '</p><p class="muted">' + Number(h.backups.checked || 0).toLocaleString() + ' files checked' + ((h.backups.volumes || []).length ? ' on ' + esc(h.backups.volumes.join(', ')) : '') + '. ' + (h.backups.damaged ? h.backups.damaged + ' damaged. ' : '') + (h.backups.missing ? h.backups.missing + ' missing. ' : '') + (h.backups.damaged || h.backups.missing ? 'Open Nexus › Backups on the studio PC to repair them.' : '') + '</p>' : X.empty('No backup check yet.', ' Nexus checks backup copies for damaged files every 30 days.')) + '</div>';
    var rep = '<div class="card"><header role="none"><h2>This week</h2></header>' + (r ? '<p class="muted">' + esc(P.date(r.report.from)) + ' to ' + esc(P.date(r.report.to)) + '</p><div class="kpis nx-kpis">'
      + [['made', 'Projects made'], ['delivered', 'Delivered'], ['due', 'Due soon'], ['imported', 'Cards imported'], ['exports', 'Exports']].map(function (k) { return '<div class="kpi"><b>' + Number(r.report[k[0]] || 0) + '</b><span>' + k[1] + '</span></div>'; }).join('')
      + '</div>' + (r.report.cleaned_h ? '<p class="muted small">Cleaned up ' + esc(r.report.cleaned_h) + '.</p>' : '') : X.empty('No weekly report yet.', ' Nexus makes one every Monday morning.')) + '</div>';
    return '<div class="grid two">' + drives + '<div>' + backups + rep + '</div></div>';
  }

  function argsText(c) {
    var a = c.args || {}, np = a.project_id && nproj(a.project_id);
    if (c.kind === 'create_project') return (a.title || '') + (a.client ? ' · ' + a.client : '');
    if (c.kind === 'checkout') return (((S.nexus_checkouts || []).filter(function (x) { return x.key === a.key; })[0] || {}).name || 'a project') + ' for ' + (a.who || '');
    if (c.kind === 'checkin') return ((S.nexus_checkouts || []).filter(function (x) { return x.key === a.key; })[0] || {}).name || 'a project';
    if (c.kind === 'deliver') return (np ? np.title || np.name : a.title || '') + (a.files && a.files.length ? ' · ' + a.files.length + ' file' + (a.files.length === 1 ? '' : 's') : '');
    if (c.kind === 'set_due') return (np ? np.title : '') + ' → ' + (a.due ? P.date(a.due) : 'no due date');
    return np ? np.title || np.name : '';
  }
  function resultText(c) {
    var r = c.result || {};
    if (c.status === 'failed') return c.error;
    if (c.status !== 'done') return '';
    if (c.kind === 'create_project') return r.where ? 'Made in ' + r.where : '';
    if (c.kind === 'deliver') return (r.files || []).length ? (r.files.length + ' cop' + (r.files.length === 1 ? 'y' : 'ies') + ' in ' + (r.folder || 'Delivered') + (r.client_copy ? ', also in ' + r.client_copy : '')) : '';
    if (c.kind === 'checkin' && r.version) return 'Saved as v' + r.version;
    return '';
  }
  function requestsView() {
    var list = cmds().slice(0, 80);
    return '<p class="muted">Everything asked of the studio computer, newest first. Waiting requests can be cancelled until it picks them up.</p><div class="card">' + (list.length ? '<ul class="list">' + list.map(function (c) {
      var st = STATUS[c.status] || ['line', c.status], mine = c.requested_by === me.id || OWNER;
      return '<li><span class="grow"><b>' + esc(KIND[c.kind] || c.kind) + '</b><span>' + esc(argsText(c)) + '</span><span class="muted small">' + esc(c.requested_name || '') + ' · ' + esc(P.ago(c.created_at)) + '</span>'
        + (resultText(c) ? '<span' + (c.status === 'failed' ? ' class="nx-clash"' : '') + '>' + esc(resultText(c)) + '</span>' : '') + '</span>'
        + P.badge(st[0] === 'alert' ? 'changes' : st[0] === 'ok' ? 'done' : st[0] === 'hold' ? 'review' : 'lost', st[1])
        + (c.status === 'queued' && mine && can('edit') ? '<button class="btn ghost sm" type="button" data-nx="cancel" data-id="' + esc(c.id) + '">Cancel</button>' : '') + '</li>';
    }).join('') + '</ul>' : X.empty('No requests yet.')) + '</div>';
  }

  function osName(o) { return { win: 'Windows', mac: 'Mac' }[o] || o || ''; }
  /* what the computer's own updater reports: a waiting update, test versions, or an update it had to undo */
  function updNote(d) {
    var u = (d.info || {}).update; if (!u) return '';
    return (u.channel === 'test' ? ' · gets test versions' : '') + (u.ready ? ' · ' + esc(u.ready) + ' ready to install' : '')
      + (u.rolled_back ? ' · went back from ' + esc(u.rolled_back) : '') + (u.auto === false ? ' · updates by hand' : '');
  }
  function computersView() {
    var list = devices(), cfg = window.LATM_PORTAL || {};
    return '<p class="muted">Nexus on each computer reports here. Only the computer marked <b>Runs requests</b> does what the team asks from the portal: make it the always-on studio PC with the NAS, not a laptop that travels. Nexus only calls out; nothing here can reach into a computer.</p>'
      + '<div class="card"><header role="none"><h2>Connected computers</h2><button class="btn sm" type="button" data-nx="pair">Connect a computer</button></header>' + (list.length ? '<ul class="list">' + list.map(function (d) {
        return '<li><span class="grow"><b>' + esc(d.name) + '</b><span>' + esc(osName(d.os)) + (d.person ? ' · ' + esc(d.person) : '') + (d.version ? ' · Nexus ' + esc(d.version) : '') + updNote(d) + '</span><span class="muted small">' + (online(d) ? 'Online' : 'Last seen ' + esc(d.last_seen ? P.ago(d.last_seen).toLowerCase() : 'never')) + (d.last_error ? ' · ' + esc(d.last_error) : '') + '</span></span>'
          + '<label class="nx-tog"><input type="checkbox" data-nx-studio="' + esc(d.id) + '"' + (d.is_studio ? ' checked' : '') + '> Runs requests</label>'
          + '<button class="btn ghost sm" type="button" data-nx="rename" data-id="' + esc(d.id) + '">Rename</button><button class="btn ghost sm" type="button" data-nx="revoke" data-id="' + esc(d.id) + '">Remove</button></li>';
      }).join('') + '</ul>' : X.empty('No computers connected.', ' Click Connect a computer, then type the code into Nexus › Settings › Studio portal.')) + '</div>'
      + '<p class="muted small">Portal address for Nexus: <code>' + esc(cfg.supabaseUrl || 'set when the portal is connected (preview)') + '</code></p>';
  }

  /* ---------- drawers ---------- */
  function newFolders(pre) {
    pre = pre || {};
    var tl = templates();
    if (!studio()) { P.toast('No studio computer is connected yet.'); return; }
    if (!tl.length) { P.toast('The studio computer has not sent its project templates yet. Open Nexus there once.'); return; }
    var F = [{ name: 'template', label: 'Template', type: 'select', options: tl.map(function (t) { return [t.id, t.name]; }), required: true },
      { name: 'title', label: 'Project name', required: true },
      { name: 'client', label: 'Client', placeholder: 'Leave blank for an internal project' },
      { name: 'date', label: 'Start date', type: 'date' }, { name: 'due', label: 'Due', type: 'date' },
      { name: 'portal_project_id', label: 'Portal project', type: 'select', options: [['', 'Not linked']].concat((S.projects || []).filter(function (p) { return p.stage !== 'delivered'; }).map(function (p) { return [p.id, p.title + (clientName(p.client_id) ? ' · ' + clientName(p.client_id) : '')]; })) },
      { name: 'team', label: 'Team (comma separated)', wide: true, placeholder: people().slice(0, 3).join(', ') }];
    var tp = P.nexusTemplate(tl, pre.service, pre.title);
    var vals = Object.assign({ template: tp ? tp.id : '', date: P.today() }, pre);
    P.drawer('Make project folders', '<p class="muted">' + esc(studio().name) + ' makes the folders from the template in ' + esc(((studio().info || {}).root) || 'the projects folder') + ', the same as New project in Nexus.</p>' + P.form(F, vals),
      '<button class="btn ghost" type="button" data-close>Cancel</button><button class="btn" type="button" data-nx-go>Make folders</button>', function (d) {
        d.querySelector('[data-nx-go]').addEventListener('click', async function (e) {
          var v = P.readForm(d, F); if (!v) return;
          if (v.due && v.date && v.due < v.date) { var er = d.querySelector('[data-err]'); er.textContent = 'The due date is before the start date.'; er.hidden = false; return; }
          e.target.disabled = true;
          var args = { template: v.template, title: v.title, client: v.client || '', date: v.date || '', due: v.due || '', team: String(v.team || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 12) };
          if (v.portal_project_id) args.portal_project_id = v.portal_project_id;
          if (await ask('create_project', args, v.portal_project_id || null)) P.closeDrawer(); else e.target.disabled = false;
        });
      });
  }

  function openNexus(id) {
    var p = nproj(id); if (!p) return;
    var edit = can('edit'), pp = p.portal_project_id && portalProject(p.portal_project_id);
    var cl = (p.checklist || []).map(function (c, i) { return '<label class="nx-check"><input type="checkbox" data-nx-check="' + i + '"' + (c.done ? ' checked' : '') + (edit ? '' : ' disabled') + '> ' + esc(c.text) + '</label>'; }).join('');
    var ex = p.exports || [];
    var html = '<p class="muted">' + esc(p.where_short || '') + '<br>' + (p.here_on ? 'Reachable on ' + esc(p.here_on) : 'Not on a connected computer right now') + (p.template_name ? ' · ' + esc(p.template_name) : '') + (p.created_by ? ' · made by ' + esc(p.created_by) : '') + '</p>'
      + '<div class="card" style="padding:16px"><header role="none"><h2 style="font-size:16px">Checklist</h2><span class="muted">' + esc(progress(p)) + '</span></header>' + (cl || '<p class="muted">No checklist on this template.</p>') + '</div>'
      + '<div class="card" style="padding:16px"><header role="none"><h2 style="font-size:16px">Delivery copies</h2></header>'
      + (p.status === 'active' && p.here_on ? (ex.length ? '<p class="muted small">Pick the finals from the Exports folder. ' + esc(p.here_on) + ' copies them into Delivered with clean names, checks every copy and writes a delivery note.</p><div class="nx-files" role="group" aria-label="Files in Exports">' + ex.map(function (f, i) { return '<label><input type="checkbox" data-nx-file="' + esc(f.rel) + '"' + (i === 0 ? ' checked' : '') + (edit ? '' : ' disabled') + '> <span class="grow">' + esc(f.rel.replace(/^Exports\//, '')) + '</span><span class="muted small">' + esc(f.size_h) + ' · ' + esc(when(f.when)) + '</span></label>'; }).join('') + '</div>'
          + (edit ? '<div class="formgrid" style="margin-top:10px"><div class="field wide"><label for="nx-note">Note (optional)</label><input id="nx-note" maxlength="200"></div></div><label class="nx-check"><input type="checkbox" id="nx-client"> Also copy to the client\'s delivery folder</label><label class="nx-check"><input type="checkbox" id="nx-mark"> Mark the project delivered</label><div class="btnrow"><button class="btn" type="button" data-nx="deliver">Make delivery copies</button></div>' : '')
        : '<p class="muted">Nothing in the Exports folder yet.</p>') : '<p class="muted">' + (p.status !== 'active' ? 'This project is ' + esc(p.status) + '.' : 'The project folder is not on a connected computer right now.') + '</p>')
      + ((p.deliveries || []).length ? '<h3 class="drawer-sub">Delivered</h3><ul class="list">' + p.deliveries.slice().reverse().map(function (x) { return '<li><span class="grow"><b>' + esc((x.files || []).join(', ')) + '</b><span>' + esc(when(x.when)) + ' · ' + esc(x.by || '') + (x.note ? ' · ' + esc(x.note) : '') + '</span></span></li>'; }).join('') + '</ul>' : '') + '</div>'
      + '<div class="card" style="padding:16px"><header role="none"><h2 style="font-size:16px">Details</h2></header><div class="formgrid">'
      + '<div class="field"><label for="nx-due">Due</label><input id="nx-due" type="date" value="' + esc(p.due || '') + '"' + (edit ? '' : ' disabled') + '></div>'
      + '<div class="field"><label for="nx-link">Portal project</label><select id="nx-link"' + (edit ? '' : ' disabled') + '><option value="">Not linked</option>' + (S.projects || []).map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === p.portal_project_id ? ' selected' : '') + '>' + esc(x.title + (clientName(x.client_id) ? ' · ' + clientName(x.client_id) : '')) + '</option>'; }).join('') + '</select></div></div>'
      + (pp ? '<p class="muted small"><a href="#projects/' + esc(pp.id) + '" data-close>Open ' + esc(pp.title) + ' in Projects</a></p>' : '') + '</div>'
      + ((p.history || []).length ? '<h3 class="drawer-sub">History</h3><ul class="list">' + p.history.slice(-8).reverse().map(function (h) { return '<li><span class="grow"><b>' + esc(h.what) + '</b><span>' + esc(when(h.when)) + ' · ' + esc(h.who) + '</span></span></li>'; }).join('') + '</ul>' : '');
    var foot = edit ? (p.status === 'active' ? '<button class="btn ghost" type="button" data-nx="markdone">Mark delivered</button>' : '') + '<button class="btn" type="button" data-nx="savedetails">Save details</button>' : '';
    P.drawer(p.title || p.name, html, foot, function (d) {
      d.addEventListener('change', function (e) {
        var c = e.target.closest('[data-nx-check]'); if (!c || !edit) return;
        ask('checklist_toggle', { project_id: p.id, index: +c.dataset.nxCheck, done: c.checked, title: p.title }, p.portal_project_id);
      });
      d.addEventListener('click', async function (e) {
        var b = e.target.closest('[data-nx]'); if (!b || !edit) return;
        if (b.dataset.nx === 'deliver') {
          var files = P.$$('[data-nx-file]', d).filter(function (x) { return x.checked; }).map(function (x) { return x.dataset.nxFile; });
          if (!files.length) { P.toast('Pick at least one file'); return; }
          b.disabled = true;
          if (await ask('deliver', { project_id: p.id, title: p.title, files: files, note: d.querySelector('#nx-note').value.trim(), also_client: d.querySelector('#nx-client').checked, mark_delivered: d.querySelector('#nx-mark').checked }, p.portal_project_id)) P.closeDrawer(); else b.disabled = false;
        }
        if (b.dataset.nx === 'markdone') { if (await ask('mark_delivered', { project_id: p.id, title: p.title }, p.portal_project_id)) P.closeDrawer(); }
        if (b.dataset.nx === 'savedetails') {
          var due = d.querySelector('#nx-due').value, link = d.querySelector('#nx-link').value, any = false;
          if (due !== (p.due || '')) { any = true; await ask('set_due', { project_id: p.id, due: due, title: p.title }, p.portal_project_id); }
          if (link !== (p.portal_project_id || '')) { any = true; try { await DB.nexusLink(p.id, link || null); P.toast(link ? 'Linked' : 'Unlinked'); await X.refresh(); } catch (er) { fail(er); return; } }
          if (any) P.closeDrawer(); else P.toast('Nothing changed');
        }
      });
    });
  }

  function checkoutDrawer(key, giving) {
    var c = (S.nexus_checkouts || []).filter(function (x) { return x.key === key; })[0]; if (!c) return;
    var F = [{ name: 'who', label: 'Check out for', type: 'select', options: people().map(function (n) { return [n, n]; }), required: true, value: me.full_name }];
    P.drawer('Check out ' + c.name, (c.is_out ? '<p><b>' + esc(c.who) + '</b> has it' + (c.machine ? ' on ' + esc(c.machine) : '') + '. Giving it to someone else takes it from them; tell them first so they save and close it.</p>' : '<p class="muted">Marks it as theirs so nobody else opens it. They can check it in from Nexus on any computer, or from here.</p>') + P.form(F, { who: me.full_name }),
      '<button class="btn ghost" type="button" data-close>Cancel</button><button class="btn" type="button" data-nx-go>' + (c.is_out ? 'Take it over' : 'Check out') + '</button>', function (d) {
        d.querySelector('[data-nx-go]').addEventListener('click', async function (e) {
          var v = P.readForm(d, F); if (!v) return; e.target.disabled = true;
          if (await ask('checkout', { key: c.key, name: c.name, who: v.who, take_over: !!c.is_out }, null)) P.closeDrawer(); else e.target.disabled = false;
        });
      });
  }
  function checkinDrawer(key) {
    var c = (S.nexus_checkouts || []).filter(function (x) { return x.key === key; })[0]; if (!c) return;
    P.drawer('Check in ' + c.name, '<p class="muted">Frees it for the next person. Only do this when ' + esc(c.who || 'they') + ' has saved and closed it.</p><div class="formgrid"><div class="field wide"><label for="nx-ci">What changed (optional)</label><input id="nx-ci" maxlength="160" placeholder="e.g. Color pass done"></div></div>',
      '<button class="btn ghost" type="button" data-close>Cancel</button><button class="btn" type="button" data-nx-go>Check in</button>', function (d) {
        d.querySelector('[data-nx-go]').addEventListener('click', async function (e) { e.target.disabled = true; if (await ask('checkin', { key: c.key, name: c.name, note: d.querySelector('#nx-ci').value.trim() }, null)) P.closeDrawer(); else e.target.disabled = false; });
      });
  }
  function pairDrawer() {
    var cfg = window.LATM_PORTAL || {};
    P.drawer('Connect a computer', '<p class="muted">Makes a one-time code that works for 10 minutes. On the computer, open Nexus › Settings › Studio portal and paste the address and the code.</p>'
      + '<div class="formgrid"><div class="field wide"><label for="nx-pname">Name (optional)</label><input id="nx-pname" maxlength="80" placeholder="e.g. Studio PC"></div></div><label class="nx-check"><input type="checkbox" id="nx-pstudio"' + (studio() ? '' : ' checked') + '> This is the studio computer: it runs requests from the portal</label>'
      + '<div id="nx-pout" aria-live="polite"></div>', '<button class="btn ghost" type="button" data-close>Close</button><button class="btn" type="button" data-nx-go>Make a code</button>', function (d) {
        d.querySelector('[data-nx-go]').addEventListener('click', async function (e) {
          e.target.disabled = true;
          try {
            var r = await DB.nexusPairCode(d.querySelector('#nx-pstudio').checked, d.querySelector('#nx-pname').value.trim());
            d.querySelector('#nx-pout').innerHTML = '<div class="card nx-code"><span class="muted small">Portal address</span><code>' + esc(cfg.supabaseUrl || 'https://your-project.supabase.co (preview: no real address)') + '</code><span class="muted small">Code</span><b>' + esc(r.code) + '</b><span class="muted small">Works until ' + esc(new Date(r.expires_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })) + ', once.' + (r.demo ? ' In the preview, no computer can use it.' : '') + '</span></div>';
            e.target.textContent = 'Make another code';
          } catch (er) { fail(er); }
          e.target.disabled = false;
        });
      });
  }

  function renameDrawer(id) {
    var dv = devices().filter(function (x) { return x.id === id; })[0]; if (!dv) return;
    var F = [{ name: 'name', label: 'Name', required: true }];
    P.drawer('Rename ' + dv.name, P.form(F, { name: dv.name }), '<button class="btn ghost" type="button" data-close>Cancel</button><button class="btn" type="button" data-nx-go>Save</button>', function (d) {
      d.querySelector('[data-nx-go]').addEventListener('click', async function () { var v = P.readForm(d, F); if (!v) return; try { await DB.nexusDevice(dv.id, null, v.name.slice(0, 80)); P.closeDrawer(); X.refresh(); } catch (er) { fail(er); } });
    });
  }

  /* ---------- wiring ---------- */
  function after(sub) {
    var box = P.$('.nexus'), head = P.$('[data-nx="new"]');
    if (head) head.addEventListener('click', function () { newFolders(); });
    if (!box) return;
    box.addEventListener('click', async function (e) {
      var o = e.target.closest('[data-nx-open]'); if (o) { openNexus(o.dataset.nxOpen); return; }
      var b = e.target.closest('[data-nx]'); if (!b) return;
      var a = b.dataset.nx;
      if (a === 'checkout') checkoutDrawer(b.dataset.key);
      if (a === 'checkin') checkinDrawer(b.dataset.key);
      if (a === 'pair') pairDrawer();
      if (a === 'cancel') { try { await DB.update('nexus_commands', b.dataset.id, { status: 'cancelled' }); P.toast('Cancelled'); X.refresh(); } catch (er) { fail(er); } }
      if (a === 'rename') renameDrawer(b.dataset.id);
      if (a === 'revoke') {
        if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Click again to remove'; setTimeout(function () { delete b.dataset.armed; b.textContent = 'Remove'; }, 4000); return; }
        try { await DB.nexusRevoke(b.dataset.id); P.toast('Removed. That computer can no longer report or run requests.'); X.refresh(); } catch (er) { fail(er); }
      }
    });
    box.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.matches('tr.rowlink')) e.target.click(); });
    box.addEventListener('change', async function (e) {
      var t = e.target.closest('[data-nx-studio]'); if (!t) return;
      try { await DB.nexusDevice(t.dataset.nxStudio, t.checked, null); P.toast(t.checked ? 'This computer now runs requests' : 'This computer no longer runs requests'); X.refresh(); } catch (er) { t.checked = !t.checked; fail(er); }
    });
    if (sub && /^n-/.test(sub)) setTimeout(function () { openNexus(sub.slice(2)); }, 0);
  }

  /* The project drawer's "Project folders" card (team.js openProject) */
  function projectCard(p) {
    if (!can('view')) return '';
    var linked = (S.nexus_projects || []).filter(function (n) { return n.portal_project_id === p.id; });
    var wait = pending('create_project', function (c) { return c.portal_project_id === p.id; })[0];
    var body = linked.length ? '<ul class="list">' + linked.map(function (n) {
      var last = (n.deliveries || [])[n.deliveries.length - 1];
      return '<li><span class="grow"><b>' + esc(n.name) + '</b><span>' + esc(n.where_short || '') + '</span><span class="muted small">' + (n.status === 'active' ? 'Checklist ' + esc(progress(n) || '—') : esc(n.status)) + (last ? ' · last delivery ' + esc(when(last.when).toLowerCase()) : '') + '</span></span><a class="btn ghost sm" href="#files/n-' + esc(n.id) + '" data-close>Open</a></li>';
    }).join('') + '</ul>' : wait ? '<p class="muted">' + esc(studio() ? studio().name : 'The studio computer') + ' is making the folders (' + esc(STATUS[wait.status][1].toLowerCase()) + ').</p>'
      : '<p class="muted">No Nexus project folders linked.</p>';
    var unlinked = (S.nexus_projects || []).filter(function (n) { return !n.portal_project_id && n.status === 'active'; });
    var acts = !linked.length && !wait && can('edit') ? '<div class="btnrow"><button class="btn ghost sm" type="button" data-nx-make="' + esc(p.id) + '">Make project folders</button>'
      + (unlinked.length ? '<label class="sr-only" for="nx-pick">Link existing Nexus project</label><select id="nx-pick" data-nx-pick="' + esc(p.id) + '"><option value="">Link an existing one…</option>' + unlinked.map(function (n) { return '<option value="' + esc(n.id) + '">' + esc(n.name) + '</option>'; }).join('') + '</select>' : '') + '</div>' : '';
    return '<div class="card" style="padding:16px"><header role="none"><h2 style="font-size:16px">Project folders (Nexus)</h2><a class="btn ghost sm" href="#files" data-close>Files and drives</a></header>' + body + acts + '</div>';
  }
  function wireProject(d, p) {
    d.addEventListener('click', function (e) {
      var m = e.target.closest('[data-nx-make]'); if (!m) return;
      P.closeDrawer(true);
      newFolders({ title: p.title, client: clientName(p.client_id), date: p.shoot_date || P.today(), due: p.due_date || '', portal_project_id: p.id, service: p.service });
    });
    d.addEventListener('change', async function (e) {
      var s = e.target.closest('[data-nx-pick]'); if (!s || !s.value) return;
      try { await DB.nexusLink(s.value, p.id); P.toast('Linked'); P.closeDrawer(); await X.refresh(); } catch (er) { fail(er); }
    });
  }

  /* Overview card */
  function overviewCard() {
    if (!can('view')) return '';
    var d = studio(), out = (S.nexus_checkouts || []).filter(function (c) { return c.is_out; }).length, act = (S.nexus_projects || []).filter(function (p) { return p.status === 'active'; }).length;
    var failed = cmds().filter(function (c) { return c.status === 'failed' && Date.now() - new Date(c.done_at || c.created_at).getTime() < 864e5; }).length;
    return '<section class="card"><header role="none"><h2>Files and drives</h2><a class="btn ghost sm" href="#files">Open</a></header>'
      + '<p>' + (d ? (online(d) ? '<span class="dot ok" aria-hidden="true"></span>' + esc(d.name) + ' online' : '<b>' + esc(d.name) + ' offline</b>, last seen ' + esc(d.last_seen ? P.ago(d.last_seen).toLowerCase() : 'never')) : 'No studio computer connected') + '</p>'
      + '<p class="muted">' + act + ' active project' + (act === 1 ? '' : 's') + ' · ' + out + ' checked out' + (failed ? ' · <a href="#files/requests">' + failed + ' request' + (failed === 1 ? '' : 's') + ' could not finish</a>' : '') + '</p></section>';
  }

  return { render: render, after: after, projectCard: projectCard, wireProject: wireProject, overviewCard: overviewCard, newFolders: newFolders };
};
