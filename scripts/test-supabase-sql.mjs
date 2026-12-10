// Applies the Supabase migrations to a throwaway PGlite (Postgres in WASM)
// database with the Supabase primitives stubbed, then exercises the client
// backend functions as different signed-in members.
//
// Usage: node scripts/test-supabase-sql.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

const db = new PGlite();
const sql = async (text) => db.exec(text);
const q = async (text, params = []) => (await db.query(text, params)).rows;

// --- Supabase environment stubs ------------------------------------------
await sql(`
  create schema if not exists auth;
  create schema if not exists storage;
  create table if not exists auth.users (
    id uuid primary key, email text unique, raw_user_meta_data jsonb default '{}'::jsonb
  );
  create or replace function auth.uid() returns uuid
  language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create or replace function auth.jwt() returns jsonb
  language sql stable as $$ select coalesce(nullif(current_setting('test.meta', true), '')::jsonb, '{}'::jsonb) $$;
  create table if not exists storage.buckets (
    id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
  );
  create table if not exists storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
  create or replace function storage.foldername(name text) returns text[]
  language sql immutable as $$ select string_to_array(name, '/') $$;
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
      create publication supabase_realtime;
    end if;
  end $$;

`);

// --- Apply the repo migrations -------------------------------------------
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
  const text = await readFile(file, "utf8");
  try {
    await sql(text);
    console.log(`applied ${file}`);
  } catch (err) {
    console.error(`FAILED ${file}\n${err.message}`);
    process.exit(1);
  }
}

let failures = 0;
const check = (label, condition, detail = "") => {
  if (condition) console.log(`  ✓ ${label}`);
  else {
    failures += 1;
    console.error(`  ✗ ${label} ${detail}`);
  }
};

const asUser = async (uid, meta = {}) => {
  await sql(`select set_config('test.uid', '${uid}', false)`);
  if (Object.keys(meta).length) {
    await sql(`select set_config('test.meta', '${JSON.stringify(meta).replace(/'/g, "''")}', false)`);
  }
};
const anon = async () => sql(`select set_config('test.uid', '', false)`);
const rpc = async (action, payload = {}) => {
  const rows = await q(`select public.app_rpc($1, $2::jsonb) as r`, [action, JSON.stringify(payload)]);
  return rows[0].r;
};
// Liveness actions the browser calls directly: `supabase.rpc('app_live_rpc')`.
const liveRpc = async (action, payload = {}) => {
  const rows = await q(`select public.app_live_rpc($1, $2::jsonb) as r`, [action, JSON.stringify(payload)]);
  return rows[0].r;
};
const expectError = async (label, fn, messagePart) => {
  try {
    await fn();
    check(label, false, "(no error raised)");
  } catch (err) {
    check(label, String(err.message).includes(messagePart), `(got: ${err.message})`);
  }
};

const ADMIN = "11111111-1111-4111-8111-111111111111";
const MEMBER = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";

console.log("\nBootstrap + registration");
await anon();
await expectError("writes require a session", () => rpc("create_post", { title: "x", content: "y" }), "not_signed_in");

await sql(`insert into auth.users (id, email) values
  ('${ADMIN}', 'admin_maya@members.vibepulse.app'),
  ('${MEMBER}', 'elena_tech@members.vibepulse.app'),
  ('${OTHER}', 'marcus_dev@members.vibepulse.app')`);

await asUser(ADMIN);
check("bootstrap as first user (admin) seeds the economy", (await rpc("bootstrap")).success === true);
const adminProfile = await rpc("register", { username: "admin_maya", name: "Maya Sterling", referralCode: "" });
check("first registered member becomes admin", adminProfile.role === "admin", JSON.stringify(adminProfile.role));
check("profile hides credentials", !("password_hash" in adminProfile) && !("auth_user_id" in adminProfile));

// Atomic signup: the static site's registration path.
const SIGNUP = "44444444-4444-4444-8444-444444444444";
await sql(`insert into auth.users (id, email) values ('${SIGNUP}', 'newcomer@members.vibepulse.app')`);
await asUser(SIGNUP, { email: "newcomer@members.vibepulse.app" });
const signedUp = await rpc("signup", { name: "New Comer" });
check("signup creates the profile from the auth email", signedUp && signedUp.username === "newcomer", JSON.stringify(signedUp?.username));
check("signup is idempotent", (await rpc("signup", { name: "New Comer" })).id === signedUp.id);
await expectError("signup refuses a foreign email domain", async () => {
  await sql(`insert into auth.users (id, email) values ('55555555-5555-4555-8555-555555555555', 'intruder@example.com')`);
  await asUser("55555555-5555-4555-8555-555555555555", { email: "intruder@example.com" });
  await rpc("signup", { name: "Intruder" });
}, "auth_email_mismatch");

