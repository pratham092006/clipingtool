import { uploadCloudVideoWith } from "./cloudinary-upload.js";
import { api } from "./client.js";
const endpoint = "/api/media/cloudinary";
let cachedStatus;
export async function cloudStatus(refresh = false) {
  if (!refresh && cachedStatus?.until > Date.now()) return cachedStatus.value;
  const value = await api(endpoint);
  cachedStatus = { value, until: Date.now() + 30000 };
  return value;
}
export const uploadCloudVideo = (file, metadata, progress) =>
  uploadCloudVideoWith(file, metadata, progress, { api });
export const listCloudVideos = (cursor) =>
  api(
    endpoint +
      "?action=list" +
      (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
  );
export async function downloadCloudVideo(publicId) {
  const result = await api(
    endpoint + "?action=download&publicId=" + encodeURIComponent(publicId),
  );
  location.assign(result.url);
}
export const deleteCloudVideo = (publicId) =>
  api(endpoint + "?action=delete", {
    method: "POST",
    body: JSON.stringify({ publicId }),
  });
export async function backupIfConnected(file, metadata) {
  try {
    const status = await cloudStatus();
    if (!status.connected) return { state: "not_configured" };
    const saved = await uploadCloudVideo(file, metadata, (percent) =>
      window.dispatchEvent(
        new CustomEvent("clipforge:storage-progress", {
          detail: `Saving a private Cloudinary backup · ${percent}%`,
        }),
      ),
    );
    return { ...saved, state: "stored" };
  } catch (e) {
    return { state: "failed", error: e.message };
  }
}
