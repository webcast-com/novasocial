// ---------------------------------------------------------------------------
// End-to-end check of the browser data layer against the REAL database SQL.
//
// The published site is a static export whose data layer is `src/lib/client/api.ts`
// talking to Supabase over HTTP from the browser. This harness proves that layer
// works without a browser:
//
//   1. loads the repo migrations into PGlite (same files as `npm run test:sql`),
//   2. bundles `src/lib/client/api.ts` with esbuild for a browser-like runtime,
//   3. serves a small Supabase-compatible HTTP surface (GoTrue auth + PostgREST
//      rpc/table reads) backed by that database, minting real JWTs,
//   4. runs the bundled module against it — signup, session, feed, posting,
//      reactions, points, quests, chat, DMs, ideas, referrals, admin tools,
//      uploads-side reads — and reports pass/fail per flow.
//
// Usage: node scripts/e2e-client-layer.mjs
// ---------------------------------------------------------------------------
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";

const ROOT = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);

// --- 1. Database ------------------------------------------------------------
const db = new PGlite();
const sql = (text) => db.exec(text);
const q = async (text, params = []) => (await db.query(text, params)).rows;

await sql(`
  create schema if not exists auth;
  create schema if not exists storage;
  create table if not exists auth.users (id uuid primary key, email text unique, raw_user_meta_data jsonb default '{}'::jsonb);
  create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create or replace function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('test.meta', true), '')::jsonb, '{}'::jsonb) $$;
  create table if not exists storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table if not exists storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
  create or replace function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then create publication supabase_realtime; end if;
  end $$;
`);

for (const file of [
  "supabase/migrations/20261208000000_initial_schema.sql",
  "supabase/migrations/20261208001000_client_backend_core.sql",
  "supabase/migrations/20261208001100_client_backend_seed.sql",
  "supabase/migrations/20261208001200_client_backend_rpc.sql",
  "supabase/migrations/20261208001300_client_backend_rpc2.sql",
  "supabase/migrations/20261208001400_client_backend_signup.sql",
  "supabase/migrations/20261208002000_harden_public_access.sql",
  "supabase/migrations/20261210000000_live_rooms_public_access.sql",
  "supabase/migrations/20261210001000_communities_fix.sql",
]) {
  await sql(await readFile(path.join(ROOT, file), "utf8"));
}

// Mirror the production surface exactly: Supabase grants anon/authenticated
// SELECT per table by default, and `harden_public_access` narrows `users` down
// to public profile columns. Without this the harness would pass reads that
// production rejects with "permission denied for table users".
await sql(`grant usage on schema public to anon, authenticated`);
await sql(`revoke all on public.users from anon, authenticated`);
await sql(`grant select (
  id, name, username, avatar_url, role, total_points, current_level, bio, location,
  gender, current_streak, max_streak, last_checkin_date, equipped_badges, created_at,
  referral_code, referred_by_id
) on public.users to anon, authenticated`);
await sql(`
  do $$
  declare t text;
  begin
    for t in select tablename from pg_tables
      where schemaname = 'public' and tablename <> 'users'
    loop
      execute format('grant select on public.%I to anon, authenticated', t);
    end loop;
  end $$;`);

const TABLES = new Set((await q(`select tablename from pg_tables where schemaname='public'`)).map((r) => r.tablename));


