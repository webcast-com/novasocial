import { pgTable, serial, text, integer, boolean, timestamp, uniqueIndex, index } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  username: text("username").notNull().unique(),
  // Supabase Auth identity. Credentials live in auth.users; this column links
  // the auth identity to the application profile (points, tier, role, referrals).
  authUserId: text("auth_user_id").unique(),
  passwordHash: text("password_hash"),
  avatarUrl: text("avatar_url"),
  role: text("role").default("user").notNull(),
  referralCode: text("referral_code").notNull().unique(),
  referredById: integer("referred_by_id"),
  totalPoints: integer("total_points").default(0).notNull(),
  currentLevel: text("current_level").default("Novice").notNull(),
  bio: text("bio"),
  location: text("location"),
  gender: text("gender"),
  currentStreak: integer("current_streak").default(1).notNull(),
  maxStreak: integer("max_streak").default(1).notNull(),
  lastCheckinDate: text("last_checkin_date"),
  equippedBadges: text("equipped_badges").default('["🔥 7-Day Streak", "⭐ Pioneer"]').notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const activityRules = pgTable("activity_rules", {
  id: serial("id").primaryKey(),
  actionType: text("action_type").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  points: integer("points").notNull(),
  dailyCap: integer("daily_cap"),
  iconName: text("icon_name").notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const posts = pgTable("posts", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id).notNull(),
  authorName: text("author_name").notNull(),
  authorUsername: text("author_username").notNull(),
  authorAvatar: text("author_avatar"),
  title: text("title").notNull(),
  content: text("content").notNull(),
  category: text("category").default("General").notNull(),
  sharesCount: integer("shares_count").default(0).notNull(),
  reactionsCount: integer("reactions_count").default(0).notNull(),
  commentsCount: integer("comments_count").default(0).notNull(),
  mediaUrl: text("media_url"),
  mediaType: text("media_type"), // 'image' | 'video' | 'code' | 'poll' | null
  codeSnippet: text("code_snippet"),
  codeLanguage: text("code_language").default("javascript"),
  pollQuestion: text("poll_question"),
  pollOptions: text("poll_options"), // JSON string array e.g. '["Option A", "Option B", "Option C"]'
  pollVotes: text("poll_votes"), // JSON string record e.g. '{"Option A": 12, "Option B": 5}'
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const comments = pgTable("comments", {
  id: serial("id").primaryKey(),
  postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }).notNull(),
  userId: integer("user_id").references(() => users.id).notNull(),
  authorName: text("author_name").notNull(),
  authorUsername: text("author_username").notNull(),
  authorAvatar: text("author_avatar"),
  content: text("content").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const reactions = pgTable(
  "reactions",
  {
    id: serial("id").primaryKey(),
    postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }).notNull(),
    userId: integer("user_id").references(() => users.id).notNull(),
    reactionType: text("reaction_type").default("like").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("reactions_post_user_unique").on(table.postId, table.userId)]
);

// One row per user per poll — enforces one vote per user per poll at the DB level.
export const pollVotes = pgTable(
  "poll_votes",
  {
    id: serial("id").primaryKey(),
    postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }).notNull(),
    userId: integer("user_id").references(() => users.id).notNull(),
    option: text("option").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("poll_votes_post_user_unique").on(table.postId, table.userId)]
);

// Server-side session tokens. Only a SHA-256 hash of the bearer token is stored,
// so a database leak does not expose usable session tokens.
export const sessions = pgTable(
  "sessions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (table) => [index("sessions_user_id_idx").on(table.userId)]
);

export const shares = pgTable("shares", {
  id: serial("id").primaryKey(),
  postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }).notNull(),
  userId: integer("user_id").references(() => users.id).notNull(),
  platform: text("platform").notNull(),
  shareToken: text("share_token"),
  clicksCount: integer("clicks_count").default(1).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const referrals = pgTable("referrals", {
  id: serial("id").primaryKey(),
  referrerId: integer("referrer_id").references(() => users.id).notNull(),
  referredUserId: integer("referred_user_id"),
  referredEmail: text("referred_email").notNull(),
  referredName: text("referred_name"),
  status: text("status").default("pending").notNull(), // 'pending' | 'completed'
  pointsAwarded: integer("points_awarded").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
});

