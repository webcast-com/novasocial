/**
 * Browser-side backend for the static GitHub Pages build.
 *
 * There is no Node server in production: the exported site talks to Supabase
 * directly. Reads use the publishable key under Row Level Security, and every
 * mutation goes through the `app_rpc` / `app_rpc_ext` SECURITY DEFINER pair,
 * which re-checks identity and the points rules inside Postgres.
 *
 * Shapes returned here mirror the former `/api/*` Route Handlers one-for-one,
 * so components keep using `data.success`, `data.user`, `data.reward`, ...
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseBrowserClient, usernameToEmail } from "@/lib/supabase/client";
import { camelizeRow, camelizeRows } from "@/lib/client/rows";
import { SUPABASE_UPLOAD_BUCKET, isSupabaseConfigured } from "@/lib/supabase/config";
import { getTierForPoints } from "@/lib/tiers";
import type {
  User,
  PostItem,
  CommentItem,
  ReactionItem,
  LiveRoomItem,
  ChatGroupItem,
  ChatMessageItem,
  CommunityMemberItem,
} from "@/types";

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

export type Result<T = Record<string, any>> = T & {
  success: boolean;
  error?: string;
  /** Some RPCs return a human message, others (chat/DM) return the row itself. */
  message?: any;
};

function failure(message: string, extra: Record<string, unknown> = {}): any {
  return { success: false, error: message, ...extra };
}

/**
 * Load the Supabase browser singleton on demand. The dynamic import keeps the
 * SDK (and its realtime/WebSocket implementation) out of the initial shell;
 * the cached promise also makes concurrent API calls share one request.
 */
export function supabase(): Promise<SupabaseClient | null> {
  return getSupabaseBrowserClient();
}

async function requireClient(): Promise<SupabaseClient> {
  const client = await getSupabaseBrowserClient();
  if (!client) throw new Error("Supabase is not configured for this build.");
  return client;
}

/** Human-readable text for the exceptions raised by the SQL functions. */
const RPC_ERRORS: Record<string, string> = {
  forbidden: "You do not have permission to perform this action.",
  auth_required: "Sign in to continue.",
  auth_email_mismatch:
    "Your signed-in account does not match this username. Sign out and try again.",
  not_authenticated: "Sign in to continue.",
  invalid_title: "Give it a title between the required length.",
  invalid_content: "Content cannot be empty or too long.",
  invalid_comment: "Comments must be 1–1,000 characters.",
  invalid_description: "Describe the problem or outcome in 20 to 2,400 characters.",
  invalid_email: "Enter a valid email address.",
  invalid_reaction: "That reaction is not supported.",
  invalid_status: "That roadmap status is not supported.",
  invalid_multiplier: "Multiplier must be an integer between 1 and 5.",
  invite_exists: "You have already invited this email address.",
  post_not_found: "That post no longer exists.",
  idea_not_found: "That idea no longer exists.",
  room_not_found: "That live room is not available.",
  quest_not_found: "That quest no longer exists.",
  quest_not_completed: "Finish the quest before claiming it.",
  quest_already_claimed: "You already claimed this quest today.",
  already_checked_in: "You already checked in today — come back later!",
  reward_not_found: "Reward item not found.",
  out_of_stock: "This item is out of stock!",
  insufficient_points: "You do not have enough points for this reward.",
  user_not_found: "Member not found.",
  rule_not_found: "Activity rule not found.",
  event_not_found: "Flash event not found.",
  username_taken: "That username is already taken. Try another one.",
  invalid_username: "Username must be 3–20 characters: letters, numbers and underscores only.",
  invalid_name: "Please provide your full name (2–80 characters).",
  invalid_referral: "The referral code is invalid.",
  conversation_not_found: "Conversation not found.",
  not_a_member: "Join this community before posting in its chat.",
  invalid_limit: "Choose a valid limit.",
  invalid_option: "Invalid poll option.",
  already_voted: "You already voted for that option on this poll.",
  invalid_platform: "Unsupported sharing platform.",
};

export function humanizeError(error: unknown, fallback = "Something went wrong. Please try again."): string {
  const raw =
    typeof error === "string"
      ? error
      : (error as any)?.message ?? (error as any)?.details ?? String(error ?? "");
  if (!raw) return fallback;
  if (/invalid login credentials/i.test(raw)) return "Invalid username or password.";
  if (/user already registered|already been registered/i.test(raw))
    return "That username is already taken. Try another one.";
  if (/unknown_action/i.test(raw)) return fallback;

  const match = raw.match(/([a-z_]+)(?::|$)/);
  const key = match?.[1];
  if (key && RPC_ERRORS[key]) return RPC_ERRORS[key];
  // Strip the `ERROR:  ` / `P0001: ` noise PostgREST adds around messages.
  return raw.replace(/^ERROR:\s*/i, "").replace(/^\w{5}:\s*/, "").trim() || fallback;
}

