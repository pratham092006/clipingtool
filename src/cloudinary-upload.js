const endpoint = "/api/media/cloudinary";
export async function uploadCloudVideoWith(
  file,
  { projectId, kind = "source", exportId },
  onProgress = () => {},
  { api, fetchUpload = fetch } = {},
) {
  if (file.size > 100 * 1024 * 1024)
    throw new Error("This file exceeds the 100 MB cloud backup limit.");
  const ticket = await api(endpoint + "?action=sign", {
    method: "POST",
    body: JSON.stringify({ projectId, kind, exportId, bytes: file.size }),
  });
  const chunkSize = 6 * 1024 * 1024,
    uploadId = crypto.randomUUID();
  let result;
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    const end = Math.min(offset + chunkSize, file.size),
      form = new FormData();
    for (const [name, value] of Object.entries(ticket.params))
      form.append(name, String(value));
    form.append("api_key", ticket.apiKey);
    form.append("signature", ticket.signature);
    form.append("file", file.slice(offset, end), file.name || "clip.mp4");
    const response = await fetchUpload(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(ticket.cloudName)}/video/upload`,
      {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(120000),
        headers: {
          "X-Unique-Upload-Id": uploadId,
          "Content-Range": `bytes ${offset}-${end - 1}/${file.size}`,
        },
      },
    );
    result = await response.json();
    if (!response.ok)
      throw new Error(
        response.status === 403
          ? "Cloudinary denied this upload. The account owner needs to check API key permissions."
          : result.error?.message || "Cloudinary upload failed.",
      );
    onProgress(Math.round((end / file.size) * 100));
  }
  if (result?.public_id !== ticket.params.public_id)
    throw new Error("Cloudinary did not confirm the expected upload.");
  return api(endpoint + "?action=confirm", {
    method: "POST",
    body: JSON.stringify({ projectId, kind, exportId }),
  });
}
