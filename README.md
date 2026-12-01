# Look At This Media — website

Static marketing site + client/team portal UI for lookatthismedia.com.

## Local preview

Any static server from the repo root:

```bash
npx --yes serve .
```

Then open the printed local URL (portal at `/portal/login.html`).

## Notes

- Portal talks to Supabase through same-origin `/sb/` when deployed behind the NAS nginx proxy.
- Contact form posts to `/api/inquiry` (proxied to n8n in production).
- This repo is the website front end only — not the database schema or edge functions.
