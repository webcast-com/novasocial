-- NovaSocial client backend — RPC dispatcher (part 1: profile, posts, chat, social, DMs).
--
-- The site is a static export served from GitHub Pages; the browser talks to
-- Supabase directly (Auth, PostgREST under RLS, Storage, Realtime) and every
-- trusted write goes through the SECURITY DEFINER functions defined here.
-- Applied in three parts: helpers+registration, seeding, and the RPC dispatcher.

-- ---------------------------------------------------------------------------
-- Points dispatcher: the write endpoints the old API exposed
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
  v_num integer;
  v_json jsonb;
  v_bool boolean;
  v_rows integer;
  v_conv public.direct_conversations%rowtype;
begin
  -- Public / unauthenticated actions ---------------------------------------
  if p_action = 'bootstrap' then
    return public.app_bootstrap();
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

  -- Community chat --------------------------------------------------------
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


  -- Actions handled by app_rpc_ext (ideas, referrals, live, notifications,
  -- admin tools) live in a second function so neither half exceeds transport
  -- limits when applied through the management API.
  if p_action in ('idea_create','idea_vote','idea_status','referral_invite',
                  'referral_convert','live_start','live_join','live_end',
                  'notify_read','notify_read_all','admin_rule_update',
                  'admin_event_toggle','admin_event_create') then
    return public.app_rpc_ext(p_action, p_payload);
  end if;

  raise exception 'unknown_action:%', p_action;
end $$;
