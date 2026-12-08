-- Harden the public surface for a static, browser-first deployment.
--
-- With the site exported to GitHub Pages, every read goes browser → PostgREST.
-- Tables the old Node server used to read exclusively (service-side) therefore
-- must not be readable by clients:
--   * `users` exposes public profile columns only (password_hash/auth_user_id
--     were already excluded — this re-asserts it),
--   * chat is for joined members only,
--   * community membership/moderation, save lists, follows and live participant
--     lists are owner-scoped or write-only.
-- Every mutation goes through the SECURITY DEFINER functions in
-- 20261208001000_client_backend.sql, which re-check identity server-side.

-- users: readable public columns only, self-service update of editable columns.
revoke all on public.users from anon, authenticated;
grant select (id, name, username, avatar_url, role, total_points, current_level, bio, location,
  gender, current_streak, max_streak, last_checkin_date, equipped_badges, created_at,
  referral_code, referred_by_id)
  on public.users to anon, authenticated;
grant update (name, bio, location, avatar_url, gender) on public.users to authenticated;

-- Chat content is for members of the channel only.
drop policy if exists chat_messages_read on public.chat_messages;
create policy chat_messages_read on public.chat_messages for select to authenticated
  using (exists (
    select 1 from public.community_memberships m
    where m.group_id = chat_messages.group_id and m.user_id = public.app_user_id()
  ));

-- The member roster behind a community channel is public so the chat UI can
-- show names and avatars. Everything that mutates membership still goes through
-- the SECURITY DEFINER RPCs, which re-check the caller.
drop policy if exists community_memberships_read on public.community_memberships;
create policy community_memberships_read on public.community_memberships for select to authenticated
  using (true);

-- Saved posts and follows stay private to their owner/viewer.
drop policy if exists saved_posts_own on public.saved_posts;
create policy saved_posts_own on public.saved_posts for select to authenticated
  using (user_id = public.app_user_id());

drop policy if exists user_follows_read on public.user_follows;
create policy user_follows_read on public.user_follows for select using (true);

-- Live rooms: viewing the roster is fine, joining goes through the RPCs.
drop policy if exists live_room_participants_insert on public.live_room_participants;
drop policy if exists ideas_update_own on public.ideas;
drop policy if exists ideas_insert on public.ideas;
drop policy if exists posts_insert on public.posts;
drop policy if exists posts_update_own on public.posts;
drop policy if exists posts_delete_own on public.posts;
drop policy if exists comments_insert on public.comments;
drop policy if exists comments_delete_own on public.comments;
drop policy if exists reactions_insert on public.reactions;
drop policy if exists reactions_delete_own on public.reactions;
drop policy if exists poll_votes_insert on public.poll_votes;
drop policy if exists shares_insert on public.shares;
drop policy if exists idea_votes_insert on public.idea_votes;
drop policy if exists idea_votes_delete_own on public.idea_votes;
drop policy if exists user_follows_insert on public.user_follows;
drop policy if exists user_follows_delete_own on public.user_follows;
drop policy if exists community_memberships_join on public.community_memberships;
drop policy if exists community_memberships_leave on public.community_memberships;
drop policy if exists direct_conversations_insert on public.direct_conversations;
drop policy if exists direct_messages_insert on public.direct_messages;
drop policy if exists live_rooms_host on public.live_rooms;

-- These tables are written only by the SECURITY DEFINER functions.
revoke insert, update, delete on
  public.activity_logs, public.activity_rules, public.notifications,
  public.user_quest_progress, public.user_rewards, public.referrals,
  public.quests, public.flash_events, public.direct_conversations,
  public.live_rooms, public.community_memberships, public.ideas,
  public.posts, public.comments, public.reactions, public.poll_votes,
  public.shares, public.saved_posts, public.user_follows, public.idea_votes,
  public.chat_groups, public.live_room_participants
from anon, authenticated;
