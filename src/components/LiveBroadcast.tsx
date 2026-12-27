"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { LiveRoomItem, User } from "@/types";
import {
  AudioLines,
  Camera,
  Mic,
  PhoneOff,
  Play,
  Radio,
  RefreshCw,
} from "lucide-react";
import { useRealtime } from "@/hooks/useRealtime";
import {
  callRpc,
  endLiveRoom,
  heartbeatLiveRoom,
  leaveLiveRoom,
  listLiveRooms,
  liveIceServers,
  supabase,
} from "@/lib/client/api";

interface Props {
  currentUser: User | null;
  onShowToast: (message: string, points?: number, error?: boolean) => void;
}

type Signal = {
  type: "viewer_ready" | "offer" | "answer" | "candidate";
  fromUserId: number;
  /** Set by the host's answer so the viewer can render it right away. */
  mode?: "video" | "audio";
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
};

type Presence = {
  userId: number;
  role: "host" | "viewer";
  mode: "video" | "audio";
};

/** How often the host refreshes the room lease while it is on air. */
const HEARTBEAT_MS = 15_000;
/** How often the "Live now" list refreshes while the page is open. */
const ROOM_POLL_MS = 20_000;
/** How long the host's presence must be gone before the viewer gives up. */
const HOST_GONE_MS = 10_000;

/**
 * Browser-to-browser live rooms.
 *
 * Media never touches a server: video/audio flows over WebRTC and the SDP/ICE
 * handshake is exchanged on a Supabase Realtime *broadcast* channel that is
 * scoped to the room. Presence on the same channel tells the host who is in the
 * room — that is what makes a viewer reachable when it joins late, refreshes, or
 * reconnects after a network drop. Room lifecycle (start/join/end) is a database
 * RPC, and the host's heartbeat keeps a crashed room from looking live forever.
 */
