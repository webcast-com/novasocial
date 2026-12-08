-- ---------------------------------------------------------------------------
-- Atomic member signup + the re-issued dispatcher.
--
-- The static site signs the visitor up with Supabase Auth from the browser, then
-- calls `signup` to create (or re-attach) their profile. Profile write, referral
-- attribution, welcome bonus and welcome notification happen in one transaction
-- so a half-created account is impossible.
--
-- The dispatcher is split across three functions because the management API caps
-- how much SQL a single migration request may carry:
--   app_rpc         public actions, profile, posts, polls, then delegates
--   app_rpc_member  chat, communities, follows, saves, direct messages
--   app_rpc_ext     ideas, referrals, live rooms, notifications, admin tools
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- Atomic member signup.
--
-- The static site signs the visitor up with Supabase Auth from the browser, then
-- calls this single action to create (or re-attach) their profile. Doing the
-- profile write, referral attribution, welcome bonus and welcome notification in
-- one function keeps a half-created account impossible.
-- ---------------------------------------------------------------------------

create or replace function public.app_signup(p_name text, p_referral_code text default '')
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_username text;
  v_existing public.users%rowtype;
  v_referrer public.users%rowtype;
  v_profile public.users%rowtype;
  v_reward jsonb;
  v_is_first boolean;
begin
  if v_uid is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_email !~ '@members\.vibepulse\.app$' then
    raise exception 'auth_email_mismatch';
  end if;
  v_username := lower(trim(split_part(v_email, '@', 1)));
  if v_username !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'invalid_username';
  end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 then
    raise exception 'invalid_name';
  end if;

  -- Idempotent: a retry (or an already-linked identity) just returns the profile.
  select * into v_existing from public.users where auth_user_id = v_uid limit 1;
  if found then
    return (select to_jsonb(u) - 'password_hash' - 'auth_user_id' from public.users u where u.id = v_existing.id);
  end if;

  -- Pre-Supabase rows are claimed by username on their first sign-in.
  select * into v_existing from public.users
   where username = v_username and auth_user_id is null limit 1;
  if found then
    update public.users set auth_user_id = v_uid, password_hash = null
     where id = v_existing.id
    returning * into v_profile;
    return (select to_jsonb(u) - 'password_hash' - 'auth_user_id' from public.users u where u.id = v_profile.id);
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




-- ---------------------------------------------------------------------------
-- Member actions: community chat, memberships, follows, saves, DMs.
-- ---------------------------------------------------------------------------
-- ---------------------------------------------------------------------------
-- Member actions part 2: community chat, memberships, follows, saves, DMs.
-- ---------------------------------------------------------------------------
create or replace function public.app_rpc_member(p_action text, p_payload jsonb)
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
  v_bool boolean;
  v_reward jsonb;
  v_conv public.direct_conversations%rowtype;
begin
  select * into v_user from public.users where id = v_actor;

