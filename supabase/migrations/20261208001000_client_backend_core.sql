-- NovaSocial client backend — helpers, points engine and registration.
--
-- The site is a static export served from GitHub Pages; the browser talks to
-- Supabase directly (Auth, PostgREST under RLS, Storage, Realtime) and every
-- trusted write goes through the SECURITY DEFINER functions defined here.
-- Applied in three parts: helpers+registration, seeding, and the RPC dispatcher.

-- NovaSocial — client backend for a static (GitHub Pages) deployment.
--
-- The site is exported as static HTML/JS and calls Supabase directly from the
-- browser: Auth for credentials/sessions, PostgREST for reads (protected by the
-- RLS policies in the initial schema), Storage for uploads, Realtime for live
-- updates, and the SECURITY DEFINER functions below for every write that must
-- be trusted (points economy, counters, notifications, referrals, …).
--
-- Points are minted server-side here exactly like the old Node API did:
--   * activity_rules decide the value and the daily cap,
--   * active flash events multiply rule-based awards,
--   * quest progress only advances for actions that actually paid.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.app_actor_id()
returns integer
language sql stable security definer set search_path = public, pg_temp
as $$ select id from public.users where auth_user_id = auth.uid() limit 1 $$;

create or replace function public.app_require_actor()
returns integer
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare actor integer := public.app_actor_id();
begin
  if actor is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  return actor;
end $$;

create or replace function public.app_tier(points integer)
returns text
language sql immutable
as $$
  select case
    when points >= 3000 then 'Pulse Grandmaster'
    when points >= 1500 then 'Community Champion'
    when points >= 700  then 'Rising Star'
    when points >= 250  then 'Contributor'
    else 'Novice'
  end
$$;

-- Award points through the rule engine. `p_custom_points` is only for fixed
-- bonuses (welcome, quest, streak) that must never be multiplied or capped.
create or replace function public.app_grant_points(
  p_user_id integer,
  p_action_type text,
  p_title text default null,
  p_description text default null,
  p_metadata text default null,
  p_custom_points integer default null
)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_user public.users%rowtype;
  v_rule public.activity_rules%rowtype;
  v_has_rule boolean := false;
  v_points integer := coalesce(p_custom_points, 0);
  v_daily_cap integer;
  v_title text;
  v_earned_today integer := 0;
  v_cap_remaining integer := 2147483647;
  v_cap_reached boolean := false;
  v_multiplier integer := 1;
  v_event public.flash_events%rowtype;
  v_prev integer;
  v_new integer;
  v_prev_level text;
  v_new_level text;
  v_leveled boolean;
begin
  select * into v_user from public.users where id = p_user_id for update;
  if not found then
    raise exception 'user_not_found';
  end if;

  v_title := coalesce(p_title, p_action_type);

  if p_custom_points is null then
    select * into v_rule from public.activity_rules where action_type = p_action_type limit 1;
    if found then
      v_has_rule := true;
      if v_rule.is_active then
        v_points := coalesce(v_rule.points, 0);
        v_daily_cap := v_rule.daily_cap;
      else
        v_points := 0;
      end if;
      if p_title is null then
        v_title := v_rule.name;
      end if;
    end if;
  end if;

  if v_daily_cap is not null and v_points > 0 then
    select coalesce(sum(points_change), 0) into v_earned_today
    from public.activity_logs
    where user_id = p_user_id
      and activity_type = p_action_type
      and created_at >= date_trunc('day', now()::timestamp)
      and points_change > 0;

    v_cap_remaining := greatest(0, v_daily_cap - v_earned_today);
    if v_cap_remaining <= 0 then
      v_points := 0;
      v_cap_reached := true;
    end if;
  end if;

  if v_points > 0 and p_custom_points is null then
    select * into v_event from public.flash_events where is_active = true order by id limit 1;
    if found and coalesce(v_event.multiplier, 1) > 1 then
      v_multiplier := v_event.multiplier;
      v_points := v_points * v_multiplier;
      v_title := v_title || ' (' || v_event.title || ' ' || v_multiplier || 'X Bonus!)';
    end if;
  end if;

  if v_points > 0 and v_cap_remaining <> 2147483647 and v_points > v_cap_remaining then
    v_points := v_cap_remaining;
  end if;

  v_prev := coalesce(v_user.total_points, 0);
  v_new := greatest(0, v_prev + v_points);
  v_prev_level := public.app_tier(v_prev);
  v_new_level := public.app_tier(v_new);
  v_leveled := (
    case v_new_level
      when 'Pulse Grandmaster' then 5 when 'Community Champion' then 4
      when 'Rising Star' then 3 when 'Contributor' then 2 else 1 end
  ) > (
    case v_prev_level
      when 'Pulse Grandmaster' then 5 when 'Community Champion' then 4
      when 'Rising Star' then 3 when 'Contributor' then 2 else 1 end
  );

  insert into public.activity_logs
    (user_id, activity_type, title, description, points_change, metadata, created_at)
  values (
    p_user_id, p_action_type, v_title,
    coalesce(p_description, 'Earned +' || v_points || ' pts for ' || p_action_type),
    v_points, coalesce(p_metadata, ''), now()::timestamp
  );

  update public.users
     set total_points = v_new, current_level = v_new_level
   where id = p_user_id;

  if v_points > 0 then
    perform public.app_record_quest_progress(p_user_id, p_action_type);
  end if;

  return jsonb_build_object(
    'success', true,
    'pointsAwarded', v_points,
    'newTotalPoints', v_new,
    'previousLevel', v_prev_level,
    'newLevel', v_new_level,
    'leveledUp', v_leveled,
    'capReached', v_cap_reached,
    'message', case
      when v_cap_reached then 'Daily cap reached for ' || v_title || ' — come back tomorrow to keep earning!'
      when v_leveled then 'Level Up! You earned +' || v_points || ' pts and reached ' || v_new_level || '!'
      else 'Awesome! You earned +' || v_points || ' pts!'
    end
  );
