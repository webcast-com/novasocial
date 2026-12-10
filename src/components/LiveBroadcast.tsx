"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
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
import { callRpc, listLiveRooms, supabase } from "@/lib/client/api";

interface Props {
  currentUser: User | null;
  onShowToast: (message: string, points?: number, error?: boolean) => void;
}

type Signal = {
  type: "viewer_ready" | "offer" | "answer" | "candidate";
  fromUserId: number;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
};

/**
 * Browser-to-browser live rooms.
 *
 * Media never touches a server: video/audio flows over WebRTC and the SDP/ICE
 * handshake is exchanged on a Supabase Realtime *broadcast* channel that is
 * scoped to the room. Room lifecycle (start/join/end) is a database RPC.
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

  const localVideo = useRef<HTMLVideoElement>(null);
  // Viewers render either a <video> or an <audio> element depending on the
  // room mode, so each gets its own ref; whichever mounts receives the stream.
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const remoteAudio = useRef<HTMLAudioElement>(null);
  const peers = useRef(new Map<number, RTCPeerConnection>());
  // ICE candidates that arrive before the remote SDP is set must wait:
  // `addIceCandidate` before `setRemoteDescription` throws and kills the call.
  const pendingCandidates = useRef(new Map<number, RTCIceCandidateInit[]>());
  const signalChannel = useRef<ReturnType<NonNullable<ReturnType<typeof supabase>>["channel"]> | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const roomRef = useRef<LiveRoomItem | null>(null);

  localStreamRef.current = localStream;
  roomRef.current = activeRoom;

  useEffect(() => {
    if (localVideo.current) localVideo.current.srcObject = localStream;
  }, [localStream]);
  useEffect(() => {
    if (remoteVideo.current) remoteVideo.current.srcObject = remoteStream;
    if (remoteAudio.current) remoteAudio.current.srcObject = remoteStream;
  }, [remoteStream]);

  const loadRooms = async () => {
    if (!currentUser) return;
    const data = await listLiveRooms();
    if (data.success) setRooms(data.rooms);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => void loadRooms(), 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  const sendSignal = useCallback((targetUserId: number, signal: Omit<Signal, "fromUserId">) => {
    if (!signalChannel.current || !currentUser) return;
    void signalChannel.current.send({
      type: "broadcast",
      event: "signal",
      payload: { ...signal, fromUserId: currentUser.id, toUserId: targetUserId },
    });
  }, [currentUser]);

  const configurePeer = useCallback(
    (targetId: number, stream?: MediaStream) => {
      const peer = new RTCPeerConnection({
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
      });
      peers.current.set(targetId, peer);
      if (stream) stream.getTracks().forEach((track) => peer.addTrack(track, stream));
      peer.onicecandidate = (event) => {
        if (event.candidate)
          sendSignal(targetId, { type: "candidate", candidate: event.candidate.toJSON() });
      };
      peer.ontrack = (event) => setRemoteStream(event.streams[0]);
      return peer;
    },
    [sendSignal]
  );

  const offerViewer = useCallback(
    async (viewerId: number) => {
      const stream = localStreamRef.current;
      if (!stream) return;
      const peer = configurePeer(viewerId, stream);
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      sendSignal(viewerId, { type: "offer", sdp: offer });
    },
    [configurePeer, sendSignal]
  );

  const stopLocal = useCallback(() => {
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    peers.current.forEach((peer) => peer.close());
    peers.current.clear();
    pendingCandidates.current.clear();
    if (localVideo.current) localVideo.current.srcObject = null;
    if (remoteVideo.current) remoteVideo.current.srcObject = null;
    if (remoteAudio.current) remoteAudio.current.srcObject = null;
    if (signalChannel.current) {
      void supabase()?.removeChannel(signalChannel.current);
      signalChannel.current = null;
    }
    setLocalStream(null);
    setRemoteStream(null);
    setActiveRoom(null);
  }, []);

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

  /** Join the room's broadcast channel and wire up the signalling protocol. */
  const openSignalChannel = useCallback((room: LiveRoomItem, isHost: boolean) => {
    const client = supabase();
    if (!client || !currentUser) return;
    if (signalChannel.current) void client.removeChannel(signalChannel.current);

    const channel = client
      .channel(`live-room:${room.id}`, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: "signal" }, ({ payload }: { payload: Signal & { toUserId?: number } }) => {
        if (!payload || payload.fromUserId === currentUser.id) return;
        if (payload.toUserId && payload.toUserId !== currentUser.id) return;
        const from = payload.fromUserId;

        if (payload.type === "viewer_ready") {
          if (isHost) void offerViewer(from);
          return;
        }

        const handle = async () => {
          let peer = peers.current.get(from);
          if (payload.type === "offer") {
            peer = configurePeer(from);
            await peer.setRemoteDescription(payload.sdp!);
            await flushCandidates(from, peer);
            const answer = await peer.createAnswer();
            await peer.setLocalDescription(answer);
            sendSignal(from, { type: "answer", sdp: answer });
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
      .subscribe((status) => {
        if (status === "SUBSCRIBED" && !isHost) {
          sendSignal(room.hostId, { type: "viewer_ready" });
        }
      });

    signalChannel.current = channel;
  }, [configurePeer, currentUser, flushCandidates, offerViewer, onShowToast, sendSignal]);

  useEffect(() => stopLocal, [stopLocal]);

  useRealtime(currentUser?.id, (event) => {
    if (event.type !== "live_room") return;
    const room = event.payload?.room;
    if (room?.id && room.status === "ended" && roomRef.current?.id === room.id) {
      onShowToast("The host ended this broadcast.");
      stopLocal();
    }
    void loadRooms();
  });

  const start = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!currentUser) return;
    setStarting(true);
    try {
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
      const room = { ...data.room, host: currentUser, viewerCount: 1, isJoined: true };
      setActiveRoom(room);
      openSignalChannel(room, true);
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
    const data = await callRpc("live_join", { roomId: room.id });
    if (!data.success) return onShowToast(data.error || "Could not join broadcast.", undefined, true);
    const joined = { ...room, isJoined: true };
    setActiveRoom(joined);
    openSignalChannel(joined, false);
  };

  const end = async () => {
    const room = activeRoom;
    if (room && room.hostId === currentUser?.id) {
      await callRpc("live_end", { roomId: room.id });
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
          <h2 className="mt-2 text-3xl font-black text-white">Live video &amp; audio broadcasts</h2>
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
              <div className="text-xs text-rose-300">● LIVE · {activeRoom.mode} broadcast</div>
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
                <p className="p-4 text-center text-sm text-slate-400">Connecting to the host’s stream…</p>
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
