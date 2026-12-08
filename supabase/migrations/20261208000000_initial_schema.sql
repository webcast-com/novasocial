-- NovaSocial initial schema
--
-- Generated from src/db/schema.ts with drizzle-kit, then applied to Supabase.
-- Adds the Supabase-specific pieces the app relies on:
--   * users.auth_user_id links an application profile to a Supabase Auth identity
--   * app_user_id()/is_app_admin() helpers used by the RLS policies
--   * Row Level Security on every public table
--   * the public `uploads` Storage bucket with owner-scoped write policies
--
-- Apply with `supabase db push`, `psql`, or the Supabase SQL editor.

--> schema
CREATE TABLE "activity_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"activity_type" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"points_change" integer NOT NULL,
	"metadata" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "activity_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"action_type" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"points" integer NOT NULL,
	"daily_cap" integer,
	"icon_name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "activity_rules_action_type_unique" UNIQUE("action_type")
);

CREATE TABLE "chat_groups" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"category" text DEFAULT 'General' NOT NULL,
	"is_direct" boolean DEFAULT false NOT NULL,
	"created_by_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "chat_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"group_id" integer NOT NULL,
	"sender_id" integer NOT NULL,
	"sender_name" text NOT NULL,
	"sender_username" text NOT NULL,
	"sender_avatar" text,
	"content" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "comments" (
	"id" serial PRIMARY KEY NOT NULL,
	"post_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"author_name" text NOT NULL,
	"author_username" text NOT NULL,
	"author_avatar" text,
	"content" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "community_memberships" (
	"id" serial PRIMARY KEY NOT NULL,
	"group_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "direct_conversations" (
	"id" serial PRIMARY KEY NOT NULL,
	"participant_one_id" integer NOT NULL,
	"participant_two_id" integer NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "direct_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"conversation_id" integer NOT NULL,
	"sender_id" integer NOT NULL,
	"content" text NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "flash_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"multiplier" integer DEFAULT 2 NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"banner_text" text,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "idea_votes" (
	"id" serial PRIMARY KEY NOT NULL,
	"idea_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "ideas" (
	"id" serial PRIMARY KEY NOT NULL,
	"author_id" integer NOT NULL,
	"author_name" text NOT NULL,
	"author_username" text NOT NULL,
	"author_avatar" text,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"category" text DEFAULT 'Product' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"impact" text DEFAULT 'medium' NOT NULL,
	"vote_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "live_room_participants" (
	"id" serial PRIMARY KEY NOT NULL,
	"room_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"role" text DEFAULT 'viewer' NOT NULL,
	"joined_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "live_rooms" (
	"id" serial PRIMARY KEY NOT NULL,
	"host_id" integer NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"mode" text DEFAULT 'video' NOT NULL,
	"status" text DEFAULT 'live' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"ended_at" timestamp
);

CREATE TABLE "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"actor_id" integer,
	"actor_name" text,
	"actor_avatar" text,
	"entity_id" integer,
	"icon_emoji" text DEFAULT '🔔',
	"is_read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "poll_votes" (
	"id" serial PRIMARY KEY NOT NULL,
	"post_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"option" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "posts" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"author_name" text NOT NULL,
	"author_username" text NOT NULL,
	"author_avatar" text,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"category" text DEFAULT 'General' NOT NULL,
	"shares_count" integer DEFAULT 0 NOT NULL,
	"reactions_count" integer DEFAULT 0 NOT NULL,
	"comments_count" integer DEFAULT 0 NOT NULL,
	"media_url" text,
	"media_type" text,
	"code_snippet" text,
	"code_language" text DEFAULT 'javascript',
	"poll_question" text,
	"poll_options" text,
	"poll_votes" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "quests" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"points_reward" integer NOT NULL,
	"target_action" text NOT NULL,
	"target_count" integer DEFAULT 1 NOT NULL,
	"frequency" text DEFAULT 'daily' NOT NULL,
	"icon_name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);

CREATE TABLE "reactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"post_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"reaction_type" text DEFAULT 'like' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "referrals" (
	"id" serial PRIMARY KEY NOT NULL,
	"referrer_id" integer NOT NULL,
	"referred_user_id" integer,
	"referred_email" text NOT NULL,
	"referred_name" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"points_awarded" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp
);

CREATE TABLE "rewards" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"category" text NOT NULL,
	"cost_points" integer NOT NULL,
	"image_url" text,
	"stock" integer DEFAULT 100 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);

