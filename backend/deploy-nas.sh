#!/bin/sh
# Deploy LATM portal backend onto the NAS (schema + functions + nginx + portal config).
set -eu
PATH="/usr/local/bin:/bin:/usr/bin:$PATH"
DOCKER="${DOCKER:-/usr/local/bin/docker}"
ROOT=/volume1/docker/latm
BACKEND="$ROOT/backend"
PUBLIC="$ROOT/public"
NGINX="$ROOT/deploy/nas/nginx.conf"
FN_ROOT=/volume1/docker/supabase-project/volumes/functions
ENV_FILE=/volume1/docker/supabase-project/.env
ANON_KEY=$(grep '^ANON_KEY=' "$ENV_FILE" | cut -d= -f2-)

echo "== apply schema =="
"$DOCKER" exec -i supabase-db psql -U postgres -v ON_ERROR_STOP=1 < "$BACKEND/schema.sql"
"$DOCKER" exec -i supabase-db psql -U postgres -v ON_ERROR_STOP=1 < "$BACKEND/seed.sql"

echo "== expose latm schema to PostgREST =="
if grep -q 'PGRST_DB_SCHEMAS' "$ENV_FILE"; then
  if grep -q 'PGRST_DB_SCHEMAS=.*latm' "$ENV_FILE"; then
    echo "PGRST already includes latm"
  else
    # Append latm to existing schemas list
    sed -i 's/^PGRST_DB_SCHEMAS=\(.*\)$/PGRST_DB_SCHEMAS=\1,latm/' "$ENV_FILE"
  fi
else
  echo 'PGRST_DB_SCHEMAS=public,storage,graphql_public,latm' >> "$ENV_FILE"
fi

# Also set on running rest container via recreate
cd /volume1/docker/supabase-project
"$DOCKER" compose up -d --force-recreate --no-deps rest kong 2>/dev/null || \
  "$DOCKER" restart supabase-rest supabase-kong || true

echo "== install edge functions =="
for name in invite-user register-client pay gcal notify crm-mail ai; do
  mkdir -p "$FN_ROOT/$name"
  cp -a "$BACKEND/functions/$name/index.ts" "$FN_ROOT/$name/index.ts"
  echo "installed $name"
done
# Ensure main router can see functions (self-hosted supabase loads folder names)
"$DOCKER" restart supabase-edge-functions 2>/dev/null || true

echo "== patch nginx for /sb/ supabase proxy =="
if grep -q 'location /sb/' "$NGINX"; then
  echo "nginx /sb/ already present"
else
  python3 - "$NGINX" <<'PY'
from pathlib import Path
import sys
p = Path(sys.argv[1])
text = p.read_text()
block = '''
    # Browser talks to same-origin /sb → Kong (avoids Cloudflare basic-auth on supabase.dolonia.cloud)
    location /sb/ {
        proxy_pass http://172.17.0.1:8000/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
        proxy_buffering off;
        client_max_body_size 20m;
    }

'''
needle = '    location = /api/inquiry'
if needle not in text:
    raise SystemExit('inquiry location missing')
p.write_text(text.replace(needle, block + needle, 1))
print('nginx patched')
PY
fi

echo "== write portal config.js =="
python3 - "$PUBLIC/portal/config.js" "$ANON_KEY" <<'PY'
from pathlib import Path
import sys, json
path = Path(sys.argv[1])
anon = sys.argv[2]
# Empty supabaseUrl → portal.js will use location.origin + '/sb'
cfg = {
  "supabaseUrl": "",
  "supabaseAnonKey": anon,
  "supabaseSchema": "latm",
  "crm": {"edition": "studio", "autoSendLeads": True},
}
path.write_text(
  '/* Written by deploy-nas.sh from backend/site.config.json */\n'
  + 'window.LATM_PORTAL = ' + json.dumps(cfg) + ';\n'
  + 'window.LATM_BUILD = "2026.11.10-2aa8dad"; window.LATM_SCHEMA = 3;\n'
)
print(path, 'written')
PY

echo "== patch portal.js for schema + same-origin /sb =="
python3 - "$PUBLIC/portal/portal.js" <<'PY'
from pathlib import Path
import sys
p = Path(sys.argv[1])
text = p.read_text()
old = "if (!sb) sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } });"
new = """if (!sb) {
      var _url = CFG.supabaseUrl || (location.origin + '/sb');
      var _schema = CFG.supabaseSchema || 'latm';
      sb = window.supabase.createClient(_url, CFG.supabaseAnonKey, {
        auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' },
        db: { schema: _schema }
      });
    }"""
if old not in text:
    if "db: { schema:" in text:
        print('portal.js already patched')
    else:
        raise SystemExit('createClient line not found')
else:
    text = text.replace(old, new, 1)
