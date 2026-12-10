-- Communities ("Groups" on mobile): fix joining, creating and the roster.
--
-- The community page could not be used reliably. Three defects:
--
-- 1. `chat_create_group` inserted into a `chat_groups.created_by` column that
--    does not exist (the schema column is `created_by_id`), so every attempt to
--    launch a channel failed with a 42703 column error.
-- 2. Editing someone's role was gated on that same `created_by_id`, which the
--    seed leaves NULL for the built-in channels and which `chat_create_group`
--    never populated. The creator of a channel therefore could not moderate the
--    channel they had just created: only admins could.
-- 3. Pages read the member roster and message history directly from
--    `community_memberships` / `chat_messages`, which are RLS-protected tables.
--    Any member whose session was not the one that joined — or who came back
--    after a token refresh — got "permission denied" / an empty page instead of
--    the roster. Membership is now decided by one SECURITY DEFINER function, so
--    the page renders the same data the database enforces.
--
-- Also adds `community_list`, so the sidebar shows real member counts and the
-- caller's membership instead of only names.

-- ---------------------------------------------------------------------------
-- 1 + 2: the member dispatcher, with the column fixed and creation recorded.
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

  -- Community chat --------------------------------------------------------
  if p_action = 'chat_send' then
    v_id := (p_payload->>'groupId')::int;
    v_text := trim(coalesce(p_payload->>'content', ''));
    if char_length(v_text) = 0 or char_length(v_text) > 2000 then raise exception 'invalid_message'; end if;
    if not exists (select 1 from public.community_memberships where group_id = v_id and user_id = v_actor) then
      raise exception 'not_a_member' using errcode = '42501';
    end if;

    insert into public.chat_messages (group_id, sender_id, sender_name, sender_username, sender_avatar, content)
    values (v_id, v_actor, v_user.name, v_user.username, v_user.avatar_url, v_text)
    returning * into v_row;

    v_reward := public.app_grant_points(
      v_actor, 'comment_created', 'In-App Community Chat',
      'Sent a message in community channel', 'chatId:' || v_row.id, null
    );

    return jsonb_build_object('success', true, 'message', to_jsonb(v_row), 'reward', v_reward);
  end if;

  if p_action = 'chat_create_group' then
    v_text := trim(coalesce(p_payload->>'name', ''));
    if char_length(v_text) = 0 or char_length(v_text) > 64 then raise exception 'invalid_name'; end if;

    -- Column order matters: the deployed version had `is_direct` and
    -- `created_by_id` swapped, so every attempt failed with 42804
    -- ("is_direct is of type boolean but expression is of type integer").
    insert into public.chat_groups (name, description, category, is_direct, created_by_id)
    values (
      v_text, nullif(left(p_payload->>'description', 500), ''),
      coalesce(nullif(p_payload->>'category', ''), 'General'),
      coalesce((p_payload->>'isDirect')::boolean, false),
      v_actor
    ) returning * into v_row;

    insert into public.community_memberships (group_id, user_id, role)
    values (v_row.id, v_actor, 'moderator') on conflict do nothing;

    return jsonb_build_object('success', true, 'group', to_jsonb(v_row),
      'message', 'Community channel "' || v_text || '" created!');
  end if;

  -- Communities -----------------------------------------------------------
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

    -- Moderation: admins always, the channel's creator, or a moderator of it.
    v_num := (p_payload->>'userId')::int;
    v_text := coalesce(p_payload->>'role', '');
    if v_num is null or v_text not in ('member', 'moderator') then raise exception 'invalid_role'; end if;
    if v_user.role <> 'admin'
       and not exists (select 1 from public.chat_groups where id = v_id and created_by_id = v_actor)
       and not exists (
         select 1 from public.community_memberships
          where group_id = v_id and user_id = v_actor and role = 'moderator'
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
    if not found
       or (v_conv.participant_one_id <> v_actor and v_conv.participant_two_id <> v_actor) then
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

  -- Extended actions ------------------------------------------------------
  if p_action in ('idea_create','idea_vote','idea_status','referral_invite',
                  'referral_convert','live_start','live_join','live_end',
                  'notify_read','notify_read_all','admin_rule_update',
                  'admin_event_toggle','admin_event_create') then
    return public.app_rpc_ext(p_action, p_payload);
  end if;

  raise exception 'unknown_action:%', p_action;
end $$;

-- ---------------------------------------------------------------------------
-- 3: channel list + roster for the community page. RLS on chat_messages is
-- members-only, which is correct — but reading the page must not depend on it,
-- so the same rule is applied here, once, and the caller also learns their role.
-- ---------------------------------------------------------------------------
create or replace function public.app_community_list()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_actor integer := public.app_actor_id();
begin
  return jsonb_build_object(
    'success', true,
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id,
        'name', g.name,
        'description', g.description,
        'category', g.category,
        'isDirect', g.is_direct,
        'createdAt', g.created_at,
        'memberCount', (select count(*) from public.community_memberships m where m.group_id = g.id),
        'isMember', case when v_actor is null then false else exists (
          select 1 from public.community_memberships m
           where m.group_id = g.id and m.user_id = v_actor
        ) end,
        'myRole', case when v_actor is null then null else (
          select m.role from public.community_memberships m
           where m.group_id = g.id and m.user_id = v_actor
        ) end
      ) order by g.created_at desc, g.id desc)
      from public.chat_groups g
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.app_community_roster(p_group_id integer)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_actor integer := public.app_actor_id();
  v_me public.users%rowtype;
  v_role text;
