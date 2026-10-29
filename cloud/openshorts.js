import { createHmac, timingSafeEqual } from "node:crypto";
import { requestVerifier } from "./identity.js";
const provider = "https://api.openshorts.app";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function youtubeUrl(value) {
  let u;
  try {
    u = new URL(value);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  let id;
  if (host === "youtu.be") id = u.pathname.split("/")[1];
  else if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host)) {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else if (/^\/(shorts|live)\//.test(u.pathname))
      id = u.pathname.split("/")[2];
  }
  return /^[a-zA-Z0-9_-]{11}$/.test(id || "")
    ? `https://www.youtube.com/watch?v=${id}`
    : null;
}
export function createOpenShortsHandler({
  env = process.env,
  verifyUser,
  fetchProvider = fetch,
  now = Date.now,
} = {}) {
  const verify = requestVerifier(env, verifyUser),
    key = env.OPENSHORTS_API_KEY,
    secret = env.OPENSHORTS_TOKEN_SECRET,
    allowed = (env.OPENSHORTS_ALLOWED_EMAILS || "")
      .split(",")
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean);
  const configured = Boolean(key && secret?.length >= 32 && allowed.length);
  const json = (body, status = 200) =>
    Response.json(body, {
      status,
      headers: {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  const signature = (payload) =>
    createHmac("sha256", secret).update(payload).digest("base64url");
  function issue(jobId, userId) {
    const payload = Buffer.from(
      JSON.stringify({ jobId, userId, expires: now() + 60 * 60 * 1000 }),
    ).toString("base64url");
    return payload + "." + signature(payload);
  }
  function readToken(token, userId) {
    if (typeof token !== "string" || token.length > 1000) return null;
    const [payload, sig, extra] = token.split(".");
    if (!payload || !sig || extra) return null;
    const expected = signature(payload),
      a = Buffer.from(sig),
      b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, "base64url").toString());
      return data.userId === userId &&
        UUID.test(data.jobId) &&
        data.expires > now()
        ? data.jobId
        : null;
    } catch {
      return null;
    }
  }
  return async (request) => {
    try {
      const u = new URL(request.url),
        action = u.searchParams.get("action") || "config";
      if (!["config", "start", "status"].includes(action))
        return json({ error: "Action unavailable." }, 404);
      const method = action === "start" ? "POST" : "GET";
      if (request.method !== method)
        return json({ error: "Method not allowed." }, 405);
      if (
        method === "POST" &&
        (!env.APP_URL ||
          request.headers.get("origin") !== new URL(env.APP_URL).origin)
      )
        return json({ error: "Use the configured website address." }, 403);
      const user = await verify(request);
      if (!user?.id || !user.email)
        return json({ error: "Sign in before using link clips." }, 401);
      if (action === "config")
        return json({
          available: configured && allowed.includes(user.email.toLowerCase()),
        });
      if (!configured || !allowed.includes(user.email.toLowerCase()))
        return json(
          {
            error: "YouTube link testing is not enabled for this account yet.",
          },
          403,
        );
      if (action === "start") {
        const body = await request.json(),
          url = youtubeUrl(body.url);
        if (!url)
          return json({ error: "Enter a valid YouTube video link." }, 400);
        if (body.rights !== true)
          return json(
            { error: "Confirm that you have permission to use this video." },
            400,
          );
        const response = await fetchProvider(provider + "/api/process", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${key}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            url,
            acknowledged: true,
            output_format: "vertical",
            target_clips: 3,
          }),
          signal: AbortSignal.timeout(30000),
        });
        if (!response.ok)
          return json(
            {
              error:
                response.status === 429
                  ? "OpenShorts usage limit reached. Try later."
                  : "OpenShorts could not start this job. Check the account and try again.",
            },
            response.status === 429 ? 429 : 502,
          );
        const result = await response.json();
        if (!UUID.test(result.job_id || ""))
          return json(
            { error: "OpenShorts returned an unexpected job response." },
            502,
          );
        return json({ token: issue(result.job_id, user.id) }, 202);
      }
      const id = readToken(u.searchParams.get("token"), user.id);
      if (!id)
        return json({ error: "This job is unavailable or has expired." }, 404);
      const response = await fetchProvider(provider + "/api/status/" + id, {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok)
        return json(
          { error: "This job is unavailable or has expired." },
          response.status === 404 ? 404 : 502,
        );
      const result = await response.json(),
        status = ["queued", "processing", "completed", "failed"].includes(
          result.status,
        )
          ? result.status
          : "processing";
      const clips = (
        status === "completed" && Array.isArray(result.result?.clips)
          ? result.result.clips
          : []
      )
        .slice(0, 15)
        .map((clip, i) => {
          let download = null;
          try {
            const parsed = new URL(clip.download_url);
            if (
              parsed.protocol === "https:" &&
              !parsed.username &&
              !parsed.password
            )
              download = parsed.href;
          } catch {}
          return {
            title: String(
              clip.title ||
                clip.video_title_for_youtube_short ||
                `Clip ${i + 1}`,
            ).slice(0, 160),
            download,
          };
        });
      return json({ status, clips, partial: !!result.partial });
    } catch {
      return json(
        { error: "OpenShorts is unavailable. Please try again." },
        503,
      );
    }
  };
}
export default createOpenShortsHandler();
