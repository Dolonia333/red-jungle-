/* Look At This Media · Studio Board → Files.
   Google Drive links in one place, laid out the way work moves:
   - Handed to you: what teammates passed you when they finished their step (link + note).
   - Team shortcuts: brand kits, templates, music, presets.
   - Projects: each project's standard folders (01 Raw → 05 Delivered), the folder the work is in now, and recent hand-offs.
   Nothing is uploaded here. Files stay in Google Drive (or Dropbox, Frame.io); this keeps the links and who passed what to whom.
   Rows live in drive_links (schema.sql). studio.js creates this with its helpers and routes #studio/files here. */
window.LATM_FILES = function (H) {
  var X = H.X, P = X.P, DB = X.DB, S = X.S, me = X.me, esc = P.esc;
  var FOLDERS = P.FOLDER_SLOTS.map(function (f) { return f[0]; });
  var I = {
    folder: '<path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
    doc: '<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20z"/><path d="M9.5 11h6M9.5 14h6M9.5 17h4"/>',
    sheet: '<rect x="4.5" y="4.5" width="15" height="15" rx="1.5"/><path d="M4.5 10h15M4.5 15h15M10 4.5v15"/>',
    slides: '<rect x="3.5" y="5.5" width="17" height="11" rx="1.5"/><path d="M12 16.5V20M8.5 20h7"/>',
    form: '<rect x="5" y="3.5" width="14" height="17" rx="1.5"/><path d="M8.5 9h7M8.5 13h7M8.5 17h4"/>',
    file: '<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20z"/><path d="M14 3.5V8h4"/>',
    review: '<rect x="3.5" y="5.5" width="17" height="13" rx="1.5"/><path d="M10.5 9.5v5l4-2.5z"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1.2 1.2"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1.2-1.2"/>'
  };
  function icon(url, note) { var k = url ? P.linkKind(url) : ['note', 'Note']; return '<span class="lk k-' + k[0] + '" aria-hidden="true"><svg viewBox="0 0 24 24">' + (I[k[0]] || I.doc) + '</svg></span>'; }
  function kind(url) { return url ? P.linkKind(url)[1] : 'Note'; }
  function out(url, text, cls, label) { return '<a class="' + (cls || '') + '" href="' + esc(url) + '" target="_blank" rel="noopener" data-drive-link' + (label ? ' aria-label="' + esc(label) + '"' : '') + '>' + text + '</a>'; }

  /* ---------- data ---------- */
  function links() { return S.drive_links || []; }
  function link(id) { return links().filter(function (l) { return l.id === id; })[0]; }
  function folder(pid, slot) { return links().filter(function (l) { return l.project_id === pid && l.slot === slot; })[0]; }
  function slotLabel(slot) { return P.label(P.FOLDER_SLOTS, slot); }
  function shortcuts() { return links().filter(function (l) { return l.slot === 'shortcut'; }).sort(function (a, b) { return a.title.localeCompare(b.title); }); }
  function activity(pid) { return links().filter(function (l) { return l.project_id === pid && (l.slot === 'handoff' || l.slot === ''); }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; }); }
  function onTask(id) { return links().filter(function (l) { return l.step_id === id && (l.slot === '' || l.slot === 'handoff'); }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; }); }
  function incoming(id) { return links().filter(function (l) { return l.slot === 'handoff' && l.to_step === id; }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; }); }
  function openSteps(pid, except) { return H.tasks().filter(function (x) { return x.project_id === pid && x.id !== except && x.status !== 'done'; }).sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); }); }
  function nextStep(t) { var o = openSteps(t.project_id, t.id); return o.filter(function (x) { return (x.sort || 0) >= (t.sort || 0); })[0] || o[0] || null; }
  function forMe() { return links().filter(function (l) { var t = l.slot === 'handoff' && l.to_step && H.task(l.to_step); return t && t.assignee_id === me.id && t.status !== 'done'; }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; }); }
  function mine(l) { return l.created_by === me.id; }
  function canChange(l) { return H.EDIT() || (mine(l) && X.can('projects')); }
  function canAddOn(t) { return H.EDIT() || (t && t.assignee_id === me.id && X.can('projects')); }
  function who(id) { return id ? H.first(id) || 'Someone' : 'Someone'; }
  function stepName(id) { var t = id && H.task(id); return t ? t.title : 'a removed task'; }
  function curSlot(p) { return (P.STAGE_SLOT[p.stage] || [])[0]; }

  /* ---------- pieces ---------- */
  function handoffLine(l, withTask) {
    var to = l.to_step && H.task(l.to_step);
    return '<li class="fitem' + (l.slot === 'handoff' ? ' ho' : '') + '">' + icon(l.url)
      + '<span class="grow">' + (l.url ? out(l.url, esc(l.title || kind(l.url))) : '<b>' + esc(l.title || 'Note') + '</b>')
      + '<span class="sub">' + (l.slot === 'handoff' ? esc(who(l.created_by)) + ' finished ' + esc(stepName(l.step_id)) + (to ? ' → ' + esc(to.assignee_id ? H.first(to.assignee_id) : 'next step') + ' (' + esc(to.title) + ')' : '') : esc(who(l.created_by)) + ' added' + (withTask && l.step_id ? ' on ' + esc(stepName(l.step_id)) : '')) + ' · ' + esc(P.ago(l.created_at)) + '</span>'
      + (l.note ? '<span class="fnote">' + esc(l.note) + '</span>' : '') + '</span>'
      + (canChange(l) ? '<button class="btn quiet sm" type="button" data-fl-edit="' + l.id + '" aria-label="Change ' + esc(l.title || 'link') + '">Edit</button>' : '')
      + '</li>';
  }
  function slotChips(p, opts) {
    opts = opts || {};
    var cur = curSlot(p), edit = H.EDIT();
    return '<div class="fslots" role="list" aria-label="Folders for ' + esc(p.title) + '">' + P.FOLDER_SLOTS.map(function (f) {
      var l = folder(p.id, f[0]), isCur = f[0] === cur, cls = 'fslot' + (isCur ? ' cur' : '') + (f[0] === 'root' ? ' root' : '');
      if (l) return '<span role="listitem" class="' + cls + ' set">' + out(l.url, '<svg viewBox="0 0 24 24" aria-hidden="true">' + I.folder + '</svg>' + esc(f[1]), '', f[1] + ' in Google Drive' + (isCur ? ', where the work is now' : '')) + (edit && !opts.noEdit ? '<button type="button" class="fsl-ed" data-fl-slot="' + p.id + ':' + f[0] + '" aria-label="Change the ' + esc(f[1]) + ' link">✎</button>' : '') + '</span>';
      if (edit && !opts.noEdit) return '<span role="listitem" class="' + cls + ' add"><button type="button" data-fl-slot="' + p.id + ':' + f[0] + '">+ ' + esc(f[1]) + '</button></span>';
      return '<span role="listitem" class="' + cls + ' none" title="No link yet">' + esc(f[1]) + '</span>';
    }).join('') + '</div>';
  }
  function matches(text) { var q = (H.ui().f.search || '').trim().toLowerCase(); return !q || String(text || '').toLowerCase().indexOf(q) >= 0; }

  /* ---------- the Files tab ---------- */
  function view() {
    var f = H.ui().f, edit = H.EDIT(), cutoff = new Date(Date.now() - 30 * 864e5).toISOString();
    var waiting = forMe().filter(function (l) { return matches(l.title + ' ' + l.note + ' ' + stepName(l.to_step)); });
    var sc = shortcuts().filter(function (l) { return matches(l.title); });
    var order = P.STAGES.map(function (s) { return s[0]; });
    var projs = (S.projects || []).filter(function (p) { return (p.stage !== 'delivered' || (p.stage_changed_at || '') >= cutoff) && (f.client === 'all' || p.client_id === f.client); })
      .filter(function (p) { return matches(p.title + ' ' + H.cname(p.client_id) + ' ' + links().filter(function (l) { return l.project_id === p.id; }).map(function (l) { return l.title + ' ' + l.note; }).join(' ')); })
      .sort(function (a, b) { return order.indexOf(a.stage) - order.indexOf(b.stage) || String(a.shoot_date || '9').localeCompare(String(b.shoot_date || '9')); });
    var html = '<div class="files">';
    html += '<section class="card fwait" aria-labelledby="fw-h"><header><h2 id="fw-h">Handed to you</h2><span class="muted">' + (waiting.length ? waiting.length + ' waiting' : 'Nothing waiting') + '</span></header>'
      + (waiting.length ? '<ul class="flist">' + waiting.map(function (l) {
        var t = H.task(l.to_step);
        return '<li class="fitem ho">' + icon(l.url) + '<span class="grow"><b>' + esc(l.title || 'A note') + '</b><span class="sub">From ' + esc(who(l.created_by)) + ' (' + esc(stepName(l.step_id)) + ') for your ' + esc(t.title) + ' · ' + esc(H.ctx(t)) + ' · ' + esc(P.ago(l.created_at)) + (t.due ? ' · due ' + esc(P.date(t.due, true)) : '') + '</span>' + (l.note ? '<span class="fnote">' + esc(l.note) + '</span>' : '') + '</span>'
          + '<span class="fact">' + (l.url ? out(l.url, 'Open ' + esc(kind(l.url).toLowerCase()), 'btn sm', 'Open ' + (l.title || kind(l.url))) : '') + '<button class="btn ghost sm" type="button" data-sb-open="' + t.id + '">Open task</button></span></li>';
      }).join('') + '</ul>' : '<p class="muted">When a teammate finishes their step, what they made shows up here with their note. Finish yours and you will be asked where you put it.</p>')
      + '</section>';
    html += '<section class="card" aria-labelledby="fs-h"><header><h2 id="fs-h">Team shortcuts</h2>' + (edit ? '<button class="btn ghost sm" type="button" data-fl-add="shortcut">Add a shortcut</button>' : '') + '</header>'
      + (sc.length ? '<div class="fshort">' + sc.map(function (l) { return '<span class="fsc">' + out(l.url, icon(l.url) + '<span><b>' + esc(l.title) + '</b><small>' + esc(kind(l.url)) + '</small></span>', 'fsc-a') + (edit ? '<button type="button" class="fsl-ed" data-fl-edit="' + l.id + '" aria-label="Change ' + esc(l.title) + '">✎</button>' : '') + '</span>'; }).join('') + '</div>'
        : '<p class="muted">' + (shortcuts().length ? 'No shortcuts match.' : 'Brand kits, templates, the music library: the folders everyone opens every week.') + '</p>')
      + '</section>';
    html += '<h2 class="fhead">Projects <span class="muted">' + projs.length + '</span></h2>';
    html += projs.length ? '<div class="fprojs">' + projs.map(function (p) {
      var now = openSteps(p.id)[0], hint = P.STAGE_SLOT[p.stage], recent = activity(p.id).slice(0, 3), root = folder(p.id, 'root');
      return '<article class="card fproj" aria-labelledby="fp-' + p.id + '"><header><div><h3 id="fp-' + p.id + '">' + esc(p.title) + '</h3><span class="muted">' + esc(H.cname(p.client_id)) + ' · ' + esc(P.label(P.STAGES, p.stage)) + '</span></div>'
        + '<span class="fact">' + (root ? out(root.url, 'Open folder', 'btn sm', 'Open the ' + p.title + ' folder') : edit ? '<button class="btn sm" type="button" data-fl-setup="' + p.id + '">Set up folders</button>' : '') + '</span></header>'
        + (hint ? '<p class="fnow">' + esc(hint[1]) + (now ? ' <span>Next up: <button type="button" class="linkbtn" data-sb-open="' + now.id + '">' + esc(now.title) + '</button>' + (now.assignee_id ? ' · ' + esc(H.first(now.assignee_id)) : ' · unassigned') + '</span>' : '') + '</p>' : '')
        + slotChips(p)
        + (recent.length ? '<ul class="flist small">' + recent.map(function (l) { return handoffLine(l, true); }).join('') + '</ul>' : '<p class="muted small">No hand-offs yet. They appear here when someone finishes a step.</p>')
        + (edit ? '<div class="btnrow"><button class="btn quiet sm" type="button" data-fl-add="' + p.id + '">Add a link</button>' + (!root ? '' : '<button class="btn quiet sm" type="button" data-fl-setup="' + p.id + '">Folders</button>') + '</div>' : '')
        + '</article>';
    }).join('') + '</div>' : '<div class="card"><div class="empty"><b>No projects match.</b>' + (f.client !== 'all' || f.search ? 'Clear the filters to see them all.' : 'Projects show up here once they are booked.') + '</div></div>';
    html += '<p class="muted small fhow">How it flows: set up a project’s folders once. Everyone works in the folder for the current stage (it is outlined). When you finish a step, paste the link to what you made and the next person gets it, with your note, here and in their bell.</p>';
    return html + '</div>';
  }

  /* ---------- add or change a link ---------- */
  function openLink(o) {
    o = o || {};
    var l = o.id ? link(o.id) : null, edit = H.EDIT();
    var projOpts = [['shortcut', 'Team shortcut (everyone)']].concat((S.projects || []).filter(function (p) { return p.stage !== 'delivered' || p.id === o.project; }).map(function (p) { return [p.id, p.title + ' · ' + H.cname(p.client_id)]; }));
    var F = [{ name: 'url', label: 'Link', type: 'url', required: !(l && l.slot === 'handoff'), wide: true, placeholder: 'https://drive.google.com/…', help: 'In Drive: right-click → Share → Copy link. Anyone on the team needs access in Drive too.' },
      { name: 'title', label: 'Name', wide: true, placeholder: 'Rough cut v2, Brand guide, Call sheet' }];
    if (!l && !o.slot && !o.step) F.push({ name: 'where', label: 'Where it goes', type: 'select', wide: true, options: projOpts, value: o.project || 'shortcut' });
    if (l && (l.slot === 'handoff' || l.slot === '')) F.push({ name: 'note', label: 'Note', type: 'textarea', wide: true });
    var vals = l ? { url: l.url || '', title: l.title, note: l.note } : { title: o.slot && o.slot !== 'shortcut' ? '' : '' };
    var title = l ? (l.slot === 'shortcut' ? 'Change shortcut' : FOLDERS.indexOf(l.slot) >= 0 ? slotLabel(l.slot) + ' link' : 'Change link') : o.slot && o.slot !== 'shortcut' ? slotLabel(o.slot) + ' · ' + ((X.project(o.project) || {}).title || '') : o.slot === 'shortcut' ? 'Add a team shortcut' : 'Add a link';
    var hint = o.slot && FOLDERS.indexOf(o.slot) >= 0 ? '<p class="muted">' + esc((P.FOLDER_SLOTS.filter(function (x) { return x[0] === o.slot; })[0] || [])[2] || '') + '. Paste the link to that folder in Google Drive.</p>' : '';
    P.drawer(title, hint + P.form(F, vals) + '<p class="err" data-err hidden></p>', (l && canChange(l) ? '<button class="btn ghost" type="button" data-act="del">Remove</button>' : '') + '<button class="btn" type="button" data-act="save">' + (l ? 'Save' : 'Add') + '</button>', function (d) {
      var u = d.querySelector('[name=url]'), tt = d.querySelector('[name=title]');
      u.addEventListener('change', function () { var c = P.cleanUrl(u.value); if (c) u.value = c; if (c && !tt.value && o.slot && FOLDERS.indexOf(o.slot) >= 0) tt.value = slotLabel(o.slot); });
      d.addEventListener('click', async function (e) {
        var a = e.target.closest('[data-act]'); if (!a) return;
        var err = d.querySelector('[data-err]'); err.hidden = true;
        if (a.dataset.act === 'del') {
          if (!a.dataset.armed) { a.dataset.armed = '1'; a.textContent = 'Click again to remove'; setTimeout(function () { delete a.dataset.armed; a.textContent = 'Remove'; }, 4000); return; }
          try { await DB.remove('drive_links', l.id); P.closeDrawer(); P.toast('Link removed'); X.refresh(); } catch (er) { X.fail(er); } return;
        }
        var v = P.readForm(d, F); if (!v) return;
        var url = v.url ? P.cleanUrl(v.url) : '';
        if (v.url && !url) { err.textContent = 'That does not look like a link. It should start with https://'; err.hidden = false; u.focus(); return; }
        if (l && l.slot === 'handoff' && !url && !(v.note || '').trim()) { err.textContent = 'Keep a link or a note.'; err.hidden = false; return; }
        var name = (v.title || '').trim() || (o.slot && FOLDERS.indexOf(o.slot) >= 0 ? slotLabel(o.slot) : url ? kind(url) : '');
        try {
          if (l) await DB.update('drive_links', l.id, Object.assign({ url: url || null, title: name }, v.note !== undefined ? { note: v.note } : {}));
          else {
            var row = { url: url, title: name };
            if (o.step) { var t = H.task(o.step); Object.assign(row, { step_id: o.step, project_id: t ? t.project_id || null : null, slot: '' }); }
            else if (o.slot) Object.assign(row, { slot: o.slot, project_id: o.slot === 'shortcut' ? null : o.project });
            else if (v.where === 'shortcut') row.slot = 'shortcut';
            else Object.assign(row, { project_id: v.where, slot: '' });
            await DB.insert('drive_links', row);
          }
          P.closeDrawer(); P.toast(l ? 'Saved' : 'Link added'); X.refresh();
        } catch (er) { err.textContent = er.code === 'exists' || /duplicate|unique/i.test(er.message || '') ? 'That folder already has a link. Change it instead.' : P.friendly(er); err.hidden = false; }
      });
      setTimeout(function () { u.focus(); }, 60);
    });
  }

  /* Set up folders: the names to create in Drive, then one place to paste all the links */
  function openSetup(pid) {
    var p = X.project(pid); if (!p) return;
    var month = (p.shoot_date || P.today()).slice(0, 7), rootName = month + ' ' + H.cname(p.client_id) + ' · ' + p.title;
    var names = rootName + '\n' + P.FOLDER_SLOTS.slice(1).map(function (f) { return '   ' + f[1]; }).join('\n');
    var F = P.FOLDER_SLOTS.map(function (f) { var l = folder(pid, f[0]); return { name: f[0], label: f[1], type: 'url', wide: true, placeholder: 'https://drive.google.com/drive/folders/…', value: l ? l.url : '', help: f[2] }; });
    var body = '<ol class="fsteps"><li><b>Make the folders in Google Drive</b> (in your shared drive, so the team has access). Same names on every project means everyone knows where things are.<div class="copyrow"><textarea readonly rows="6" id="fl-names" aria-label="Folder names">' + esc(names) + '</textarea><button class="btn sm" type="button" data-copy-names>Copy names</button></div></li>'
      + '<li><b>Paste each folder’s link below.</b> In Drive: right-click the folder → Share → Copy link. Leave any you do not use empty.</li></ol>'
      + P.form(F) + '<p class="err" data-err hidden></p>';
    P.drawer('Folders · ' + p.title, body, '<button class="btn" type="button" data-act="save">Save folders</button>', function (d) {
      d.querySelector('[data-copy-names]').addEventListener('click', async function () { try { await navigator.clipboard.writeText(names); P.toast('Copied'); } catch (e) { d.querySelector('#fl-names').select(); P.toast('Select and copy the names'); } });
      d.querySelector('[data-act=save]').addEventListener('click', async function (e) {
        var err = d.querySelector('[data-err]'); err.hidden = true;
        var v = P.readForm(d, F); if (!v) return;
        var bad = P.FOLDER_SLOTS.filter(function (f) { return v[f[0]] && !P.cleanUrl(v[f[0]]); });
        if (bad.length) { err.textContent = bad.map(function (f) { return f[1]; }).join(', ') + ': that is not a link. It should start with https://'; err.hidden = false; return; }
        e.target.disabled = true;
        try {
          for (var i = 0; i < P.FOLDER_SLOTS.length; i++) {
            var f = P.FOLDER_SLOTS[i], url = v[f[0]] ? P.cleanUrl(v[f[0]]) : '', cur = folder(pid, f[0]);
            if (cur && !url) await DB.remove('drive_links', cur.id);
            else if (cur && url !== cur.url) await DB.update('drive_links', cur.id, { url: url });
            else if (!cur && url) await DB.insert('drive_links', { project_id: pid, slot: f[0], url: url, title: f[0] === 'root' ? rootName : f[1] });
          }
          P.closeDrawer(); P.toast('Folders saved'); X.refresh();
        } catch (er) { e.target.disabled = false; err.textContent = P.friendly(er); err.hidden = false; }
      });
    });
  }

  /* ---------- inside a task: what was handed to you, links on the task, the project's folders ---------- */
  function taskCard(t) {
    var inc = incoming(t.id), own = onTask(t.id), p = t.project_id && X.project(t.project_id), add = canAddOn(t);
    return '<header role="none"><h2 style="font-size:16px">Files</h2><span class="muted">' + (inc.length + own.length) + '</span></header>'
      + (inc.length ? '<h3 class="fsub">Handed to this task</h3><ul class="flist small">' + inc.map(function (l) { return handoffLine(l); }).join('') + '</ul>' : '')
      + (own.length ? '<h3 class="fsub">From this task</h3><ul class="flist small">' + own.map(function (l) { return handoffLine(l); }).join('') + '</ul>' : '')
      + (p ? '<h3 class="fsub">' + esc(p.title) + ' folders</h3>' + (P.FOLDER_SLOTS.some(function (f) { return folder(p.id, f[0]); }) ? slotChips(p, { noEdit: true }) : '<p class="muted small">No folders linked yet.' + (H.EDIT() ? ' <a href="#studio/files" data-fl-close>Set them up in Files</a>.' : '') + '</p>') : '')
      + (!inc.length && !own.length && !p ? '<p class="muted small">Links you add here stay with the task.</p>' : '')
      + (add ? '<form class="fadd" data-fl-taskadd novalidate><label class="sr" for="fl-url">Link</label><input id="fl-url" name="url" type="url" inputmode="url" placeholder="Paste a Drive link" autocomplete="off"><label class="sr" for="fl-name">Name</label><input id="fl-name" name="name" placeholder="Name (optional)" autocomplete="off"><button class="btn sm" type="submit">Add link</button></form><p class="err" data-fl-err hidden></p>' : '');
  }
  function wireTask(d, t) {
    var box = d.querySelector('#tk-files'); if (!box) return;
    function redraw() { box.innerHTML = taskCard(H.task(t.id) || t); }
    box.addEventListener('submit', async function (e) {
      if (!e.target.matches('[data-fl-taskadd]')) return; e.preventDefault();
      var fm = e.target, err = box.querySelector('[data-fl-err]'), url = P.cleanUrl(fm.url.value);
      if (!url) { err.textContent = fm.url.value.trim() ? 'That does not look like a link. It should start with https://' : 'Paste a link first.'; err.hidden = false; fm.url.focus(); return; }
      try { var row = await DB.insert('drive_links', { step_id: t.id, project_id: t.project_id || null, slot: '', url: url, title: fm.name.value.trim() || kind(url) }); if (row) S.drive_links = links().concat([row]); redraw(); P.toast('Link added'); var n = box.querySelector('#fl-url'); if (n) n.focus(); }
      catch (er) { err.textContent = P.friendly(er); err.hidden = false; }
    });
    box.addEventListener('click', function (e) {
      var a = e.target.closest('[data-fl-edit]'); if (a) { e.preventDefault(); openLink({ id: a.dataset.flEdit }); return; }
      if (e.target.closest('[data-fl-close]')) P.closeDrawer();
    });
  }

  /* ---------- hand-off: asked right after a task is marked done ---------- */
  function askHandoff(id) {
    var t = H.task(id); if (!t || !t.project_id || !canAddOn(t)) return;
    var p = X.project(t.project_id); if (!p) return;
    var steps = openSteps(p.id, t.id), nx = nextStep(t), dest = folder(p.id, curSlot(p)) || folder(p.id, 'root');
    var to = '<div class="field wide"><label for="ho-to">Hand to</label><select id="ho-to" name="to">' + steps.map(function (s) { return '<option value="' + s.id + '"' + (nx && s.id === nx.id ? ' selected' : '') + '>' + esc(s.title) + ' · ' + esc(s.assignee_id ? H.pname(s.assignee_id) : 'unassigned') + '</option>'; }).join('') + '<option value=""' + (nx ? '' : ' selected') + '>No one: just keep it on the project</option></select></div>';
    var body = '<p class="muted">' + (nx && nx.assignee_id === me.id ? 'Leave the link here so it is ready for your next step, and for anyone who picks it up.' : 'Pass on what you made so ' + (nx && nx.assignee_id ? esc(H.first(nx.assignee_id)) : 'whoever is next') + ' doesn’t have to ask where it is. They get your link and note in their bell and in Files.') + '</p>'
      + (dest ? '<p class="fdest">Save your work in ' + out(dest.url, esc(slotLabel(dest.slot)) + ' ↗', '', 'Open ' + slotLabel(dest.slot) + ' in Google Drive') + ', then copy the link to the file or folder.</p>' : '')
      + '<form class="formgrid" id="ho-form" novalidate>' + to
      + '<div class="field wide"><label for="ho-url">Link to what you made</label><input id="ho-url" name="url" type="url" inputmode="url" placeholder="https://drive.google.com/…" autocomplete="off"></div>'
      + '<div class="field wide"><label for="ho-name">Name</label><input id="ho-name" name="name" placeholder="' + esc(t.title) + ' v1" autocomplete="off"></div>'
      + '<div class="field wide"><label for="ho-note">Note for the next person</label><textarea id="ho-note" name="note" rows="3" placeholder="What they need to know: what is done, what is temporary, where to start"></textarea></div></form>'
      + '<p class="err" data-err hidden></p>';
    P.drawer('Done · hand off ' + t.title, body, '<button class="btn ghost" type="button" data-act="skip">Skip</button><button class="btn" type="button" data-act="go">Hand off</button>', function (d) {
      var fm = d.querySelector('#ho-form');
      d.addEventListener('click', async function (e) {
        var a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'skip') { P.closeDrawer(); return; }
        var err = d.querySelector('[data-err]'), raw = fm.url.value.trim(), url = raw ? P.cleanUrl(raw) : '', note = fm.note.value.trim(), toId = fm.to.value || null;
        if (raw && !url) { err.textContent = 'That does not look like a link. It should start with https://'; err.hidden = false; fm.url.focus(); return; }
        if (!url && !note) { err.textContent = 'Add a link, a note, or both. Or choose Skip.'; err.hidden = false; fm.url.focus(); return; }
        a.disabled = true;
        try {
          await DB.insert('drive_links', { slot: 'handoff', step_id: t.id, project_id: p.id, to_step: toId, url: url || null, note: note, title: fm.name.value.trim() || (url ? t.title : 'Note from ' + t.title) });
          var tt = toId && H.task(toId);
          P.closeDrawer(); P.toast(tt && tt.assignee_id ? 'Handed to ' + H.first(tt.assignee_id) : 'Saved on ' + p.title); X.refresh();
        } catch (er) { a.disabled = false; err.textContent = P.friendly(er); err.hidden = false; }
      });
      setTimeout(function () { fm.url.focus(); }, 60);
    });
  }

  /* ---------- clicks on the Files tab ---------- */
  document.addEventListener('click', function (e) {
    var a = e.target.closest('[data-drive-link]');
    if (a && !P.live && /\/sample-/.test(a.getAttribute('href') || '')) { e.preventDefault(); P.toast('Sample link. In the live portal this opens it in Google Drive.'); return; }
    if (!e.target.closest('.files')) return;
    if ((a = e.target.closest('[data-fl-add]'))) { var v = a.dataset.flAdd; openLink(v === 'shortcut' ? { slot: 'shortcut' } : { project: v }); }
    else if ((a = e.target.closest('[data-fl-slot]'))) { var ps = a.dataset.flSlot.split(':'), cur = folder(ps[0], ps[1]); openLink(cur ? { id: cur.id } : { project: ps[0], slot: ps[1] }); }
    else if ((a = e.target.closest('[data-fl-edit]'))) openLink({ id: a.dataset.flEdit });
    else if ((a = e.target.closest('[data-fl-setup]'))) openSetup(a.dataset.flSetup);
  });

  return { view: view, taskCard: taskCard, wireTask: wireTask, askHandoff: askHandoff, waiting: function () { return forMe().length; }, folder: folder, icon: icon, kind: kind };
};
