"use client";

import { useEffect, useRef } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { camelizeRow } from "@/lib/client/rows";

export interface RealtimeMessage {
  type:
    | "notification"
    | "chat_message"
    | "points_update"
    | "new_post"
    | "poll_update"
    | "leaderboard_update"
    | "flash_event"
    | "idea_update"
    | "direct_message"
    | "live_signal"
    | "live_room"
    | "presence";
  payload: any;
  targetUserId?: number | null;
  ts?: number;
}

export type RealtimeHandler = (msg: RealtimeMessage) => void;

/**
 * One physical Supabase channel per user, shared by every hook instance.
 *
 * `client.channel(topic)` dedupes by topic: once `realtime:novasocial:<id>`
 * exists it is returned as-is, and `channel.on('postgres_changes', …)` on a
 * channel that already joined throws
 * "cannot add `postgres_changes` callbacks … after `subscribe()`".
 * Supabase would also silently drop a duplicate binding even without the
 * throw, because the server collapses identical filters.
 *
 * The app mounts several `useRealtime` callers for the same user at once
 * (AppProvider plus the messages / live / chat views), so only the FIRST
 * registration may touch the channel: it creates it, binds every
 * `postgres_changes` filter and subscribes. Later registrations just add a
 * plain JS handler to the fan-out registry below, which the single channel
 * dispatches to — no new bindings, no crash.
 */
interface TopicEntry {
  handlers: Set<RealtimeHandler>;
  dispose: () => void;
}

const topics = new Map<number, TopicEntry>();

/**
 * Forget every channel on `topic` synchronously, then tear it down.
 *
 * `client.removeChannel()` only drops the channel from the client's list
 * after its ASYNC `unsubscribe()` resolves with `ok` — and a leave that never
 * acks (socket still connecting, join in flight) keeps the channel in the
 * list indefinitely. Until then `client.channel(topic)` hands the joined
 * channel straight back to the next caller, whose `.on()` then throws
 * "cannot add `postgres_changes` callbacks … after `subscribe()`". React
 * Strict Mode runs effect cleanup → re-effect synchronously, landing exactly
 * in that window, so the list purge must be synchronous; `removeChannel`
 * still performs the socket-side leave.
 */
function forgetTopic(client: SupabaseClient, topic: string): void {
  // RealtimeClient prefixes topics with `realtime:` inside its channel list.
  const prefixed = `realtime:${topic}`;
  const channels = client.realtime.channels;
  const stale = channels.filter((c) => c.topic === prefixed || c.topic === topic);
  if (stale.length === 0) return;
  client.realtime.channels = channels.filter((c) => !stale.includes(c));
  for (const channel of stale) void client.removeChannel(channel);
}