export const activityLogs = pgTable("activity_logs", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id).notNull(),
  activityType: text("activity_type").notNull(), // e.g. post_created, comment_created, reaction_given, post_shared, referral_successful, reward_redeemed
  title: text("title").notNull(),
  description: text("description"),
  pointsChange: integer("points_change").notNull(),
  metadata: text("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const rewards = pgTable("rewards", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  category: text("category").notNull(), // 'swag', 'voucher', 'badge', 'vip'
  costPoints: integer("cost_points").notNull(),
  imageUrl: text("image_url"),
  stock: integer("stock").default(100).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
});

export const userRewards = pgTable("user_rewards", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id).notNull(),
  rewardId: integer("reward_id").references(() => rewards.id).notNull(),
  rewardName: text("reward_name").notNull(),
  pointsSpent: integer("points_spent").notNull(),
  status: text("status").default("fulfilled").notNull(),
  redeemedAt: timestamp("redeemed_at").defaultNow().notNull(),
});

export const chatGroups = pgTable("chat_groups", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  category: text("category").default("General").notNull(), // 'Tech', 'General', 'Ideas', 'Direct'
  isDirect: boolean("is_direct").default(false).notNull(),
  createdById: integer("created_by_id").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const chatMessages = pgTable("chat_messages", {
  id: serial("id").primaryKey(),
  groupId: integer("group_id").references(() => chatGroups.id, { onDelete: "cascade" }).notNull(),
  senderId: integer("sender_id").references(() => users.id).notNull(),
  senderName: text("sender_name").notNull(),
  senderUsername: text("sender_username").notNull(),
  senderAvatar: text("sender_avatar"),
  content: text("content").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const quests = pgTable("quests", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  pointsReward: integer("points_reward").notNull(),
  targetAction: text("target_action").notNull(), // e.g. 'comment_created', 'post_shared', 'daily_login', 'reaction_given'
  targetCount: integer("target_count").default(1).notNull(),
  frequency: text("frequency").default("daily").notNull(), // 'daily' | 'weekly'
  iconName: text("icon_name").notNull(),
  isActive: boolean("is_active").default(true).notNull(),
});

export const userQuestProgress = pgTable("user_quest_progress", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id).notNull(),
  questId: integer("quest_id").references(() => quests.id).notNull(),
  currentCount: integer("current_count").default(0).notNull(),
  isCompleted: boolean("is_completed").default(false).notNull(),
  isClaimed: boolean("is_claimed").default(false).notNull(),
  completedAt: timestamp("completed_at"),
  dateKey: text("date_key").notNull(), // e.g. '2026-03-30'
});

