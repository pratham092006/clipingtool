import test from "node:test";
import assert from "node:assert/strict";
import { createCloudinaryHandler } from "../cloud/cloudinary.js";
const projectId = "11111111-1111-4111-8111-111111111111";
const exportId = "22222222-2222-4222-8222-222222222222";
const prefix = "clipforge/user-a/projects/";
const id = prefix + projectId + "/source";
const env = {
  APP_URL: "https://studio.example",
  CLOUDINARY_CLOUD_NAME: "test-cloud",
  CLOUDINARY_API_KEY: "public-key",
  CLOUDINARY_API_SECRET: "test-secret",
};
function setup(overrides = {}) {
  const calls = [];
  const client = {
    api: {
      ping: async (options) => {
        calls.push(["ping", options]);
        return { status: "ok" };
      },
      resource: async (publicId, options) => {
        calls.push(["resource", publicId, options]);
        return {
          public_id: publicId,
          format: "mp4",
          bytes: 1024,
          created_at: "2026-10-28",
        };
      },
      resources: async (options) => {
        calls.push(["list", options]);
        return {
          resources: [
            { public_id: id, bytes: 1024, original_filename: "Story" },
            { public_id: id.replace("user-a", "user-b"), bytes: 1024 },
          ],
        };
      },
    },
    uploader: {
      destroy: async (publicId, options) => {
        calls.push(["delete", publicId, options]);
        return { result: "ok" };
      },
    },
    utils: {
      api_sign_request: (params, secret) => {
        calls.push(["sign", params, secret]);
        return "signature";
      },
      private_download_url: (publicId, format, options) => {
        calls.push(["download", publicId, format, options]);
        return "https://private.example/temporary";
      },
    },
  };
  const handler = createCloudinaryHandler({
    env,
    client,
    now: () => 1800000000000,
    verifyUser: async (token) =>
      token === "valid"
        ? { id: "user-a", email: "creator@example.test" }
        : null,
    ...overrides,
  });
  return { handler, client, calls };
}
function req(action = "status", body, token = "valid", origin = env.APP_URL) {
  return new Request(
    "https://studio.example/api/media/cloudinary?action=" + action,
    {
      method: body ? "POST" : "GET",
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        Origin: origin,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
  );
}
test("cloud storage requires identity and reports missing settings without exposing secrets", async () => {
  const { handler, calls } = setup();
  assert.equal((await handler(req("status", undefined, null))).status, 401);
  const response = await handler(req());
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), {
    configured: true,
    connected: true,
    cloudName: "test-cloud",
  });
  await handler(req());
  assert.equal(calls.filter((c) => c[0] === "ping").length, 1);
  const missing = setup({ env: { APP_URL: env.APP_URL } }).handler;
  assert.deepEqual(await (await missing(req())).json(), {
    configured: false,
    connected: false,
  });
  assert.equal(
    (await missing(req("sign", { projectId, kind: "source", bytes: 1024 })))
      .status,
    503,
  );
});
test("upload tickets fix privacy, owner, format and overwrite options", async () => {
  const { handler, calls } = setup();
  const result = await handler(
    req("sign", {
      projectId,
      kind: "source",
      bytes: 1024,
      public_id: "other-user",
      type: "upload",
      overwrite: true,
    }),
  );
  assert.equal(result.status, 200);
  const ticket = await result.json();
  assert.equal(ticket.params.public_id, id);
  assert.equal(ticket.params.type, "authenticated");
  assert.equal(ticket.params.overwrite, false);
  assert.equal(ticket.params.allowed_formats, "mp4,mov,webm");
  assert.ok(!JSON.stringify(ticket).includes(env.CLOUDINARY_API_SECRET));
  assert.equal(calls[0][2], env.CLOUDINARY_API_SECRET);
  assert.equal(
    (
      await handler(
        req("sign", { projectId, kind: "export", exportId, bytes: 1024 }),
      )
    ).status,
    200,
  );
  for (const body of [
    { projectId: "../other", kind: "source", bytes: 1 },
    { projectId, kind: "export", exportId: "bad", bytes: 1 },
    { projectId, kind: "source", bytes: 101 * 1024 ** 2 },
    { projectId, kind: "source", bytes: 0 },
  ])
    assert.equal((await handler(req("sign", body))).status, 400);
  assert.equal(
    (
      await handler(
        req(
          "sign",
          { projectId, kind: "source", bytes: 1 },
          "valid",
          "https://evil.example",
        ),
      )
    ).status,
    403,
  );
});
test("cloud download and deletion cannot cross account namespaces", async () => {
  const { handler, calls } = setup();
  const foreign = id.replace("user-a", "user-b");
  assert.equal(
    (await handler(req("download&publicId=" + encodeURIComponent(foreign))))
      .status,
    400,
  );
  assert.equal(
    (await handler(req("delete", { publicId: foreign }))).status,
    400,
  );
  assert.equal(calls.length, 0);
  assert.equal(
    (await handler(req("download&publicId=" + encodeURIComponent(id)))).status,
    200,
  );
  const options = calls.find((c) => c[0] === "download")[3];
  assert.equal(options.type, "authenticated");
  assert.equal(options.resource_type, "video");
  assert.equal(options.expires_at, 1800000300);
  assert.equal(options.attachment, true);
  const list = await (await handler(req("list"))).json();
  assert.equal(list.assets.length, 1);
  assert.equal(list.assets[0].publicId, id);
  assert.equal(calls.find((c) => c[0] === "list")[1].prefix, prefix);
  await handler(req("delete", { publicId: id }));
  assert.equal(calls.find((c) => c[0] === "delete")[1], id);
});
test("confirmation removes oversized owned uploads and hides provider failures", async () => {
  const { handler, client, calls } = setup();
  client.api.resource = async () => ({ bytes: 101 * 1024 ** 2 });
  assert.equal(
    (await handler(req("confirm", { projectId, kind: "source" }))).status,
    400,
  );
  assert.equal(calls[0][1], id);
  client.api.ping = async () => {
    throw new Error("private " + env.CLOUDINARY_API_SECRET);
  };
  const response = await handler(req());
  assert.equal(response.status, 503);
  assert.ok(!(await response.text()).includes(env.CLOUDINARY_API_SECRET));
});