// --- 2. Tokens --------------------------------------------------------------
const mint = (uid, email) => {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({ sub: uid, email, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString("base64url");
  return `${header}.${payload}.`;
};
const readToken = (authorization = "") => {
  const token = authorization.replace(/^Bearer\s+/i, "");
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return claims.sub ? claims : null;
  } catch {
    return null;
  }
};

let currentSession = null;

const sessionFor = (user) => ({
  access_token: mint(user.id, user.email),
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  refresh_token: `refresh-${user.id}`,
  user: {
    id: user.id,
    aud: "authenticated",
    role: "authenticated",
    email: user.email,
    email_confirmed_at: new Date().toISOString(),
    phone: "",
    confirmed_at: new Date().toISOString(),
    last_sign_in_at: new Date().toISOString(),
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { username: user.email.split("@")[0] },
    identities: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    is_anonymous: false,
  },
});

async function asRole(role, uid, email, fn) {
  await sql(`begin`);
  try {
    await sql(`set local role ${role}`);
    await sql(`select set_config('test.uid', '${uid ?? ""}', true)`);
    const claims = JSON.stringify({ sub: uid ?? null, email: email ?? null });
    await sql(`select set_config('test.meta', '${claims.replace(/'/g, "''")}', true)`);
    const result = await fn();
    await sql(`commit`);
    return result;
  } catch (err) {
    await sql(`rollback`).catch(() => {});
    throw err;
  }
}

// --- 3. Supabase-compatible HTTP surface ------------------------------------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
    "access-control-expose-headers": "content-type, content-range",
  };
  if (req.method === "OPTIONS") {
    res.writeHead(204, cors).end();
    return;
  }

  let raw = "";
  for await (const chunk of req) raw += chunk;
  const json = raw ? JSON.parse(raw) : {};
  const claims = readToken(req.headers.authorization ?? "");
  const role = claims ? "authenticated" : "anon";
  const send = (status, payload) => {
    res.writeHead(status, { ...cors, "content-type": "application/json" });
    res.end(payload === undefined ? "" : JSON.stringify(payload));
  };

  try {
    // ---- GoTrue ----
    if (url.pathname === "/auth/v1/signup") {
      const email = String(json.email ?? "").toLowerCase();
      const existing = await q(`select id, email from auth.users where email = $1`, [email]);
      if (existing[0]) {
        return send(422, { code: 422, msg: "User already registered", message: "User already registered" });
      }
      const id = crypto.randomUUID();
      await q(`insert into auth.users (id, email) values ($1, $2)`, [id, email]);
      currentSession = sessionFor({ id, email });
      return send(200, currentSession);
    }

    if (url.pathname === "/auth/v1/token") {
      const grant = url.searchParams.get("grant_type");
      if (grant === "password") {
        const rows = await q(`select id, email from auth.users where email = $1`, [
          String(json.email ?? "").toLowerCase(),
        ]);
        if (!rows[0]) return send(400, { error: "invalid_grant", error_description: "Invalid login credentials" });
        currentSession = sessionFor(rows[0]);
        return send(200, currentSession);
      }
      const rows = await q(`select id, email from auth.users where id = $1`, [
        String(json.refresh_token ?? "").replace("refresh-", ""),
      ]);
      if (!rows[0]) return send(400, { error: "invalid_grant" });
      currentSession = sessionFor(rows[0]);
      return send(200, currentSession);
    }

    if (url.pathname === "/auth/v1/user") {
      if (!claims) return send(401, { message: "JWT expired" });
      const rows = await q(`select id, email from auth.users where id = $1`, [claims.sub]);
      if (!rows[0]) return send(401, { message: "User not found" });
      // Whatever the browser sends is the freshest token it holds.
      currentSession = sessionFor(rows[0]);
      return send(200, currentSession.user);
    }

    if (url.pathname === "/auth/v1/logout") {
      currentSession = null;
      return send(204);
    }

    // ---- PostgREST: rpc ----
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const fn = url.pathname.split("/").pop();

      // The public live listing and the liveness actions are called directly
      // (they are not part of the app_rpc dispatcher), exactly as the browser
      // does it.
      const direct = {
        app_live_rooms: { sql: `select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) as r from public.app_live_rooms() r`, args: null },
        app_live_rpc: { sql: `select public.app_live_rpc($1, $2::jsonb) as r`, args: "live" },
        app_community_list: { sql: `select public.app_community_list() as r`, args: [] },
        app_community_roster: { sql: `select public.app_community_roster($1::int) as r`, args: "group" },
        app_chat_messages: { sql: `select public.app_chat_messages($1::int) as r`, args: "group" },
      };
      if (direct[fn]) {
        const spec = direct[fn];
        let args = spec.args;
        if (args === "live") args = [json.p_action, JSON.stringify(json.p_payload ?? {})];
        if (args === "group") args = [json.p_group_id];
        const result = await asRole(role, claims?.sub, claims?.email, async () => {
          const rows = await q(spec.sql, args ?? []);
          return rows[0].r;
        });
        return send(200, result);
      }

      if (fn !== "app_rpc") return send(404, { message: `Could not find the function ${fn}` });

      const fallback = (key) => url.searchParams.get(key);
      console.error("[rpc]", fn, JSON.stringify(json).slice(0, 120), url.search);
      const payload = json.p_payload ?? json;
      const action = json.p_action ?? fallback("p_action");
      const result = await asRole(role, claims?.sub, claims?.email, async () => {
        const rows = await q(
          `select public.app_rpc(p_action => $1, p_payload => $2::jsonb) as r`,
          [action, JSON.stringify(payload ?? {})]
        );
        return rows[0].r;
      });
      return send(200, result);
    }

    // ---- PostgREST: table reads ----
    if (url.pathname.startsWith("/rest/v1/")) {
      const table = url.pathname.split("/").pop();
      if (!TABLES.has(table)) return send(404, { message: `relation ${table} does not exist` });

      const params = new URLSearchParams(url.search);
      const columns = new Set(
        (await q(`select column_name from information_schema.columns where table_schema='public' and table_name=$1`, [table])).map(
          (r) => r.column_name
        )
      );
      const snake = (name) =>
        name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

      const values = [];
      const clauses = [];
      for (const [key, value] of params.entries()) {
        if (["select", "order", "limit", "apikey"].includes(key)) continue;
        if (key === "or") {
          const parts = value.replace(/^\(|\)$/g, "").split(",");
          const ors = parts.map((part) => {
            const [column, ...rest] = part.split(".");
            const term = rest.join(".").replace(/^ilike\./, "");
            values.push(`%${term.replace(/^%|%$/g, "")}%`);
            return `${snake(column)}::text ilike $${values.length}`;
          });
          clauses.push(`(${ors.join(" or ")})`);
          continue;
        }
        const column = snake(key);
        if (!columns.has(column)) continue;
        if (value.startsWith("in.")) {
          const list = value.slice(3).replace(/^\(|\)$/g, "").split(",").filter(Boolean);
          values.push(list);
          clauses.push(`${column}::text = any($${values.length})`);
          continue;
        }
        if (value.startsWith("is.")) {
          clauses.push(`${column} is ${value.slice(3)}`);
          continue;
        }
        values.push(value.replace(/^(eq|ilike)\./, "").replace(/^%|%$/g, ""));
        clauses.push(
          value.startsWith("ilike")
            ? `${column}::text ilike '%' || $${values.length} || '%'`
            : `${column}::text = $${values.length}`
        );
      }

      // PostgREST honours the `select=` projection; `users` only has
      // column-level grants, so `select *` must not be used there.
      const requested = (params.get("select") ?? "*")
        .split(",")
        .map((column) => snake(column.trim()))
        .filter((column) => columns.has(column));
      const projection = requested.length > 0 ? requested.join(", ") : "*";
      let text = `select ${projection} from public.${table}`;
      if (clauses.length) text += ` where ${clauses.join(" and ")}`;
      const order = params.get("order");
      if (order) {
        const [column, dir] = order.split(".");
        text += ` order by ${snake(column)} ${dir === "desc" ? "desc" : "asc"}`;
      }
      const limit = params.get("limit");
      if (limit) text += ` limit ${Number(limit)}`;

      const rows = await asRole(role, claims?.sub, claims?.email, () => q(text, values));
      return send(200, rows);
    }

    return send(200, []);
  } catch (err) {
    return send(400, { code: "P0001", message: err.message, details: null, hint: null });
  }
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
console.log(`supabase shim on http://127.0.0.1:${port}`);

