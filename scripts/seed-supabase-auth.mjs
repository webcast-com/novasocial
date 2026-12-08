// Creates Supabase Auth identities for the seeded demo members and links them to
// their application profiles.
//
// Supabase Auth is the credential store, so this is the step that makes the
// demo accounts (elena_tech, admin_maya, …) signable-in. It runs against the
// Supabase Auth admin API, which needs the project URL plus a SECRET key — never
// commit those values.
//
// Usage:
//   SUPABASE_URL=https://<ref>.supabase.co \
//   SUPABASE_SECRET_KEY=sb_secret_... \
//   node scripts/seed-supabase-auth.mjs
//
// Options:
//   --base-url=http://localhost:3000   site used to build member sign-in emails
//   --password=password123             demo password (default: password123)
//
// Members sign in with a username; the app derives their Supabase email as
// `<username>@members.vibepulse.app`.

import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value = "true"] = arg.replace(/^--/, "").split("=");
    return [key, value];
  })
);

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const SECRET_KEY =
  process.env.SUPABASE_SECRET_KEY ??
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  process.env.SUPABASE_SERVICE_KEY;
const DATABASE_URL = process.env.DATABASE_URL;
const PASSWORD = args.get("password") ?? process.env.SEED_DEMO_PASSWORD ?? "password123";

if (!SUPABASE_URL || !SECRET_KEY) {
  console.error("Set SUPABASE_URL and SUPABASE_SECRET_KEY (service/secret key) first.");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SECRET_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const memberEmail = (username) => `${username.toLowerCase()}@members.vibepulse.app`;

async function main() {
  let usernames = [];

  if (DATABASE_URL) {
    const db = new Client({ connectionString: DATABASE_URL, ssl: { rejectUnauthorized: false } });
    await db.connect();
    const { rows } = await db.query(
      "select username, name from public.users where auth_user_id is null order by id"
    );
    usernames = rows;
    await db.end();
  } else {
    console.warn("DATABASE_URL not set — falling back to the built-in demo accounts.");
    usernames = [
      { username: "elena_tech", name: "Elena Rostova" },
      { username: "marcus_dev", name: "Marcus Chen" },
      { username: "priya_pulse", name: "Priya Sharma" },
      { username: "devon_w", name: "Devon Wright" },
      { username: "admin_maya", name: "Maya Okafor" },
    ];
  }

  if (usernames.length === 0) {
    console.log("Every member profile already has a linked auth identity. Nothing to do.");
    return;
  }

  // Existing identities (idempotent re-runs).
  const existing = new Map();
  let page = 1;
  for (;;) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers: ${error.message}`);
    for (const user of data.users) existing.set(user.email, user.id);
    if (data.users.length < 200) break;
    page += 1;
  }

  let linked = 0;
  for (const { username, name } of usernames) {
    const email = memberEmail(username);
    let authUserId = existing.get(email);

    if (!authUserId) {
      const { data, error } = await supabase.auth.admin.createUser({
        email,
        password: PASSWORD,
        email_confirm: true,
        user_metadata: { username, name },
      });
      if (error) {
        console.error(`✗ ${username}: ${error.message}`);
        continue;
      }
      authUserId = data.user.id;
      console.log(`✓ created auth identity for @${username}`);
    } else {
      console.log(`• auth identity already exists for @${username}`);
    }

    if (DATABASE_URL) {
      const db = new Client({ connectionString: DATABASE_URL, ssl: { rejectUnauthorized: false } });
      await db.connect();
      await db.query(
        "update public.users set auth_user_id = $1, password_hash = null where username = $2",
        [authUserId, username]
      );
      await db.end();
    }
    linked += 1;
  }

  console.log(`\nLinked ${linked}/${usernames.length} member profile(s) to Supabase Auth.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
