"use client";

import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from "react";
import { usePathname } from "next/navigation";
import { User, PostItem } from "@/types";
import { RewardToastData } from "@/components/NotificationToast";
import { useRealtime, RealtimeMessage } from "@/hooks/useRealtime";
import {
  activeFlashEvent,
  callRpc,
  getCurrentUser,
  listUsers,
  loadPost,
  loadPosts,
  signOut,
} from "@/lib/client/api";

function safeJson<T>(value: unknown, fallback: T): T {
  try {
    return typeof value === "string" ? (JSON.parse(value) as T) : ((value as T) ?? fallback);
  } catch {
    return fallback;
  }
}

interface AppState {
  /** True while the first visit bootstraps (RPC seed + session + feed data). */
  loading: boolean;
  currentUser: User | null;
  allUsers: User[];
  posts: PostItem[];
  toasts: RewardToastData[];
  activeEvent: any;
  isLive: boolean;
  notificationSignal: number;
  ideaSignal: number;
  addToast: (message: string, pointsAwarded?: number, isError?: boolean, leveledUp?: boolean, newLevel?: string) => void;
  dismissToast: (id: number) => void;
  fetchUsers: (keepCurrentId?: number) => Promise<void>;
  fetchPosts: () => Promise<void>;
  appendUser: (user: User) => void;
  handleReward: (rewardData: any) => void;
  handleAuthenticated: (user: User) => Promise<void>;
  handleLogout: () => Promise<void>;
}

const AppContext = createContext<AppState | null>(null);

/**
 * App-wide client state shared by every real page under the `(app)` route
 * group: session, member list, feed posts, toasts, flash events and the
 * realtime subscription. This used to live in the single `Home` component
 * while views were switched by an `activeTab` state; the views are now
 * separate routes, so the state moved here to survive navigation.
 */
export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within <AppProvider>");
  return ctx;
}

