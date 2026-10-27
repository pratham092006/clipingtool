// Isolated integration check; no account or media is added to the real workspace.
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import ffmpeg from "ffmpeg-static";
const dir = await mkdtemp(path.join(tmpdir(), "clipforge-smoke-"));
const origin = "http://localhost:3111";
const server = spawn(process.execPath, ["server/index.js"], {
  env: {
    ...process.env,
    DATA_DIR: path.join(dir, "db"),
    PORT: "3111",
    APP_URL: origin,
    NODE_ENV: "development",
  },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let logs = "";
server.stderr.on("data", (b) => (logs += b));
server.stdout.on("data", (b) => (logs += b));
const call = async (
  route,
  { cookie, body, method = "GET", expected = 200 } = {},
) => {
  const response = await fetch(origin + route, {
    method,
    headers: {
      Origin: origin,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body && !(body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
    },
    body:
      body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  assert.equal(
    response.status,
    expected,
    `${route}: ${await response.clone().text()}`,
  );
  return response;
};
try {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(origin + "/api/health")).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  const fixture = path.join(dir, "fixture.mp4");
  const generated = spawnSync(
    ffmpeg,
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=640x360:rate=24",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:sample_rate=16000",
      "-t",
      "4",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      fixture,
    ],
    { windowsHide: true, timeout: 30000 },
  );
  assert.equal(generated.status, 0, generated.stderr?.toString());
  const register = await call("/api/auth/register", {
    method: "POST",
    body: { email: "test@example.com", password: "test-password-1234" },
  });
  const cookie = register.headers.get("set-cookie").split(";")[0];
  await call("/api/projects", { expected: 401 });
  const form = new FormData();
  form.append(
    "video",
    new Blob([await readFile(fixture)], { type: "video/mp4" }),
    "fixture.mp4",
  );
  form.append("rights", "true");
  const p = await (
    await call("/api/projects", {
      method: "POST",
      cookie,
      body: form,
      expected: 201,
    })
  ).json();
  assert.equal(p.width, 640);
  assert.ok(p.assets.thumbnail.includes("signature="));
  const signed = await call(p.assets.thumbnail);
  assert.equal(signed.headers.get("content-type"), "image/jpeg");
  await call(p.assets.thumbnail.replace("signature=", "signature=00"), {
    expected: 403,
  });
  const preflight = await fetch(origin + "/api/projects", {
    method: "OPTIONS",
    headers: {
      Origin: origin,
      "Access-Control-Request-Headers": "authorization",
      "Access-Control-Request-Method": "POST",
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  const forbiddenPreflight = await fetch(origin + "/api/projects", {
    method: "OPTIONS",
    headers: { Origin: "https://untrusted.example" },
  });
  assert.equal(forbiddenPreflight.status, 403);
  assert.ok(p.duration >= 4);
  await call(`/api/projects/${p.id}/transcript`, {
    method: "PUT",
    cookie,
    body: { segments: [{ start: 0, end: 999, text: "bad" }] },
    expected: 400,
  });
  await call(`/api/projects/${p.id}/transcript`, {
    method: "PUT",
    cookie,
    body: {
      segments: [
        { start: 0, end: 2, text: "Why a good story matters." },
        { start: 2, end: 4, text: "Make every moment count." },
      ],
    },
  });
  const before = await (await call("/api/me", { cookie })).json();
  assert.ok(before.minutesUsed > 0);
  const outsider = await call("/api/auth/register", {
    method: "POST",
    body: { email: "other@example.com", password: "test-password-1234" },
  });
  await call(`/api/projects/${p.id}/video`, {
    cookie: outsider.headers.get("set-cookie").split(";")[0],
    expected: 404,
  });
  const srt = await (
    await call(`/api/projects/${p.id}/subtitles?start=1&end=3`, { cookie })
  ).text();
  assert.match(srt, /Why a good story/);
  const job = await (
    await call(`/api/projects/${p.id}/exports`, {
      method: "POST",
      cookie,
      expected: 202,
      body: {
        start: 0,
        end: 3,
        style: "bold",
        format: "vertical",
        focus: 50,
        captions: true,
      },
    })
  ).json();
  let status;
  for (let i = 0; i < 60; i++) {
    status = await (
      await call(`/api/projects/${p.id}/exports/${job.id}`, { cookie })
    ).json();
    if (status.status !== "rendering") break;
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.equal(status.status, "ready", JSON.stringify(status) + "\n" + logs);
  const download = await call(
    `/api/projects/${p.id}/exports/${job.id}/download`,
    { cookie },
  );
  assert.ok((await download.arrayBuffer()).byteLength > 10000);
  await call(`/api/projects/${p.id}/exports/${job.id}/download`, {
    expected: 401,
  });
  await call("/api/billing/checkout", {
    method: "POST",
    cookie,
    body: {},
    expected: 503,
  });
  const csrf = await fetch(origin + "/api/auth/logout", {
    method: "POST",
    headers: {
      Cookie: cookie,
      Origin: "https://example.org",
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  assert.equal(csrf.status, 403);
  await call(`/api/projects/${p.id}`, { method: "DELETE", cookie });
  const after = await (await call("/api/me", { cookie })).json();
  assert.equal(
    after.minutesUsed,
    before.minutesUsed,
    "Deleting media must not reset billed usage.",
  );
  await call("/api/auth/logout", { method: "POST", cookie, body: {} });
  await call("/api/me", { cookie, expected: 401 });
  console.log(
    "PASS: account/session, media upload, ownership isolation, transcript validation, captioned 1080p render, downloads, usage persistence, CSRF and unconfigured billing.",
  );
} catch (e) {
  console.error(logs);
  throw e;
} finally {
  server.kill();
  await new Promise((r) => server.once("close", r));
  if (
    path.resolve(dir).startsWith(path.resolve(tmpdir()) + path.sep) &&
    path.basename(dir).startsWith("clipforge-smoke-")
  )
    await rm(dir, { recursive: true, force: true });
}