CREATE TABLE "saved_posts" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"post_id" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp NOT NULL,
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash")
);

CREATE TABLE "shares" (
	"id" serial PRIMARY KEY NOT NULL,
	"post_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"platform" text NOT NULL,
	"share_token" text,
	"clicks_count" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "user_follows" (
	"id" serial PRIMARY KEY NOT NULL,
	"follower_id" integer NOT NULL,
	"followed_id" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "user_quest_progress" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"quest_id" integer NOT NULL,
	"current_count" integer DEFAULT 0 NOT NULL,
	"is_completed" boolean DEFAULT false NOT NULL,
	"is_claimed" boolean DEFAULT false NOT NULL,
	"completed_at" timestamp,
	"date_key" text NOT NULL
);

CREATE TABLE "user_rewards" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"reward_id" integer NOT NULL,
	"reward_name" text NOT NULL,
	"points_spent" integer NOT NULL,
	"status" text DEFAULT 'fulfilled' NOT NULL,
	"redeemed_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"username" text NOT NULL,
	"password_hash" text,
	"avatar_url" text,
	"role" text DEFAULT 'user' NOT NULL,
	"referral_code" text NOT NULL,
	"referred_by_id" integer,
	"total_points" integer DEFAULT 0 NOT NULL,
	"current_level" text DEFAULT 'Novice' NOT NULL,
	"bio" text,
	"location" text,
	"gender" text,
	"current_streak" integer DEFAULT 1 NOT NULL,
	"max_streak" integer DEFAULT 1 NOT NULL,
	"last_checkin_date" text,
	"equipped_badges" text DEFAULT '["🔥 7-Day Streak", "⭐ Pioneer"]' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username"),
	CONSTRAINT "users_referral_code_unique" UNIQUE("referral_code")
);

ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "chat_groups" ADD CONSTRAINT "chat_groups_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_group_id_chat_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."chat_groups"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_sender_id_users_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "comments" ADD CONSTRAINT "comments_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "comments" ADD CONSTRAINT "comments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "community_memberships" ADD CONSTRAINT "community_memberships_group_id_chat_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."chat_groups"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "community_memberships" ADD CONSTRAINT "community_memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "direct_conversations" ADD CONSTRAINT "direct_conversations_participant_one_id_users_id_fk" FOREIGN KEY ("participant_one_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "direct_conversations" ADD CONSTRAINT "direct_conversations_participant_two_id_users_id_fk" FOREIGN KEY ("participant_two_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "direct_messages" ADD CONSTRAINT "direct_messages_conversation_id_direct_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."direct_conversations"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "direct_messages" ADD CONSTRAINT "direct_messages_sender_id_users_id_fk" FOREIGN KEY ("sender_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "idea_votes" ADD CONSTRAINT "idea_votes_idea_id_ideas_id_fk" FOREIGN KEY ("idea_id") REFERENCES "public"."ideas"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "idea_votes" ADD CONSTRAINT "idea_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "ideas" ADD CONSTRAINT "ideas_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "live_room_participants" ADD CONSTRAINT "live_room_participants_room_id_live_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."live_rooms"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "live_room_participants" ADD CONSTRAINT "live_room_participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "live_rooms" ADD CONSTRAINT "live_rooms_host_id_users_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "poll_votes" ADD CONSTRAINT "poll_votes_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "poll_votes" ADD CONSTRAINT "poll_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "posts" ADD CONSTRAINT "posts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "reactions" ADD CONSTRAINT "reactions_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "reactions" ADD CONSTRAINT "reactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referrer_id_users_id_fk" FOREIGN KEY ("referrer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "saved_posts" ADD CONSTRAINT "saved_posts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "saved_posts" ADD CONSTRAINT "saved_posts_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "shares" ADD CONSTRAINT "shares_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "shares" ADD CONSTRAINT "shares_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "user_follows" ADD CONSTRAINT "user_follows_follower_id_users_id_fk" FOREIGN KEY ("follower_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "user_follows" ADD CONSTRAINT "user_follows_followed_id_users_id_fk" FOREIGN KEY ("followed_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "user_quest_progress" ADD CONSTRAINT "user_quest_progress_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "user_quest_progress" ADD CONSTRAINT "user_quest_progress_quest_id_quests_id_fk" FOREIGN KEY ("quest_id") REFERENCES "public"."quests"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "user_rewards" ADD CONSTRAINT "user_rewards_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;

ALTER TABLE "user_rewards" ADD CONSTRAINT "user_rewards_reward_id_rewards_id_fk" FOREIGN KEY ("reward_id") REFERENCES "public"."rewards"("id") ON DELETE no action ON UPDATE no action;

CREATE UNIQUE INDEX "community_memberships_group_user_unique" ON "community_memberships" USING btree ("group_id","user_id");

CREATE INDEX "community_memberships_group_id_idx" ON "community_memberships" USING btree ("group_id");

CREATE INDEX "community_memberships_user_id_idx" ON "community_memberships" USING btree ("user_id");

CREATE UNIQUE INDEX "direct_conversations_participants_unique" ON "direct_conversations" USING btree ("participant_one_id","participant_two_id");

CREATE INDEX "direct_conversations_participant_one_idx" ON "direct_conversations" USING btree ("participant_one_id");

CREATE INDEX "direct_conversations_participant_two_idx" ON "direct_conversations" USING btree ("participant_two_id");

CREATE INDEX "direct_messages_conversation_idx" ON "direct_messages" USING btree ("conversation_id");

CREATE UNIQUE INDEX "idea_votes_idea_user_unique" ON "idea_votes" USING btree ("idea_id","user_id");

CREATE INDEX "idea_votes_user_id_idx" ON "idea_votes" USING btree ("user_id");

CREATE INDEX "ideas_status_idx" ON "ideas" USING btree ("status");

CREATE INDEX "ideas_category_idx" ON "ideas" USING btree ("category");

CREATE INDEX "ideas_author_id_idx" ON "ideas" USING btree ("author_id");

CREATE UNIQUE INDEX "live_room_participants_room_user_unique" ON "live_room_participants" USING btree ("room_id","user_id");

CREATE INDEX "live_room_participants_room_id_idx" ON "live_room_participants" USING btree ("room_id");

CREATE INDEX "live_rooms_status_created_idx" ON "live_rooms" USING btree ("status","created_at");

CREATE UNIQUE INDEX "poll_votes_post_user_unique" ON "poll_votes" USING btree ("post_id","user_id");

CREATE UNIQUE INDEX "reactions_post_user_unique" ON "reactions" USING btree ("post_id","user_id");

CREATE UNIQUE INDEX "saved_posts_user_post_unique" ON "saved_posts" USING btree ("user_id","post_id");

CREATE INDEX "saved_posts_user_id_idx" ON "saved_posts" USING btree ("user_id");

CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");

CREATE UNIQUE INDEX "user_follows_follower_followed_unique" ON "user_follows" USING btree ("follower_id","followed_id");

CREATE INDEX "user_follows_follower_id_idx" ON "user_follows" USING btree ("follower_id");

CREATE INDEX "user_follows_followed_id_idx" ON "user_follows" USING btree ("followed_id");


--> auth link on member profiles
ALTER TABLE "users" ADD COLUMN "auth_user_id" uuid;
ALTER TABLE "users" ADD CONSTRAINT "users_auth_user_id_unique" UNIQUE ("auth_user_id");
CREATE UNIQUE INDEX "users_auth_user_id_idx" ON "users" USING btree ("auth_user_id");

--> identity helpers
create or replace function public.app_user_id()
returns integer
language sql stable security definer set search_path = public, pg_temp
as $$ select id from public.users where auth_user_id = auth.uid() limit 1 $$;

create or replace function public.is_app_admin()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce((select role = 'admin' from public.users where auth_user_id = auth.uid() limit 1), false) $$;

revoke execute on function public.app_user_id() from public;
revoke execute on function public.is_app_admin() from public;
grant execute on function public.app_user_id() to authenticated;
grant execute on function public.is_app_admin() to authenticated;

--> users: public profile columns only; credentials and auth links stay server-side
alter table public.users enable row level security;
create policy users_public_read on public.users for select using (true);
create policy users_self_update on public.users for update to authenticated
  using (auth_user_id = auth.uid()) with check (auth_user_id = auth.uid());
revoke all on public.users from anon, authenticated;
grant select (id, name, username, avatar_url, role, total_points, current_level, bio, location, gender, current_streak, max_streak, last_checkin_date, equipped_badges, created_at, referral_code)
  on public.users to anon, authenticated;
grant update (name, bio, location, avatar_url, gender) on public.users to authenticated;

--> sessions are opaque server-side tokens: no client access at all
alter table public.sessions enable row level security;
revoke all on public.sessions from anon, authenticated;

--> public, read-only community content
alter table public.activity_rules enable row level security;
create policy activity_rules_read on public.activity_rules for select using (true);

alter table public.posts enable row level security;
create policy posts_read on public.posts for select using (true);
create policy posts_insert on public.posts for insert to authenticated with check (user_id = public.app_user_id());
create policy posts_update_own on public.posts for update to authenticated using (user_id = public.app_user_id());
create policy posts_delete_own on public.posts for delete to authenticated using (user_id = public.app_user_id() or public.is_app_admin());

alter table public.comments enable row level security;
create policy comments_read on public.comments for select using (true);
create policy comments_insert on public.comments for insert to authenticated with check (user_id = public.app_user_id());
create policy comments_delete_own on public.comments for delete to authenticated using (user_id = public.app_user_id() or public.is_app_admin());

alter table public.reactions enable row level security;
create policy reactions_read on public.reactions for select using (true);
create policy reactions_insert on public.reactions for insert to authenticated with check (user_id = public.app_user_id());
create policy reactions_delete_own on public.reactions for delete to authenticated using (user_id = public.app_user_id());

alter table public.poll_votes enable row level security;
create policy poll_votes_read on public.poll_votes for select using (true);
create policy poll_votes_insert on public.poll_votes for insert to authenticated with check (user_id = public.app_user_id());

alter table public.shares enable row level security;
create policy shares_read on public.shares for select using (true);
create policy shares_insert on public.shares for insert to authenticated with check (user_id = public.app_user_id());

alter table public.rewards enable row level security;
create policy rewards_read on public.rewards for select using (true);

alter table public.quests enable row level security;
create policy quests_read on public.quests for select using (true);

alter table public.flash_events enable row level security;
create policy flash_events_read on public.flash_events for select using (true);

alter table public.ideas enable row level security;
create policy ideas_read on public.ideas for select using (true);
create policy ideas_insert on public.ideas for insert to authenticated with check (author_id = public.app_user_id());
create policy ideas_update_own on public.ideas for update to authenticated using (author_id = public.app_user_id());

alter table public.idea_votes enable row level security;
create policy idea_votes_read on public.idea_votes for select using (true);
create policy idea_votes_insert on public.idea_votes for insert to authenticated with check (user_id = public.app_user_id());
create policy idea_votes_delete_own on public.idea_votes for delete to authenticated using (user_id = public.app_user_id());

--> private social graph, saved lists, DMs, notifications
alter table public.saved_posts enable row level security;
create policy saved_posts_own on public.saved_posts for all to authenticated
  using (user_id = public.app_user_id()) with check (user_id = public.app_user_id());

alter table public.user_follows enable row level security;
create policy user_follows_read on public.user_follows for select using (true);
create policy user_follows_insert on public.user_follows for insert to authenticated with check (follower_id = public.app_user_id());
create policy user_follows_delete_own on public.user_follows for delete to authenticated using (follower_id = public.app_user_id());

alter table public.direct_conversations enable row level security;
create policy direct_conversations_participant on public.direct_conversations for select to authenticated
  using (public.app_user_id() in (participant_one_id, participant_two_id));
create policy direct_conversations_insert on public.direct_conversations for insert to authenticated
  with check (public.app_user_id() in (participant_one_id, participant_two_id));

alter table public.direct_messages enable row level security;
create policy direct_messages_participant on public.direct_messages for select to authenticated
  using (exists (select 1 from public.direct_conversations c where c.id = conversation_id and public.app_user_id() in (c.participant_one_id, c.participant_two_id)));
create policy direct_messages_insert on public.direct_messages for insert to authenticated
  with check (sender_id = public.app_user_id() and exists (select 1 from public.direct_conversations c where c.id = conversation_id and public.app_user_id() in (c.participant_one_id, c.participant_two_id)));
create policy direct_messages_mark_read on public.direct_messages for update to authenticated
  using (exists (select 1 from public.direct_conversations c where c.id = conversation_id and public.app_user_id() in (c.participant_one_id, c.participant_two_id)));

alter table public.notifications enable row level security;
create policy notifications_own on public.notifications for select to authenticated using (user_id = public.app_user_id());
create policy notifications_mark_read on public.notifications for update to authenticated using (user_id = public.app_user_id());

alter table public.user_quest_progress enable row level security;
create policy user_quest_progress_own on public.user_quest_progress for select to authenticated using (user_id = public.app_user_id());

alter table public.user_rewards enable row level security;
create policy user_rewards_own on public.user_rewards for select to authenticated using (user_id = public.app_user_id());

alter table public.activity_logs enable row level security;
create policy activity_logs_own on public.activity_logs for select to authenticated using (user_id = public.app_user_id());

alter table public.referrals enable row level security;
create policy referrals_own on public.referrals for select to authenticated
  using (referrer_id = public.app_user_id() or referred_user_id = public.app_user_id());

alter table public.live_rooms enable row level security;
create policy live_rooms_read on public.live_rooms for select using (true);
create policy live_rooms_host on public.live_rooms for insert to authenticated with check (host_id = public.app_user_id());

alter table public.live_room_participants enable row level security;
create policy live_room_participants_read on public.live_room_participants for select using (true);
create policy live_room_participants_insert on public.live_room_participants for insert to authenticated with check (user_id = public.app_user_id());

alter table public.chat_groups enable row level security;
create policy chat_groups_read on public.chat_groups for select using (true);

alter table public.chat_messages enable row level security;
create policy chat_messages_read on public.chat_messages for select to authenticated
  using (exists (select 1 from public.community_memberships m where m.group_id = chat_messages.group_id and m.user_id = public.app_user_id()));
create policy chat_messages_insert on public.chat_messages for insert to authenticated
  with check (sender_id = public.app_user_id() and exists (select 1 from public.community_memberships m where m.group_id = chat_messages.group_id and m.user_id = public.app_user_id()));

alter table public.community_memberships enable row level security;
create policy community_memberships_read on public.community_memberships for select using (true);
create policy community_memberships_join on public.community_memberships for insert to authenticated with check (user_id = public.app_user_id());
create policy community_memberships_leave on public.community_memberships for delete to authenticated using (user_id = public.app_user_id());

--> the points economy is written only by trusted server code
revoke insert, update, delete on public.activity_logs, public.activity_rules, public.notifications, public.user_quest_progress, public.user_rewards, public.referrals, public.quests, public.flash_events, public.direct_conversations, public.live_rooms, public.community_memberships, public.ideas from anon, authenticated;
grant insert, update, delete on public.posts, public.comments, public.reactions, public.poll_votes, public.shares, public.saved_posts, public.user_follows, public.idea_votes to authenticated;

--> Storage: public read, member-owned uploads
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('uploads', 'uploads', true, 52428800, array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime'])
on conflict (id) do update set public = true, file_size_limit = 52428800, allowed_mime_types = excluded.allowed_mime_types;

create policy uploads_public_read on storage.objects for select using (bucket_id = 'uploads');
create policy uploads_member_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text);
create policy uploads_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text);

--> one-time legacy profile linking (used by /api/auth/login on first Supabase sign-in)
create or replace function public.link_auth_identity(new_auth_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare current_uid uuid := auth.uid();
begin
  if current_uid is null or current_uid <> new_auth_id then
    raise exception 'not allowed';
  end if;
  update public.users set auth_user_id = new_auth_id
  where username = (auth.jwt() -> 'user_metadata' ->> 'username')
    and auth_user_id is null;
end $$;
revoke execute on function public.link_auth_identity(uuid) from public, anon;
grant execute on function public.link_auth_identity(uuid) to authenticated;