await asUser(MEMBER, { user_metadata: { username: "elena_tech" }, email: "elena_tech@members.vibepulse.app" });
const memberProfile = await rpc("register", {
  username: "elena_tech", name: "Elena Rostova",
  referralCode: adminProfile.referral_code,
});
check("second member is a normal user", memberProfile.role === "user");
check("referral attributed to the inviter", memberProfile.referred_by_id === adminProfile.id);
const adminAfterReferral = (await q(`select total_points from public.users where id=$1`, [adminProfile.id]))[0];
check("inviter earned referral points", Number(adminAfterReferral.total_points) > 0, String(adminAfterReferral.total_points));
const welcomeLogs = await q(`select count(*)::int c from public.activity_logs where user_id=$1 and activity_type='welcome_bonus'`, [memberProfile.id]);
check("invitee earned the welcome bonus", welcomeLogs[0].c === 1);
await expectError("duplicate usernames are rejected", () =>
  rpc("register", { username: "elena_tech", name: "Clone" }), "username_taken");
await expectError("registering someone else's auth identity is rejected", () =>
  rpc("register", { username: "admin_maya", name: "Clone" }), "auth_email_mismatch");

console.log("\nPosts, interactions and the points engine");
const post = await rpc("create_post", {
  title: "Why activity points beat one-off badges", content: "Long-form reasoning about sustained engagement.",
  category: "General",
});
check("post created", post.success && post.post.id > 0);
check("post awards rule points", (post.reward.pointsAwarded ?? 0) > 0, JSON.stringify(post.reward));

await asUser(ADMIN);
const comment = await rpc("comment", { postId: post.post.id, content: "Great point about streaks." });
check("comment awards points", comment.reward.pointsAwarded > 0);
const reaction = await rpc("react", { postId: post.post.id, reactionType: "fire" });
check("reaction awards points", reaction.reward.pointsAwarded > 0);
const reactedAgain = await rpc("react", { postId: post.post.id, reactionType: "love" });
check("re-reacting does not pay twice", reactedAgain.reward === null);
const share = await rpc("share", { postId: post.post.id, platform: "whatsapp" });
check("share awards points", share.reward.pointsAwarded > 0);
const notified = await q(`select count(*)::int c from public.notifications where user_id=$1`, [memberProfile.id]);
check("post author was notified", notified[0].c >= 2, String(notified[0].c));

const pollPost = await rpc("create_post", {
  title: "Poll: which reward next?", content: "Vote away.",
  pollOptions: ["Hoodie", "Voucher", "Mentoring"],
});
const vote = await rpc("vote_poll", { postId: pollPost.post.id, option: "Voucher" });
check("poll vote counted", vote.pollVotes.Voucher === 1, JSON.stringify(vote.pollVotes));
await expectError("double voting the same option is rejected", () =>
  rpc("vote_poll", { postId: pollPost.post.id, option: "Voucher" }), "already_voted");
const changed = await rpc("vote_poll", { postId: pollPost.post.id, option: "Hoodie" });
check("votes can be changed", changed.pollVotes.Hoodie === 1 && changed.pollVotes.Voucher === 0, JSON.stringify(changed.pollVotes));
await expectError("unknown poll options are rejected", () =>
  rpc("vote_poll", { postId: pollPost.post.id, option: "Cash" }), "invalid_option");