if p_action = 'chat_send' then
    v_id := (p_payload->>'groupId')::int;
    v_text := trim(coalesce(p_payload->>'content', ''));
    if char_length(v_text) = 0 or char_length(v_text) > 2000 then raise exception 'invalid_message'; end if;
    if not exists (select 1 from public.community_memberships where group_id = v_id and user_id = v_actor) then
      raise exception 'not_a_member';
    end if;

    insert into public.chat_messages (group_id, sender_id, sender_name, sender_username, sender_avatar, content)
    values (v_id, v_actor, v_user.name, v_user.username, v_user.avatar_url, v_text)
    returning * into v_row;

    v_reward := public.app_grant_points(
      v_actor, 'comment_created', 'In-App Community Chat',
      'Sent message in channel #' || v_id, null, null
    );

    return jsonb_build_object('success', true, 'message', to_jsonb(v_row), 'reward', v_reward);
  end if;

  if p_action = 'chat_create_group' then
    v_text := trim(coalesce(p_payload->>'name', ''));
    if char_length(v_text) = 0 or char_length(v_text) > 64 then raise exception 'invalid_group'; end if;

    insert into public.chat_groups (name, description, category, is_direct, created_by_id)
    values (
      v_text,
      coalesce(nullif(left(p_payload->>'description', 200), ''), 'Community interest discussion group'),
      coalesce(nullif(p_payload->>'category', ''), 'General'), false, v_actor
    ) returning * into v_row;

    insert into community_memberships (group_id, user_id, role) values (v_row.id, v_actor, 'moderator')
    on conflict do nothing;

    return jsonb_build_object('success', true, 'group', to_jsonb(v_row),
      'message', 'Created channel ''' || v_text || ''' successfully!');
  end if;

  if p_action in ('community_join', 'community_leave', 'community_set_role') then
    v_id := (p_payload->>'groupId')::int;
    if v_id is null then raise exception 'invalid_group'; end if;

    if p_action = 'community_join' then
      insert into public.community_memberships (group_id, user_id, role)
      values (v_id, v_actor, 'member') on conflict do nothing;
      return jsonb_build_object('success', true);
    end if;

    if p_action = 'community_leave' then
      delete from public.community_memberships where group_id = v_id and user_id = v_actor;
      return jsonb_build_object('success', true);
    end if;

    v_num := (p_payload->>'userId')::int;
    v_text := case when p_payload->>'role' = 'moderator' then 'moderator'
                   when p_payload->>'role' = 'member' then 'member' else null end;
    if v_num is null or v_text is null then raise exception 'invalid_role'; end if;
    if not (
      v_user.role = 'admin'
      or exists (select 1 from public.chat_groups where id = v_id and created_by_id = v_actor)
      or exists (select 1 from public.community_memberships where group_id = v_id and user_id = v_actor and role = 'moderator')
    ) then
      raise exception 'forbidden' using errcode = '42501';
    end if;

    update public.community_memberships set role = v_text
     where group_id = v_id and user_id = v_num and user_id <> v_actor;
    return jsonb_build_object('success', true);
  end if;

  -- Social graph ----------------------------------------------------------
  if p_action = 'toggle_follow' then
    v_id := (p_payload->>'profileId')::int;
    if v_id is null or v_id = v_actor then raise exception 'invalid_profile'; end if;
    if not exists (select 1 from public.users where id = v_id) then raise exception 'profile_not_found'; end if;

    delete from public.user_follows where follower_id = v_actor and followed_id = v_id;
    if found then
      v_bool := false;
    else
      insert into public.user_follows (follower_id, followed_id) values (v_actor, v_id) on conflict do nothing;
      v_bool := true;
      perform public.app_notify(v_id, 'follow', 'You have a new follower',
        v_user.name || ' started following your updates.',
        v_actor, v_user.name, v_user.avatar_url, null, '👤');
    end if;

    return jsonb_build_object('success', true, 'isFollowing', v_bool,
      'points', null, 'message', case when v_bool then 'Following' else 'Unfollowed' end);
  end if;

  if p_action = 'toggle_save' then
    v_id := (p_payload->>'postId')::int;
    if v_id is null or not exists (select 1 from public.posts where id = v_id) then raise exception 'post_not_found'; end if;

    delete from public.saved_posts where user_id = v_actor and post_id = v_id;
    if found then
      return jsonb_build_object('success', true, 'isBookmarked', false, 'message', 'Post removed from your saved library.');
    end if;
    insert into public.saved_posts (user_id, post_id) values (v_actor, v_id) on conflict do nothing;
    return jsonb_build_object('success', true, 'isBookmarked', true, 'message', 'Post saved to your private library.');
  end if;

  -- Direct messages -------------------------------------------------------
  if p_action = 'dm_start' then
    v_num := (p_payload->>'partnerId')::int;
    if v_num is null or v_num = v_actor then raise exception 'invalid_partner'; end if;
    if not exists (select 1 from public.users where id = v_num) then raise exception 'partner_not_found'; end if;

    v_id := least(v_actor, v_num);
    v_num := greatest(v_actor, v_num);

    select * into v_conv from public.direct_conversations
     where participant_one_id = v_id and participant_two_id = v_num limit 1;
    if not found then
      insert into public.direct_conversations (participant_one_id, participant_two_id)
      values (v_id, v_num) on conflict do nothing returning * into v_conv;
      if v_conv.id is null then
        select * into v_conv from public.direct_conversations
         where participant_one_id = v_id and participant_two_id = v_num limit 1;
      end if;
    end if;

    return jsonb_build_object('success', true, 'conversation', to_jsonb(v_conv),
      'partner', (select to_jsonb(u) - 'password_hash' - 'auth_user_id' from public.users u where u.id = v_num));
  end if;

  if p_action = 'dm_send' then
    v_id := (p_payload->>'conversationId')::int;
    v_text := trim(coalesce(p_payload->>'content', ''));
    if v_id is null or char_length(v_text) = 0 or char_length(v_text) > 2000 then raise exception 'invalid_message'; end if;

    select * into v_conv from public.direct_conversations where id = v_id limit 1;
    if not found or v_conv.participant_one_id not in (v_actor) and v_conv.participant_two_id not in (v_actor) then
      raise exception 'conversation_not_found';
    end if;

    insert into public.direct_messages (conversation_id, sender_id, content)
    values (v_id, v_actor, v_text) returning * into v_row;

    update public.direct_conversations set updated_at = now()::timestamp where id = v_id;

    perform public.app_notify(
      case when v_conv.participant_one_id = v_actor then v_conv.participant_two_id else v_conv.participant_one_id end,
      'dm', 'New private message', v_user.name || ': ' || left(v_text, 80),
      v_actor, v_user.name, v_user.avatar_url, v_id, '✉️'
    );

    return jsonb_build_object('success', true, 'message', to_jsonb(v_row));
  end if;

  if p_action = 'dm_mark_read' then
    v_id := (p_payload->>'conversationId')::int;
    update public.direct_messages set is_read = true
     where conversation_id = v_id and sender_id <> v_actor and is_read = false
       and exists (
         select 1 from public.direct_conversations c
          where c.id = v_id and v_actor in (c.participant_one_id, c.participant_two_id)
       );
    return jsonb_build_object('success', true);
  end if;

  if p_action in ('idea_create','idea_vote','idea_status','referral_invite',
                  'referral_convert','live_start','live_join','live_end',
                  'notify_read','notify_read_all','admin_rule_update',
                  'admin_event_toggle','admin_event_create') then
    return public.app_rpc_ext(p_action, p_payload);
  end if;

  raise exception 'unknown_action:%', p_action;
end $$;


-- ---------------------------------------------------------------------------
-- RPC dispatcher, part 1: seeding, signup, session, profile, posts, polls.
-- It delegates everything else to app_rpc_member (and that, in turn, to
-- app_rpc_ext) so no single function grows past the API's query size limit.
-- ---------------------------------------------------------------------------
create or replace function public.app_rpc(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_actor integer;
  v_user public.users%rowtype;
  v_post public.posts%rowtype;
  v_reward jsonb;
  v_row record;
  v_id integer;
  v_text text;
  v_json jsonb;
begin
  -- Public / unauthenticated actions ---------------------------------------
  if p_action = 'bootstrap' then
    return public.app_bootstrap();
  end if;

  if p_action = 'signup' then
    return public.app_signup(p_payload->>'name', coalesce(p_payload->>'referralCode', ''));
  end if;

  if p_action = 'register' then
    return public.app_register(p_payload->>'username', p_payload->>'name', coalesce(p_payload->>'referralCode', ''));
  end if;

  if p_action = 'me' then
    v_actor := public.app_actor_id();
    if v_actor is null then
      return null;
    end if;
    return (select to_jsonb(u) - 'password_hash' - 'auth_user_id' from public.users u where u.id = v_actor);
  end if;

  if p_action = 'stats' then
    v_actor := public.app_require_actor();
    if (select role from public.users where id = v_actor) <> 'admin' then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    return jsonb_build_object(
      'totalUsers', (select count(*) from public.users),
      'totalPoints', (select coalesce(sum(total_points), 0) from public.users),
      'totalPosts', (select count(*) from public.posts),
      'totalComments', (select count(*) from public.comments),
      'totalReactions', (select count(*) from public.reactions),
      'totalShares', (select count(*) from public.shares),
      'totalReferrals', (select count(*) from public.referrals where status = 'completed'),
      'totalRewardsRedeemed', (select count(*) from public.user_rewards),
      'activityBreakdown', coalesce((
        select jsonb_agg(jsonb_build_object(
          'activityType', activity_type,
          'count', total,
          'pointsGenerated', points
        ))
        from (
          select activity_type, count(*) as total, coalesce(sum(points_change), 0) as points
          from public.activity_logs group by activity_type order by activity_type
        ) b
      ), '[]'::jsonb)
    );
  end if;

  v_actor := public.app_require_actor();
  select * into v_user from public.users where id = v_actor;

  -- Profile ---------------------------------------------------------------
  if p_action = 'update_profile' then
    return public.app_update_profile(p_payload);
  end if;

  if p_action = 'checkin' then
    return public.app_daily_checkin();
  end if;

  if p_action = 'quest_claim' then
    return public.app_claim_quest((p_payload->>'questId')::int);
  end if;

  if p_action = 'streak_checkin' then
    return public.app_streak_checkin();
  end if;

  if p_action = 'redeem' then
    return public.app_redeem_reward((p_payload->>'rewardId')::int);
  end if;

  -- Posts -----------------------------------------------------------------
  if p_action = 'create_post' then
    v_text := trim(coalesce(p_payload->>'title', ''));
    if char_length(v_text) = 0 or char_length(v_text) > 200 then raise exception 'invalid_title'; end if;
    if char_length(trim(coalesce(p_payload->>'content', ''))) = 0
       or char_length(p_payload->>'content') > 10000 then raise exception 'invalid_content'; end if;

    insert into public.posts
      (user_id, author_name, author_username, author_avatar, title, content, category,
       media_url, media_type, code_snippet, code_language, poll_question, poll_options, poll_votes)
    values (
      v_actor, v_user.name, v_user.username, v_user.avatar_url, v_text,
      trim(p_payload->>'content'), coalesce(nullif(p_payload->>'category', ''), 'General'),
      nullif(p_payload->>'mediaUrl', ''), nullif(p_payload->>'mediaType', ''),
      nullif(p_payload->>'codeSnippet', ''), coalesce(nullif(p_payload->>'codeLanguage', ''), 'javascript'),
      nullif(p_payload->>'pollQuestion', ''),
      case when jsonb_typeof(p_payload->'pollOptions') = 'array'
           then (p_payload->'pollOptions')::text else null end,
      case when jsonb_typeof(p_payload->'pollOptions') = 'array' then (
        select jsonb_object_agg(opt, 0)::text
        from jsonb_array_elements_text(p_payload->'pollOptions') as opt
      ) else null end
    ) returning * into v_post;

    v_reward := public.app_grant_points(
      v_actor, 'post_created', 'Published Community Post',
      'Published: "' || left(v_text, 45) || case when char_length(v_text) > 45 then '...' else '' end || '"',
      'postId:' || v_post.id, null
    );

    return jsonb_build_object('success', true, 'post', to_jsonb(v_post), 'reward', v_reward);
  end if;

  if p_action in ('comment', 'react', 'share', 'vote_poll') then
    select * into v_post from public.posts where id = (p_payload->>'postId')::int;
    if not found then raise exception 'post_not_found'; end if;
  end if;

  if p_action = 'comment' then
    v_text := trim(coalesce(p_payload->>'content', ''));
    if char_length(v_text) = 0 or char_length(v_text) > 1000 then raise exception 'invalid_comment'; end if;

    insert into public.comments (post_id, user_id, author_name, author_username, author_avatar, content)
    values (v_post.id, v_actor, v_user.name, v_user.username, v_user.avatar_url, v_text)
    returning id into v_id;

    update public.posts set comments_count = comments_count + 1 where id = v_post.id;

    v_reward := public.app_grant_points(
      v_actor, 'comment_created', 'Wrote Insightful Comment',
      'Commented on "' || left(v_post.title, 35) || '..."', 'commentId:' || v_id, null
    );

    perform public.app_notify(
      v_post.user_id, 'comment', 'New comment on your post',
      v_user.name || ' commented: "' || left(v_text, 60) || '"',
      v_actor, v_user.name, v_user.avatar_url, v_post.id, '💬'
    );

    return jsonb_build_object('success', true, 'reward', v_reward,
      'comment', (select to_jsonb(c) from public.comments c where c.id = v_id));
  end if;

  if p_action = 'react' then
    v_text := coalesce(nullif(p_payload->>'reactionType', ''), 'like');
    if v_text not in ('like', 'love', 'celebrate', 'fire', 'mindblown') then raise exception 'invalid_reaction'; end if;

    select * into v_row from public.reactions where post_id = v_post.id and user_id = v_actor limit 1;
    if found then
      update public.reactions set reaction_type = v_text where id = v_row.id;
      return jsonb_build_object('success', true, 'message', 'Reaction updated!', 'reward', null);
    end if;

    insert into public.reactions (post_id, user_id, reaction_type) values (v_post.id, v_actor, v_text)
    returning id into v_id;

    update public.posts set reactions_count = reactions_count + 1 where id = v_post.id;

    if v_post.user_id <> v_actor then
      v_reward := public.app_grant_points(
        v_actor, 'reaction_given', 'Reacted to Post',
        'Gave a ''' || v_text || ''' reaction to "' || left(v_post.title, 30) || '..."',
        'reactionId:' || v_id, null
      );

      perform public.app_notify(
        v_post.user_id, 'reaction', 'Someone reacted to your post',
        v_user.name || ' reacted to "' || left(v_post.title, 40) || '"',
        v_actor, v_user.name, v_user.avatar_url, v_post.id,
        case v_text when 'love' then '❤️' when 'celebrate' then '🎉' when 'fire' then '🔥'
                    when 'mindblown' then '🤯' else '👍' end
      );
    else
      v_reward := null;
    end if;

    return jsonb_build_object('success', true, 'reward', v_reward,
      'reaction', (select to_jsonb(r) from public.reactions r where r.id = v_id));
  end if;

  if p_action = 'share' then
    v_text := coalesce(nullif(p_payload->>'platform', ''), 'copy_link');
    if v_text not in ('copy_link', 'x', 'twitter', 'linkedin', 'whatsapp', 'telegram', 'facebook', 'email', 'native') then
      raise exception 'invalid_platform';
    end if;

    insert into public.shares (post_id, user_id, platform, share_token)
    values (v_post.id, v_actor, v_text, 'vibe-' || v_post.id || '-' || substr(md5(random()::text), 1, 8))
    returning id into v_id;

    update public.posts set shares_count = shares_count + 1 where id = v_post.id;

    v_reward := public.app_grant_points(
      v_actor, 'post_shared', 'Shared Community Post',
      'Shared post via ' || replace(v_text, '_', ' ') || ' to external network', 'shareId:' || v_id, null
    );

    return jsonb_build_object('success', true, 'reward', v_reward,
      'share', (select to_jsonb(s) from public.shares s where s.id = v_id));
  end if;

  if p_action = 'vote_poll' then
    v_text := coalesce(p_payload->>'option', '');
    if v_text = '' then raise exception 'invalid_option'; end if;

    begin
      v_json := coalesce((v_post.poll_votes)::jsonb, '{}'::jsonb);
    exception when others then v_json := '{}'::jsonb;
    end;
    if not exists (
      select 1 from jsonb_array_elements_text(coalesce((v_post.poll_options)::jsonb, '[]'::jsonb)) o
      where o = v_text
    ) then
      raise exception 'invalid_option';
    end if;

    select * into v_row from public.poll_votes where post_id = v_post.id and user_id = v_actor limit 1;
    if found then
      if v_row.option = v_text then
        raise exception 'already_voted';
      end if;
      update public.poll_votes set option = v_text where id = v_row.id;
      v_json := jsonb_set(v_json, array[v_row.option],
        to_jsonb(greatest(0, coalesce((v_json->>v_row.option)::int, 0) - 1)), true);
      v_json := jsonb_set(v_json, array[v_text], to_jsonb(coalesce((v_json->>v_text)::int, 0) + 1), true);
      update public.posts set poll_votes = v_json::text where id = v_post.id;
      return jsonb_build_object('success', true, 'pollVotes', v_json, 'reward', null,
        'message', 'Vote changed to "' || v_text || '".');
    end if;

    insert into public.poll_votes (post_id, user_id, option) values (v_post.id, v_actor, v_text);
    v_json := jsonb_set(v_json, array[v_text], to_jsonb(coalesce((v_json->>v_text)::int, 0) + 1), true);
    update public.posts set poll_votes = v_json::text where id = v_post.id;

    v_reward := public.app_grant_points(
      v_actor, 'reaction_given', 'Voted on Community Poll',
      'Voted for ''' || v_text || ''' on "' || left(v_post.title, 30) || '..."', null, null
    );

    return jsonb_build_object('success', true, 'pollVotes', v_json, 'reward', v_reward,
      'message', 'Voted for "' || v_text || '".');
  end if;

  -- Everything else lives in the member/extended dispatchers.
  return public.app_rpc_member(p_action, p_payload);
end $$;

revoke execute on function public.app_rpc(text, jsonb) from public;
grant execute on function public.app_rpc(text, jsonb) to anon, authenticated;