// --- 4. Bundle + run the real browser data layer ----------------------------
const workdir = await mkdtemp(path.join(os.tmpdir(), "vibepulse-e2e-"));
const bundlePath = path.join(workdir, "bundle.js");
const build = spawn(
  "npx",
  [
    "esbuild",
    "src/lib/client/api.ts",
    "--bundle",
    "--format=iife",
    "--global-name=VibePulseAPI",
    "--platform=browser",
    `--define:process.env.NEXT_PUBLIC_SUPABASE_URL=${JSON.stringify(`http://127.0.0.1:${port}`)}`,
    `--define:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${JSON.stringify("test-key")}`,
    `--define:process.env.SUPABASE_UPLOAD_BUCKET=${JSON.stringify("uploads")}`,
    `--outfile=${bundlePath}`,
    "--log-level=error",
  ],
  { cwd: ROOT, stdio: "inherit" }
);
await new Promise((resolve, reject) => build.on("exit", (code) => (code === 0 ? resolve() : reject(new Error("esbuild failed")))));

// A browser-shaped global environment: localStorage, location, fetch, WebSocket.
const store = new Map();
const context = {
  console,
  fetch: (...args) => fetch(...args),
  AbortController,
  TextEncoder,
  TextDecoder,
  crypto: globalThis.crypto,
  Headers,
  Request,
  Response,
  URL,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  queueMicrotask,
  process: { env: {} },
  navigator: { userAgent: "node" },
  localStorage: {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  },
  WebSocket: class {
    constructor() {
      this.readyState = 3;
    }
    addEventListener() {}
    removeEventListener() {}
    send() {}
    close() {}
  },
};
context.window = context;
context.self = context;
context.globalThis = context;
context.location = { href: `http://127.0.0.1:${port}/`, origin: `http://127.0.0.1:${port}`, search: "", hash: "", pathname: "/" };
context.document = { addEventListener() {}, removeEventListener() {}, visibilityState: "visible" };
vm.createContext(context);
vm.runInContext(await readFile(bundlePath, "utf8"), context);
const API = context.VibePulseAPI;
if (!API) throw new Error("bundle did not expose VibePulseAPI");