export default function AppProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [toasts, setToasts] = useState<RewardToastData[]>([]);
  const [activeEvent, setActiveEvent] = useState<any>(null);
  const [notificationSignal, setNotificationSignal] = useState(0);
  const [ideaSignal, setIdeaSignal] = useState(0);
  const [isLive, setIsLive] = useState(false);

  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  const currentUserRef = useRef<User | null>(currentUser);

  useEffect(() => {
    pathnameRef.current = pathname;
    currentUserRef.current = currentUser;
  }, [pathname, currentUser]);

  const addToast = useCallback((message: string, pointsAwarded?: number, isError = false, leveledUp = false, newLevel = "") => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [
      ...prev,
      {
        id,
        message,
        pointsAwarded,
        type: isError ? "error" : "success",
        leveledUp,
        newLevel,
      },
    ]);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const fetchUsers = useCallback(async (keepCurrentId?: number) => {
    const data = await listUsers();
    if (data.success) {
      const uList = data.users;
      setAllUsers(uList);
      if (keepCurrentId) {
        const updatedCurr = uList.find((u: User) => u.id === keepCurrentId);
        if (updatedCurr) setCurrentUser((prev) => (prev ? updatedCurr : prev));
      }
    }
  }, []);

  // Refresh the signed-in user from the authoritative session.
  const fetchMe = useCallback(async (): Promise<User | null> => {
    const user = await getCurrentUser();
    setCurrentUser(user);
    return user;
  }, []);

  const fetchPosts = useCallback(async () => {
    const data = await loadPosts();
    if (data.success) setPosts(data.posts);
  }, []);

  const fetchActiveEvent = useCallback(async () => {
    setActiveEvent(await activeFlashEvent());
  }, []);

  const bootstrapAndInit = useCallback(async () => {
    setLoading(true);
    // The export is static: if Supabase is unreachable or slow, the page must
    // still render (the sign-in screen works offline). `finally` clears the
    // boot skeleton in every case, including a request that never settles.
    try {
      // Seeds an EMPTY database on first run (a no-op for every later visit).
      await callRpc("bootstrap");
      const me = await fetchMe();

      await Promise.all([fetchUsers(me?.id), fetchPosts(), fetchActiveEvent()]);
    } catch (err) {
      console.error("Bootstrap init error:", err);
      addToast("Error connecting to database services", undefined, true);
    } finally {
      setLoading(false);
    }
  }, [addToast, fetchMe, fetchUsers, fetchPosts, fetchActiveEvent]);

  useEffect(() => {
    // Belt and braces: never let a hung request leave the boot skeleton up.
    const failsafe = window.setTimeout(() => setLoading(false), 12_000);
    // Defer the initial state update until after the effect has committed.
    void Promise.resolve().then(bootstrapAndInit);
    return () => window.clearTimeout(failsafe);
  }, [bootstrapAndInit]);

  const handleAuthenticated = async (user: User) => {
    setLoading(true);
    setCurrentUser(user);
    try {
      await Promise.all([fetchUsers(user.id), fetchPosts(), fetchActiveEvent()]);
      addToast(`Welcome, ${user.name}! You're signed in as @${user.username}.`);
    } catch (err) {
      console.error("Post-auth init error:", err);
      addToast("Signed in, but some data failed to load.", undefined, true);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await signOut();
    setCurrentUser(null);
    addToast("You have been signed out. See you soon! 👋");
  };

  const appendUser = (user: User) => {
    setAllUsers((prev) => (prev.some((u) => u.id === user.id) ? prev : [...prev, user]));
  };

  const handleReward = (rewardData: any) => {
    if (!rewardData) return;
    const { pointsAwarded, message, leveledUp, newLevel } = rewardData;
    if (currentUser) {
      fetchUsers(currentUser.id);
      fetchMe();
    }
    fetchActiveEvent();
    addToast(
      message || `You earned +${pointsAwarded} points!`,
      pointsAwarded,
      false,
      leveledUp,
      leveledUp ? newLevel : undefined
    );
  };

  const handleRealtimeMessage = (msg: RealtimeMessage) => {
    const cu = currentUserRef.current;
    const onFeed = pathnameRef.current === "/" || pathnameRef.current === "";
    switch (msg.type) {
      case "presence":
        if (msg.payload?.status === "connected") setIsLive(true);
        break;
      case "notification":
        setNotificationSignal((n) => n + 1);
        if (msg.payload?.title) addToast(`${msg.payload.iconEmoji || "🔔"} ${msg.payload.message || msg.payload.title}`);
        break;
      case "points_update":
        if (cu && msg.payload?.userId === cu.id) {
          fetchUsers(cu.id);
          fetchMe();
        }
        break;
      case "new_post":
        if (msg.payload?.post) {
          const incoming = msg.payload.post;
          if (cu && incoming.userId === cu.id) {
            // Our own post already came back from the RPC with a reward toast.
            fetchPosts();
            break;
          }
          setPosts((prev) => {
            if (prev.some((p) => p.id === incoming.id)) return prev;
            const optimistic = {
              ...incoming,
              commentsList: [],
              reactionsList: [],
              reactionsBreakdown: {},
              reactedUserIds: [],
              pollOptions: incoming.pollOptions ? safeJson(incoming.pollOptions, []) : undefined,
              pollVotes: incoming.pollVotes ? safeJson(incoming.pollVotes, {}) : undefined,
            };
            void loadPost(incoming.id).then((full) => {
              if (!full) return;
              setPosts((current) => current.map((post) => (post.id === full.id ? full : post)));
            });
            return [optimistic, ...prev];
          });
        }
        break;
      case "poll_update":
        if (onFeed) fetchPosts();
        break;
      case "leaderboard_update":
        fetchUsers(cu?.id);
        break;
      case "flash_event":
        fetchActiveEvent();
        break;
      case "idea_update":
        setIdeaSignal((signal) => signal + 1);
        break;
      default:
        break;
    }
  };

  useRealtime(currentUser?.id, handleRealtimeMessage);

  const value: AppState = {
    loading,
    currentUser,
    allUsers,
    posts,
    toasts,
    activeEvent,
    isLive,
    notificationSignal,
    ideaSignal,
    addToast,
    dismissToast,
    fetchUsers,
    fetchPosts,
    appendUser,
    handleReward,
    handleAuthenticated,
    handleLogout,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
