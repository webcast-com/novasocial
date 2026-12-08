-- NovaSocial client backend — extended RPC branches (ideas, referrals, live
-- rooms, notifications, admin tools), permissions and realtime.

create or replace function public.app_rpc_ext(p_action text, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_actor integer := public.app_require_actor();
  v_user public.users%rowtype;
  v_row record;
  v_id integer;
  v_text text;
  v_num integer;
  v_reward jsonb;
  v_conv public.direct_conversations%rowtype;
begin
  select * into v_user from public.users where id = v_actor;

-- Ideas hub -------------------------------------------------------------
  if p_action = 'idea_create' then
    v_text := trim(coalesce(p_payload->>'title', ''));
    if char_length(v_text) < 8 or char_length(v_text) > 140 then raise exception 'invalid_title'; end if;
    if char_length(trim(coalesce(p_payload->>'description', ''))) < 20
       or char_length(p_payload->>'description') > 2400 then raise exception 'invalid_description'; end if;

    insert into public.ideas
      (author_id, author_name, author_username, author_avatar, title, description, category, impact, status)
    values (
      v_actor, v_user.name, v_user.username, v_user.avatar_url, v_text,
      trim(p_payload->>'description'),
      case when p_payload->>'category' in ('Product','Experience','Community','Onboarding','Rewards','Integrations','Other')
           then p_payload->>'category' else 'Product' end,
      case when p_payload->>'impact' in ('low','medium','high') then p_payload->>'impact' else 'medium' end,
      'open'
    ) returning * into v_row;

    v_reward := public.app_grant_points(
      v_actor, 'idea_submitted', 'Submitted Product Idea',
      'Proposed: "' || left(v_text, 70) || '"', 'ideaId:' || v_row.id, null
    );

    return jsonb_build_object('success', true, 'idea', to_jsonb(v_row) || jsonb_build_object('hasVoted', false),
                              'reward', v_reward);
  end if;

  if p_action = 'idea_vote' then
    v_id := (p_payload->>'ideaId')::int;
    select * into v_row from public.ideas where id = v_id for update;
    if not found then raise exception 'idea_not_found'; end if;

    delete from public.idea_votes where idea_id = v_id and user_id = v_actor;
    if found then
      update public.ideas set vote_count = greatest(vote_count - 1, 0), updated_at = now()::timestamp where id = v_id
      returning vote_count into v_num;
      return jsonb_build_object('success', true, 'hasVoted', false, 'voteCount', v_num, 'message', 'Vote removed.');
    end if;

    insert into public.idea_votes (idea_id, user_id) values (v_id, v_actor);
    update public.ideas set vote_count = vote_count + 1, updated_at = now()::timestamp where id = v_id
    returning vote_count into v_num;
    return jsonb_build_object('success', true, 'hasVoted', true, 'voteCount', v_num, 'message', 'Vote added.');
  end if;

  if p_action = 'idea_status' then
    if v_user.role <> 'admin' then raise exception 'forbidden' using errcode = '42501'; end if;
    v_id := (p_payload->>'ideaId')::int;
    v_text := coalesce(p_payload->>'status', '');
    if v_text not in ('open','planned','in_progress','shipped','declined') then raise exception 'invalid_status'; end if;

    update public.ideas set status = v_text, updated_at = now()::timestamp
     where id = v_id returning * into v_row;
    if not found then raise exception 'idea_not_found'; end if;

    perform public.app_notify(
      v_row.author_id, 'idea', 'Your idea moved on the roadmap',
      '"' || left(v_row.title, 70) || '" is now ' || replace(v_text, '_', ' ') || '.',
      v_actor, v_user.name, v_user.avatar_url, v_row.id, '💡'
    );

    return jsonb_build_object('success', true, 'idea', to_jsonb(v_row), 'message', 'Roadmap status updated.');
  end if;

  -- Referrals -------------------------------------------------------------
  if p_action = 'referral_invite' then
    v_text := lower(trim(coalesce(p_payload->>'email', '')));
    if v_text !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'invalid_email'; end if;
    if exists (select 1 from public.referrals where referrer_id = v_actor and referred_email = v_text) then
      raise exception 'invite_exists';
    end if;

    insert into public.referrals (referrer_id, referred_email, referred_name, status, points_awarded)
    values (v_actor, v_text, coalesce(nullif(p_payload->>'name', ''), split_part(v_text, '@', 1)), 'pending', 0)
    returning * into v_row;

    return jsonb_build_object('success', true, 'referral', to_jsonb(v_row),
      'message', 'Invitation sent to ' || v_text || '! Points will be awarded upon their completion.');
  end if;

  if p_action = 'referral_convert' then
    v_id := nullif(p_payload->>'referralId', '')::int;

    if v_id is not null then
      select * into v_row from public.referrals where id = v_id;
      if found and v_row.referrer_id <> v_actor then
        raise exception 'forbidden' using errcode = '42501';
      end if;
      if not found or v_row.status <> 'pending' then
        v_id := null;
      end if;
    end if;

    v_text := coalesce((select referred_name from public.referrals where id = v_id), 'New Member');
    v_num := v_actor;

    declare
      v_handle text := lower(regexp_replace(v_text, '[^a-zA-Z0-9]', '', 'g')) || '_' || (100 + floor(random() * 900))::int;
      v_new public.users%rowtype;
    begin
      insert into public.users
        (name, username, avatar_url, role, referral_code, referred_by_id, total_points, current_level, bio)
      values (
        v_text, v_handle, 'https://api.dicebear.com/7.x/avataaars/svg?seed=' || v_handle,
        'user', upper(left(v_handle, 8)) || '_VIP', v_actor, 50, 'Novice',
        'Joined VibePulse via a community invitation!'
      ) returning * into v_new;

      if v_id is not null then
        update public.referrals
           set referred_user_id = v_new.id, status = 'completed', points_awarded = 200,
               completed_at = now()::timestamp
         where id = v_id returning * into v_row;
      else
        insert into public.referrals
          (referrer_id, referred_user_id, referred_email, referred_name, status, points_awarded, completed_at)
        values (
          v_actor, v_new.id, v_new.username || '@vibe-mail.org', v_text, 'completed', 200, now()::timestamp
        ) returning * into v_row;
      end if;

      v_reward := public.app_grant_points(
        v_actor, 'referral_successful', 'Successful Peer Referral',
        'Invited new member: ' || v_text || ' (@' || v_new.username || ')',
        'referredUser:' || v_new.id, null
      );

      perform public.app_notify(
        v_actor, 'referral', '🎁 Referral completed!',
        v_text || ' joined using your invite link. You earned +' ||
          coalesce((v_reward->>'pointsAwarded')::int, 0) || ' pts!',
        v_new.id, v_text, v_new.avatar_url, null, '🎁'
      );

      return jsonb_build_object('success', true, 'referral', to_jsonb(v_row),
        'newUser', to_jsonb(v_new) - 'password_hash' - 'auth_user_id', 'reward', v_reward,
        'message', '🎉 Success! ' || v_text || ' joined via your referral link! Awarded +' ||
          coalesce((v_reward->>'pointsAwarded')::int, 0) || ' pts!');
    end;
  end if;

  -- Live rooms ------------------------------------------------------------
  if p_action = 'live_start' then
    v_text := trim(coalesce(p_payload->>'title', ''));
    if char_length(v_text) < 3 or char_length(v_text) > 120 then raise exception 'invalid_title'; end if;

    insert into public.live_rooms (host_id, title, description, mode, status)
    values (
      v_actor, v_text, nullif(left(p_payload->>'description', 300), ''),
      case when p_payload->>'mode' = 'audio' then 'audio' else 'video' end, 'live'
    ) returning * into v_row;

    insert into public.live_room_participants (room_id, user_id, role) values (v_row.id, v_actor, 'host')
    on conflict do nothing;

    return jsonb_build_object('success', true, 'room', to_jsonb(v_row));
  end if;

  if p_action in ('live_join', 'live_end') then
    v_id := (p_payload->>'roomId')::int;
    select * into v_row from public.live_rooms where id = v_id;
    if not found or (v_row.status <> 'live' and p_action = 'live_join') then raise exception 'room_not_found'; end if;

    if p_action = 'live_join' then
      insert into public.live_room_participants (room_id, user_id, role)
      values (v_id, v_actor, case when v_row.host_id = v_actor then 'host' else 'viewer' end)
      on conflict do nothing;
      return jsonb_build_object('success', true);
    end if;

    if v_row.host_id <> v_actor then raise exception 'forbidden' using errcode = '42501'; end if;
    update public.live_rooms set status = 'ended', ended_at = now()::timestamp where id = v_id;
    return jsonb_build_object('success', true);
  end if;

  -- Notifications, rules, events ------------------------------------------
  if p_action = 'notify_read' then
    update public.notifications set is_read = true
     where user_id = v_actor and id = (p_payload->>'notificationId')::int;
    return jsonb_build_object('success', true);
  end if;

  if p_action = 'notify_read_all' then
    update public.notifications set is_read = true where user_id = v_actor and is_read = false;
    return jsonb_build_object('success', true);
  end if;

  if p_action = 'admin_rule_update' then
    if v_user.role <> 'admin' then raise exception 'forbidden' using errcode = '42501'; end if;
    update public.activity_rules set
      name = coalesce(nullif(trim(p_payload->>'name'), ''), name),
      description = coalesce(left(p_payload->>'description', 500), description),
      points = greatest(0, least(100000, (p_payload->>'points')::int)),
      daily_cap = case when p_payload ? 'dailyCap' and nullif(p_payload->>'dailyCap', '') is not null
                       then greatest(0, least(1000000, (p_payload->>'dailyCap')::int)) else daily_cap end,
      is_active = coalesce((p_payload->>'isActive')::boolean, is_active),
      updated_at = now()::timestamp
    where id = (p_payload->>'id')::int returning * into v_row;
    if not found then raise exception 'rule_not_found'; end if;
    return jsonb_build_object('success', true, 'rule', to_jsonb(v_row),
      'message', 'Activity rule ''' || v_row.name || ''' updated to ' || v_row.points || ' pts!');
  end if;

  if p_action = 'admin_event_toggle' then
    if v_user.role <> 'admin' then raise exception 'forbidden' using errcode = '42501'; end if;
    update public.flash_events set is_active = coalesce((p_payload->>'isActive')::boolean, is_active),
      updated_at = now()::timestamp
     where id = (p_payload->>'id')::int returning * into v_row;
    if not found then raise exception 'event_not_found'; end if;
    return jsonb_build_object('success', true, 'event', to_jsonb(v_row),
      'message', 'Flash event ''' || v_row.title || ''' is now ' ||
        case when v_row.is_active then 'ACTIVE' else 'disabled' end || '.');
  end if;

  if p_action = 'admin_event_create' then
    if v_user.role <> 'admin' then raise exception 'forbidden' using errcode = '42501'; end if;
    v_num := coalesce((p_payload->>'multiplier')::int, 2);
    if v_num < 1 or v_num > 5 then raise exception 'invalid_multiplier'; end if;

    insert into public.flash_events (title, description, multiplier, is_active, banner_text)
    values (
      coalesce(nullif(p_payload->>'title', ''), '🎉 HAPPY HOUR MULTIPLIER EVENT'),
      coalesce(nullif(p_payload->>'description', ''), 'All points earned from posting, commenting, and reacting are DOUBLED!'),
      v_num, true,
      coalesce(nullif(p_payload->>'bannerText', ''), '⚡ HAPPY HOUR ACTIVE: ALL ACTIVITY POINTS MULTIPLIED!')
    ) returning * into v_row;

    return jsonb_build_object('success', true, 'event', to_jsonb(v_row),
      'message', 'Created Flash Event ''' || v_row.title || ''' successfully!');
  end if;

  raise exception 'unknown_action:%', p_action;
end $$;

-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------

grant select (referred_by_id) on public.users to anon, authenticated;
grant select on public.activity_rules, public.quests, public.rewards, public.flash_events,
  public.chat_groups, public.chat_messages, public.community_memberships, public.posts,
  public.comments, public.reactions, public.poll_votes, public.shares, public.ideas,
  public.idea_votes, public.user_follows, public.saved_posts, public.live_rooms,
  public.live_room_participants, public.direct_conversations, public.direct_messages,
  public.notifications, public.user_quest_progress, public.user_rewards, public.activity_logs,
  public.referrals to anon, authenticated;

revoke execute on function public.app_actor_id() from public;
revoke execute on function public.app_require_actor() from public;
revoke execute on function public.app_grant_points(integer, text, text, text, text, integer) from public;
revoke execute on function public.app_record_quest_progress(integer, text) from public;
revoke execute on function public.app_notify(integer, text, text, text, integer, text, text, integer, text) from public;
revoke execute on function public.app_bootstrap() from public;
revoke execute on function public.app_register(text, text, text) from public;
revoke execute on function public.app_update_profile(jsonb) from public;
revoke execute on function public.app_daily_checkin() from public;
revoke execute on function public.app_claim_quest(integer) from public;
revoke execute on function public.app_streak_checkin() from public;
revoke execute on function public.app_redeem_reward(integer) from public;
revoke execute on function public.app_rpc(text, jsonb) from public;
revoke execute on function public.app_rpc_ext(text, jsonb) from public;

grant execute on function public.app_rpc(text, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: the static client subscribes to postgres_changes instead of SSE
-- ---------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array[
    'users', 'posts', 'comments', 'reactions', 'notifications', 'activity_logs',
    'chat_messages', 'direct_messages', 'ideas', 'live_rooms', 'flash_events',
    'activity_rules', 'saved_posts', 'user_follows', 'community_memberships'
  ] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