// --- 5. Flows ---------------------------------------------------------------
let failures = 0;
const check = (label, condition, detail = "") => {
  if (condition) console.log(`  ✓ ${label}`);
  else {
    failures += 1;
    console.error(`  ✗ ${label} ${detail}`);
  }
};

console.log("\nBootstrap (anonymous)");
check("bootstrap seeds the economy", (await API.callRpc("bootstrap")).success === true);
check("me is null while signed out", (await API.callRpc("me")).success === false);
const economy = await API.listActivityRules();
check("rules are readable by the browser", economy.success && economy.rules.length === 7, JSON.stringify(economy.error));
check("quests are readable", (await API.listQuests()).quests?.length === 4);
check("rewards are readable", (await API.listRewards()).rewards?.length === 6);
check("flash events are readable", (await API.listFlashEvents()).events?.length === 1);
check("chat groups are readable", (await API.listChatGroups()).groups?.length === 3);

console.log("\nRegistration + session");
// fresh browser profile per identity: drop the stored *and* in-memory session
const reset = async () => {
  await API.signOut().catch(() => undefined);
  store.clear();
};
await reset();
const first = await API.registerMember({ name: "Maya Sterling", username: "admin_maya", password: "password123" });
if (!first.success) {
  const c = await API.supabase();
  const { data: s2 } = await c.auth.getSession();
  console.error("[trace] session?", !!s2.session, "err", first.error);
  const { data: su, error: se } = await c.auth.signUp({ email: "trace@members.vibepulse.app", password: "password123" });
  console.error("[trace] signUp user/session/err", !!su?.user, !!su?.session, se?.message);
  const r = await c.rpc("app_rpc", { p_action: "signup", p_payload: { name: "Trace" } });
  console.error("[trace] rpc", JSON.stringify(r).slice(0, 300));
  const attach = await API.callRpc("signup", { name: "Trace", referralCode: "" });
  console.error("[trace] callRpc signup", JSON.stringify(attach).slice(0, 200));
  const { data: s3 } = await c.auth.getSession();
  console.error("[trace] has session after:", !!s3.session);
  const fresh = await (async () => {
    try { return await API.registerMember({ name: "Probe Person", username: "probe_person", password: "password123" }); }
    catch (e) { return { success: false, error: "threw: " + e.message }; }
  })();
  console.error("[trace] second register:", JSON.stringify(fresh).slice(0, 220));
}
check("first member registers", first.success && first.user?.username === "admin_maya", JSON.stringify(first.error));
check("first member is admin", first.user?.role === "admin", first.user?.role);
check("profile hides credential columns", first.user && !("passwordHash" in first.user) && !("authUserId" in first.user));
const meProbe = await API.getCurrentUser();
check("session resolves the member", meProbe?.id === first.user.id);
// Regression: `users` only grants the public columns in production, so
// `listUsers` must read through USER_COLUMNS — `select("*")` is rejected with
// "permission denied for table users" and the profile page shows nothing.
const memberList = await API.listUsers();
check("member list loads (profile page)", memberList.success && memberList.users.length >= 1, JSON.stringify(memberList.error));
check("member list is camelCase with tiers", memberList.users[0]?.totalPoints !== undefined && memberList.users[0]?.tierInfo?.levelName !== undefined);

