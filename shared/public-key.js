export function assertPublicKey(key) {
  if (!key) return;
  if (key.startsWith("sb_publishable_")) return;
  if (key.split(".").length === 3) {
    try {
      const payload = JSON.parse(
        atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
      );
      if (payload.role === "anon") return;
    } catch {}
  }
  throw new Error(
    "Use a Supabase publishable or anon key. Secret and service-role keys are not accepted.",
  );
}
