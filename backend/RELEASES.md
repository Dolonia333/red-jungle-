# LATM portal backend releases

## Schema 3 (2026-11-10 UI build)

Apply on the NAS Supabase DB:

```sh
docker exec -i supabase-db psql -U postgres < /volume1/docker/latm/backend/schema.sql
```

Then expose the schema to PostgREST (add `latm` to `PGRST_DB_SCHEMAS`) and restart `supabase-rest` / `supabase-kong`.

Edge functions live in `/volume1/docker/supabase-project/volumes/functions/` and are loaded by `supabase-edge-functions`.

Frontend `portal/config.js` must set `supabaseUrl` + `supabaseAnonKey`. This deploy uses same-origin `/sb/` proxied to Kong so Cloudflare basic-auth on `supabase.dolonia.cloud` does not block the browser.
