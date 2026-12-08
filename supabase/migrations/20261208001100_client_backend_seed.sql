-- NovaSocial client backend — one-time economy and content seed.
--
-- The site is a static export served from GitHub Pages; the browser talks to
-- Supabase directly (Auth, PostgREST under RLS, Storage, Realtime) and every
-- trusted write goes through the SECURITY DEFINER functions defined here.
-- Applied in three parts: helpers+registration, seeding, and the RPC dispatcher.

-- ---------------------------------------------------------------------------
-- One-time economy / content seed
-- ---------------------------------------------------------------------------

create or replace function public.app_bootstrap()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_rules integer;
  v_actor integer;
  v_admin boolean := false;
  v_admin_name text;
  v_group record;
begin
  select count(*) into v_rules from public.activity_rules;

  v_actor := public.app_actor_id();
  if v_actor is not null then
    select role = 'admin', name into v_admin, v_admin_name from public.users where id = v_actor;
  end if;

  if v_rules > 0 and not coalesce(v_admin, false) then
    return jsonb_build_object('success', true, 'seeded', false, 'message', 'Already initialised.');
  end if;

  if v_rules = 0 then
    insert into public.activity_rules (action_type, name, description, points, daily_cap, icon_name, is_active)
    values
      ('post_created', 'Publish Community Post', 'Earn points every time you create a new topic, show and tell, or question in the feed.', 50, 250, 'FileText', true),
      ('idea_submitted', 'Submit Product Idea', 'Share a clear product or community improvement proposal in the Ideas Hub.', 35, 105, 'Lightbulb', true),
      ('comment_created', 'Write Insightful Comment', 'Contribute meaningfully to community posts by sharing feedback and answers.', 25, 150, 'MessageSquare', true),
      ('reaction_given', 'React to Content', 'Give community appreciation (Likes, Loves, Celebrates, Fire) to fellow members.', 10, 50, 'Heart', true),
      ('post_shared', 'Share Community Post', 'Share interesting posts via copy link or to external social channels to drive engagement.', 30, 90, 'Share2', true),
      ('referral_successful', 'Successful Member Referral', 'Invite colleagues or friends with your personal affiliate referral link when they sign up.', 200, 1000, 'UserPlus', true),
      ('daily_login', 'Daily Pulse Check-In', 'Check in once per day to maintain your loyalty streak and score easy activity points.', 15, 15, 'Flame', true)
    on conflict (action_type) do nothing;
  end if;

  if not exists (select 1 from public.quests) then
    insert into public.quests (title, description, points_reward, target_action, target_count, frequency, icon_name, is_active)
    values
      ('💬 Active Commenter', 'Comment on 3 community posts today to spark constructive discussions.', 30, 'comment_created', 3, 'daily', 'MessageSquare', true),
      ('🚀 Social Catalyst', 'Share 1 community post to WhatsApp, X, or Telegram.', 50, 'post_shared', 1, 'daily', 'Share2', true),
      ('🔥 Daily Pulse Check-In', 'Check in on VibePulse to keep your multi-day active streak burning.', 15, 'daily_login', 1, 'daily', 'Flame', true),
      ('❤️ Community Supporter', 'Give 3 reactions (Like, Love, Celebrate, Fire) to fellow members'' updates.', 20, 'reaction_given', 3, 'daily', 'Heart', true);
  end if;

  if not exists (select 1 from public.rewards) then
    insert into public.rewards (name, description, category, cost_points, image_url, stock, is_active)
    values
      ('Limited Edition VibePulse Hoodie', 'Premium cotton blend streetwear hoodie with glowing embroidery logo.', 'swag', 1500, 'https://images.unsplash.com/photo-1556905055-8f358a7a47b2?w=400&auto=format&fit=crop&q=80', 42, true),
      ('$25 Artisan Coffee / Bookstore Voucher', 'Redeemable digital card sent instantly to your profile email.', 'voucher', 1000, 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=400&auto=format&fit=crop&q=80', 120, true),
      ('VIP Discord Gold Role Badge & Flair', 'Unlocks dedicated VIP lounge voice channels & golden name font.', 'vip', 500, 'https://images.unsplash.com/photo-1614680376593-902f749f7ffc?w=400&auto=format&fit=crop&q=80', 500, true),
      ('Neon Cybernetic Avatar Frame', 'Equip a dynamic glowing animated border around your avatar across the app.', 'badge', 350, 'https://images.unsplash.com/photo-1550745165-9bc0b252726f?w=400&auto=format&fit=crop&q=80', 999, true),
      ('1-on-1 Strategy Mentorship Call (45m)', 'Private coaching session with senior engineers or design mentors.', 'vip', 2200, 'https://images.unsplash.com/photo-1531482615713-2afd69097998?w=400&auto=format&fit=crop&q=80', 10, true),
      ('1 Month Pro Tier Cloud & Storage Boost', 'Free hosting tier voucher with unmetered API endpoints.', 'voucher', 800, 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=400&auto=format&fit=crop&q=80', 75, true);
  end if;

  if not exists (select 1 from public.chat_groups) then
    insert into public.chat_groups (name, description, category, is_direct, created_by_id)
    values
      ('💻 Tech & Development', 'Discuss frontend architecture, Next.js App Router, and AI tools.', 'Tech', false, v_actor),
      ('💡 Ideas & Brainstorming', 'Share feedback on loyalty mechanics, badge designs, and community incentives.', 'Ideas', false, v_actor),
      ('💬 General Community Lounge', 'Casual conversations, daily check-ins, and networking with fellow builders.', 'General', false, v_actor);

    for v_group in select id from public.chat_groups loop
      if v_actor is not null then
        insert into public.community_memberships (group_id, user_id, role)
        values (v_group.id, v_actor, 'moderator') on conflict do nothing;
      end if;
    end loop;
  end if;

  if not exists (select 1 from public.flash_events) then
    insert into public.flash_events (title, description, multiplier, is_active, banner_text)
    values (
      '🎉 WEEKEND 2X HAPPY HOUR',
      'All activity points earned from posting, commenting, reacting, and sharing are automatically DOUBLED!',
      2, true, '⚡ 2X HAPPY HOUR ACTIVE: ALL ACTIVITY POINTS DOUBLED!'
    );
  end if;

  -- Give the very first admin a welcome post so the feed is never blank.
  if v_actor is not null and coalesce(v_admin, false)
     and not exists (select 1 from public.posts where user_id = v_actor) then
    insert into public.posts (user_id, author_name, author_username, author_avatar, title, content, category)
    select id, name, username, avatar_url,
      'Welcome to VibePulse 👋',
      E'This community runs on GitHub Pages with Supabase as the backend.\n\nPost, comment, react, complete daily quests and invite friends to earn loyalty points — then redeem them in the rewards store.',
      'General'
    from public.users where id = v_actor;

    insert into public.posts (user_id, author_name, author_username, author_avatar, title, content, category)
    select id, name, username, avatar_url,
      'How to earn your first 500 points',
      E'Quick start:\n• Publish a post (+50)\n• Comment on 3 posts (+25 each, daily cap 150)\n• React to content (+10 each, cap 50/day)\n• Share a post (+30, cap 90/day)\n• Check in daily for your streak bonus\n• Invite a friend (+200 per verified signup)',
      'General'
    from public.users where id = v_actor;
  end if;

  return jsonb_build_object('success', true, 'seeded', v_rules = 0, 'message', 'Economy ready.');
end $$;

-- ---------------------------------------------------------------------------
-- Member actions
-- ---------------------------------------------------------------------------

create or replace function public.app_update_profile(p_patch jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_actor integer := public.app_require_actor();
  v_target integer := coalesce((p_patch->>'userId')::int, public.app_require_actor());
  v_role text;
  v_updated public.users%rowtype;
begin
  select role into v_role from public.users where id = v_actor;
  if v_target <> v_actor and coalesce(v_role, '') <> 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  update public.users set
    name = case when p_patch ? 'name' then trim(p_patch->>'name') else name end,
    bio = case when p_patch ? 'bio' then nullif(trim(p_patch->>'bio'), '') else bio end,
    location = case when p_patch ? 'location' then nullif(trim(p_patch->>'location'), '') else location end,
    gender = case when p_patch ? 'gender' then nullif(p_patch->>'gender', '') else gender end,
    avatar_url = case when p_patch ? 'avatarUrl' then nullif(trim(p_patch->>'avatarUrl'), '') else avatar_url end,
    equipped_badges = case when p_patch ? 'equippedBadges' and jsonb_typeof(p_patch->'equippedBadges') = 'array'
                           then (p_patch->'equippedBadges')::text else equipped_badges end
  where id = v_target
  returning * into v_updated;

  if not found then
    raise exception 'user_not_found';
  end if;

  return jsonb_build_object('success', true, 'message', 'Profile settings saved successfully!',
                            'user', to_jsonb(v_updated) - 'password_hash' - 'auth_user_id');
end $$;

create or replace function public.app_daily_checkin()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_actor integer := public.app_require_actor();
  v_recent integer;
  v_reward jsonb;
begin
  select count(*) into v_recent from public.activity_logs
   where user_id = v_actor and activity_type = 'daily_login'
     and created_at > now()::timestamp - interval '12 hours';

  if v_recent > 0 then
    raise exception 'already_checked_in';
  end if;

  v_reward := public.app_grant_points(
    v_actor, 'daily_login', 'Daily Pulse Check-In',
    'Checked in to maintain active community connection streak!', null, null
  );
  return jsonb_build_object('success', true, 'reward', v_reward);
end $$;

create or replace function public.app_claim_quest(p_quest_id integer)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_actor integer := public.app_require_actor();
  v_date text := to_char(now(), 'YYYY-MM-DD');
  v_quest public.quests%rowtype;
  v_progress public.user_quest_progress%rowtype;
  v_reward jsonb;
begin
  select * into v_quest from public.quests where id = p_quest_id;
  if not found then raise exception 'quest_not_found'; end if;

  select * into v_progress from public.user_quest_progress
   where user_id = v_actor and quest_id = p_quest_id and date_key = v_date limit 1;

  if not found or v_progress.is_completed = false then
    raise exception 'quest_not_completed';
  end if;
  if v_progress.is_claimed then
    raise exception 'quest_already_claimed';
  end if;

  update public.user_quest_progress set is_claimed = true where id = v_progress.id;

  v_reward := public.app_grant_points(
    v_actor, 'quest_completed', 'Quest Completed: ' || v_quest.title,
    'Claimed +' || v_quest.points_reward || ' pts for daily challenge', null, v_quest.points_reward
  );

  return jsonb_build_object('success', true, 'reward', v_reward,
                            'message', '🎉 Quest Claimed! Awarded +' || v_quest.points_reward || ' pts!');
end $$;

create or replace function public.app_streak_checkin()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_actor integer := public.app_require_actor();
  v_user public.users%rowtype;
  v_date text := to_char(now(), 'YYYY-MM-DD');
  v_yesterday text := to_char(now() - interval '1 day', 'YYYY-MM-DD');
  v_streak integer;
  v_max integer;
  v_bonus integer;
  v_badges text;
  v_badge_json jsonb;
  v_reward jsonb;
begin
  select * into v_user from public.users where id = v_actor for update;
  if not found then raise exception 'user_not_found'; end if;
  if v_user.last_checkin_date = v_date then raise exception 'already_checked_in'; end if;

  v_streak := case when v_user.last_checkin_date = v_yesterday then coalesce(v_user.current_streak, 0) + 1 else 1 end;
  v_max := greatest(coalesce(v_user.max_streak, 0), v_streak);
  v_bonus := least(100, 15 + (v_streak - 1) * 10);

  begin
    v_badge_json := coalesce((v_user.equipped_badges)::jsonb, '[]'::jsonb);
  exception when others then
    v_badge_json := '["🔥 7-Day Streak", "⭐ Pioneer"]'::jsonb;
  end;
  if jsonb_typeof(v_badge_json) <> 'array' then
    v_badge_json := '[]'::jsonb;
  end if;
  if v_streak >= 7 and not (v_badge_json @> '["👑 7-Day Streak Master"]'::jsonb) then
    v_badge_json := v_badge_json || '["👑 7-Day Streak Master"]'::jsonb;
  end if;

  update public.users set
    current_streak = v_streak,
    max_streak = v_max,
    last_checkin_date = v_date,
    equipped_badges = v_badge_json::text
  where id = v_actor;

  v_reward := public.app_grant_points(
    v_actor, 'daily_login', 'Day ' || v_streak || ' Consecutive Active Streak!',
    'Daily Check-In Streak Multiplier Bonus (+' || v_bonus || ' pts)', null, v_bonus
  );

  return jsonb_build_object('success', true, 'newStreak', v_streak, 'reward', v_reward,
    'message', '🔥 Day ' || v_streak || ' Streak! You earned +' || v_bonus || ' pts with streak multiplier!');
end $$;

create or replace function public.app_redeem_reward(p_reward_id integer)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_actor integer := public.app_require_actor();
  v_reward public.rewards%rowtype;
  v_user public.users%rowtype;
  v_level text;
  v_redemption public.user_rewards%rowtype;
begin
  select * into v_reward from public.rewards where id = p_reward_id for update;
  if not found then raise exception 'reward_not_found'; end if;
  if v_reward.stock <= 0 then raise exception 'out_of_stock'; end if;

  select * into v_user from public.users where id = v_actor for update;
  if coalesce(v_user.total_points, 0) < v_reward.cost_points then
    raise exception 'insufficient_points';
  end if;

  update public.users set total_points = total_points - v_reward.cost_points where id = v_actor;
  update public.rewards set stock = stock - 1 where id = p_reward_id;

  v_level := public.app_tier(v_user.total_points - v_reward.cost_points);
  update public.users set current_level = v_level where id = v_actor;

  insert into public.activity_logs
    (user_id, activity_type, title, description, points_change, metadata, created_at)
  values (
    v_actor, 'reward_redeemed', 'Redeemed Reward: ' || v_reward.name,
    'Spent ' || v_reward.cost_points || ' points on ' || upper(v_reward.category),
    -v_reward.cost_points, 'rewardId:' || v_reward.id, now()::timestamp
  );

  insert into public.user_rewards (user_id, reward_id, reward_name, points_spent, status)
  values (v_actor, v_reward.id, v_reward.name, v_reward.cost_points, 'fulfilled')
  returning * into v_redemption;

  return jsonb_build_object(
    'success', true,
    'message', 'Successfully redeemed ' || v_reward.name || ' for ' || v_reward.cost_points || ' pts! Check your redemption vault.',
    'newTotalPoints', v_user.total_points - v_reward.cost_points,
    'redemption', to_jsonb(v_redemption)
      || jsonb_build_object('imageUrl', v_reward.image_url, 'category', v_reward.category)
  );
end $$;

