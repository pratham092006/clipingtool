const MAX_BYTES = 100 * 1024 * 1024;
export async function fetchVideoLink(
  input,
  { fetchVideo = fetch, onProgress = () => {} } = {},
) {
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error("Enter a valid direct HTTPS video link.");
  }
  if (url.protocol !== "https:" || url.username || url.password)
    throw new Error("Use a secure HTTPS link without a username or password.");
  const host = url.hostname.toLowerCase();
  if (
    ["youtube.com", "youtu.be", "kick.com"].some(
      (site) => host === site || host.endsWith("." + site),
    )
  )
    throw new Error(
      "YouTube and Kick page links are not supported yet. Upload your original recording instead.",
    );
  let response;
  try {
    response = await fetchVideo(url.href, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(120000),
    });
  } catch {
    throw new Error(
      "This link cannot be accessed by your browser. The host must allow cross-origin downloads; try uploading the file instead.",
    );
  }
  if (!response.ok)
    throw new Error(
      `The video host returned an error (${response.status}). Check the link or upload the file instead.`,
    );
  const type = (response.headers.get("content-type") || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const path = decodeURIComponent(url.pathname.split("/").pop() || "");
  const extension =
    /\.mov$/i.test(path) || type === "video/quicktime" ? "mov" : "mp4";
  if (
    !["video/mp4", "video/quicktime"].includes(type) &&
    !(type === "application/octet-stream" && /\.(mp4|mov)$/i.test(path))
  )
    throw new Error(
      "This link must point directly to an MP4 or MOV file, not a webpage.",
    );
  const length = Number(response.headers.get("content-length"));
  if (length > MAX_BYTES)
    throw new Error("The video exceeds the 100 MB browser limit.");
  if (!response.body)
    throw new Error("The video host did not provide a downloadable file.");
  const reader = response.body.getReader();
  let total = 0;
  const parts = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel();
        throw new Error("The video exceeds the 100 MB browser limit.");
      }
      parts.push(value);
      if (length > 0)
        onProgress(Math.min(100, Math.round((total / length) * 100)));
    }
  } finally {
    reader.releaseLock();
  }
  if (!total) throw new Error("The video file is empty.");
  const base =
    path
      .replace(/\.(mp4|mov)$/i, "")
      .replace(/[^a-z0-9 _-]/gi, "")
      .trim()
      .slice(0, 80) || "video";
  return new File(parts, `${base}.${extension}`, {
    type: extension === "mov" ? "video/quicktime" : "video/mp4",
  });
}
