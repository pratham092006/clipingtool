import test from "node:test";
import assert from "node:assert/strict";
import { createOpenShortsHandler } from "../cloud/openshorts.js";
const env = {
  APP_URL: "https://studio.test",
  OPENSHORTS_API_KEY: "private-provider-key",
  OPENSHORTS_TOKEN_SECRET: "this-is-a-test-secret-over-32-characters",
  OPENSHORTS_ALLOWED_EMAILS: "owner@example.test",
};
const job = "22222222-2222-4222-8222-222222222222";
function setup(settings = {}) {
  const requests = [];
  const handler = createOpenShortsHandler({
    env,
    now: () => 1800000000000,
    verifyUser: async (token) =>
      token === "owner"
        ? { id: "user-one", email: "owner@example.test" }
        : token === "other"
          ? { id: "user-two", email: "owner@example.test" }
          : token === "outsider"
            ? { id: "user-three", email: "outsider@example.test" }
            : null,
    fetchProvider: async (url, opts) => {
      requests.push([url, opts]);
      return Response.json(
        url.endsWith("/api/process")
          ? { job_id: job }
          : {
              status: "completed",
              result: {
                clips: [
                  {
                    title: "A clip",
                    download_url: "https://media.example/temporary",
                  },
                  { title: "bad", download_url: "javascript:alert(1)" },
                ],
              },
            },
      );
    },
    ...settings,
  });
  return { handler, requests };
}
function req(action = "config", body, token = "owner", origin = env.APP_URL) {
  return new Request(
    `https://studio.test/api/media/openshorts?action=${action}`,
    {
      method: body ? "POST" : "GET",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        Origin: origin,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
  );
}
test("test access is restricted to allowed confirmed accounts and complete configuration", async () => {
  const { handler } = setup();
  assert.equal((await handler(req("config", undefined, null))).status, 401);
  assert.deepEqual(await (await handler(req("config"))).json(), {
    available: true,
  });
  assert.deepEqual(
    await (await handler(req("config", undefined, "outsider"))).json(),
    { available: false },
  );
  assert.equal(
    (
      await handler(
        req(
          "start",
          { url: "https://youtu.be/abcdefghijk", rights: true },
          "outsider",
        ),
      )
    ).status,
    403,
  );
  assert.deepEqual(
    await (
      await setup({ env: { APP_URL: env.APP_URL } }).handler(req("config"))
    ).json(),
    { available: false },
  );
});
test("starts only approved YouTube links with permission and never exposes provider key", async () => {
  const { handler, requests } = setup();
  assert.equal(
    (
      await handler(
        req("start", { url: "https://evil.example/", rights: true }),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await handler(
        req("start", { url: "https://youtu.be/abcdefghijk", rights: false }),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await handler(
        req(
          "start",
          { url: "https://youtu.be/abcdefghijk", rights: true },
          "owner",
          "https://bad.test",
        ),
      )
    ).status,
    403,
  );
  const response = await handler(
    req("start", { url: "https://youtu.be/abcdefghijk?t=3", rights: true }),
  );
  assert.equal(response.status, 202);
  const value = await response.json();
  assert.ok(value.token);
  assert.ok(!JSON.stringify(value).includes(env.OPENSHORTS_API_KEY));
  assert.equal(requests.length, 1);
  assert.equal(
    JSON.parse(requests[0][1].body).url,
    "https://www.youtube.com/watch?v=abcdefghijk",
  );
  assert.equal(JSON.parse(requests[0][1].body).acknowledged, true);
});
test("signed job handles bind the user and hide unsafe download URLs", async () => {
  const { handler, requests } = setup();
  const started = await (
    await handler(
      req("start", { url: "https://youtu.be/abcdefghijk", rights: true }),
    )
  ).json();
  assert.equal(
    (
      await handler(
        req(
          "status&token=" + encodeURIComponent(started.token),
          undefined,
          "other",
        ),
      )
    ).status,
    404,
  );
  assert.equal(requests.length, 1);
  assert.equal(
    (
      await handler(
        req("status&token=" + encodeURIComponent(started.token + "x")),
      )
    ).status,
    404,
  );
  const result = await (
    await handler(req("status&token=" + encodeURIComponent(started.token)))
  ).json();
  assert.equal(result.status, "completed");
  assert.equal(result.clips[0].download, "https://media.example/temporary");
  assert.equal(result.clips[1].download, null);
  assert.equal(requests.length, 2);
});
test("expired job handles are rejected without a provider request", async () => {
  let clock = 1800000000000;
  const { handler, requests } = setup({ now: () => clock });
  const value = await (
    await handler(
      req("start", { url: "https://youtu.be/abcdefghijk", rights: true }),
    )
  ).json();
  clock += 3600001;
  assert.equal(
    (await handler(req("status&token=" + encodeURIComponent(value.token))))
      .status,
    404,
  );
  assert.equal(requests.length, 1);
});