function ensureTopic(userId: number, client: SupabaseClient): TopicEntry {
  const existing = topics.get(userId);
  if (existing) return existing;

  const topic = `novasocial:${userId}`;
  // With an empty registry, any channel already on this topic is residue (a
  // teardown whose async removal never finished, or a reset module registry).
  // Rebinding it would throw, so forget it and build a fresh one.
  forgetTopic(client, topic);

  const entry: TopicEntry = { handlers: new Set(), dispose: () => {} };

  const dispatch = (msg: RealtimeMessage) => {
    // Copy first: a handler can unregister others (unmount) while running.
    for (const handler of Array.from(entry.handlers)) {
      try {
        handler(msg);
      } catch (err) {
        console.error("realtime handler error:", err);
      }
    }
  };
  const send = (msg: RealtimeMessage) => dispatch({ ...msg, ts: msg.ts ?? Date.now() });
  const row = (value: unknown) => camelizeRow(value);

  client
    .channel(topic)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "posts" },
      (payload: any) => send({ type: "new_post", payload: { post: row(payload.new) } })
    )
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "notifications" },
      (payload: any) => {
        const notification = row(payload.new);
        if (notification?.userId !== userId) return;
        send({
          type: "notification",
          payload: {
            ...notification,
            iconEmoji: notification?.iconEmoji ?? "🔔",
          },
        });
      }
    )
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "notifications" },
      (payload: any) => {
        const notification = row(payload.new);
        if (notification?.userId !== userId) return;
        send({ type: "notification", payload: notification });
      }
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "activity_logs" },
      (payload: any) => {
        const log: any = row(payload.new ?? payload.old ?? {});
        if (log.userId === userId) {
          send({ type: "points_update", payload: { userId: log.userId, log } });
        }
        send({ type: "leaderboard_update", payload: { userId: log.userId } });
      }
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "flash_events" },
      (payload: any) => send({ type: "flash_event", payload: { event: row(payload.new ?? payload.old) } })
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "ideas" },
      (payload: any) => send({ type: "idea_update", payload: { idea: row(payload.new ?? payload.old) } })
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "reactions" },
      (payload: any) => send({ type: "poll_update", payload: { scope: "reaction", row: row(payload.new) } })
    )
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "chat_messages" },
      (payload: any) => send({ type: "chat_message", payload: { message: row(payload.new) } })
    )
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "direct_messages" },
      (payload: any) => send({ type: "direct_message", payload: { message: row(payload.new) } })
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "live_rooms" },
      (payload: any) => send({ type: "live_room", payload: { room: row(payload.new ?? payload.old) } })
    )
    .subscribe((status: string) => {
      if (status === "SUBSCRIBED") {
        send({ type: "presence", payload: { status: "connected", userId } });
      }
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        send({ type: "presence", payload: { status: "reconnecting", userId } });
      }
    });

  entry.dispose = () => {
    topics.delete(userId);
    // Synchronous purge (see forgetTopic): a plain removeChannel() would
    // leave the joined channel in client.channels until its async leave
    // resolves, and the next registration would rebind it and throw.
    forgetTopic(client, topic);
  };
  topics.set(userId, entry);
  return entry;
}

/**
 * Registers `handler` on the shared channel for `userId`; returns the
 * unregister function. Safe to call any number of times for the same user —
 * only the first call creates and subscribes the Supabase channel, later
 * calls only join the fan-out registry.
 */
export function registerRealtimeHandler(
  userId: number,
  client: SupabaseClient,
  handler: RealtimeHandler
): () => void {
  const entry = ensureTopic(userId, client);
  entry.handlers.add(handler);
  return () => {
    const current = topics.get(userId);
    if (!current) return;
    current.handlers.delete(handler);
    if (current.handlers.size === 0) current.dispose();
  };
}

/**
 * Subscribes to the Supabase Realtime publication for this deployment.
 *
 * Postgres changes are translated into the same message vocabulary the app used
 * with the old server-sent-events stream, using column-level decisions (for
 * example a notification row becomes a `notification` event only for its owner).
 *
 * `postgres_changes` delivers raw database rows (snake_case). Every consumer
 * expects the camelCase shapes used everywhere else in the app, so rows are
 * normalised here — otherwise `userId`/`createdAt` lookups silently miss and
 * date formatting crashes on `undefined`.
 *
 * Multiple components may call this hook for the same user simultaneously;
 * they share one channel (see `registerRealtimeHandler`).
 */
export function useRealtime(
  userId: number | null | undefined,
  onMessage: (msg: RealtimeMessage) => void
) {
  const handlerRef = useRef(onMessage);

  // Keep the latest callback without mutating a ref during render. The
  // subscription itself remains stable for the lifetime of this user ID.
  useEffect(() => {
    handlerRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    if (userId == null) return;
    let cancelled = false;
    let unregister: (() => void) | undefined;

    // The SDK is a separate async chunk. Do not register a handler after this
    // effect has been cleaned up (for example, during Strict Mode remounting
    // or a rapid account change).
    void getSupabaseBrowserClient()
      .then((client) => {
        if (cancelled || !client) return;
        // One stable wrapper per hook instance so unregistration removes exactly
        // what this effect added, while every dispatch still sees the latest
        // `onMessage` closure.
        unregister = registerRealtimeHandler(userId, client, (msg) => handlerRef.current(msg));
      })
      .catch((error: unknown) => {
        if (!cancelled) console.error("Realtime subscription error:", error);
      });

    return () => {
      cancelled = true;
      unregister?.();
    };
  }, [userId]);
}
