/* Look At This Media · a proposal the client opens from a private link, signs, and pays the deposit on.
   No account needed: the link's token is the key (get_proposal / sign_proposal in schema.sql). */
Portal.ready(async function () {
  var P = Portal, DB = P.DB, esc = P.esc, money = P.money;
  var token = new URLSearchParams(location.search).get('t') || '';
  var view = P.$('#view'), prop = null, sigData = '';
  if (!P.live) P.$('#demo-slot').innerHTML = '<aside class="demo" aria-label="Preview notice"><span><b>Preview.</b> This is the page your client sees. Signing here only changes the sample data in this tab.</span><a class="btn ghost sm" href="team.html#proposals" style="color:inherit">Back to Proposals</a></aside>';

  function head() {
    return '<div class="top"><a class="brand" href="../"><img src="latm-badge.png" alt=""><span class="wordmark">Look At This Media</span></a><button class="btn ghost sm noprint" type="button" data-print>Print or save</button></div>';
  }
  function itemsTable(p) {
    var dep = Math.round(p.total * p.deposit_pct) / 100;
    return '<table><caption class="sr">What is included</caption><tbody>' + (p.items || []).map(function (x) { return '<tr><td>' + esc(x.label) + '</td><td class="num">' + money(x.amount) + '</td></tr>'; }).join('') + '</tbody>'
      + '<tfoot><tr><td>Total</td><td class="num">' + money(p.total) + '</td></tr>' + (p.deposit_pct ? '<tr class="dep"><td>Deposit to book (' + p.deposit_pct + '%)</td><td class="num">' + money(dep) + '</td></tr><tr class="dep"><td>Balance, due on delivery</td><td class="num">' + money(p.total - dep) + '</td></tr>' : '') + '</tfoot></table>';
  }
  function payBox(p) {
    var d = p.deposit, pay = p.pay || {};
    if (!d) return '';
    if (d.status === 'paid') return '<div class="paybox"><span class="badge ok">Deposit paid · ' + esc(d.number) + '</span><p class="muted">Thank you. Your date is booked.</p></div>';
    var btn = d.pay_url ? '<a class="btn" href="' + esc(d.pay_url) + '" target="_blank" rel="noopener">Pay the ' + money(d.amount) + ' deposit</a>'
      : (pay.online_pay || !P.live) ? '<button class="btn" type="button" data-pay>Pay the ' + money(d.amount) + ' deposit</button>'
      : pay.default_pay_url ? '<a class="btn" href="' + esc(pay.default_pay_url) + '" target="_blank" rel="noopener">Pay the ' + money(d.amount) + ' deposit</a>' : '';
    return '<div class="paybox">' + (btn || '<p>We will send you the payment details for <b>' + money(d.amount) + '</b> today.</p>')
      + '<p class="muted small" style="text-align:center">Invoice ' + esc(d.number) + '. ' + esc(pay.pay_note || '') + (btn && !pay.online_pay && pay.default_pay_url && !d.pay_url ? ' Please put ' + esc(d.number) + ' in the payment note.' : '') + '</p></div>';
  }
  function render() {
    var p = prop;
    if (!p) { view.innerHTML = head() + '<section><div class="empty"><b>This proposal link does not work.</b>It may have been replaced or withdrawn. Ask us for a fresh link.</div></section>'; return; }
    var meta = '<div class="meta"><span>For <b>' + esc(p.contact_name) + '</b>' + (p.company ? ', ' + esc(p.company) : '') + '</span><span>' + esc(p.number) + '</span>' + (p.shoot_date ? '<span>Date: <b>' + esc(P.date(p.shoot_date, true)) + '</b></span>' : '') + (p.valid_until && p.status === 'sent' ? '<span>Good until ' + esc(P.date(p.valid_until)) + '</span>' : '') + '</div>';
    var body = head() + '<span class="eyebrow">' + esc(p.service || 'Proposal') + '</span><h1>' + esc(p.title) + '</h1>' + meta
      + '<section aria-label="What is included">' + itemsTable(p) + '</section>'
      + (p.terms ? '<section><h2 style="font-size:18px;margin-bottom:10px">Terms</h2><p class="terms">' + esc(p.terms) + '</p></section>' : '');
    if (p.status === 'signed') {
      body += '<section class="done"><span class="badge ok">Signed</span><h2>Thank you, ' + esc((p.signed_name || p.contact_name).split(' ')[0]) + '.</h2><p class="muted">Signed by ' + esc(p.signed_name) + ' on ' + esc(new Date(p.signed_at).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' })) + '. We will be in touch to plan the details.</p>' + payBox(p) + '</section>';
    } else if (p.expired) {
      body += '<section class="done"><h2>This proposal has expired.</h2><p class="muted">Prices and dates may have changed. Reply to our email and we will send a fresh one.</p></section>';
    } else {
      body += '<section class="noprint" aria-labelledby="sign-h"><h2 id="sign-h" style="font-size:22px">Sign to book</h2><p class="muted">Signing confirms the scope and price above' + (p.deposit_pct ? ' and books your date once the deposit is paid' : '') + '.</p>'
        + '<form id="sign" novalidate><div class="field" style="margin-top:14px"><label for="sig-name">Your full name</label><input id="sig-name" autocomplete="name" required value=""></div>'
        + '<div class="field" style="margin-top:14px"><span class="label" style="font-size:13px;font-weight:500;color:var(--fg2)" id="pad-l">Signature (optional, draw with your finger or mouse)</span><div class="sigpad"><canvas id="pad" aria-labelledby="pad-l" role="img"></canvas><span id="pad-hint">Sign here</span></div><button class="btn quiet sm" type="button" data-clear style="align-self:flex-start">Clear</button></div>'
        + '<label class="tick big" style="margin-top:8px"><input type="checkbox" id="agree"><span>I agree to the scope, price and terms above.</span></label>'
        + '<p class="err" id="sign-err" hidden></p><div class="btnrow"><button class="btn" type="submit">Sign' + (p.deposit_pct ? ' and book' : '') + '</button></div></form></section>';
    }
    view.innerHTML = body;
    wirePad();
  }
  function wirePad() {
    var c = P.$('#pad'); if (!c) return;
    var ctx = c.getContext('2d'), drawing = false, any = false;
    function size() { var r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1; c.width = r.width * dpr; c.height = r.height * dpr; ctx.scale(dpr, dpr); ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#1D1D1F'; }
    size();
    function pt(e) { var r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
    c.addEventListener('pointerdown', function (e) { drawing = true; c.setPointerCapture(e.pointerId); var p = pt(e); ctx.beginPath(); ctx.moveTo(p[0], p[1]); });
    c.addEventListener('pointermove', function (e) { if (!drawing) return; var p = pt(e); ctx.lineTo(p[0], p[1]); ctx.stroke(); if (!any) { any = true; P.$('#pad-hint').hidden = true; } });
    c.addEventListener('pointerup', function () { drawing = false; if (any) sigData = c.toDataURL('image/png'); });
    P.$('[data-clear]').addEventListener('click', function () { ctx.clearRect(0, 0, c.width, c.height); any = false; sigData = ''; P.$('#pad-hint').hidden = false; });
  }
  view.addEventListener('submit', async function (e) {
    if (e.target.id !== 'sign') return; e.preventDefault();
    var err = P.$('#sign-err'), name = P.$('#sig-name').value.trim();
    if (name.length < 2) { err.textContent = 'Type your full name to sign.'; err.hidden = false; P.$('#sig-name').focus(); return; }
    if (!P.$('#agree').checked) { err.textContent = 'Tick the box to agree to the terms.'; err.hidden = false; P.$('#agree').focus(); return; }
    var b = e.target.querySelector('[type=submit]'); b.disabled = true; b.textContent = 'Signing…';
    try { prop = await DB.signProposal(token, name, sigData); render(); window.scrollTo(0, P.$('.done').offsetTop - 20); P.$('.done').setAttribute('tabindex', '-1'); P.$('.done').focus({ preventScroll: true }); }
    catch (er) { b.disabled = false; b.textContent = 'Sign'; err.textContent = er.message || P.friendly(er); err.hidden = false; }
  });
  view.addEventListener('click', async function (e) {
    if (e.target.closest('[data-print]')) { window.print(); return; }
    var t = e.target.closest('[data-pay]'); if (!t) return;
    t.disabled = true; t.textContent = 'Opening checkout…';
    try {
      var r = await DB.payInvoice(null, token);
      if (r && r.url) { location.href = r.url; return; }
      prop = await DB.getProposal(token); render(); P.toast('Deposit paid. Thank you!');
    } catch (er) { t.disabled = false; t.textContent = 'Pay the deposit'; P.toast((er && er.message) || 'Checkout is not available right now.'); }
  });
  try { prop = token ? await DB.getProposal(token) : null; } catch (er) { prop = null; }
  if (prop && /[?&]paid=1/.test(location.search) && prop.deposit && prop.deposit.status !== 'paid') { setTimeout(async function () { prop = await DB.getProposal(token); render(); }, 2500); }
  render();
  document.title = (prop ? prop.title + ' · ' : '') + 'Look At This Media';
});