text = text.replace(
    "var LIVE = !!(CFG.supabaseUrl && CFG.supabaseAnonKey);",
    "var LIVE = !!CFG.supabaseAnonKey; /* url may be blank → same-origin /sb */",
)
# realtime schema public → latm
text = text.replace("schema: 'public', table: table", "schema: (CFG.supabaseSchema || 'latm'), table: table")
text = text.replace("schema: 'public', table: 'chat_messages'", "schema: (CFG.supabaseSchema || 'latm'), table: 'chat_messages'")
# Live mode: also allow register-client
if "register-client" not in text:
    text = text.replace(
      "invite: async function (p) {",
      "registerClient: async function (p) {\n      var r = await client().functions.invoke('register-client', { body: Object.assign({ redirectTo: location.origin + location.pathname.replace(/[^/]*$/, '') + 'login.html' }, p) });\n      if (r.error) throw r.error; if (r.data && r.data.error) throw new Error(r.data.error); return r.data;\n    },\n    invite: async function (p) {"
    )
p.write_text(text)
print('portal.js patched')
PY

echo "== patch login.html for create-account =="
python3 - "$PUBLIC/portal/login.html" <<'PY'
from pathlib import Path
import sys
p = Path(sys.argv[1])
text = p.read_text()
if 'data-create-account' in text:
    print('login already has create-account')
else:
    # Insert create-account UI before staff preview buttons if present
    marker = 'Open the team command center'
    block = '''
    <div id="create-wrap" hidden style="margin-top:18px;text-align:left">
      <h2 style="font-size:18px;margin:0 0 8px">Create a client account</h2>
      <p class="muted" style="margin:0 0 12px">We will email you a sign-in link. No password needed.</p>
      <form id="create-form">
        <label>Name<input name="name" required></label>
        <label>Email<input name="email" type="email" required></label>
        <label>Company (optional)<input name="company"></label>
        <label>What do you need?<textarea name="message" rows="3" placeholder="Optional brief"></textarea></label>
        <button class="btn" type="submit">Create account & email link</button>
      </form>
      <p class="err" id="create-err" hidden></p>
    </div>
    <p style="margin-top:16px"><button type="button" class="btn ghost" data-create-account>New client? Create an account</button></p>
    <!-- '''
    if marker in text:
        text = text.replace(marker, block + marker, 1)
    else:
        text = text.replace('</body>', block + '</body>', 1)
    # Add script hook before </body>
    script = '''
<script>
Portal.ready(async function () {
  var btn = document.querySelector('[data-create-account]');
  var wrap = document.getElementById('create-wrap');
  if (btn && wrap) btn.addEventListener('click', function () { wrap.hidden = !wrap.hidden; });
  var form = document.getElementById('create-form');
  if (!form) return;
  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    var err = document.getElementById('create-err');
    err.hidden = true;
    var fd = new FormData(form);
    var payload = { name: fd.get('name'), email: fd.get('email'), company: fd.get('company'), message: fd.get('message') };
    try {
      if (!Portal.live) throw new Error('Backend is still in preview mode. Ask the studio to finish setup.');
      await Portal.DB.registerClient(payload);
      alert('Check your email for a sign-in link.');
      form.reset();
    } catch (ex) {
      err.textContent = Portal.friendly ? Portal.friendly(ex) : String(ex.message || ex);
      err.hidden = false;
    }
  });
});
</script>
'''
    if 'data-create-account' in text and 'registerClient' not in text.split('create-form')[-1]:
        text = text.replace('</body>', script + '</body>', 1)
    p.write_text(text)
    print('login.html patched')
PY

echo "== patch client portal for booking meetings =="
python3 - "$PUBLIC/portal/client.js" <<'PY'
from pathlib import Path
import sys
p = Path(sys.argv[1])
text = p.read_text()
if 'Book a meeting' in text:
    print('client.js already has booking CTA')
else:
    old = "can('messages', 'edit') ? '<a class=\"btn light\" href=\"#messages\">Message us</a>' : ''"
    new = "can('messages', 'edit') ? '<a class=\"btn light\" href=\"#messages\">Message us</a><a class=\"btn ghost\" href=\"#messages\" data-book-meeting=\"\">Book a meeting</a>' : ''"
    if old in text:
        text = text.replace(old, new, 1)
    # click handler
    if 'data-book-meeting' not in text.split('addEventListener')[0] or True:
        hook = """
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
"""
        if 'data-book-meeting' in text and 'closest(\'[data-book-meeting]\')' not in text:
            text += "\n" + hook
    p.write_text(text)
    print('client.js patched')
PY

echo "== recreate latm-web to pick up nginx =="
cd "$ROOT/deploy/nas"
"$DOCKER" compose -f docker-compose.yml up -d --no-build --force-recreate
sleep 2
"$DOCKER" ps --filter name=latm-web --format '{{.Names}} {{.Status}} {{.Ports}}'

echo "== auth redirect URLs note =="
echo "Add https://lookatthismedia.com/portal/login.html and http://192.168.1.237:8090/portal/login.html to Supabase Auth redirect allow list."

echo "== smoke =="
curl -sS -o /dev/null -w 'home %{http_code}\n' http://127.0.0.1:8090/
curl -sS -o /dev/null -w 'sb %{http_code}\n' -H "apikey: $ANON_KEY" -H "Authorization: Bearer $ANON_KEY" http://127.0.0.1:8090/sb/rest/v1/
curl -sS http://127.0.0.1:8090/portal/config.js | head -c 240; echo
"$DOCKER" exec supabase-db psql -U postgres -c "select version from latm.schema_meta;"
echo DONE
