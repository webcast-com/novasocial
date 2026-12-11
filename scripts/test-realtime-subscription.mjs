// ---------------------------------------------------------------------------
// Regression test for the shared realtime channel.
//
// The app mounts several `useRealtime` callers for the SAME user at once
// (AppProvider plus the messages / live / chat views). supabase-js
// `client.channel(topic)` dedupes by topic, so every caller receives the SAME
// channel object — and `channel.on('postgres_changes', …)` on a channel that
// already joined throws:
//
//   cannot add `postgres_changes` callbacks for realtime:novasocial:<id> after `subscribe()`
//
// which crashed the messages, live and group pages after login. The fix in
// `src/hooks/useRealtime.ts` is a per-user registry: the first registration
// creates/binds/subscribes the channel, later ones only add JS handlers.
//
// This test bundles the real hook module, reproduces the crash against real
// supabase-js classes, then proves the registry no longer triggers it and
// that messages fan out to every registered handler.
//
// Usage: node scripts/test-realtime-subscription.mjs
// ---------------------------------------------------------------------------
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const ROOT = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);

let failures = 0;
const check = (cond, label) => {
  if (cond) {
    console.log(`  ✓ ${label}`);
  } else {
    failures += 1;
    console.error(`  ✗ ${label}`);
  }
};

// --- 1. Bundle the real hook module (same approach as the e2e harness) ------
const workdir = await mkdtemp(path.join(os.tmpdir(), "vibepulse-realtime-"));
const bundlePath = path.join(workdir, "useRealtime.js");
const build = spawn(
  "npx",
  [
    "--no-install",
    "esbuild",
    "src/hooks/useRealtime.ts",
    "--bundle",
    "--format=cjs",
    "--platform=node",
    `--outfile=${bundlePath}`,
    "--log-level=error",
  ],
  { cwd: ROOT, stdio: "inherit" }
);
await new Promise((resolve, reject) =>
  build.on("exit", (code) => (code === 0 ? resolve() : reject(new Error("esbuild failed"))))
);
const { registerRealtimeHandler } = require(bundlePath);
if (typeof registerRealtimeHandler !== "function") {
  throw new Error("bundle did not export registerRealtimeHandler");
}

const { createClient } = require("@supabase/supabase-js");
// Silence websocket noise: subscribe() tries to connect, the endpoint refuses.
// Use the real SupabaseClient (like the app does) so `.realtime.channels`
// — the list the hook purges — is the actual production shape.
const newClient = () =>
  createClient("http://127.0.0.1:1", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    realtime: { logger: () => {}, logLevel: "error" },
  });
const disconnect = (client) => void client.realtime.disconnect();

const EXPECTED_ERROR =
  "cannot add `postgres_changes` callbacks for realtime:novasocial:2 after `subscribe()`.";

// --- 2. Reproduce the original crash with real supabase-js -----------------
console.log("reproduce the original crash");
{
  const client = newClient();
  const first = client.channel("novasocial:2");
  first.on(
    "postgres_changes",
    { event: "INSERT", schema: "public", table: "posts" },
    () => {}
  );
  // What the adapter looks like right after the phx_join ack (login done).
  first.channelAdapter.state = "joined";

  const duplicate = client.channel("novasocial:2");
  check(duplicate === first, "client.channel() dedupes by topic and returns the joined channel");

  let error = null;
  try {
    duplicate.on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "direct_messages" },
      () => {}
    );
  } catch (err) {
    error = err;
  }
  check(
    error?.message === EXPECTED_ERROR,
    `second .on() throws the reported error (got: ${error?.message ?? "no error"})`
  );
  disconnect(client);
}

// --- 3. The fix: later registrations never touch the channel bindings ------
console.log("registerRealtimeHandler shares one channel per user");
const client = newClient();
const seenByProvider = [];
const seenByMessagesPage = [];
let unregisterProvider = () => {};
let unregisterMessagesPage = () => {};
let registrationError = null;
try {
  // AppProvider subscribes first (login), the channel joins…
  unregisterProvider = registerRealtimeHandler(2, client, (msg) => seenByProvider.push(msg));
  client.getChannels()[0].channelAdapter.state = "joined";
  // …then the user opens the messages page — this used to throw.
  unregisterMessagesPage = registerRealtimeHandler(2, client, (msg) => seenByMessagesPage.push(msg));
} catch (err) {
  registrationError = err;
}
check(
  registrationError === null,
  `second registration on a joined channel does not throw (got: ${registrationError?.message ?? "no error"})`
);
check(client.getChannels().length === 1, "both registrations share a single channel");

