# VibePulse (NovaSocial)

A realtime, gamified community loyalty platform built with **Next.js 16 (App Router)**, **React 19**, **Tailwind CSS 4**, and **Supabase** (Postgres, Auth, Storage, Realtime). The site is a fully static export published on GitHub Pages; every read and write goes browser → Supabase.

Members earn points for posts, comments, reactions, shares, referrals, daily streaks, quests, and well-framed product ideas; climb five tiers from 🌱 Novice to 👑 Pulse Grandmaster; and redeem points in the rewards store. Admins control the points economy live through the Rule Engine and Flash Events (2X/3X multipliers).

## Professional product-feedback upgrade: Ideas Hub

The **Ideas Hub & Public Roadmap** turns community feedback into a structured delivery pipeline:

- Members can submit concise improvement proposals with a category and expected impact.
- One member, one vote per idea — a database unique index protects the signal from duplicate voting.
- Search, category/status filtering, and popular/newest sorting make larger backlogs manageable.
- Ideas visibly move through **Open → Planned → In progress → Shipped** (or *Not planned*), with admin-only status control.
- Authors receive a private notification when an administrator advances their idea, and live clients refresh through Supabase Realtime.
- Submissions earn a capped, configurable `idea_submitted` reward rule, available in the admin Rule Engine.

## Creator studio, live community, and device-first media

This release extends VibePulse into a device-first creator and community platform:

- **Device media upload** for JPG/PNG/WebP/GIF images and MP4/WebM/MOV videos — no pasted URLs required. Files go to the public `uploads` Storage bucket under the uploader's identity folder.
- **VibeReels** gives member-uploaded vertical videos their own immersive feed, with reactions, saves, and native sharing.
- **Private Messages** provide authenticated one-to-one conversations. Only the two conversation participants can read or send messages.
- **Live video and audio rooms** use browser WebRTC with Supabase broadcast-channel signaling for small community broadcasts. A TURN service should be configured alongside the included STUN server for production NAT reliability.
- **Community rosters** show members and moderators; channel owners, moderators, and admins can promote or demote member moderators. Community chat now requires membership.
- Mobile-safe viewport metadata, safe-area styling, minimum touch-friendly control sizing, and responsive media handling support phones, tablets, and desktop browsers.

## Social platform expansion: creator connections and sharing

The community feed now behaves more like a complete social product:

- Follow or unfollow creators from their profile; their posts appear in a personalized **Following** feed.
- Save useful posts into a private **Saved** reading list. Saves are never exposed to other members.
- Use platform-native sharing intents for **WhatsApp, Telegram, X, LinkedIn, Facebook, email**, device share sheets, or a direct-copy link.
- Shares remain an earned activity through the existing capped `post_shared` rule; follows and saves deliberately earn no points, preventing social-graph farming.

## Discover: site-owned catalog plus external listings

`/discover/` contains two clearly separated libraries. The first is the **site-owned curated catalog**; below it, the existing third-party Eporner browser remains available. Curated pages are built only from the site-owned catalog. A separate, bounded build-time Eporner snapshot supplies validated external listing and tagged-video sitemap URLs when the API is reachable.

