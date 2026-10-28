import test from "node:test";
import assert from "node:assert/strict";
import { uploadCloudVideoWith } from "../src/cloudinary-upload.js";
test("direct cloud upload chunks media without sending file bodies through Vercel", async () => {
  const file = new File([new Uint8Array(7 * 1024 ** 2)], "story.mp4", {
    type: "video/mp4",
  });
  const calls = [],
    chunks = [],
    progress = [];
  const ticket = {
    cloudName: "test",
    apiKey: "public",
    params: {
      public_id: "owned/source",
      timestamp: 123,
      type: "authenticated",
      overwrite: false,
    },
    signature: "signed",
  };
  const api = async (path, options) => {
    calls.push([path, options]);
    return path.endsWith("sign")
      ? ticket
      : { publicId: ticket.params.public_id };
  };
  const result = await uploadCloudVideoWith(
    file,
    { projectId: "project" },
    (n) => progress.push(n),
    {
      api,
      fetchUpload: async (url, options) => {
        chunks.push([url, options]);
        return Response.json({ public_id: ticket.params.public_id });
      },
    },
  );
  assert.equal(result.publicId, "owned/source");
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0][1].body.get("file").size, 6 * 1024 ** 2);
  assert.equal(chunks[1][1].body.get("file").size, 1024 ** 2);
  assert.equal(
    chunks[0][1].headers["Content-Range"],
    "bytes 0-6291455/7340032",
  );
  assert.equal(
    chunks[1][1].headers["Content-Range"],
    "bytes 6291456-7340031/7340032",
  );
  assert.equal(
    chunks[0][1].headers["X-Unique-Upload-Id"],
    chunks[1][1].headers["X-Unique-Upload-Id"],
  );
  assert.equal(chunks[0][1].body.get("type"), "authenticated");
  assert.equal(chunks[0][1].body.get("overwrite"), "false");
  assert.ok(
    chunks.every(
      (c) => c[0] === "https://api.cloudinary.com/v1_1/test/video/upload",
    ),
  );
  assert.deepEqual(progress, [86, 100]);
  assert.equal(calls.length, 2);
  assert.equal(JSON.parse(calls[0][1].body).bytes, file.size);
  assert.ok(calls.every((c) => typeof c[1].body === "string"));
});
test("failed or mismatched cloud uploads never report a confirmed backup", async () => {
  let confirmations = 0;
  const api = async (path) => {
    if (path.endsWith("confirm")) confirmations++;
    return {
      cloudName: "test",
      apiKey: "key",
      params: { public_id: "expected" },
      signature: "signed",
    };
  };
  const file = new Blob(["video"]);
  await assert.rejects(
    () =>
      uploadCloudVideoWith(file, { projectId: "project" }, undefined, {
        api,
        fetchUpload: async () =>
          Response.json(
            { error: { message: "Upload rejected" } },
            { status: 400 },
          ),
      }),
    /Upload rejected/,
  );
  await assert.rejects(
    () =>
      uploadCloudVideoWith(file, { projectId: "project" }, undefined, {
        api,
        fetchUpload: async () => Response.json({ public_id: "wrong" }),
      }),
    /expected upload/,
  );
  assert.equal(confirmations, 0);
});
