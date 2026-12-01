# Look At This Media — website + backend (no secrets)

Static marketing site, client/team portal UI, and backend source for lookatthismedia.com.

**This repo has no keys, passwords, or login credentials.** Fill those on the server only.

## Website

Marketing pages at repo root + `portal/` UI.

```bash
npx --yes serve .
```

Copy `portal/config.example.js` → `portal/config.js` and set your anon key for live mode.

## Backend

See `backend/`:

| Path | Purpose |
|------|---------|
| `backend/schema.sql` | Postgres schema `latm` (tables, RLS, RPCs, triggers) |
| `backend/fix-rls.sql` | RLS helper fix (no recursion on profiles) |
| `backend/seed.sql` | Non-secret seed rows |
| `backend/functions/*` | Edge functions (`invite-user`, `register-client`, `pay`, `gcal`, `notify`, …) |
| `backend/deploy-nas.sh` | NAS deploy helper (reads keys from host env files, does not store them) |
| `backend/site.config.example.json` | Portal build config template |
| `backend/.env.example` | Env var names for functions / deploy |

Apply schema on your Supabase DB, expose schema `latm` to PostgREST, deploy functions, then point `portal/config.js` at your project (or same-origin `/sb/` proxy).

Details: `backend/RELEASES.md`.