- **External catalog snapshot and live grid** — `scripts/fetch-eporner-catalog.mjs` is the NovaSocial counterpart of AfterDark’s sequential, best-effort fetcher. It captures at most 36 general listings, 30 categories, two 50-record directory pages (100 performers maximum), 60 thumbnail lookups, and six performer profiles. It writes only the ignored `.generated/eporner-catalog-snapshot.json`; it never reads or writes the curated catalog. Running the fetcher directly is offline by default. Normal `dev`/`build` commands and the Pages generation step explicitly set `EPORNER_SITEMAP_ONLINE=1` for a best-effort refresh; `EPORNER_SITEMAP_OFFLINE=1` forces offline mode and checked-in/previous fallbacks. The Pages workflow also rebuilds daily at 06:17 UTC. The homepage’s `EpornerLiveVideoGrid` keeps the server snapshot as its initial HTML, then refreshes visible live results in the browser every five minutes (pausing while the tab is hidden) and offers a manual refresh. New live IDs open the existing interactive `/discover/video/?id=…` route until a later build creates their permanent page. Failed browser refreshes keep the last good listings visible. The existing related-video refresh remains separately opt-in, performer matches require exact provider IDs, and thumbnails/players remain age-gated. The Pages workflow passes an optional `NEXT_PUBLIC_EPORNER_API_BASE` repository variable through to acquisition and the browser; use a public HTTPS proxy only if the provider blocks the runner or browser CORS.
- **Catalog source** — curated records live in `data/discover-videos.json`. Add records directly or merge a permitted JSON export with `node scripts/import-discover-catalog.mjs ./approved-videos.json`. The importer validates required fields and HTTPS URLs, merges by slug, and does not fetch external services. Only add content and metadata you are allowed to publish.
- **First-party pages** — each catalog record statically generates `/discover/video/{slug}/`, with server-rendered title, description, canonical metadata, category links, related-video links, and `VideoObject` structured data. Each category generates `/discover/category/{slug}/` with its own metadata and links to its video pages. Static export means new pages appear after the next build.
- **Build-time SEO manifest** — `scripts/generate-eporner-seo.mjs` writes the ignored `.generated/eporner-seo-manifest.json` from validated snapshot records. It requests at most 60 listings per hub page, uses a default 220-request sequential hub budget, deduplicates videos globally, and keeps the separate 100-performer cap. The Pages workflow sets `EPORNER_CATALOG_REQUIRE_SNAPSHOT=1`, so a clean online CI run with no validated listings fails before deployment instead of silently publishing an empty catalog and omitting the video sitemap; local offline/fallback builds remain supported. `scripts/build-eporner-static.mjs` temporarily omits only the video, continuation and keyword route modules when their manifest has no real params, so an empty offline snapshot cannot create fake URLs or break static export. `scripts/prerender-eporner-shell.mjs` then audits exported files and writes the final sitemap, robots, and llms artifacts without injecting into Next’s hydration tree. Browser live refreshes do not alter these static SEO artifacts; the scheduled rebuild does.
- **Permanent external categories** — `data/eporner-categories.json` is a checked-in snapshot of the Eporner category API (captured with 84 entries). `/discover/external/category/` indexes the permitted entries, and `/discover/external/category/{slug}/` generates a static page for each API slug, such as `/bbw/`. The raw capture remains unchanged, but `teen`/`teens` is excluded from application routes and sitemaps. Discover category chips and related cards use these permanent routes; unknown future API categories fall back to `/discover/?q=…`. The interactive first-page category route emits snapshot JSON-LD without a duplicate static grid, while continuation pages retain their static snapshot cards. External listings remain client-fetched and age-gated.
- **Permanent external video and browse routes** — validated provider IDs generate `/discover/external/video/{id}/`; fetched category pages also generate `/discover/external/category/{slug}/page/{page}/`, plus browse and supported sort routes. These are server-rendered catalog documents with canonical metadata and JSON-LD. No title-derived video slug or client-only live-room URL is invented. The existing `/discover/video/?id=…` and query performer URLs remain compatibility fallbacks.
- **Permanent external performer profiles** — `data/eporner-performers.json` is a checked-in snapshot of 100 real performers captured from the first two 50-record Eporner directory pages on 2026-12-18. `/discover/pornstars/profile/{id}/` statically generates one page per snapshot record with specific titles, canonical/OpenGraph metadata, and Person/breadcrumb JSON-LD. The existing `/discover/pornstars/profile/?id=…` route remains available for other API records and existing shared links; directory and video-detail performer links use permanent routes when the ID is in the snapshot. The `/discover/pornstars/` directory itself renders only the interactive paginated browser; checked-in records remain available for permanent profiles and sitemap URLs.
- **Sitemaps** — `scripts/generate-discover-sitemaps.mjs` generates curated pages from `data/discover-videos.json` and validates external records from `.generated/eporner-catalog-snapshot.json` and the optional related-video snapshot. Its legacy external entries retain the real `/discover/video/?id=…` compatibility route; they are never turned into guessed permanent slugs. The normal build pipeline explicitly enables the catalog fetch. `src/app/sitemap.ts` and the final export include curated pages, permitted external categories, continuations, browse/sort pages, manifest-backed permanent video IDs, and exact-ID performer profiles. The final permanent video sitemap is written only for complete validated records; `robots.txt` advertises it only when a non-empty file exists. Existing valid query compatibility links are preserved when already present, but new canonical sitemap entries are permanent file-backed routes. `scripts/snapshot-eporner-performers.mjs` still reads checked-in performer records without network access unless its related-video refresh is separately enabled; that refresh remains bounded. The snapshots remain metadata-only and do not add photo pages or image entries.
- **18+ gate** — page titles, descriptions, categories, and source attribution are server-rendered for discovery. Real thumbnails are not rendered until the visitor confirms they are 18+ in that browser; pages and the video sitemap use a neutral placeholder thumbnail for crawlers. Embedded players are not loaded before consent. No catalog records or playback data are written to Supabase by this feature.
- **Empty catalog behavior** — the committed curated catalog starts empty because no approved records were supplied. The pages and generation pipeline are ready, but no video sitemap is published or advertised until complete video entries are available; the generator removes any stale empty sitemap. If the build-time external snapshot is empty, the homepage still offers browser live refresh, while online CI deployment requires at least one validated external listing.
- **Third-party browser and performers** — Eporner search remains separate from the site-owned catalog. `/discover/pornstars/` lists API performers and `/discover/pornstars/profile/{id}/` shows snapshot-backed permanent profiles with matching videos and a derived image gallery; `/discover/pornstars/profile/?id=…` remains the query-driven fallback. The documented API exposes photo counts, not official album URLs or a gallery endpoint. After 18+ confirmation, VibePulse uses only exact performer-ID-tagged listing thumbnails and sampled video frames; it never falls back to unrelated search results, scrapes official albums, or rehosts images. Video pages and all previews remain age-gated. Terms: <https://www.eporner.com/api/v2/#terms>.
- **Featured keywords** — `data/featured-keywords.json` is the list to edit: up to 12 `keywords`, and `perRow` for the number of videos in a row (4–20). Each keyword becomes a “New in …” row above the external listings on Discover and a topic on `/reels/`, for example `/reels/?k=shower`, which plays only clips of five minutes or less about it. Any category or tag on the reels page opens the same way. Rows and topics load live in the browser, and rows wait for each other because Eporner asks for one request at a time. Both skip low-quality uploads for these keywords.
- **Keyword pages** — `pages` in the same file lists up to 20 words that each get a page for search engines, such as `/discover/external/keyword/shower/`. Every online build searches Eporner once per word and writes up to 60 videos into the page. They come from the 300 most watched of the past month, have the word in their title or tags, are not made by AI (such a video can show a real person who never agreed to it), and pass the wording filter. A word gets no page if Eporner has fewer than 1,000 videos for it, if fewer than 24 are left after the filters, or if a category page already covers it; the limits are in `KEYWORD_PAGES` in `scripts/generate-eporner-seo.mjs`, and the build log gives the reason (`SEO: no keyword page for …`). Discover, the video pages, the sitemap and `llms.txt` link to the pages that exist. Offline builds have none, so a local preview does not show them.
- **Wording filter** — `src/lib/eporner/reel-keywords.ts` checks each listing’s title, tags and categories against two word lists. Listings worded as showing a minor or rape stay out of the Discover rows, the keyword pages and the whole reels page. Rows, keyword pages and topics also leave out “teen”, “18 years old” and similar, forced, drunk or sleeping people, and leaked or secretly filmed videos. The lists only read words. The rest of the site (the homepage, Discover’s own listing and search, category and performer pages) does not use them.
- **Links back and removed videos** — Eporner’s terms ask for a link to the video wherever its player is shown and for removed videos to disappear within a day. Every clip on `/reels/` therefore links to its page on eporner.com, the daily rebuild drops removed videos from the static pages, and `src/lib/eporner/removed-videos.ts` checks a visitor’s saved list at most every 12 hours.
- **SEO assistance** — indexable routes use one topic-specific H1, branded titles, and English plus `x-default` hreflang annotations. `/llms.txt` describes the site and its main public routes for LLM-oriented discovery.