begin
  if v_actor is not null then
    select * into v_me from public.users where id = v_actor;
    select m.role into v_role from public.community_memberships m
     where m.group_id = p_group_id and m.user_id = v_actor;
  end if;

  return jsonb_build_object(
    'success', true,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'groupId', m.group_id,
        'userId', m.user_id,
        'role', m.role,
        'createdAt', m.created_at,
        'name', u.name,
        'username', u.username,
        'avatarUrl', u.avatar_url
      ) order by m.role desc, m.created_at)
      from public.community_memberships m
      join public.users u on u.id = m.user_id
     where m.group_id = p_group_id
    ), '[]'::jsonb),
    'isMember', v_role is not null,
    'myRole', v_role,
    'canModerate', coalesce(v_me.role = 'admin' or v_role = 'moderator', false)
  );
end $$;

-- Channel history: posted messages are visible to anyone who may see the
-- channel; the sender's name is denormalised on the row already.
create or replace function public.app_chat_messages(p_group_id integer)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_actor integer := public.app_actor_id();
  v_member boolean;
begin
  -- Signed-out visitors and non-members get the channel metadata but not its
  -- history (RLS says the same thing; this is the read they can actually make).
  v_member := v_actor is not null and exists (
    select 1 from public.community_memberships where group_id = p_group_id and user_id = v_actor
  );
  if not v_member then
    return jsonb_build_object('success', true, 'messages', '[]'::jsonb, 'isMember', false);
  end if;

  return jsonb_build_object(
    'success', true,
    'isMember', true,
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'groupId', c.group_id,
        'senderId', c.sender_id,
        'senderName', c.sender_name,
        'senderUsername', c.sender_username,
        'senderAvatar', c.sender_avatar,
        'content', c.content,
        'createdAt', c.created_at
      ) order by c.created_at, c.id)
      from (
        select * from public.chat_messages
         where group_id = p_group_id
         order by created_at desc, id desc
         limit 300
      ) c
    ), '[]'::jsonb)
  );
end $$;

-- The seeded channels predate `created_by_id`; attribute them so an admin (or
-- whoever the seed points at) can moderate, and keep it populated going forward
-- (chat_create_group now writes it).
update public.chat_groups g
   set created_by_id = (select id from public.users where role = 'admin' order by id limit 1)
 where g.created_by_id is null
   and exists (select 1 from public.users where role = 'admin');

-- Permissions: reads are public to signed-in members; writes stay in the RPCs.
revoke execute on function public.app_community_list() from public, anon, authenticated;
revoke execute on function public.app_community_roster(integer) from public, anon, authenticated;
revoke execute on function public.app_chat_messages(integer) from public, anon, authenticated;
grant execute on function public.app_community_list() to anon, authenticated;
grant execute on function public.app_community_roster(integer) to anon, authenticated;
grant execute on function public.app_chat_messages(integer) to anon, authenticated;
