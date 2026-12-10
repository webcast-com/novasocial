"use client";

import { useEffect, useRef } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { camelizeRow } from "@/lib/client/api";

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
 */
export function useRealtime(
  userId: number | null | undefined,
  onMessage: (msg: RealtimeMessage) => void
) {
  const handlerRef = useRef(onMessage);
  handlerRef.current = onMessage;

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (userId == null) return;

    const client = getSupabaseBrowserClient();
    if (!client) return;

    const send = (msg: RealtimeMessage) => handlerRef.current({ ...msg, ts: msg.ts ?? Date.now() });
    const row = (value: unknown) => camelizeRow(value);

    const channel = client
      .channel(`novasocial:${userId}`)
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

    return () => {
      void client.removeChannel(channel);
    };
  }, [userId]);
}