await reset();
const member = await API.registerMember({ name: "Elena Rostova", username: "elena_tech", password: "password123" });
check("second member registers", member.success && member.user.role === "user", JSON.stringify(member.error));
await reset();
const referred = await API.registerMember({
  name: "Sam Cole",
  username: "sam_cole",
  password: "password123",
  referralCode: first.user.referralCode,
});
check("referral code is attributed", referred.success && referred.user.referredById === first.user.id, JSON.stringify({ referred: referred.user?.referredById, first: first.user?.id, err: referred.error }));

console.log("\nFeed + posts");
const post = await API.callRpc("create_post", { title: "Hello VibePulse", content: "Static export + Supabase only.", category: "General" });
check("post is created", post.success && post.post?.id, JSON.stringify(post.error));
check("post is camelCase", post.post?.userId !== undefined && post.post?.createdAt, JSON.stringify(post.post).slice(0, 120));
check("post pays points", post.reward?.pointsAwarded >= 50, JSON.stringify(post.reward));
const feed = await API.loadPosts();
check("feed returns the enriched post", feed.success && feed.posts.length === 1 && Array.isArray(feed.posts[0].commentsList));
check("own post is not bookmarked", feed.posts[0].isBookmarked === false);

const comment = await API.callRpc("comment", { postId: post.post.id, content: "Great write-up!" });
check("comment works", comment.success && comment.comment?.id, JSON.stringify(comment.error));
check("comment carries its author", comment.comment?.authorName === "Sam Cole", JSON.stringify(comment.comment).slice(0, 140));
const reaction = await API.callRpc("react", { postId: post.post.id, reactionType: "fire" });
check("reaction works", reaction.success);
const votePoll = await API.callRpc("vote_poll", { postId: post.post.id, option: "A" });
check("voting on a non-poll is rejected", votePoll.success === false);

console.log("\nPoints, quests, rewards");
const checkin = await API.callRpc("checkin");
check("daily check-in pays", checkin.success && checkin.reward?.pointsAwarded > 0, JSON.stringify(checkin.error));
check("second check-in is blocked", (await API.callRpc("checkin")).success === false);
const quests = await API.listQuests();
check("quest progress is attached", quests.quests.every((quest) => "isClaimed" in quest && "currentCount" in quest));
const rewards = await API.listRewards();
check("redemption vault starts empty", rewards.userRedemptions.length === 0);
const claim = await API.callRpc("redeem", { rewardId: rewards.rewards[0].id });
check("redeem rejects an unaffordable item", claim.success === false, JSON.stringify(claim.error));
const me = await API.getCurrentUser();
check("points persisted on the profile", me.totalPoints >= 50, String(me.totalPoints));
check("tier info is derived client-side", me.tierInfo?.levelName === "Novice");