---

## Quick start

```bash
npm install
cp .env.example .env.local      # Supabase URL + publishable key
npm run dev                     # http://localhost:3000
```

The development server honours the production URL/key baked into
`src/lib/supabase/config.ts`, and `.env.local` overrides them. There is no local
database to boot: the browser talks straight to the project in
`NEXT_PUBLIC_SUPABASE_URL`.

### Create the first member

Open `/join` and register. The first account becomes the admin (the SQL function
grants `admin` to the first profile and 3,000+ points), so do this before opening
registration to anyone else.

Demo accounts are **not** seeded in production — the economy (7 activity rules,
4 quests, 6 rewards, 3 chat channels, 1 flash event) is seeded by
`app_bootstrap`, which runs on first page load.

### Supabase (the entire backend)

| Concern | Where it lives |
|---|---|
| Postgres schema + RLS | `supabase/migrations/*.sql` |
| Credentials + sessions | Supabase Auth; `users.auth_user_id` links an identity to a profile |
| Reads | Browser → PostgREST with the publishable key, filtered by RLS |
| Writes | `app_rpc` / `app_rpc_ext` SECURITY DEFINER functions |
| Media uploads | public `uploads` bucket, `<auth uid>/…` folders |
| Realtime | Postgres changes + broadcast channels in `src/hooks/useRealtime.ts` |