/** Keys whose RPC values are database rows (safe to camelize). */
const ROW_KEYS = [
  "user",
  "profile",
  "post",
  "comment",
  "conversation",
  "message",
  "group",
  "idea",
  "event",
  "rule",
  "reward",
  "referral",
  "room",
  "notification",
  "redemption",
];

/** Call a SECURITY DEFINER RPC and normalise success/failure. */
export async function callRpc<T = Record<string, any>>(
  action: string,
  payload: Record<string, unknown> = {}
): Promise<Result<T>> {
  try {
    const client = await requireClient();
    const { data, error } = await client.rpc("app_rpc", { p_action: action, p_payload: payload });
    if (error) return failure(humanizeError(error));
    if (!data || typeof data !== "object") return failure("The server returned an empty response.");
    const result = data as Record<string, any>;
    if (result.success === false) return failure(result.error ?? "The action was rejected.");
    // RPC rows are snake_case; the components expect camelCase (parity with the
    // former Route Handlers). Only row-shaped keys are converted — free-form
    // maps such as `pollVotes` keep their keys.
    for (const key of ROW_KEYS) {
      const value = result[key];
      if (value && typeof value === "object" && !Array.isArray(value)) {
        result[key] = camelizeRow(value);
      }
    }
    // Some actions (`me`, `bootstrap`) answer with a bare object instead of an
    // envelope; treat every non-error answer as a success.
    if (typeof result.success !== "boolean") result.success = !result.error;
    return result as Result<T>;
  } catch (error) {
    return failure(humanizeError(error));
  }
}

// ---------------------------------------------------------------------------
// Serialization helpers (parity with the old server helpers)
// ---------------------------------------------------------------------------

export function toPublicUser(row: any, rank?: number): User {
  let badges: string[] = [];
  if (Array.isArray(row?.equippedBadges)) badges = row.equippedBadges;
  else if (typeof row?.equippedBadges === "string") {
    try {
      const parsed = JSON.parse(row.equippedBadges || "[]");
      if (Array.isArray(parsed)) badges = parsed;
    } catch {
      badges = [];
    }
  }
  const user: User = {
    ...row,
    totalPoints: row?.totalPoints ?? 0,
    equippedBadges: badges,
    tierInfo: getTierForPoints(row?.totalPoints ?? 0),
  };
  delete (user as any).passwordHash;
  delete (user as any).authUserId;
  if (rank !== undefined) user.rank = rank;
  return user;
}


/**
 * Postgres speaks snake_case, this app speaks camelCase. The implementation
 * lives in a lightweight module so realtime does not import the full API.
 * Re-export it here for existing API consumers.
 */
export { camelizeRow } from "@/lib/client/rows";

/** Profile row → public member (camelCase, tier info, no credentials). */
export function serializeUser(row: any, rank?: number): User {
  const user = toPublicUser(camelizeRow(row), rank);
  user.tierInfo = getTierForPoints(user.totalPoints);
  return user;
}

/** Post row → feed item, joining author initials and counts. */
export function serializePost(
  row: any,
  author?: { name?: string; username?: string; avatarUrl?: string | null } | null
): PostItem {
  const post = camelizeRow<any>(row);
  return {
    ...post,
    authorName: author?.name ?? post.authorName ?? "Member",
    authorUsername: author?.username ?? post.authorUsername ?? "member",
    authorAvatar: author?.avatarUrl ?? post.authorAvatar ?? null,
    sharesCount: post.sharesCount ?? 0,
    reactionsCount: post.reactionsCount ?? 0,
    commentsCount: post.commentsCount ?? 0,
    commentsList: [],
    reactionsList: [],
    reactionsBreakdown: {},
    reactedUserIds: [],
  } as PostItem;
}

export function serializeComment(row: any, author?: any | null): CommentItem {
  const comment = camelizeRow<any>(row);
  return {
    ...comment,
    authorName: author?.name ?? comment.authorName ?? "Member",
    authorUsername: author?.username ?? comment.authorUsername ?? "member",
    authorAvatar: author?.avatarUrl ?? comment.authorAvatar ?? null,
  } as CommentItem;
}

export function serializeReaction(row: any): ReactionItem {
  return camelizeRow<ReactionItem>(row);
}

/**
 * Columns `anon`/`authenticated` may read from `public.users`.
 *
 * Production revokes table-wide SELECT and re-grants only these columns, so
 * `select("*")` fails with a permission error — always read through this list.
 */
export const USER_COLUMNS =
  "id, name, username, avatar_url, role, total_points, current_level, bio, location, gender, current_streak, max_streak, last_checkin_date, equipped_badges, created_at, referral_code, referred_by_id";

const membersById = (rows: unknown) =>
  new Map<number, any>(camelizeRows<any>(rows).map((member) => [member.id, member]));

function parseJson<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value !== "string") return value as T;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