console.log("\nSocial graph");
const toggle = await API.callRpc("toggle_save", { postId: post.post.id });
check("bookmark toggles on", toggle.success && toggle.isBookmarked === true);
check("saved feed contains the post", (await API.loadPosts({ feed: "saved" })).posts.length === 1);
const stats = await API.profileStats(member.user.id);
check("profile stats load", stats.success && stats.stats.followerCount === 0);
const follow = await API.callRpc("toggle_follow", { profileId: member.user.id });
check("follow works", follow.success && follow.isFollowing === true);

console.log("\nChat + DMs");
const groups = await API.listChatGroups();
const dm = await API.startConversation(member.user.id);
check("direct conversation opens", dm.success && dm.conversation?.id, JSON.stringify(dm.error));
const sent = await API.callRpc("dm_send", { conversationId: dm.conversation.id, content: "Hi Elena!" });
check("direct message sends", sent.success && sent.message?.content === "Hi Elena!", JSON.stringify(sent.error));
check("direct message is camelCase", sent.message?.senderId !== undefined && sent.message?.createdAt, JSON.stringify(sent.message).slice(0, 120));
const conversations = await API.listConversations();
check("conversation list shows the partner", conversations.success && conversations.conversations[0]?.partner?.username === "elena_tech");
const history = await API.listConversationMessages(dm.conversation.id);
check("conversation history loads", history.success && history.messages.length === 1);
check("chat send to an unjoined channel is rejected", (await API.callRpc("chat_send", { groupId: groups.groups[0].id, content: "hi" })).success === false);
check("joining a community works", (await API.callRpc("community_join", { groupId: groups.groups[0].id })).success === true);
const roster = await API.communityRoster(groups.groups[0].id);
check("roster lists the joined member", roster.success && roster.members.length >= 1 && roster.isMember === true);
// Regression: the communities page reads channel history through
// `listChatMessages` (RLS: members only) — cover the read, not just the write.
const chatSent = await API.callRpc("chat_send", { groupId: groups.groups[0].id, content: "Hello channel!" });
check("channel message sends", chatSent.success === true, JSON.stringify(chatSent.error));
const chatHistory = await API.listChatMessages(groups.groups[0].id);
check("channel history loads with sender names", chatHistory.success && chatHistory.messages.length >= 1 && chatHistory.messages[0]?.senderName !== undefined, JSON.stringify(chatHistory.error));
check("channel history reports membership", chatHistory.isMember === true);
// Regression: creating a channel used to fail inside the RPC (swapped
// is_direct / created_by_id), and the sidebar had no member counts.
const newChannel = await API.callRpc("chat_create_group", { name: "Design Critique", description: "WIP review" });
check("a channel can be created from the community page", newChannel.success === true && newChannel.group?.id > 0, JSON.stringify(newChannel.error));
const groupsAfter = await API.listChatGroups();
const createdRow = groupsAfter.groups.find((group) => group.id === newChannel.group?.id);
check("the new channel appears in the sidebar", Boolean(createdRow), JSON.stringify(groupsAfter.groups.map((g) => g.id)));
check("the sidebar carries member counts and membership",
  typeof createdRow?.memberCount === "number" && createdRow?.isMember === true && createdRow?.myRole === "moderator",
  JSON.stringify(createdRow));
check("the sidebar lists the channels for the member",
  groupsAfter.groups.every((group) => typeof group.memberCount === "number"));

