import test from "node:test";
import assert from "node:assert/strict";
import { fetchVideoLink } from "../src/video-link.js";

test("imports a direct video as a browser file without credentials", async () => {
  let options;
  const progress = [];
  const video = await fetchVideoLink(
    "https://media.example/story.mp4?token=test",
    {
      fetchVideo: async (url, init) => {
        options = init;
        return new Response("video bytes", {
          headers: { "content-type": "video/mp4", "content-length": "11" },
        });
      },
      onProgress: (n) => progress.push(n),
    },
  );
  assert.equal(video.name, "story.mp4");
  assert.equal(await video.text(), "video bytes");
  assert.equal(options.credentials, "omit");
  assert.equal(options.referrerPolicy, "no-referrer");
  assert.deepEqual(progress, [100]);
});
test("rejects webpages, unsupported platform links, and insecure URLs", async () => {
  await assert.rejects(
    () => fetchVideoLink("https://www.youtube.com/watch?v=abc"),
    /YouTube and Kick/,
  );
  await assert.rejects(
    () => fetchVideoLink("http://example.com/video.mp4"),
    /HTTPS/,
  );
  await assert.rejects(
    () =>
      fetchVideoLink("https://example.com/video.mp4", {
        fetchVideo: async () =>
          new Response("<html>", { headers: { "content-type": "text/html" } }),
      }),
    /directly/,
  );
  await assert.rejects(
    () =>
      fetchVideoLink("https://example.com/video.mp4", {
        fetchVideo: async () => {
          throw new TypeError("Failed to fetch");
        },
      }),
    /cross-origin/,
  );
});
test("rejects large files before downloading and while streaming", async () => {
  await assert.rejects(
    () =>
      fetchVideoLink("https://example.com/video.mp4", {
        fetchVideo: async () =>
          new Response("x", {
            headers: {
              "content-type": "video/mp4",
              "content-length": String(101 * 1024 ** 2),
            },
          }),
      }),
    /100 MB/,
  );
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(101 * 1024 ** 2));
    },
    cancel() {
      cancelled = true;
    },
  });
  await assert.rejects(
    () =>
      fetchVideoLink("https://example.com/video.mp4", {
        fetchVideo: async () =>
          new Response(stream, { headers: { "content-type": "video/mp4" } }),
      }),
    /100 MB/,
  );
  assert.equal(cancelled, true);
});