end $$;

create or replace function public.app_record_quest_progress(p_user_id integer, p_action_type text)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_date text := to_char(now(), 'YYYY-MM-DD');
  q record;
  p record;
  v_next integer;
  v_done boolean;
begin
  for q in
    select * from public.quests where is_active = true and target_action = p_action_type
  loop
    select * into p from public.user_quest_progress
     where user_id = p_user_id and quest_id = q.id and date_key = v_date limit 1;

    if not found then
      v_next := 1;
      v_done := v_next >= coalesce(q.target_count, 1);
      insert into public.user_quest_progress
        (user_id, quest_id, current_count, is_completed, is_claimed, completed_at, date_key)
      values (
        p_user_id, q.id, v_next, v_done, false,
        case when v_done then now()::timestamp else null end, v_date
      );
    elsif p.is_completed = false then
      v_next := p.current_count + 1;
      v_done := v_next >= coalesce(q.target_count, 1);
      update public.user_quest_progress
         set current_count = v_next,
             is_completed = v_done,
             completed_at = case when v_done then now()::timestamp else completed_at end
       where id = p.id;
    end if;
  end loop;
end $$;

-- Trusted notification insert (recipients cannot be spoofed by the sender's own
-- RLS policy: there is no client INSERT policy on notifications at all).
create or replace function public.app_notify(
  p_user_id integer, p_type text, p_title text, p_message text,
  p_actor_id integer default null, p_actor_name text default null,
  p_actor_avatar text default null, p_entity_id integer default null,
  p_icon text default '🔔'
)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if p_actor_id is not null and p_actor_id = p_user_id then
    return;
  end if;
  insert into public.notifications
    (user_id, type, title, message, actor_id, actor_name, actor_avatar, entity_id, icon_emoji, is_read, created_at)
  values
    (p_user_id, p_type, p_title, p_message, p_actor_id, p_actor_name, p_actor_avatar, p_entity_id, p_icon, false, now()::timestamp);
end $$;

-- ---------------------------------------------------------------------------
-- Registration (Auth identity + profile + referral attribution)
-- ---------------------------------------------------------------------------

create or replace function public.app_register(
  p_username text,
  p_name text,
  p_referral_code text default ''
)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(trim(p_username)) || '@members.vibepulse.app';
  v_username text := lower(trim(p_username));
  v_referrer public.users%rowtype;
  v_profile public.users%rowtype;
  v_reward jsonb;
  v_is_first boolean;
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if v_username !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'invalid_username';
  end if;
  if char_length(trim(p_name)) < 2 then
    raise exception 'invalid_name';
  end if;
  if not exists (select 1 from auth.users where id = v_uid and lower(email) = v_email) then
    raise exception 'auth_email_mismatch';
  end if;

  if exists (select 1 from public.users where username = v_username) then
    raise exception 'username_taken';
  end if;

  select count(*) = 0 into v_is_first from public.users;

  if coalesce(trim(p_referral_code), '') <> '' then
    select * into v_referrer from public.users where referral_code = trim(p_referral_code) limit 1;
  end if;

  insert into public.users (
    name, username, auth_user_id, password_hash, avatar_url, role,
    referral_code, referred_by_id, bio, total_points, current_level, equipped_badges
  ) values (
    trim(p_name), v_username, v_uid, null,
    'https://api.dicebear.com/7.x/avataaars/svg?seed=' || v_username,
    case when v_is_first then 'admin' else 'user' end,
    upper(left(regexp_replace(v_username, '[^a-zA-Z0-9]', '', 'g'), 10)) || '_REF_' ||
      upper(substr(md5(random()::text), 1, 6)),
    v_referrer.id,
    'Excited to earn points and engage with the community!', 0, 'Novice', '["⭐ Pioneer"]'
  )
  returning * into v_profile;

  if v_referrer.id is not null and v_referrer.id <> v_profile.id then
    insert into public.referrals
      (referrer_id, referred_user_id, referred_email, referred_name, status, points_awarded, completed_at)
    values (
      v_referrer.id, v_profile.id, v_username || '@joined.vibe', trim(p_name),
      'completed', 200, now()::timestamp
    );

    v_reward := public.app_grant_points(
      v_referrer.id, 'referral_successful', 'Successful Peer Referral',
      'Invited new verified member: ' || trim(p_name) || ' (@' || v_username || ')',
      'referredUser:' || v_profile.id, null
    );

    perform public.app_notify(
      v_referrer.id, 'referral', '🎁 Referral completed!',
      trim(p_name) || ' joined using your invite link. You earned +' ||
        coalesce((v_reward->>'pointsAwarded')::int, 0) || ' pts!',
      v_profile.id, trim(p_name), v_profile.avatar_url, null, '🎁'
    );

    perform public.app_grant_points(
      v_profile.id, 'welcome_bonus', 'Welcome Bonus',
      'Joined via @' || v_referrer.username || '''s invite link', null, 50
    );
  end if;

  perform public.app_notify(
    v_profile.id, 'system', 'Welcome to VibePulse ' || v_profile.name || '!',
    'Post, comment, react and complete quests to climb the loyalty tiers. You are ' ||
      case when v_is_first then 'this community''s first member — welcome, admin! 🎉' else 'ready to earn! 🚀' end,
    null, null, null, null, '👋'
  );

  select * into v_profile from public.users where id = v_profile.id;
  return to_jsonb(v_profile) - 'password_hash' - 'auth_user_id';
end $$;

