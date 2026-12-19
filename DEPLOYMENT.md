# Deployment runbook

The product is a **fully static site** published by GitHub Pages at
**https://nova.hyper.co.ke**. There is no Node server in production: the browser
talks to Supabase directly (PostgREST for reads, `app_rpc` for writes, Storage
for media, Realtime for live updates).

| Host | What runs there | Status |
|---|---|---|
| **GitHub Pages** → `https://nova.hyper.co.ke` | the exported Next.js site (`out/`) | ✅ production |
| Supabase project `skppxomyemerpftfrhdi` | Postgres, Auth, Storage, Realtime | ✅ production backend |

There is nothing else to deploy, and no server environment to keep alive.

---

## 1. Point the domain at Pages

1. **GitHub → repo → Settings → Pages** → Source: *GitHub Actions*.
2. **Custom domain**: `nova.hyper.co.ke` (this matches `public/CNAME`, which the
   workflow ships inside `out/` so the domain survives every deploy).
3. **DNS at the registrar**:

   | Type | Name | Value |
   |---|---|---|
   | CNAME | `nova` | `webcast-com.github.io` |

   If the DNS provider is Cloudflare, start with the record **DNS only (grey
   cloud)**. Proxying on first is fine too, but Pages must still be able to issue
   its certificate (see §4).
4. Enable **Enforce HTTPS** once GitHub reports the certificate as issued.

Verify:

```bash
dig +short CNAME nova.hyper.co.ke     # → webcast-com.github.io.
curl -sI https://nova.hyper.co.ke | head -1   # HTTP/2 200
```

## 2. Deploy

`.github/workflows/nextjs.yml` runs on every push to `main`, on demand from the
Actions tab, and daily at **06:17 UTC** for scheduled catalog/SEO refreshes.
Scheduled workflows run from the default branch; browser live listing refreshes
are separate and do not rewrite exported routes or sitemaps:

```
npm ci → copy next.pages.config.ts over next.config.ts → catalog snapshot/manifest/sitemap scripts → static build wrapper → export finalizer → upload ./out → deploy-pages
```

Nothing in the build requires environment variables: the Supabase URL and the
publishable key are baked into `src/lib/supabase/config.ts` as build-time
defaults. Set `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
as repository variables only if you want to override them for the deployed site.
Normal npm dev/build commands and the Pages generation step explicitly set
`EPORNER_SITEMAP_ONLINE=1` for the new best-effort catalog fetch. Running the
fetcher directly remains offline by default, and `EPORNER_SITEMAP_OFFLINE=1`
forces checked-in/previous fallbacks for local builds. The existing related-video
refresh remains separately opt-in. In the Pages workflow,
`EPORNER_CATALOG_REQUIRE_SNAPSHOT=1` makes an online run with no validated
external listings fail before the deploy job, rather than silently shipping an
empty catalog. The homepage also polls the provider in the browser every five
minutes while visible; this supplies fresh interactive listings without changing
the static export or its SEO artifacts. The workflow passes the optional
`NEXT_PUBLIC_EPORNER_API_BASE` repository variable to both acquisition and the
browser bundle. If the provider blocks the runner or browser CORS, set that
variable to a public HTTPS proxy that allows the site origin; otherwise leave it
unset to use the direct API.

The SEO manifest stage uses 60 listings per request and a default 220-request
sequential hub budget, separate from the fetcher’s 100-performer cap. The build
wrapper omits only routes with no validated static params during an empty
offline export and restores the source files afterward. The finalizer audits
that every advertised permanent route exists before writing `sitemap.xml`,
`video-sitemap.xml`, `robots.txt`, and `llms.txt`; it does not modify Next’s
hydration tree.

**`basePath`**: `next.pages.config.ts` uses `NEXT_PUBLIC_BASE_PATH` only when it
is explicitly set (for example `/novasocial` for a GitHub Pages project preview).
The custom domain build leaves it empty because custom domains are served from
the root. Set `NEXT_PUBLIC_SITE_URL` to the same public origin/path when using a
prefix; canonical metadata, JSON-LD, robots, and both sitemaps preserve that
prefix without doubling it. `next.config.ts` uses no base path locally and
`trailingSlash: true`.

## 3. Supabase configuration

| Setting | Value |
|---|---|
| Project ref | `skppxomyemerpftfrhdi` |
| Site URL | `https://nova.hyper.co.ke` |
| Redirect allow-list | `https://nova.hyper.co.ke`, `https://webcast-com.github.io/novasocial`, `http://localhost:3000` |
| Sign-ups | enabled, **email autoconfirm on** (no mail provider needed) |
| First admin | the first account to register on `/join` becomes admin |