/** Adds the derived `commentsList`/`reactionsBreakdown`/poll fields a feed needs. */
export function enrichPost(
  post: any,
  comments: any[],
  reactions: any[],
  bookmarkedIds: Set<number> = new Set()
): PostItem {
  const postComments = comments.filter((comment) => comment.postId === post.id);
  const postReactions = reactions.filter((reaction) => reaction.postId === post.id);
  const reactionsBreakdown: Record<string, number> = {};
  const reactedUserIds = new Set<number>();
  for (const reaction of postReactions) {
    reactionsBreakdown[reaction.reactionType] = (reactionsBreakdown[reaction.reactionType] || 0) + 1;
    reactedUserIds.add(reaction.userId);
  }
  return {
    ...post,
    commentsList: (postComments as CommentItem[]) ?? [],
    reactionsList: (postReactions as ReactionItem[]) ?? [],
    reactionsBreakdown,
    reactedUserIds: Array.from(reactedUserIds),
    isBookmarked: bookmarkedIds.has(post.id),
    pollOptions: parseJson<string[] | undefined>(post.pollOptions, undefined),
    pollVotes: parseJson<Record<string, number> | undefined>(post.pollVotes, undefined),
  };
}

/** Session-scoped bookmark lookup; safe to call while signed out. */
export async function bookmarkedPostIds(postIds: number[]): Promise<Set<number>> {
  const ids = new Set<number>();
  if (postIds.length === 0) return ids;
  try {
    const client = await requireClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth?.user) return ids;
    const { data } = await client
      .from("saved_posts")
      .select("post_id")
      .in("post_id", postIds);
    for (const row of data ?? []) ids.add(row.post_id);

  } catch {
    /* bookmarks are supplementary */
  }
  return ids;
}