export default function LiveBroadcast({ currentUser, onShowToast }: Props) {
  const [rooms, setRooms] = useState<LiveRoomItem[]>([]);
  const [activeRoom, setActiveRoom] = useState<LiveRoomItem | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [mode, setMode] = useState<"video" | "audio">("video");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [starting, setStarting] = useState(false);
  const [showStart, setShowStart] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [viewers, setViewers] = useState(0);

  const localVideo = useRef<HTMLVideoElement>(null);
  // Viewers render either a <video> or an <audio> element depending on the
  // room mode, so each gets its own ref; whichever mounts receives the stream.
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const remoteAudio = useRef<HTMLAudioElement>(null);
  const peers = useRef(new Map<number, RTCPeerConnection>());
  // ICE candidates that arrive before the remote SDP is set must wait:
  // `addIceCandidate` before `setRemoteDescription` throws and kills the call.
  const pendingCandidates = useRef(new Map<number, RTCIceCandidateInit[]>());
  // An offer in progress, so a presence sync cannot re-ask while answering.
  const pendingOffer = useRef(false);
  // The host's presence vanished — wait a moment before ending the session.
  const hostGoneTimer = useRef<number | null>(null);
  // Offers in flight, so a presence sync cannot start a second negotiation.
  const negotiating = useRef(new Set<number>());
  const signalChannel = useRef<RealtimeChannel | null>(null);
  const clientRef = useRef<SupabaseClient | null>(null);
  // Invalidates an async channel open when a room is closed or retried.
  const signalChannelRequest = useRef(0);
  const localStreamRef = useRef<MediaStream | null>(null);
  const roomRef = useRef<LiveRoomItem | null>(null);
  const isHostRef = useRef(false);

  useEffect(() => {
    localStreamRef.current = localStream;
    if (localVideo.current) localVideo.current.srcObject = localStream;
  }, [localStream]);
  useEffect(() => {
    roomRef.current = activeRoom;
  }, [activeRoom]);
  useEffect(() => {
    if (remoteVideo.current) remoteVideo.current.srcObject = remoteStream;
    if (remoteAudio.current) remoteAudio.current.srcObject = remoteStream;
  }, [remoteStream]);

  const loadRooms = useCallback(async () => {
    const data = await listLiveRooms();
    if (data.success) setRooms(data.rooms);
  }, []);

  // The listing is public, so it loads before sign-in too — and keeps polling
  // so a broadcast that starts (or dies) shows up without a manual refresh.
  useEffect(() => {
    const first = window.setTimeout(() => void loadRooms(), 0);
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadRooms();
    }, ROOM_POLL_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [loadRooms]);

  const sendSignal = useCallback(
    (targetUserId: number, signal: Omit<Signal, "fromUserId">) => {
      if (!signalChannel.current || !currentUser) return;
      void signalChannel.current.send({
        type: "broadcast",
        event: "signal",
        payload: { ...signal, fromUserId: currentUser.id, toUserId: targetUserId },
      });
    },
    [currentUser]
  );

  const closePeer = useCallback((targetId: number) => {
    const peer = peers.current.get(targetId);
    if (peer) {
      peer.onicecandidate = null;
      peer.ontrack = null;
      peer.onconnectionstatechange = null;
      peer.close();
      peers.current.delete(targetId);
    }
    pendingCandidates.current.delete(targetId);
    negotiating.current.delete(targetId);
  }, []);

  const configurePeer = useCallback(
    (targetId: number, stream?: MediaStream) => {
      closePeer(targetId);
      const peer = new RTCPeerConnection({ iceServers: liveIceServers() });
      peers.current.set(targetId, peer);
      if (stream) stream.getTracks().forEach((track) => peer.addTrack(track, stream));
      peer.onicecandidate = (event) => {
        if (event.candidate)
          sendSignal(targetId, { type: "candidate", candidate: event.candidate.toJSON() });
      };
      peer.ontrack = (event) => {
        setRemoteStream(event.streams[0]);
        setConnecting(false);
      };
      peer.onconnectionstatechange = () => {
        const state = peer.connectionState;
        if (state === "connected") {
          setConnecting(false);
          return;
        }
        // A dropped connection (mobile network change, laptop sleep, Wi-Fi
        // hand-off) used to leave the viewer on "connecting" forever. Tear the
        // peer down; the presence sync then renegotiates from scratch.
        if (state === "failed" || state === "closed") {
          closePeer(targetId);
          if (!isHostRef.current) setConnecting(true);
        }
      };
      return peer;
    },
    [closePeer, sendSignal]
  );

  const offerViewer = useCallback(
    async (viewerId: number) => {
      const stream = localStreamRef.current;
      if (!stream || negotiating.current.has(viewerId)) return;
      negotiating.current.add(viewerId);
      try {
        const peer = configurePeer(viewerId, stream);
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        sendSignal(viewerId, { type: "offer", sdp: offer });
      } catch {
        closePeer(viewerId);
      } finally {
        negotiating.current.delete(viewerId);
      }
    },
    [closePeer, configurePeer, sendSignal]
  );

  /** Apply any ICE candidates that arrived before the remote SDP was set. */
  const flushCandidates = useCallback(async (targetId: number, peer: RTCPeerConnection) => {
    const queued = pendingCandidates.current.get(targetId) ?? [];
    pendingCandidates.current.delete(targetId);
    for (const candidate of queued) {
      try {
        await peer.addIceCandidate(candidate);
      } catch {
        /* a stale candidate must not kill the connection */
      }
    }
  }, []);

  /** Viewer side of the handshake, replayed if the offer arrived early. */
  const answerOffer = useCallback(
    async (from: number, sdp: RTCSessionDescriptionInit, roomMode: "video" | "audio") => {
      const peer = configurePeer(from);
      await peer.setRemoteDescription(sdp);
      await flushCandidates(from, peer);
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      sendSignal(from, { type: "answer", sdp: answer, mode: roomMode });
      setConnecting(false);
    },
    [configurePeer, flushCandidates, sendSignal]
  );

  const stopSignalChannel = useCallback(() => {
    signalChannelRequest.current += 1;
    const channel = signalChannel.current;
    signalChannel.current = null;
    if (!channel) return;

    // A channel can only exist after its client has loaded, so normally this
    // removal stays synchronous. The fallback covers a module reset during
    // Fast Refresh without leaving an unhandled promise.
    if (clientRef.current) {
      void clientRef.current.removeChannel(channel);
    } else {
      void supabase()
        .then((client) => client?.removeChannel(channel))
        .catch(() => undefined);
    }
  }, []);

  const stopLocal = useCallback(() => {
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    Array.from(peers.current.keys()).forEach(closePeer);
    peers.current.clear();
    pendingCandidates.current.clear();
    pendingOffer.current = false;
    negotiating.current.clear();
    if (hostGoneTimer.current) {
      window.clearTimeout(hostGoneTimer.current);
      hostGoneTimer.current = null;
    }
    if (localVideo.current) localVideo.current.srcObject = null;
    if (remoteVideo.current) remoteVideo.current.srcObject = null;
    if (remoteAudio.current) remoteAudio.current.srcObject = null;
    stopSignalChannel();
    setLocalStream(null);
    setRemoteStream(null);
    setActiveRoom(null);
    setConnecting(false);
    setViewers(0);
  }, [closePeer, stopSignalChannel]);

  /** Which peers does presence say should already have a connection? */
  const presencePeers = (channel: RealtimeChannel): Presence[] => {
    const state = channel.presenceState<Presence>();
    return Object.values(state).flatMap((entries) => entries.map((entry) => entry as unknown as Presence));
  };

  /** Join the room's broadcast channel and wire up the signalling protocol. */
  const openSignalChannel = useCallback(
    async (room: LiveRoomItem, isHost: boolean) => {
      const request = ++signalChannelRequest.current;
      const user = currentUser;
      if (!user) return;
      const client = await supabase().catch(() => null);
      if (!client || request !== signalChannelRequest.current) return;

      clientRef.current = client;
      const previous = signalChannel.current;
      signalChannel.current = null;
      if (previous) void client.removeChannel(previous);
      isHostRef.current = isHost;
      setConnecting(!isHost);

      const channel = client
        .channel(`live-room:${room.id}`, {
          config: {
            broadcast: { self: false },
            presence: { key: String(user.id) },
          },
        })
        .on("broadcast", { event: "signal" }, ({ payload }: { payload: Signal & { toUserId?: number } }) => {
          if (!payload || payload.fromUserId === user.id) return;
          if (payload.toUserId && payload.toUserId !== user.id) return;
          const from = payload.fromUserId;

          if (payload.type === "viewer_ready") {
            if (isHost) void offerViewer(from);
            return;
          }

          const handle = async () => {
            let peer = peers.current.get(from);
            if (payload.type === "offer") {
              // The host offers after this viewer's channel is subscribed, so
              // the offer always has somewhere to be answered.
              pendingOffer.current = true;
              try {
                await answerOffer(from, payload.sdp!, roomRef.current?.mode ?? "video");
              } finally {
                pendingOffer.current = false;
              }
            } else if (payload.type === "answer" && peer) {
              await peer.setRemoteDescription(payload.sdp!);
              await flushCandidates(from, peer);
            } else if (payload.type === "candidate") {
              if (peer && peer.remoteDescription) {
                await peer.addIceCandidate(payload.candidate!);
              } else {
                // SDP not set yet — buffer and flush once it is.
                const queued = pendingCandidates.current.get(from) ?? [];
                queued.push(payload.candidate!);
                pendingCandidates.current.set(from, queued);
              }
            }
          };
          void handle().catch(() =>
            onShowToast("Live connection could not be established.", undefined, true)
          );
        })
        .on("presence", { event: "sync" }, () => {
          const present = presencePeers(channel);
          const hosts = present.filter((entry) => entry.role === "host");
          const audience = present.filter((entry) => entry.role === "viewer");
          setViewers(Math.max(audience.length, 0) + (isHost ? 1 : 0));

          if (isHost) {
            // Offer to anyone in the room without a connection. This covers
            // late joiners, viewers that refreshed, and viewers that lost their
            // peer when the network changed.
            for (const viewer of audience) {
              if (viewer.userId === user.id) continue;
              if (!peers.current.has(viewer.userId)) void offerViewer(viewer.userId);
            }
            for (const id of Array.from(peers.current.keys())) {
              if (!audience.some((entry) => entry.userId === id)) closePeer(id);
            }
          } else if (hosts.length) {
            if (hostGoneTimer.current) {
              window.clearTimeout(hostGoneTimer.current);
              hostGoneTimer.current = null;
            }
            const host = hosts[0];
            const peer = peers.current.get(host.userId);
            if (!peer || peer.connectionState === "failed" || peer.connectionState === "closed") {
              // Ask the host for a fresh offer; it is idempotent on their side.
              if (!negotiating.current.has(host.userId) && !pendingOffer.current) {
                sendSignal(host.userId, { type: "viewer_ready" });
              }
            }
          } else if (!isHost && hostGoneTimer.current === null) {
            // The host's presence vanished. A single empty sync happens while
            // the socket is still settling, so give it a grace period before
            // concluding the broadcast is over.
            hostGoneTimer.current = window.setTimeout(() => {
              hostGoneTimer.current = null;
              onShowToast("The host left this broadcast.");
              stopLocal();
              void loadRooms();
            }, HOST_GONE_MS);
          }
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            void channel.track({ userId: user.id, role: isHost ? "host" : "viewer", mode: room.mode });
            if (!isHost) sendSignal(room.hostId, { type: "viewer_ready" });
            return;
          }
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            setConnecting(true);
          }
        });

      signalChannel.current = channel;
    },
    [
      answerOffer,
      closePeer,
      currentUser,
      flushCandidates,
      loadRooms,
      offerViewer,
      onShowToast,
      sendSignal,
      stopLocal,
    ]
  );

  const currentUserId = currentUser?.id;
  // Also tear down when the signed-in account changes, not only on unmount.
  useEffect(() => stopLocal, [currentUserId, stopLocal]);

  useRealtime(currentUserId, (event) => {
    if (event.type !== "live_room") return;
    const room = event.payload?.room;
    if (room?.id && room.status === "ended" && roomRef.current?.id === room.id && !isHostRef.current) {
      onShowToast("The host ended this broadcast.");
      stopLocal();
    }
    void loadRooms();
  });

  // Host heartbeat: keeps the room on air and in the public listing. If the
  // lease is gone (the row was closed elsewhere), shut the local broadcast down.
  useEffect(() => {
    if (!activeRoom || activeRoom.hostId !== currentUser?.id) return;
    const roomId = activeRoom.id;
    let cancelled = false;

    const ping = async () => {
      const result = await heartbeatLiveRoom(roomId);
      if (cancelled) return;
      if (!result.success) {
        onShowToast("This broadcast is no longer live.", undefined, true);
        stopLocal();
      }
    };
    void ping();
    const timer = window.setInterval(() => {
      if (!document.hidden) void ping();
    }, HEARTBEAT_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeRoom, currentUser?.id, onShowToast, stopLocal]);

  // Closing the tab should not leave the room "live" until the lease expires.
  useEffect(() => {
    if (!activeRoom) return;
    const room = activeRoom;
    const host = room.hostId === currentUser?.id;
    const release = () => {
      if (host) {
        void endLiveRoom(room.id);
      } else {
        void leaveLiveRoom(room.id);
      }
    };
    window.addEventListener("pagehide", release);
    window.addEventListener("beforeunload", release);
    return () => {
      window.removeEventListener("pagehide", release);
      window.removeEventListener("beforeunload", release);
    };
  }, [activeRoom, currentUser?.id]);

  const start = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!currentUser) return;
    setStarting(true);
    try {
      // Ask for the device first: a denied permission must not create a room
      // that nobody is broadcasting into.
      const stream = await navigator.mediaDevices.getUserMedia({
        video: mode === "video",
        audio: true,
      });
      const data = await callRpc<{ room: LiveRoomItem }>("live_start", { title, description, mode });
      if (!data.success || !data.room) {
        stream.getTracks().forEach((track) => track.stop());
        return onShowToast(data.error || "Could not start broadcast.", undefined, true);
      }
      setLocalStream(stream);
      localStreamRef.current = stream;
      const room = { ...data.room, host: currentUser, viewerCount: 1, isJoined: true };
      setActiveRoom(room);
      setViewers(1);
      void openSignalChannel(room, true);
      setShowStart(false);
      setTitle("");
      setDescription("");
      void loadRooms();
    } catch {
      onShowToast("Camera or microphone permission is required to start a broadcast.", undefined, true);
    } finally {
      setStarting(false);
    }
  };

  const join = async (room: LiveRoomItem) => {
    if (!currentUser) return;
    const data = await callRpc("live_join", { roomId: room.id });
    if (!data.success) return onShowToast(data.error || "Could not join broadcast.", undefined, true);
    const joined = { ...room, isJoined: true };
    setActiveRoom(joined);
    setConnecting(true);
    void openSignalChannel(joined, false);
  };

  const end = async () => {
    const room = activeRoom;
    if (room && room.hostId === currentUser?.id) {
      await endLiveRoom(room.id);
    } else if (room) {
      await leaveLiveRoom(room.id);
    }
    stopLocal();
    void loadRooms();
  };

  const isHost = Boolean(activeRoom && currentUser && activeRoom.hostId === currentUser.id);

  if (!currentUser) {
    return (
      <div className="rounded-3xl border border-slate-800 bg-slate-900/80 p-12 text-center text-slate-400">
        Sign in to watch or start live broadcasts.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-3xl border border-rose-500/25 bg-gradient-to-r from-slate-900 via-rose-950/60 to-slate-900 p-6 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-rose-300">
            <Radio className="h-4 w-4 animate-pulse" /> Browser-to-browser live rooms
          </div>
          <h1 className="mt-2 text-3xl font-black text-white">Live video &amp; audio broadcasts</h1>
          <p className="mt-1 text-sm text-slate-300">
            Start a camera broadcast or an audio room. Viewer connections use WebRTC; Supabase Realtime
            only relays the signalling handshake.
          </p>
        </div>
        <button
          onClick={() => setShowStart(true)}
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-rose-600 px-5 py-3 text-sm font-black text-white"
        >
          <Radio className="h-4 w-4" /> Go live
        </button>
      </div>

      {activeRoom && (
        <section className="overflow-hidden rounded-3xl border border-slate-700 bg-black shadow-2xl">
          <div className="flex items-center justify-between bg-slate-900 p-4">
            <div>
              <div className="font-black text-white">{activeRoom.title}</div>
              <div className="flex items-center gap-2 text-xs text-rose-300">
                <span>● LIVE · {activeRoom.mode} broadcast</span>
                <span className="text-slate-400">· {isHost ? viewers : activeRoom.viewerCount} in room</span>
              </div>
            </div>
            <button
              onClick={end}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-black text-white"
            >
              <PhoneOff className="h-4 w-4" /> {isHost ? "End broadcast" : "Leave"}
            </button>
          </div>
          {isHost ? (
            <>
              {activeRoom.mode === "video" ? (
                <video ref={localVideo} autoPlay muted playsInline className="aspect-video w-full object-cover" />
              ) : (
                <div className="flex aspect-video items-center justify-center bg-gradient-to-br from-indigo-950 to-rose-950">
                  <AudioLines className="h-20 w-20 animate-pulse text-rose-300" />
                </div>
              )}
              <p className="p-3 text-center text-xs text-slate-400">
                Your preview is muted locally. Waiting for viewers to join…
              </p>
            </>
          ) : (
            <>
              {activeRoom.mode === "video" ? (
                <video ref={remoteVideo} autoPlay playsInline controls className="aspect-video w-full object-cover" />
              ) : (
                <div className="flex aspect-video flex-col items-center justify-center gap-4 bg-gradient-to-br from-indigo-950 to-rose-950">
                  <AudioLines className="h-20 w-20 animate-pulse text-rose-300" />
                  <audio ref={remoteAudio} autoPlay controls className="w-3/4" />
                </div>
              )}
              {!remoteStream && (
                <div className="space-y-2 p-4 text-center">
                  <p className="text-sm text-slate-400">
                    {connecting ? "Connecting to the host’s stream…" : "Waiting for the host’s stream…"}
                  </p>
                  <button
                    onClick={() => void openSignalChannel(activeRoom, false)}
                    className="text-xs font-black uppercase tracking-wider text-rose-300 hover:text-rose-200"
                  >
                    Retry connection
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      <section className="rounded-3xl border border-slate-800 bg-slate-900/90 p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-black text-white">Live now</h3>
          <button onClick={loadRooms} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800">
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
        {rooms.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">No broadcasts are live. Start the conversation.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.map((room) => (
              <article key={room.id} className="rounded-2xl border border-slate-700 bg-slate-950 p-4">
                <div className="flex items-center gap-2 text-rose-300">
                  <Radio className="h-4 w-4" />
                  <span className="text-[10px] font-black uppercase">Live {room.mode}</span>
                </div>
                <h4 className="mt-2 font-black text-white">{room.title}</h4>
                <p className="mt-1 text-xs text-slate-400">
                  Hosted by @{room.host?.username} · {room.viewerCount} in room
                </p>
                <button
                  onClick={() => join(room)}
                  disabled={activeRoom?.id === room.id}
                  className="mt-4 w-full rounded-xl bg-indigo-600 py-2 text-xs font-black text-white disabled:opacity-50"
                >
                  <Play className="mr-1 inline h-3.5 w-3.5" />{" "}
                  {activeRoom?.id === room.id ? "Joined" : "Watch / listen"}
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      {showStart && (
        <div className="fixed inset-0 z-[70] flex items-end bg-slate-950/80 p-4 backdrop-blur sm:items-center sm:justify-center">
          <form onSubmit={start} className="w-full max-w-md rounded-3xl border border-slate-700 bg-slate-900 p-6">
            <h3 className="font-black text-white">Start a live room</h3>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {(["video", "audio"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setMode(item)}
                  className={`rounded-xl border p-3 text-sm font-black ${
                    mode === item ? "border-rose-400 bg-rose-500/20 text-white" : "border-slate-700 text-slate-400"
                  }`}
                >
                  {item === "video" ? (
                    <Camera className="mx-auto mb-1 h-4 w-4" />
                  ) : (
                    <Mic className="mx-auto mb-1 h-4 w-4" />
                  )}
                  {item}
                </button>
              ))}
            </div>
            <input
              required
              minLength={3}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Broadcast title"
              className="mt-4 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm text-white"
            />
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What will people learn or discuss?"
              className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm text-white"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setShowStart(false)} className="px-4 text-sm text-slate-400">
                Cancel
              </button>
              <button
                disabled={starting}
                className="rounded-xl bg-rose-600 px-5 py-3 text-sm font-black text-white disabled:opacity-60"
              >
                {starting ? "Opening device…" : "Start live"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