Auth identities are synthetic: the client turns a username into
`<username>@members.vibepulse.app` before calling `signUp`, and `app_signup()`
rejects any identity outside that domain — so the Auth project cannot be used as
a general-purpose account store.

Storage: bucket **`uploads`** (public read, 50 MB, images + video). Members may
insert into their own `<auth uid>/…` folder and delete their own objects; the
bucket must stay public because the exported site renders the public URLs, not
signed ones.

Apply schema changes once, from the repo:

```bash
supabase db push          # or paste the migration into the SQL editor
```

The migrations are idempotent, so re-running them is safe. They also seed the
points economy (activity rules, quests, rewards, chat channels, one flash event);
members are created by signing up, not by the seed.

## 4. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Pages shows a certificate warning right after the domain change | DNS is still propagating, or a proxy is in front of Pages. Set the record to DNS-only, wait, then re-enable proxying. |
| Site loads but every read is empty | RLS is working but the caller is anonymous — sign in. If it happens while signed in, check that `users` still has the column grant from `20261208002000_harden_public_access.sql`. |
| `permission denied for table users` | A read used `select("*")` on `users`; only the public profile columns are granted. Use the explicit list in `src/lib/client/api.ts` (`USER_COLUMNS`). |
| `unknown_action` from a mutation | The deployed `app_rpc` does not know that action. Re-apply the migrations — the full dispatcher lives in `supabase/migrations/20261208001400_client_backend_signup.sql`. |
| Registration says “Could not create your account” | `app_signup` raised; the most common cause is an Auth identity whose email is not on `@members.vibepulse.app` (check the Auth user), or the `signup` branch missing from the deployed `app_rpc`. |
| Uploads fail with `new row violates row-level security policy` | The object path did not start with the caller's `auth.uid()`. |
| Realtime events never arrive | The table is not in the `supabase_realtime` publication. |
| A live room shows "connecting…" and never plays | No TURN relay is configured, or the room expired: check `NEXT_PUBLIC_TURN_*` (see README) and that the host page is still open (it heartbeats every 15 s). |
| A broadcast stays listed after the host closed the tab | Apply `20261210000000_live_rooms_public_access.sql`; without it nothing retires the room. |
| Groups page: "Could not create group" / 42804 on `is_direct` | The deployed `chat_create_group` had `is_direct` and `created_by_id` swapped. Apply `20261210001000_communities_fix.sql`. |
| Groups page: roster empty or `permission denied for table community_memberships` | The page read RLS tables directly. Apply `20261210001000_communities_fix.sql` (the roster/ list/history now go through `app_community_roster`, `app_community_list` and `app_chat_messages`). |

## 5. Verifying a deploy

```bash
node scripts/test-supabase-sql.mjs   # 48 SQL/RPC/RLS checks (PGlite, no network)
node scripts/e2e-client-layer.mjs    # drives the real browser data layer end to end
npm run typecheck && npm run build   # static export must succeed
```

The E2E harness starts a Supabase-compatible HTTP surface backed by the same
migrations, so it exercises the shipped code path — not a mock of it — including
signup, referral attribution, feed, reactions, points, quests, chat, DMs, ideas,
notifications and admin tooling.

## 6. Layout of the deployment

| File | Purpose |
|---|---|
| `.github/workflows/nextjs.yml` | build + deploy to Pages |
| `next.pages.config.ts` | `output: "export"` + `basePath` for the Pages build |
| `next.config.ts` | the config `next build` uses locally (also static export) |
| `public/CNAME` | pins `nova.hyper.co.ke` |
| `src/app/robots.ts`, `src/app/sitemap.ts` | static SEO endpoints (`force-static`) |
| `src/lib/supabase/config.ts` | baked-in project URL + publishable key |