/** Loads posts with their comments/reactions and the viewer's bookmarks. */
export async function loadPosts(options: {
  category?: string | null;
  media?: string | null;
  feed?: "all" | "following" | "saved";
  limit?: number;
} = {}): Promise<Result<{ posts: PostItem[] }>> {
  try {
    const client = await requireClient();
    const feed = options.feed ?? "all";

    let query = client
      .from("posts")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(options.limit ?? 120);

    if (options.category && options.category !== "All") query = query.eq("category", options.category);
    if (options.media === "video") query = query.eq("media_type", "video");

    if (feed === "following" || feed === "saved") {
      const { data: auth } = await client.auth.getUser();
      if (!auth?.user) return failure("Sign in to use this feed.");
      const { data: me } = await client.rpc("app_rpc", { p_action: "me", p_payload: {} });
      const meId = me?.id;
      if (!meId) return failure("Sign in to use this feed.");

      if (feed === "following") {
        const { data: follows } = await client.from("user_follows").select("followed_id").eq("follower_id", meId);
        const ids = (follows ?? []).map((row) => row.followed_id);
        if (ids.length === 0) return { success: true, posts: [] };
        query = query.in("user_id", ids);
      } else {
        const { data: saves } = await client.from("saved_posts").select("post_id").eq("user_id", meId);
        const ids = (saves ?? []).map((row) => row.post_id);
        if (ids.length === 0) return { success: true, posts: [] };
        query = query.in("id", ids);
      }
    }

    const { data: rows, error } = await query;
    if (error) return failure(humanizeError(error));
    if (!rows || rows.length === 0) return { success: true, posts: [] };

    const postIds = rows.map((row) => row.id);
    const [{ data: comments }, { data: reactions }, { data: members }] = await Promise.all([
      client.from("comments").select("*").in("post_id", postIds).order("created_at", { ascending: false }),
      client.from("reactions").select("*").in("post_id", postIds),
      client.from("users").select("id, name, username, avatar_url"),
    ]);
    const bookmarkIds = await bookmarkedPostIds(postIds);
    const byId = membersById(members ?? []);
    const authors = new Map<number, any>();
    for (const post of rows) if (post.user_id) authors.set(post.user_id, byId.get(post.user_id));

    const serializedComments = (comments ?? []).map((row) => serializeComment(row, byId.get(row.user_id)));
    const serializedReactions = (reactions ?? []).map((row) => serializeReaction(row));

    return {
      success: true,
      posts: rows.map((row) => {
        const post = serializePost(row, byId.get(row.user_id));
        const enriched = enrichPost(post, serializedComments, serializedReactions, bookmarkIds);
        // counts come from the stored columns, the lists from the join above
        return {
          ...enriched,
          reactionsBreakdown: serializedReactions
            .filter((reaction) => reaction.postId === post.id)
            .reduce<Record<string, number>>((acc, reaction) => {
              acc[reaction.reactionType] = (acc[reaction.reactionType] || 0) + 1;
              return acc;
            }, {}),
        };
      }),
    };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

/** Single post in the enriched feed shape (used by realtime inserts). */
export async function loadPost(postId: number): Promise<PostItem | null> {
  const result = await loadPosts({ limit: 200 });
  return result.posts?.find((post) => post.id === postId) ?? null;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export async function getCurrentUser(): Promise<User | null> {
  try {
    if (!isSupabaseConfigured) return null;
    const client = await getSupabaseBrowserClient();
    if (!client) return null;
    const { data: auth } = await client.auth.getUser();
    if (!auth?.user) return null;
    const result = await callRpc<{ id?: number }>("me");
    if (!result.id) return null;
    return serializeUser(result);
  } catch {
    return null;
  }
}

export async function signIn(username: string, password: string): Promise<Result<{ user: User }>> {
  const handle = username.trim().toLowerCase();
  if (!handle || !password) return failure("Username and password are required.");
  try {
    const client = await requireClient();
    const { data, error } = await client.auth.signInWithPassword({
      email: usernameToEmail(handle),
      password,
    });
    if (error || !data.user) return failure("Invalid username or password.");

    const me = await callRpc<{ id?: number }>("me");
    if (!me.id) {
      // Profile row not linked to this identity yet — claim it by username.
      const link = await attachProfile(handle);
      if (link.user) return { success: true, user: link.user };
      await client.auth.signOut();
      return failure("No member profile is linked to this account. Please register.");
    }
    return { success: true, user: serializeUser(me) };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

export async function registerMember(input: {
  name: string;
  username: string;
  password: string;
  referralCode?: string;
}): Promise<Result<{ user: User }>> {
  const name = input.name.trim();
  const username = input.username.trim().toLowerCase();
  const password = input.password;

  if (!name || name.length < 2 || name.length > 80) {
    return failure("Please provide your full name (2-80 characters).");
  }
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
    return failure("Username must be 3-20 characters: letters, numbers and underscores only.");
  }
  if (password.length < 8 || password.length > 128) {
    return failure("Password must be at least 8 characters long.");
  }

  try {
    const client = await requireClient();

    // 1. Is this identity already signed in (or restored from storage)? Then
    //    profile creation is all that is left — never a second sign-up.
    const { data: existing } = await client.auth.getSession();
    if (existing.session) {
      const current = await attachProfile(name);
      if (current.id && current.user) return { success: true, user: current.user };
      await client.auth.signOut().catch(() => undefined);
      return failure(current.error ?? "Could not create your account. Please try again.");
    }

    // 2. Fresh identity. Supabase Auth owns the credential; the profile row and
    //    its referral attribution are created by `signup` below.
    const { data, error } = await client.auth.signUp({
      email: usernameToEmail(username),
      password,
      options: { data: { username, name } },
    });

    if (error) {
      const taken = /registered|already|exists/i.test(error.message);
      return failure(
        taken ? "That username is already taken. Try another one." : humanizeError(error)
      );
    }

    // The profile is created server-side in a single transaction (referral
    // attribution, welcome bonus and notification included).
    const created = await attachProfile(name, input.referralCode);
    if (!created.user) {
      await client.auth.signOut().catch(() => undefined);
      return failure(created.error ?? "Could not create your account. Please try again.");
    }
    return { success: true, user: created.user };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

/**
 * Creates (or re-attaches) the signed-in identity's profile.
 *
 * The browser may hold a session whose `signup` call succeeded but whose
 * response was lost, so `app_signup` is idempotent: it returns the existing row.
 */
async function attachProfile(
  name: string,
  referralCode?: string
): Promise<Result<{ user?: User }> & { id?: number }> {
  const created = await callRpc<{ id?: number }>("signup", {
    name,
    referralCode: (referralCode ?? "").trim(),
  });
  if ((created as any).error || !created.id) return created as any;
  return { ...created, user: serializeUser(created) };
}

export async function signOut(): Promise<void> {
  try {
    const client = await getSupabaseBrowserClient();
    await client?.auth.signOut();
  } catch {
    /* already signed out */
  }
}

// ---------------------------------------------------------------------------
// Members, stats, notifications, economy reads
// ---------------------------------------------------------------------------

export async function listUsers(): Promise<Result<{ users: User[] }>> {
  try {
    const client = await requireClient();
    // `users` only grants the public columns (see USER_COLUMNS): `select("*")`
    // is rejected with "permission denied for table users" in production.
    const { data, error } = await client
      .from("users")
      .select(USER_COLUMNS)
      .order("total_points", { ascending: false });
    if (error) return failure(humanizeError(error));
    return { success: true, users: (data ?? []).map((row, index) => serializeUser(row, index + 1)) };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

/** The active happy-hour event, or null. */
export async function activeFlashEvent(): Promise<any | null> {
  try {
    const client = await requireClient();
    const { data } = await client.from("flash_events").select("*").eq("is_active", true).limit(1);
    return data?.[0] ? camelizeRow(data[0]) : null;
  } catch {
    return null;
  }
}

export async function listFlashEvents(): Promise<Result<{ events: any[] }>> {
  try {
    const client = await requireClient();
    const { data, error } = await client.from("flash_events").select("*").order("id");
    if (error) return failure(humanizeError(error));
    return { success: true, events: camelizeRows(data) };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

export async function listActivityRules(): Promise<Result<{ rules: any[] }>> {
  try {
    const client = await requireClient();
    const { data, error } = await client.from("activity_rules").select("*").order("id");
    if (error) return failure(humanizeError(error));
    return { success: true, rules: camelizeRows(data) };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

export async function listNotifications(): Promise<Result<{ notifications: any[]; unreadCount: number }>> {
  try {
    const client = await requireClient();
    const { data, error } = await client
      .from("notifications")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(40);
    if (error) return failure(humanizeError(error));
    const notifications = camelizeRows<any>(data);
    return {
      success: true,
      notifications,
      unreadCount: notifications.filter((item) => !item.isRead).length,
    };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

export async function platformStats(): Promise<Result<{ stats: any }>> {
  return callRpc<{ stats: any }>("stats");
}

export async function listActivity(options: {
  userId?: number | string | null;
  type?: string | null;
  limit?: number;
} = {}): Promise<Result<{ logs: any[] }>> {
  try {
    const client = await requireClient();
    let query = client
      .from("activity_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(options.limit ?? 75);
    if (options.userId && options.userId !== "all") query = query.eq("user_id", options.userId);
    if (options.type && options.type !== "all") query = query.eq("activity_type", options.type);
    const { data, error } = await query;
    if (error) return failure(humanizeError(error));

    const { data: members } = await client.from("users").select(USER_COLUMNS);
    const byId = membersById(members ?? []);
    const logs = camelizeRows<any>(data).map((log) => {
      const member = byId.get(log.userId);
      return {
        ...log,
        metadata: log.metadata ?? null,
        pointsChange: log.pointsChange ?? 0,
        userName: member?.name,
        userHandle: member?.username,
        userAvatar: member?.avatarUrl ?? null,
      };
    });
    return { success: true, logs };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

export async function listRewards(): Promise<
  Result<{ rewards: any[]; userRedemptions: any[] }>
> {
  try {
    const client = await requireClient();
    const [{ data: rewards, error }, { data: redemptions }] = await Promise.all([
      client.from("rewards").select("*").order("cost_points"),
      client.from("user_rewards").select("*").order("redeemed_at", { ascending: false }),
    ]);
    if (error) return failure(humanizeError(error));
    const items = camelizeRows<any>(rewards);
    const userRedemptions = camelizeRows<any>(redemptions).map((row) => {
      const reward = items.find((item) => item.id === row.rewardId);
      return {
        ...row,
        rewardName: reward?.name ?? row.rewardName ?? "Reward",
        imageUrl: reward?.imageUrl ?? null,
        category: reward?.category ?? "swag",
      };
    });
    return { success: true, rewards: items, userRedemptions };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

export async function listQuests(): Promise<
  Result<{ quests: any[]; userStreakInfo: any; dateKey: string }>
> {
  try {
    const client = await requireClient();
    const dateKey = new Date().toISOString().slice(0, 10);
    const [{ data: activeQuests, error }, { data: me }] = await Promise.all([
      client.from("quests").select("*").eq("is_active", true),
      client.rpc("app_rpc", { p_action: "me", p_payload: {} }),
    ]);
    if (error) return failure(humanizeError(error));

    const user = me?.id ? camelizeRow<any>(me) : null;
    const userStreakInfo = user
      ? {
          currentStreak: user.currentStreak || 1,
          maxStreak: user.maxStreak || 1,
          lastCheckinDate: user.lastCheckinDate ?? null,
          equippedBadges: (() => {
            const badges = user.equippedBadges;
            if (Array.isArray(badges)) return badges;
            try {
              return JSON.parse(badges || '["🔥 7-Day Streak", "⭐ Pioneer"]');
            } catch {
              return ["🔥 7-Day Streak", "⭐ Pioneer"];
            }
          })(),
        }
      : null;

    let progress: any[] = [];
    if (user) {
      const { data } = await client
        .from("user_quest_progress")
        .select("*")
        .eq("user_id", user.id)
        .eq("date_key", dateKey);
      progress = data ?? [];
    }

    const progressMap = new Map<number, any>(
      camelizeRows<any>(progress).map((row) => [row.questId, row])
    );
    const quests = camelizeRows<any>(activeQuests).map((quest) => {
      const row = progressMap.get(quest.id);
      return {
        ...quest,
        currentCount: row?.currentCount ?? 0,
        isCompleted: row?.isCompleted ?? false,
        isClaimed: row?.isClaimed ?? false,
        progressId: row?.id ?? null,
      };
    });

    return { success: true, quests, userStreakInfo, dateKey };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

export async function listIdeas(options: {
  sort?: "popular" | "recent";
  category?: string | null;
  status?: string | null;
  q?: string | null;
} = {}): Promise<Result<{ ideas: any[]; total: number }>> {
  try {
    const client = await requireClient();
    const sort = options.sort === "recent" ? "recent" : "popular";
    let query = client.from("ideas").select("*").limit(100);
    if (options.category && options.category !== "All") query = query.eq("category", options.category);
    if (options.status && options.status !== "All") query = query.eq("status", options.status);
    const search = (options.q ?? "").trim().slice(0, 80);
    if (search) {
      const escaped = search.replace(/[%,()]/g, " ");
      query = query.or(
        `title.ilike.%${escaped}%,description.ilike.%${escaped}%,author_name.ilike.%${escaped}%`
      );
    }
    if (sort === "recent") {
      query = query.order("created_at", { ascending: false });
    } else {
      query = query.order("vote_count", { ascending: false }).order("updated_at", { ascending: false });
    }

    const { data: rows, error } = await query;
    if (error) return failure(humanizeError(error));

    const { data: auth } = await client.auth.getUser();
    let voted = new Set<number>();
    if (auth?.user && rows && rows.length > 0) {
      const { data: votes } = await client
        .from("idea_votes")
        .select("idea_id")
        .in("idea_id", rows.map((row) => row.id));
      voted = new Set((votes ?? []).map((vote) => vote.idea_id));
    }

    const ideas = camelizeRows<any>(rows).map((row) => ({ ...row, hasVoted: voted.has(row.id) }));
    return { success: true, ideas, total: ideas.length };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

export async function listReferrals(): Promise<Result<{ referrals: any[] }>> {
  try {
    const client = await requireClient();
    const [{ data: rows, error }, { data: members }] = await Promise.all([
      client.from("referrals").select("*").order("created_at", { ascending: false }),
      client.from("users").select(USER_COLUMNS),
    ]);
    if (error) return failure(humanizeError(error));
    const byId = membersById(members ?? []);
    const referrals = camelizeRows<any>(rows).map((row) => {
      const referrer = byId.get(row.referrerId);
      return {
        ...row,
        referrerName: referrer?.name,
        referrerUsername: referrer?.username,
        referrerCode: referrer?.referralCode,
      };
    });
    return { success: true, referrals };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

export async function profileStats(profileId: number): Promise<
  Result<{ stats: { followerCount: number; followingCount: number; isFollowing: boolean } }>
> {
  try {
    const client = await requireClient();
    const [{ data: followers }, { data: following }, { data: me }] = await Promise.all([
      client.from("user_follows").select("id").eq("followed_id", profileId),
      client.from("user_follows").select("id").eq("follower_id", profileId),
      client.from("users").select("id").eq("id", profileId).limit(1),
    ]);
    if (!me || me.length === 0) return failure("Profile not found.");

    const { data: auth } = await client.auth.getUser();
    let isFollowing = false;
    if (auth?.user) {
      const current = await getCurrentUser();
      if (current && current.id !== profileId) {
        const { data } = await client
          .from("user_follows")
          .select("id")
          .eq("follower_id", current.id)
          .eq("followed_id", profileId)
          .limit(1);
        isFollowing = Boolean(data && data.length > 0);
      }
    }
    return {
      success: true,
      stats: {
        followerCount: followers?.length ?? 0,
        followingCount: following?.length ?? 0,
        isFollowing,
      },
    };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

// ---------------------------------------------------------------------------
// Chat, communities, direct messages
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Communities (channels / groups) and their chat history
// ---------------------------------------------------------------------------

/**
 * The community sidebar.
 *
 * Read through `app_community_list()` so the list works for a visitor who is not
 * signed in and carries each channel's member count plus the caller's own
 * membership — the tables themselves are RLS-protected.
 */
export async function listChatGroups(): Promise<Result<{ groups: ChatGroupItem[] }>> {
  try {
    const { data, error } = await (await requireClient()).rpc("app_community_list");
    if (error) return failure(humanizeError(error));
    const groups = ((data as any)?.groups ?? []) as ChatGroupItem[];
    return { success: true, groups };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

/**
 * Message history for one channel.
 *
 * `app_chat_messages()` applies the same rule as RLS (members only) and returns
 * the sender fields already denormalised on the row, so a member never has to
 * read the `users` table to render the page.
 */
export async function listChatMessages(
  groupId: number
): Promise<Result<{ messages: ChatMessageItem[]; isMember: boolean }>> {
  try {
    const { data, error } = await (await requireClient()).rpc("app_chat_messages", { p_group_id: groupId });
    if (error) return failure(humanizeError(error));
    const payload = (data as any) ?? {};
    return {
      success: payload.success !== false,
      messages: (payload.messages ?? []) as ChatMessageItem[],
      isMember: Boolean(payload.isMember),
    };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

export async function communityRoster(groupId: number): Promise<
  Result<{ members: CommunityMemberItem[]; isMember: boolean; myRole: string | null; canModerate: boolean }>
> {
  try {
    const { data, error } = await (await requireClient()).rpc("app_community_roster", { p_group_id: groupId });
    if (error) return failure(humanizeError(error));
    const payload = (data as any) ?? {};
    const members: CommunityMemberItem[] = (payload.members ?? []).map((row: any) => ({
      id: row.id,
      groupId: row.groupId,
      userId: row.userId,
      role: row.role === "moderator" ? "moderator" : "member",
      createdAt: row.createdAt,
      user: {
        id: row.userId,
        name: row.name ?? "Member",
        username: row.username ?? "member",
        avatarUrl: row.avatarUrl ?? null,
        role: "user",
      },
    }));
    return {
      success: payload.success !== false,
      members,
      isMember: Boolean(payload.isMember),
      myRole: payload.myRole ?? null,
      canModerate: Boolean(payload.canModerate),
    };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

/** Start (or reopen) a one-to-one conversation; returns the partner summary. */
export async function startConversation(
  partnerId: number
): Promise<Result<{ conversation: any; partner: User }>> {
  try {
    const client = await requireClient();
    const { data: partner } = await client.from("users").select(USER_COLUMNS).eq("id", partnerId).limit(1);
    if (!partner?.[0]) return failure("Member not found.");
    const result = await callRpc<{ conversation: any }>("dm_start", { partnerId });
    if (!result.success) return result as any;
    return {
      ...result,
      conversation: result.conversation ? camelizeRow(result.conversation) : result.conversation,
      partner: serializeUser(partner[0]),
    };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

export async function listConversations(): Promise<Result<{ conversations: any[] }>> {
  try {
    const client = await requireClient();
    const me = await getCurrentUser();
    if (!me) return failure("You must be signed in.");

    const [{ data: conversations, error }, { data: members }] = await Promise.all([
      client.from("direct_conversations").select("*").order("updated_at", { ascending: false }),
      client.from("users").select(USER_COLUMNS),
    ]);
    if (error) return failure(humanizeError(error));
    const byId = membersById(members ?? []);

    const result: any[] = [];
    for (const raw of camelizeRows<any>(conversations)) {
      const conversation = raw;
      const partnerId =
        conversation.participantOneId === me.id
          ? conversation.participantTwoId
          : conversation.participantOneId;
      const partner = byId.get(partnerId);
      if (!partner) continue;

      const { data: latest } = await client
        .from("direct_messages")
        .select("*")
        .eq("conversation_id", conversation.id)
        .order("created_at", { ascending: false })
        .limit(1);
      // PostgREST returns snake_case rows here; compare against `sender_id`
      // (the previous `senderId` check never matched, so own messages were
      // counted as unread too).
      const { data: unread } = await client
        .from("direct_messages")
        .select("id, sender_id")
        .eq("conversation_id", conversation.id)
        .eq("is_read", false);

      result.push({
        ...conversation,
        partner: serializeUser(partner),
        lastMessage: latest?.[0]?.content ?? null,
        unreadCount: (unread ?? []).filter((message) => message.sender_id !== me.id).length,
      });
    }
    return { success: true, conversations: result };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

export async function listConversationMessages(conversationId: number): Promise<Result<{ messages: any[] }>> {
  try {
    const client = await requireClient();
    const { data, error } = await client
      .from("direct_messages")
      .select("*")
      .eq("conversation_id", conversationId)
      .order("created_at")
      .limit(300);
    if (error) return failure(humanizeError(error));
    await callRpc("dm_mark_read", { conversationId });
    return { success: true, messages: camelizeRows(data) };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

// ---------------------------------------------------------------------------
// Live rooms
// ---------------------------------------------------------------------------

const LIVE_ROOM_COLUMNS =
  "id, host_id, title, description, mode, status, created_at, ended_at, host_name, host_username, host_avatar, viewer_count";

/**
 * The public "Live now" list.
 *
 * Reads go through `app_live_rooms()` (SECURITY DEFINER) rather than joining
 * `live_rooms` and `users` from the browser: the listing has to work for a
 * visitor who is not signed in, and for any member whose direct table read is
 * restricted. The function only returns public room and host columns.
 */
export async function listLiveRooms(): Promise<Result<{ rooms: LiveRoomItem[] }>> {
  try {
    const client = await requireClient();
    const [{ data, error }, me] = await Promise.all([
      client.rpc("app_live_rooms"),
      getCurrentUser(),
    ]);
    if (error) return failure(humanizeError(error));

    let mine = new Set<number>();
    if (me) {
      const { data: joined } = await client
        .from("live_room_participants")
        .select("room_id")
        .eq("user_id", me.id);
      mine = new Set((joined ?? []).map((row: any) => row.room_id));
    }

    const rows = (data ?? []) as Record<string, any>[];
    const rooms = rows.map((row) => ({
      id: row.id,
      hostId: row.host_id,
      title: row.title,
      description: row.description ?? null,
      mode: row.mode === "audio" ? ("audio" as const) : ("video" as const),
      status: row.status === "ended" ? ("ended" as const) : ("live" as const),
      createdAt: row.created_at,
      endedAt: row.ended_at ?? null,
      host: {
        id: row.host_id,
        name: row.host_name,
        username: row.host_username,
        avatarUrl: row.host_avatar ?? null,
      },
      viewerCount: Number(row.viewer_count ?? 0),
      isJoined: mine.has(row.id),
    }));
    return { success: true, rooms };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

/** Host heartbeat: keeps a live room on air and in the public listing. */
export async function heartbeatLiveRoom(roomId: number): Promise<Result> {
  try {
    const { data, error } = await (await requireClient()).rpc("app_live_rpc", {
      p_action: "live_heartbeat",
      p_payload: { roomId },
    });
    if (error) return failure(humanizeError(error));
    const result = (data as Record<string, any>) ?? {};
    return { ...result, success: result.success !== false };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

/** Stop being counted as a participant (viewer leaving, or host closing). */
export async function leaveLiveRoom(roomId: number): Promise<Result> {
  try {
    const { data, error } = await (await requireClient()).rpc("app_live_rpc", {
      p_action: "live_leave",
      p_payload: { roomId },
    });
    if (error) return failure(humanizeError(error));
    const result = (data as Record<string, any>) ?? {};
    return { ...result, success: result.success !== false };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

/** Host closing the room (also clears the participant roster). */
export async function endLiveRoom(roomId: number): Promise<Result> {
  try {
    const { data, error } = await (await requireClient()).rpc("app_live_rpc", {
      p_action: "live_end",
      p_payload: { roomId },
    });
    if (error) return failure(humanizeError(error));
    const result = (data as Record<string, any>) ?? {};
    return { ...result, success: result.success !== false };
  } catch (error) {
    return failure(humanizeError(error));
  }
}

/**
 * ICE servers for a room.
 *
 * A STUN-only configuration cannot connect two peers that are both behind
 * carrier-grade NAT (mobile networks) or a UDP-blocking corporate firewall —
 * the handshake succeeds but media never flows. `NEXT_PUBLIC_TURN_URL` /
 * `NEXT_PUBLIC_TURN_USERNAME` / `NEXT_PUBLIC_TURN_CREDENTIAL` supply a relay for
 * those cases; `NEXT_PUBLIC_TURN_URLS` accepts a comma-separated list.
 */
export function liveIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
  ];
  const urls = (process.env.NEXT_PUBLIC_TURN_URLS ?? process.env.NEXT_PUBLIC_TURN_URL ?? "")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);
  if (urls.length) {
    servers.push({
      urls,
      username: process.env.NEXT_PUBLIC_TURN_USERNAME || undefined,
      credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL || undefined,
    });
  }
  return servers;
}

// ---------------------------------------------------------------------------
// Media uploads (Supabase Storage, bucket `uploads`)
// ---------------------------------------------------------------------------

const MIME_TYPES: Record<string, { extension: string; mediaType: "image" | "video" }> = {
  "image/jpeg": { extension: "jpg", mediaType: "image" },
  "image/png": { extension: "png", mediaType: "image" },
  "image/webp": { extension: "webp", mediaType: "image" },
  "image/gif": { extension: "gif", mediaType: "image" },
  "video/mp4": { extension: "mp4", mediaType: "video" },
  "video/webm": { extension: "webm", mediaType: "video" },
  "video/quicktime": { extension: "mov", mediaType: "video" },
};

export async function uploadMedia(
  file: File
): Promise<Result<{ url: string; mediaType: "image" | "video" }>> {
  const details = MIME_TYPES[file.type];
  if (!details) {
    return failure("Supported uploads: JPG, PNG, WebP, GIF, MP4, WebM, and MOV.");
  }
  const limit = details.mediaType === "image" ? 10 * 1024 * 1024 : 45 * 1024 * 1024;
  if (file.size === 0 || file.size > limit) {
    return failure(`This ${details.mediaType} must be smaller than ${details.mediaType === "image" ? "10" : "45"} MB.`);
  }

  try {
    const client = await requireClient();
    const { data: auth } = await client.auth.getUser();
    if (!auth?.user) return failure("Sign in to upload media.");

    const objectPath = `${auth.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${details.extension}`;
    const { error } = await client.storage
      .from(SUPABASE_UPLOAD_BUCKET)
      .upload(objectPath, file, { cacheControl: "31536000", contentType: file.type, upsert: false });
    if (error) return failure(`Storage upload failed: ${error.message}`);

    const { data } = client.storage.from(SUPABASE_UPLOAD_BUCKET).getPublicUrl(objectPath);
    return { success: true, url: data.publicUrl, mediaType: details.mediaType };
  } catch (error) {
    return failure(humanizeError(error));
  }
}
