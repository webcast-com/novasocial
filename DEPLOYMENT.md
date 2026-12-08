# Deploying to https://nova.hyper.co.ke

`nova.hyper.co.ke` is a **subdomain of `hyper.co.ke`**, so it can point to any host with a plain **CNAME record**. The repo currently has two deploy targets, and only one of them can serve this app:

| Target | What it is | Can run VibePulse? |
|---|---|---|
| `*.vercel.app` (Vercel production) | Next.js Node server | ✅ Yes — auth, API routes, SSE, uploads |
| GitHub Pages (`webcast-com.github.io/novasocial`) | static HTML export | ❌ No — no `/api/*`, no sessions, no database |

This is a full-stack Next.js app: every feature calls `/api/...` route handlers, sessions are httpOnly cookies, realtime uses SSE (`/api/stream`), and data lives in PostgreSQL (Supabase). A static export cannot run any of that, so **do not point the CNAME at GitHub Pages** — the site would render, then every button would fail.

---

## 1. Point the CNAME at Vercel

1. **Vercel → project → Settings → Domains → Add** → `nova.hyper.co.ke`.
   Vercel shows the record to create, usually:
   ```
   Type:  CNAME
   Host:  nova
   Value: cname.vercel-dns.com    (copy the exact value Vercel shows — it may be project-specific)
   TTL:   Auto / 3600
   ```
2. **DNS provider for `hyper.co.ke`** (Cloudflare / Namecheap / Hostinger…):
   - replace any existing `nova` record (it currently points at GitHub Pages),
   - if the provider is Cloudflare, set the record to **DNS only (grey cloud)** until Vercel shows “Valid Configuration” — the proxy blocks Vercel's certificate issuance. You can re-enable proxying later if you want Cloudflare's WAF, but keep SSL mode **Full (strict)**.
3. Wait for **Valid Configuration** + an issued Let's Encrypt certificate in Vercel (minutes; DNS to 24 h).
4. In **GitHub → repo → Settings → Pages**, remove `nova.hyper.co.ke` from *Custom domain* (leave the Pages URL as `webcast-com.github.io/novasocial` or park Pages). Two hosts claiming the same domain mostly causes confusing, stale DNS.

Verify:

```bash
dig +short CNAME nova.hyper.co.ke     # → cname.vercel-dns.com.
curl -sI https://nova.hyper.co.ke | head -3   # → 200
curl -s  https://nova.hyper.co.ke/api/health  # → {"success":true,...}
```

## 2. Environment variables on Vercel

The app reads everything from the environment; no secrets are committed. In **Vercel → Settings → Environment Variables** (Production) set:

```bash
# Supabase project "novasocial" (ref skppxomyemerpftfrhdi)
NEXT_PUBLIC_SUPABASE_URL=https://skppxomyemerpftfrhdi.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...        # public, RLS protects data
SUPABASE_SECRET_KEY=sb_secret_...                              # server-only, never NEXT_PUBLIC_

# Database: use the Supabase pooler connection string (Project → Connect)
DATABASE_URL=postgresql://postgres.<ref>:<password>@aws-0-us-east-1.pooler.supabase.com:6543/postgres

# Canonical public URL — used for metadata, OG tags, referral links, sitemap
NEXT_PUBLIC_SITE_URL=https://nova.hyper.co.ke

AUTH_MODE=supabase
NODE_ENV=production
```

Then redeploy (`git push` to the Vercel-connected branch, or *Redeploy* in the dashboard). Apply the schema to Supabase once:

```bash
supabase db push        # or paste supabase/migrations/*.sql into the SQL editor
```

## 3. Supabase Auth

Already configured for this project:

- **Site URL**: `https://nova.hyper.co.ke`
- **Redirect allow list**: `https://nova.hyper.co.ke/**`, `https://nova.hyper.co.ke/auth/callback`, plus `localhost:3000` for development.

Members sign in by username; the app derives the Supabase email as `<username>@members.vibepulse.app`. Changing the public URL does **not** change those emails, so existing accounts keep working.

## 4. What is in this branch

| Change | Why |
|---|---|
| `next.pages.config.ts` + updated `.github/workflows/nextjs.yml` | GitHub Pages needs `output: "export"`; `configure-pages@v6` no longer injects it (the previous run failed on `/api/activity`). The Pages job copies this config before building, keeping `next.config.ts` untouched for Vercel. `basePath` auto-detects: `/novasocial` on `github.io`, none on the custom domain. |
| `src/app/layout.tsx`, `api/og/referral`, `ReferralHub`, `profile`, `SocialPreviewCard` | Share/metadata URLs now default to `https://nova.hyper.co.ke` (override with `NEXT_PUBLIC_SITE_URL`) instead of the unused `vibepulse.io`. |
| `src/app/robots.ts`, `src/app/sitemap.ts` | `robots.txt` + `sitemap.xml` for the custom domain, and they keep the static export buildable (`force-static`). |

`npm run build` (Vercel path), the static Pages build, and `npm run typecheck` all pass on this branch.

---

## Why not GitHub Pages at the CNAME?

GitHub Pages was serving this repo as a static export. Even with a perfect CNAME setup:

- `/api/auth/*`, `/api/posts`, `/api/bootstrap`… all **404** — no server, no database connection.
- Clients fetch `/api/stream` for SSE; static hosting cannot hold that connection open.
- Media uploads (`/api/uploads`) write to `public/uploads` or Supabase Storage through a server route.

If the goal is a no-cost static marketing shell, keep Pages on its `github.io` URL and use it only as a landing page; the product itself needs Vercel/Railway/any Node host.

## Alternative: Railway instead of Vercel

A Railway deployment already exists on the repo (`resplendent-truth / production`). The steps are the same — add the environment variables above, then in Railway **Settings → Networking → Custom Domain** add `nova.hyper.co.ke` and create:

```
Type: CNAME   Host: nova   Value: <the value Railway shows, e.g. your-service.up.railway.app>
```

## Verify the whole path

```bash
curl -s https://nova.hyper.co.ke/api/health
curl -s https://nova.hyper.co.ke/robots.txt
curl -s https://nova.hyper.co.ke/sitemap.xml | head
# sign-in round trip (returns set-cookie on success)
curl -si -X POST https://nova.hyper.co.ke/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin_maya","password":"password123"}' | head -12
```