export const flashEvents = pgTable("flash_events", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  multiplier: integer("multiplier").default(2).notNull(), // 2x or 3x
  isActive: boolean("is_active").default(false).notNull(),
  bannerText: text("banner_text"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const notifications = pgTable("notifications", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id).notNull(), // recipient
  type: text("type").notNull(), // 'reaction' | 'comment' | 'dm' | 'referral' | 'points' | 'levelup' | 'quest' | 'system'
  title: text("title").notNull(),
  message: text("message").notNull(),
  actorId: integer("actor_id"), // who triggered it (optional)
  actorName: text("actor_name"),
  actorAvatar: text("actor_avatar"),
  entityId: integer("entity_id"), // related post/group/etc id (optional)
  iconEmoji: text("icon_emoji").default("🔔"),
  isRead: boolean("is_read").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Product-feedback pipeline. Ideas are deliberately separate from social posts:
// they have a lifecycle that admins can manage and a one-vote-per-member signal
// that can drive a transparent public roadmap.
export const ideas = pgTable(
  "ideas",
  {
    id: serial("id").primaryKey(),
    authorId: integer("author_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    authorName: text("author_name").notNull(),
    authorUsername: text("author_username").notNull(),
    authorAvatar: text("author_avatar"),
    title: text("title").notNull(),
    description: text("description").notNull(),
    category: text("category").default("Product").notNull(),
    status: text("status").default("open").notNull(), // open | planned | in_progress | shipped | declined
    impact: text("impact").default("medium").notNull(), // low | medium | high
    voteCount: integer("vote_count").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("ideas_status_idx").on(table.status),
    index("ideas_category_idx").on(table.category),
    index("ideas_author_id_idx").on(table.authorId),
  ]
);

export const ideaVotes = pgTable(
  "idea_votes",
  {
    id: serial("id").primaryKey(),
    ideaId: integer("idea_id").references(() => ideas.id, { onDelete: "cascade" }).notNull(),
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("idea_votes_idea_user_unique").on(table.ideaId, table.userId),
    index("idea_votes_user_id_idx").on(table.userId),
  ]
);

// Social graph and private saves. These actions intentionally carry no points:
// people should follow creators and save useful posts because they are valuable,
// not because they can be farmed for rewards.
export const userFollows = pgTable(
  "user_follows",
  {
    id: serial("id").primaryKey(),
    followerId: integer("follower_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    followedId: integer("followed_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("user_follows_follower_followed_unique").on(table.followerId, table.followedId),
    index("user_follows_follower_id_idx").on(table.followerId),
    index("user_follows_followed_id_idx").on(table.followedId),
  ]
);

export const savedPosts = pgTable(
  "saved_posts",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("saved_posts_user_post_unique").on(table.userId, table.postId),
    index("saved_posts_user_id_idx").on(table.userId),
  ]
);

// Explicit membership makes community moderation auditable and lets a channel
// distinguish its moderators from regular members.
export const communityMemberships = pgTable(
  "community_memberships",
  {
    id: serial("id").primaryKey(),
    groupId: integer("group_id").references(() => chatGroups.id, { onDelete: "cascade" }).notNull(),
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    role: text("role").default("member").notNull(), // member | moderator
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("community_memberships_group_user_unique").on(table.groupId, table.userId),
    index("community_memberships_group_id_idx").on(table.groupId),
    index("community_memberships_user_id_idx").on(table.userId),
  ]
);

// One-to-one conversations use sorted participant columns so the same two
// accounts can never accidentally create duplicate private threads.
export const directConversations = pgTable(
  "direct_conversations",
  {
    id: serial("id").primaryKey(),
    participantOneId: integer("participant_one_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    participantTwoId: integer("participant_two_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("direct_conversations_participants_unique").on(table.participantOneId, table.participantTwoId),
    index("direct_conversations_participant_one_idx").on(table.participantOneId),
    index("direct_conversations_participant_two_idx").on(table.participantTwoId),
  ]
);

export const directMessages = pgTable(
  "direct_messages",
  {
    id: serial("id").primaryKey(),
    conversationId: integer("conversation_id").references(() => directConversations.id, { onDelete: "cascade" }).notNull(),
    senderId: integer("sender_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    content: text("content").notNull(),
    isRead: boolean("is_read").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("direct_messages_conversation_idx").on(table.conversationId)]
);

// Live rooms persist room state and participation. Browser media travels over
// WebRTC; SSE is used only as the authenticated signaling channel.
export const liveRooms = pgTable(
  "live_rooms",
  {
    id: serial("id").primaryKey(),
    hostId: integer("host_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    title: text("title").notNull(),
    description: text("description"),
    mode: text("mode").default("video").notNull(), // video | audio
    status: text("status").default("live").notNull(), // live | ended
    createdAt: timestamp("created_at").defaultNow().notNull(),
    endedAt: timestamp("ended_at"),
  },
  (table) => [index("live_rooms_status_created_idx").on(table.status, table.createdAt)]
);

export const liveRoomParticipants = pgTable(
  "live_room_participants",
  {
    id: serial("id").primaryKey(),
    roomId: integer("room_id").references(() => liveRooms.id, { onDelete: "cascade" }).notNull(),
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
    role: text("role").default("viewer").notNull(), // host | viewer | moderator
    joinedAt: timestamp("joined_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("live_room_participants_room_user_unique").on(table.roomId, table.userId),
    index("live_room_participants_room_id_idx").on(table.roomId),
  ]
);
