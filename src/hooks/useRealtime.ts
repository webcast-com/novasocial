"use client";

import { useEffect, useRef } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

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

    const channel = client
      .channel(`novasocial:${userId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "posts" },
        (payload: any) => send({ type: "new_post", payload: { post: payload.new } })
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications" },
        (payload: any) => {
          if (payload.new?.userId !== userId) return;
          send({
            type: "notification",
            payload: {
              ...payload.new,
              iconEmoji: payload.new?.iconEmoji ?? "🔔",
            },
          });
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "notifications" },
        (payload: any) => {
          if (payload.new?.userId !== userId) return;
          send({ type: "notification", payload: payload.new });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "activity_logs" },
        (payload: any) => {
          const row: any = payload.new ?? payload.old ?? {};
          if (row.userId === userId) {
            send({ type: "points_update", payload: { userId: row.userId, log: row } });
          }
          send({ type: "leaderboard_update", payload: { userId: row.userId } });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "flash_events" },
        (payload: any) => send({ type: "flash_event", payload: { event: payload.new ?? payload.old } })
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "ideas" },
        (payload: any) => send({ type: "idea_update", payload: { idea: payload.new ?? payload.old } })
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "reactions" },
        (payload: any) => send({ type: "poll_update", payload: { scope: "reaction", row: payload.new } })
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "chat_messages" },
        (payload: any) => send({ type: "chat_message", payload: { message: payload.new } })
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "direct_messages" },
        (payload: any) => send({ type: "direct_message", payload: { message: payload.new } })
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "live_rooms" },
        (payload: any) => send({ type: "live_room", payload: { room: payload.new ?? payload.old } })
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