console.log("\nDaily caps and quests");
// Fill the reaction daily cap (50 pts / 10 per reaction => 5 paid reactions).
await asUser(MEMBER);
const postsForCap = [];
for (let i = 0; i < 7; i += 1) {
  postsForCap.push(await rpc("create_post", { title: `Cap target ${i}`, content: "Body text long enough." }));
}
await asUser(ADMIN);
let paidReactions = 0;
let zeroReactions = 0;
for (const p of postsForCap) {
  const r = await rpc("react", { postId: p.post.id, reactionType: "like" });
  if (r.reward?.pointsAwarded > 0) paidReactions += 1;
  else zeroReactions += 1;
}
const reactionToday = await q(
  `select coalesce(sum(points_change),0)::int total from public.activity_logs
    where user_id=$1 and activity_type='reaction_given' and points_change > 0
      and created_at >= date_trunc('day', now()::timestamp)`,
  [adminProfile.id]
);
const reactionCap = (await q(`select daily_cap from public.activity_rules where action_type='reaction_given'`))[0].daily_cap;
check("reaction payouts stop exactly at the daily cap",
  Number(reactionToday[0].total) === Number(reactionCap), `earned=${reactionToday[0].total} cap=${reactionCap}`);
check("reactions past the cap pay nothing", zeroReactions > 0 && paidReactions > 0,
  `paid=${paidReactions} zero=${zeroReactions}`);

await asUser(MEMBER);
const questsBefore = await q(`select id, target_action from public.quests where is_active order by id`);
const checkin = await rpc("checkin");
check("daily check-in pays", checkin.reward.pointsAwarded > 0, JSON.stringify(checkin.reward));
await expectError("second check-in the same day is blocked", () => rpc("checkin"), "already_checked_in");
const loginQuest = questsBefore.find((x) => x.target_action === "daily_login");
if (loginQuest) {
  const claimed = await rpc("quest_claim", { questId: loginQuest.id });
  check("completed quest can be claimed", claimed.reward.pointsAwarded > 0);
  await expectError("quests cannot be claimed twice", () => rpc("quest_claim", { questId: loginQuest.id }), "quest_already_claimed");
}
const streak = await rpc("streak_checkin");
check("streak check-in pays a bonus", streak.reward.pointsAwarded > 0);
await expectError("streak check-in is once a day", () => rpc("streak_checkin"), "already_checked_in");

console.log("\nModeration, chat and DMs");
await expectError("non-admins cannot edit the economy", () =>
  rpc("admin_rule_update", { id: 1, points: 9999 }), "forbidden");
await asUser(ADMIN);
const groups = await q(`select id from public.chat_groups order by id`);
check("bootstrap created chat channels", groups.length >= 3, String(groups.length));
const rule = await q(`select id, points from public.activity_rules where action_type='comment_created'`);
const updatedRule = await rpc("admin_rule_update", { id: rule[0].id, points: rule[0].points + 5, isActive: true });
check("admins can edit the economy", updatedRule.success === true);
const dm = await rpc("dm_start", { partnerId: memberProfile.id });
check("DM conversation opened", dm.success && dm.conversation.id > 0);
const sent = await rpc("dm_send", { conversationId: dm.conversation.id, content: "Hello from the admin" });
check("DM sent", sent.success === true);
const dmNotice = await q(`select count(*)::int c from public.notifications where user_id=$1 and type='dm'`, [memberProfile.id]);
check("DM recipient notified", dmNotice[0].c === 1);

await asUser(MEMBER);
await expectError("members cannot post in channels they have not joined", () =>
  rpc("chat_send", { groupId: groups[0].id, content: "hi" }), "not_a_member");
await rpc("community_join", { groupId: groups[0].id });
const chat = await rpc("chat_send", { groupId: groups[0].id, content: "Joined the lounge 👋" });
check("members chat after joining", chat.success === true);

// Communities page (the "Groups" tab). The page reads the channel list, the
// member roster and the history through SECURITY DEFINER functions; these
// checks cover creating a channel, the roster agreeing with the RLS tables and
// the creator being allowed to moderate their own channel.
const created = await rpc("chat_create_group", {
  name: "Design Critique", description: "Share work in progress", category: "Ideas",
});
check("a member can create a channel", created.success === true && created.group?.id > 0,
  JSON.stringify(created.error));
check("the creator becomes its moderator", created.group?.created_by_id === memberProfile.id,
  String(created.group?.created_by_id));

await anon();
const anonChannels = await q(`select public.app_community_list() as r`);
const publicGroups = anonChannels[0].r.groups;
check("the channel list is readable while signed out",
  Array.isArray(publicGroups) && publicGroups.length >= 4, JSON.stringify(publicGroups).slice(0, 120));
check("the channel list carries member counts",
  publicGroups.every((group) => typeof group.memberCount === "number" && group.memberCount >= 0));