Members sign in with a **username**; the client derives the Supabase Auth email
as `<username>@members.vibepulse.app`. `app_signup()` rejects identities whose
email is not on that domain, so the Auth project cannot be used as a general
account store.

Apply schema changes with the Supabase CLI or by pasting a migration into the SQL
editor (`supabase db push`). The migrations are written to be idempotent.

#### Security notes

* Every public table has RLS enabled. `anon` reads community content only.
* `users` is **column-granted**: only public profile columns are selectable, and
  `password_hash` / `auth_user_id` are never exposed to a client role.
* The points economy (`activity_logs`, `notifications`, quests, rewards,
  referrals, `user_*` progress) is **read-only for clients and written only by
  SECURITY DEFINER functions**, so nobody can mint points from the browser.
* Only `app_rpc`, `app_rpc_ext` and `app_rpc_member` are executable by
  `anon`/`authenticated`; the internal helpers are revoked
  (`20261208002000_harden_public_access.sql`).
* Storage writes are restricted to `<auth uid>/…` folders.

### Environment

```
NEXT_PUBLIC_SUPABASE_URL=https://skppxomyemerpftfrhdi.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…
NEXT_PUBLIC_SITE_URL=https://nova.hyper.co.ke
NEXT_PUBLIC_EPORNER_API_BASE=https://www.eporner.com/api/v2
```

Both `NEXT_PUBLIC_*` values are browser-safe and are also baked into
`src/lib/supabase/config.ts` as build-time defaults, so a fork can build without
any environment at all.

### Useful scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm run build` | Static export to `out/` (this is what Pages publishes) |
| `npm run start` | Serve the built `out/` locally (`npx serve out`) |
| `npm run typecheck` / `lint` | Static checks |
| `node scripts/test-supabase-sql.mjs` | 48-check SQL suite (PGlite: schema, RLS, RPCs, signup) |
| `node scripts/e2e-client-layer.mjs` | End-to-end test of the real browser data layer against those migrations |
| `npm run test:eporner` | Offline wiring check for the Eporner API client and its separate external catalog UI |
| `npm run test:discover` | Offline check for the curated catalog, generated pages, age gate, and site-owned sitemaps |
| `npm run test:catalog` | Offline validation of bounded external snapshots, exact-ID matching, and video sitemap entries |
| `npm run test:eporner-pipeline` | Sequential acquisition, request caps, empty-route handling, base paths, and final sitemap compatibility |
| `node scripts/import-discover-catalog.mjs ./approved-videos.json` | Validate and merge a permitted JSON catalog export into the site-owned catalog |

`scripts/e2e-client-layer.mjs` bundles `src/lib/client/api.ts` for a browser-like
runtime, serves a Supabase-compatible HTTP surface (GoTrue + PostgREST) backed by
the migrations in PGlite, and drives the whole product: registration, referral
attribution, feed, comments, reactions, check-in, quests, saves, follows, chat,
DMs, ideas, notifications, admin tooling and sign-out. It mirrors production's
column-level grants so a read that RLS would reject fails here too.

---

## Security model

### Authentication

- Supabase Auth owns credentials and issues the session JWT; the browser stores
  it under `storageKey: "vibepulse-auth"` and refreshes it automatically.
- App authorization never trusts client-supplied identifiers: every SECURITY
  DEFINER function derives the caller from `app_actor_id()` (`auth.uid()` →
  `users.auth_user_id`), not from the payload.
- Unknown usernames and wrong passwords produce the same message (no user
  enumeration).

### Authorization — the JWT is the only source of identity

- Posts, comments, reactions, shares, poll votes, chat, DMs → always attributed to
  the authenticated identity by the SQL function.
- Rewards redemption → atomic balance/stock deduction inside one function call
  (no double-spend races); stock and points can never go negative.
- Quest claims, streaks and referrals → always the caller.
- Admin actions (`stats`, rule editing, flash events, roadmap status) re-check
  `role = 'admin'` server-side and raise `forbidden` otherwise.
- Profile edits → own profile (or admin) only; the column grant limits which
  fields can be written at all.

### Point-economy integrity

- **Daily caps** — `app_grant_points` clamps awards at each rule's `daily_cap`.
- **Quests progress only on paid actions** — zero-point spam cannot advance them.
- **One poll vote per member** — `poll_votes` unique index; changing your vote
  never re-awards points.
- **One reaction per member per post** — unique index + update path.
- **Self-appreciation pays nothing** — reacting to your own post earns 0.
- **Flash events multiply only rule-based points**, never fixed bonuses.
- **Streaks reset after a missed day.**
- **Chat earns through the capped `comment_created` rule**, not an uncapped flat
  rate.