// --- 4. Fan-out: one delivery reaches every registered handler --------------
console.log("messages fan out to every handler");
{
  const channel = client.getChannels()[0];
  const binding = channel.bindings?.postgres_changes?.[0];
  check(typeof binding?.callback === "function", "postgres_changes binding was registered before subscribe");
  binding?.callback({ new: { id: 7, user_id: 2, title: "hello" } });
  check(seenByProvider.length === 1 && seenByMessagesPage.length === 1, "both handlers received the message");
  check(
    seenByProvider[0]?.type === "new_post" && seenByProvider[0]?.payload?.post?.title === "hello",
    "row is camelised and typed as new_post"
  );
}

// --- 5. Teardown: channel lives while a handler remains, dies with the last -
console.log("teardown");
{
  unregisterMessagesPage();
  check(client.getChannels().length === 1, "channel stays while AppProvider is still registered");
  unregisterProvider();
  check(client.getChannels().length === 0, "channel is removed with the last handler");
  disconnect(client);
}

// --- 6. Strict Mode: dispose → immediate re-register (no await in between) --
// React Strict Mode runs effect cleanup and the next effect back-to-back.
// removeChannel() alone purges the channel list ASYNC, so the re-register
// used to receive the still-joining channel and throw. The registry must
// purge synchronously and build a fresh channel.
console.log("Strict Mode-style dispose + immediate re-register");
{
  const client = newClient();
  const unregisterFirst = registerRealtimeHandler(42, client, () => {});
  const staleChannel = client.getChannels()[0];
  staleChannel.channelAdapter.state = "joining"; // join still in flight
  unregisterFirst(); // sync cleanup …
  const seen = [];
  let err = null;
  let unregisterAgain = () => {};
  try {
    unregisterAgain = registerRealtimeHandler(42, client, (msg) => seen.push(msg)); // … then re-effect
  } catch (e) {
    err = e;
  }
  check(
    err === null,
    `re-register immediately after dispose does not throw (got: ${err?.message ?? "no error"})`
  );
  check(client.getChannels().length === 1, "exactly one channel after re-register");
  check(
    client.getChannels()[0] !== staleChannel,
    "re-register built a fresh channel instead of rebinding the stale one"
  );
  client.getChannels()[0]?.bindings?.postgres_changes?.[0]?.callback({
    new: { id: 1, user_id: 42, title: "after remount" },
  });
  check(seen.length === 1, "handler receives messages after re-registration");
  unregisterAgain();
  check(client.getChannels().length === 0, "final dispose purges the channel synchronously");
  disconnect(client);
}

// --- 7. Residue guard: a joined channel from a previous registry instance ---
// e.g. a Fast Refresh that reset module state while the client survived.
console.log("residue channel is replaced, not rebound");
{
  const client = newClient();
  const residue = client.channel("novasocial:7");
  residue.channelAdapter.state = "joined"; // what a dead registry left behind
  let err = null;
  let unregister = () => {};
  try {
    unregister = registerRealtimeHandler(7, client, () => {});
  } catch (e) {
    err = e;
  }
  check(err === null, `registration over residue does not throw (got: ${err?.message ?? "no error"})`);
  check(
    client.getChannels().length === 1 && client.getChannels()[0] !== residue,
    "residue was replaced by a fresh channel"
  );
  unregister();
  check(client.getChannels().length === 0, "fresh channel is purged on dispose");
  disconnect(client);
}

await rm(workdir, { recursive: true, force: true });

if (failures > 0) {
  console.error(`\n${failures} check(s) failed ❌`);
  process.exit(1);
}
console.log("\nAll realtime subscription checks passed ✅");