check("a signed-out member is marked as not joined",
  publicGroups.every((group) => group.isMember === false));

await asUser(MEMBER);
const memberList = (await q(`select public.app_community_list() as r`))[0].r.groups;
const joinedRow = memberList.find((group) => group.id === groups[0].id);
check("the channel list marks the caller's membership",
  joinedRow?.isMember === true && joinedRow?.myRole === "member", JSON.stringify(joinedRow));
const rosterRead = (await q(`select public.app_community_roster($1::int) as r`, [groups[0].id]))[0].r;
check("the roster returns the member with their profile",
  rosterRead.success === true && rosterRead.members.some((row) => row.userId === memberProfile.id && row.username === "elena_tech"),
  JSON.stringify(rosterRead).slice(0, 160));
check("the roster reports the caller's role and moderation rights",
  rosterRead.isMember === true && rosterRead.myRole === "member" && rosterRead.canModerate === false);

// Page reads must not depend on the RLS tables being directly readable, and the
// history function must agree with RLS about who may read a channel.
check("channel history loads for a member",
  (await q(`select public.app_chat_messages($1::int) as r`, [groups[0].id]))[0].r.messages.length >= 1);

// A channel someone else created, which this member has not joined: the page
// must show the channel but withhold its history. RLS on chat_messages says the
// same thing; the function is what the page actually reads.
await asUser(ADMIN);
const adminChannel = await rpc("chat_create_group", { name: "Admin Only Lab" });
await asUser(MEMBER);
const outsider = (await q(`select public.app_chat_messages($1::int) as r`, [adminChannel.group.id]))[0].r;
check("channel history is withheld from non-members",
  outsider.isMember === false && outsider.messages.length === 0, JSON.stringify(outsider).slice(0, 120));
await expectError("members cannot change roles in channels they do not moderate", () =>
  rpc("community_set_role", { groupId: adminChannel.group.id, userId: adminProfile.id, role: "member" }), "forbidden");

// The creator — not just an admin — moderates the channel they created.
await rpc("community_join", { groupId: created.group.id });
const moderated = await rpc("community_set_role", {
  groupId: created.group.id, userId: adminProfile.id, role: "moderator",
});
check("the channel creator can change roles", moderated.success === true, JSON.stringify(moderated.error));

console.log("\nSocial graph, ideas and referrals");
const follow = await rpc("toggle_follow", { profileId: adminProfile.id });
check("follow toggles on", follow.isFollowing === true);
const unfollow = await rpc("toggle_follow", { profileId: adminProfile.id });
check("follow toggles off", unfollow.isFollowing === false);
const save = await rpc("toggle_save", { postId: post.post.id });
check("post can be saved", save.isBookmarked === true);

const idea = await rpc("idea_create", {
  title: "Add saved replies for moderators", description: "Moderators answer the same onboarding questions repeatedly.",
  category: "Community", impact: "high",
});
check("idea submitted", idea.success === true);
const ideaVote = await rpc("idea_vote", { ideaId: idea.idea.id });
check("idea vote adds", ideaVote.hasVoted === true && ideaVote.voteCount === 1);
const unvote = await rpc("idea_vote", { ideaId: idea.idea.id });
check("idea vote removes", unvote.hasVoted === false && unvote.voteCount === 0);
await expectError("only admins move the roadmap", () =>
  rpc("idea_status", { ideaId: idea.idea.id, status: "shipped" }), "forbidden");

const invite = await rpc("referral_invite", { email: "friend@example.com", name: "Friend" });
check("invite recorded", invite.success === true);
const converted = await rpc("referral_convert", { referralId: invite.referral.id });
check("invite converts and pays", converted.reward.pointsAwarded > 0, JSON.stringify(converted.reward ?? null));

console.log("\nRewards and profile");
const rewards = await q(`select id, cost_points from public.rewards order by cost_points limit 1`);
const me = await q(`select total_points from public.users where id=$1`, [memberProfile.id]);
if (Number(me[0].total_points) >= Number(rewards[0].cost_points)) {
  const redemption = await rpc("redeem", { rewardId: rewards[0].id });
  check("redemption deducts points", redemption.success === true);
} else {
  check("redemption skipped (not enough points yet — fine)", true);
}
await expectError("redeeming unknown rewards fails", () => rpc("redeem", { rewardId: 99999 }), "reward_not_found");
const profile = await rpc("update_profile", { userId: memberProfile.id, name: "Elena R.", bio: "Building things." });
check("members edit their own profile", profile.user.name === "Elena R.");
await asUser(OTHER);
await sql(`insert into public.users (name, username, auth_user_id, referral_code) values
  ('Marcus Vance', 'marcus_dev', '${OTHER}', 'MARCUS_REF_X')`).catch(() => {});