console.log("\nLive rooms");
// Regression: the live page reads through `listLiveRooms` (host join +
// participant counts) — cover the read, not just start/join/end.
const liveRoom = await API.callRpc("live_start", { title: "Community AMA", description: "Ask anything", mode: "audio" });
check("live room starts", liveRoom.success && liveRoom.room?.id, JSON.stringify(liveRoom.error));
const liveList = await API.listLiveRooms();
check("live room list shows the host", liveList.success && liveList.rooms.length >= 1 && liveList.rooms[0]?.host?.username !== undefined, JSON.stringify(liveList.error));
check("live room list is camelCase", liveList.rooms[0]?.hostId !== undefined && liveList.rooms[0]?.createdAt !== undefined);
const heartbeat = await API.heartbeatLiveRoom(liveRoom.room.id);
check("host heartbeat keeps the room listed", heartbeat.success === true, JSON.stringify(heartbeat.error));
check("the heartbeat refreshed the lease", (await API.listLiveRooms()).rooms.some((room) => room.id === liveRoom.room.id));
check("leaving a room works", (await API.leaveLiveRoom(liveRoom.room.id)).success === true);
check("the host's own room can be ended", (await API.endLiveRoom(liveRoom.room.id)).success === true);
// Public accessibility: the listing is a SECURITY DEFINER read, so it must
// still answer after sign-out (this used to require a session and fail).
await API.signOut();
const publicRooms = await API.listLiveRooms();
check("the live listing is readable while signed out", publicRooms.success === true, JSON.stringify(publicRooms.error));
check("signed-out listings carry the room card", Array.isArray(publicRooms.rooms));
check("sign back in as the member", (await API.signIn("elena_tech", "password123")).success === true);

console.log("\nIdeas + referrals");
const idea = await API.callRpc("idea_create", { title: "Dark mode by default", description: "Many members read at night and would like a calmer palette.", category: "Product", impact: "medium" });
check("idea is submitted", idea.success && idea.idea?.id, JSON.stringify(idea.error));
const ideas = await API.listIdeas({ sort: "popular" });
check("idea list marks votes", ideas.success && ideas.ideas[0]?.hasVoted === false);
check("idea voting toggles", (await API.callRpc("idea_vote", { ideaId: idea.idea.id })).hasVoted === true);
check("roadmap updates are admin-only", (await API.callRpc("idea_status", { ideaId: idea.idea.id, status: "planned" })).success === false);
const invite = await API.callRpc("referral_invite", { email: "friend@example.com", name: "Friend" });
check("referral invite is recorded", invite.success && invite.referral?.status === "pending", JSON.stringify(invite.error));
const referrals = await API.listReferrals();
check("referral list includes the conversion from signup", referrals.success && referrals.referrals.length >= 1);

console.log("\nNotifications + analytics");
const notifications = await API.listNotifications();
check("welcome notification exists", notifications.success && notifications.notifications.length >= 1);
check("mark all read works", (await API.callRpc("notify_read_all")).success === true);
check("analytics are admin-only", (await API.callRpc("stats")).success === false);
check("activity timeline loads with member names", (await API.listActivity({ limit: 5 })).logs.length > 0);

console.log("\nAdmin tools (as the admin)");
check("switch to the admin session", (await API.signIn("admin_maya", "password123")).success === true);
const adminStats = await API.callRpc("stats");
check("admin sees analytics", adminStats.success && adminStats.totalUsers === 3, JSON.stringify(adminStats.error));
check("roadmap update works", (await API.callRpc("idea_status", { ideaId: idea.idea.id, status: "planned" })).success === true);
const rules = await API.listActivityRules();
const ruleEdit = await API.callRpc("admin_rule_update", { id: rules.rules[0].id, points: rules.rules[0].points + 5 });
check("rule editing works", ruleEdit.success && ruleEdit.rule.points === rules.rules[0].points + 5, JSON.stringify(ruleEdit.error));
const event = await API.callRpc("admin_event_create", { title: "Happy Hour", multiplier: 2 });
check("flash event creation works", event.success && event.event?.multiplier === 2, JSON.stringify(event.error));

console.log("\nSign out");
await API.signOut();
check("session is cleared", (await API.getCurrentUser()) === null);
check("writes require a session again", (await API.callRpc("create_post", { title: "x", content: "y" })).success === false);

server.close();
await rm(workdir, { recursive: true, force: true });
console.log(failures === 0 ? "\nAll client-layer checks passed ✅" : `\n${failures} check(s) failed ❌`);
process.exit(failures === 0 ? 0 : 1);