- **Referral conversion is server-side** — the invitee's code is redeemed inside
  `app_signup` in the same transaction that creates the profile.

---

## Architecture notes

- `src/lib/client/api.ts` — the only backend path. Reads use PostgREST, writes go
  through `callRpc()`; rows are camel-cased here so components see the same
  shapes the old Route Handlers returned.
- `src/lib/supabase/client.ts` — `createClient` singleton (no server session).
- `src/hooks/useRealtime.ts` — Postgres-change and broadcast subscriptions.
- `supabase/migrations/` — schema, RLS, the RPC surface and the seeds; the source
  of truth for the deployed project.
- `scripts/test-supabase-sql.mjs` — PGlite harness that runs those migrations.
- `scripts/e2e-client-layer.mjs` — drives the real client against the same SQL.

### Communities ("Groups")

The Groups tab is one page with one name — the nav item used to read
"Communities" on a narrow screen and "Groups" on a wide one; the label is now
`Groups` everywhere and the wider title is only a tooltip.

Reads go through three SECURITY DEFINER functions rather than the RLS tables:

| Call | Returns |
|---|---|
| `app_community_list()` | channels + member count + the caller's membership/role |
| `app_community_roster(groupId)` | members with their public profile, `isMember`, `myRole`, `canModerate` |
| `app_chat_messages(groupId)` | the last 300 messages, or an empty list for a non-member |

Membership is what gates posting (`chat_send` raises `not_a_member`); joining and
leaving go through `community_join` / `community_leave`, and role changes through
`community_set_role` (admin, the channel's creator, or a moderator of it).

### Realtime signalling and WebRTC connectivity

Live rooms (`src/components/LiveBroadcast.tsx`) exchange SDP offers/answers and
ICE candidates over the broadcast channel `live-room:<roomId>`; targeted messages
carry `{ fromUserId, toUserId }` so a room's participants only act on their own
negotiation. Postgres changes keep the feed, chat, notifications and leaderboard
in sync.

How a broadcast stays connected:

* **Presence, not a single handshake.** The host and every viewer track
  presence on the same channel. The host offers to anyone in the room that has
  no peer connection — so late joiners, refreshes, and reconnects all work — and
  a viewer whose peer drops asks the host for a fresh offer.
* **The listing is public.** `listLiveRooms()` calls the SECURITY DEFINER
  `app_live_rooms()` function, so "Live now" renders for signed-out visitors
  instead of requiring a session.
* **Rooms expire.** The host sends a heartbeat every 15 s; a room with no
  heartbeat for 90 s is retired by `app_expire_live_rooms()` and disappears from
  the listing, so a closed tab cannot leave a room that nobody can connect to.
  Starting a new room also closes the host's previous one.
* **TURN is required for real networks.** STUN alone only works when at least
  one peer has a reachable public address. Two peers behind carrier-grade NAT
  (mobile data) or a UDP-blocking office firewall will complete the signalling
  handshake and then never pass media — the classic "it says connecting
  forever" failure. Configure a relay with:

  ```
  NEXT_PUBLIC_TURN_URL=turn:relay.example.com:3478
  NEXT_PUBLIC_TURN_USERNAME=...
  NEXT_PUBLIC_TURN_CREDENTIAL=...
  # or a comma-separated list:
  NEXT_PUBLIC_TURN_URLS=turn:relay:3478,turns:relay:443?transport=tcp
  ```

  These are build-time values, so re-deploy after changing them. The public
  `openrelayproject` demo credentials that used to be reused across tutorials
  were retired by the provider — use your own coturn or a hosted TURN plan.

## Roadmap

Pagination + DB indexes, Zod validation shared between client and functions,
Playwright coverage in CI, TanStack Query, Web Push notifications, moderation
queue, self-hosted coturn (or a hosted TURN plan) wired to the
`NEXT_PUBLIC_TURN_*` variables, multi-viewer SFU for rooms beyond a handful of
participants.

---

## Deployment

**GitHub Pages** at **https://nova.hyper.co.ke**, built by
`.github/workflows/nextjs.yml` and published from the `out/` artifact.

- DNS: `nova` → `webcast-com.github.io` (CNAME, proxying off until the
  certificate is issued).
- `public/CNAME` pins the custom domain; `next.config.ts` sets
  `output: "export"`, `trailingSlash`, and `images.unoptimized`.
- Every push to `main` rebuilds the site; there is no server runtime, no API
  route, and no environment variable the build requires.
- Supabase Auth Site URL / redirect allow-list already point at the custom
  domain, so confirmation and recovery links land on the right host.

See [DEPLOYMENT.md](./DEPLOYMENT.md) for the runbook.
