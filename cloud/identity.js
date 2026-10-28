import { createClient } from "@supabase/supabase-js";
import { assertPublicKey } from "../shared/public-key.js";
export function requestVerifier(env = process.env, override) {
  let client;
  return async (request) => {
    const header = request.headers.get("authorization");
    if (!header?.startsWith("Bearer ") || header.length > 12000) return null;
    if (override) return override(header.slice(7));
    const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL,
      key = env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return null;
    assertPublicKey(key);
    client ??= createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await client.auth.getUser(header.slice(7));
    return !error && data.user?.email_confirmed_at ? data.user : null;
  };
}
