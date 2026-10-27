import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { assertPublicKey } from "../shared/public-key.js";
export function createIdentityVerifier({ url, key, db }) {
  if (!url && !key) return null;
  if (!url || !key)
    throw new Error("Set both SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.");
  assertPublicKey(key);
  const client = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return async (authorization) => {
    if (!authorization?.startsWith("Bearer ") || authorization.length > 12000)
      return null;
    const { data, error } = await client.auth.getUser(authorization.slice(7));
    if (
      error ||
      !data.user?.id ||
      !data.user.email ||
      !data.user.email_confirmed_at
    )
      return null;
    const identity = data.user;
    let user = db
      .prepare("SELECT * FROM users WHERE supabase_id=?")
      .get(identity.id);
    if (user) return user;
    // Never link an existing local account solely because its email matches.
    if (
      db
        .prepare("SELECT id FROM users WHERE email=?")
        .get(identity.email.toLowerCase())
    )
      throw new Error(
        "An existing local account uses this email. Contact the workspace owner to migrate it; automatic account linking is disabled.",
      );
    const id = identity.id;
    db.prepare(
      "INSERT INTO users(id,email,password,created,supabase_id) VALUES(?,?,?,?,?)",
    ).run(
      id,
      identity.email.toLowerCase(),
      `managed:${randomBytes(32).toString("hex")}`,
      Date.now(),
      identity.id,
    );
    return db.prepare("SELECT * FROM users WHERE id=?").get(id);
  };
}