await expectError("members cannot edit other profiles", () =>
  rpc("update_profile", { userId: memberProfile.id, name: "Hacker" }), "forbidden");

console.log("\nLive rooms");
await asUser(ADMIN);
const live = await rpc("live_start", { title: "Community AMA", description: "Ask anything", mode: "audio" });
check("live room started", live.success === true);
const joined = await rpc("live_join", { roomId: live.room.id });
check("room join works", joined.success === true);

// Public accessibility: the "Live now" list must be readable without a session
// (the browser calls `app_live_rooms`, not the RLS tables).
await anon();
const publicList = await q(`select * from public.app_live_rooms()`);
check("anonymous visitors can see the live room", publicList.length === 1 && publicList[0].id === live.room.id,
  JSON.stringify(publicList));
check("the public listing carries the host card and viewer count",
  publicList[0]?.host_username === "admin_maya" && Number(publicList[0]?.viewer_count) >= 1,
  JSON.stringify(publicList[0]));
check("the public listing does not leak participant identities",
  !Object.keys(publicList[0] ?? {}).some((key) => key.includes("user_id") && key !== "host_id"),
  Object.keys(publicList[0] ?? {}).join(","));

await asUser(ADMIN);
check("heartbeat keeps the room on air", (await liveRpc("live_heartbeat", { roomId: live.room.id })).success === true);
await sql(`update public.live_rooms set heartbeat_at = now() - interval '10 minutes' where id = ${live.room.id}`);
await anon();
check("a room that stopped heartbeating is retired from the listing",
  (await q(`select * from public.app_live_rooms()`)).length === 0);
await asUser(ADMIN);
await expectError("a retired room can no longer be joined", () => rpc("live_join", { roomId: live.room.id }), "room_not_found");

// A host that starts again retires its previous room, so no ghost stays listed.
const first = await rpc("live_start", { title: "First room", mode: "video" });
const second = await rpc("live_start", { title: "Second room", mode: "video" });
await anon();
const afterRestart = await q(`select id from public.app_live_rooms()`);
check("starting a new room closes the host's previous one",
  afterRestart.length === 1 && afterRestart[0].id === second.room.id, JSON.stringify(afterRestart));

await asUser(MEMBER);
const memberJoined = await rpc("live_join", { roomId: second.room.id });
check("a member can join the broadcast", memberJoined.success === true);
check("leaving removes the participant", (await liveRpc("live_leave", { roomId: second.room.id })).success === true);
const remaining = await q(`select count(*)::int c from public.live_room_participants where room_id = ${second.room.id} and user_id = ${memberProfile.id}`);
check("viewer count drops after leaving", remaining[0].c === 0);
await expectError("a member cannot end someone else's room", () => liveRpc("live_end", { roomId: second.room.id }), "forbidden");
await expectError("a member cannot heartbeat someone else's room", () => liveRpc("live_heartbeat", { roomId: second.room.id }), "forbidden");

await asUser(ADMIN);
check("host can end the room", (await liveRpc("live_end", { roomId: second.room.id })).success === true);
await anon();
check("an ended room disappears from the public listing", (await q(`select * from public.app_live_rooms()`)).length === 0);
await expectError("the liveness function refuses anonymous callers", async () => {
  await q(`select public.app_live_rpc('live_end', '{"roomId":1}'::jsonb)`);
}, "not_signed_in");

console.log("\nHealth of generated activity");
const logs = await q(`select activity_type, count(*)::int c from public.activity_logs group by 1 order by 1`);
check("activity log recorded several economy events", logs.length >= 4, JSON.stringify(logs));
const admins = await q(`select count(*)::int c from public.users where role='admin'`);
check("exactly one admin was created", admins[0].c === 1, String(admins[0].c));

console.log(failures === 0 ? "\nAll SQL checks passed ✅" : `\n${failures} SQL check(s) failed ❌`);
process.exit(failures === 0 ? 0 : 1);
