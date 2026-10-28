import { v2 as cloudinary } from "cloudinary";
import { requestVerifier } from "./identity.js";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const MAX_BYTES = 100 * 1024 * 1024;
export function createCloudinaryHandler({
  env = process.env,
  verifyUser,
  client = cloudinary,
  now = Date.now,
} = {}) {
  const verify = requestVerifier(env, verifyUser);
  const configured = Boolean(
    env.CLOUDINARY_CLOUD_NAME &&
    env.CLOUDINARY_API_KEY &&
    env.CLOUDINARY_API_SECRET,
  );
  const options = {
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  };
  const json = (data, status = 200) =>
    Response.json(data, {
      status,
      headers: {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  let lastPing = 0;
  function root(user) {
    if (!/^[a-z0-9_-]{1,80}$/i.test(user.id))
      throw new Error("Invalid identity.");
    return `clipforge/${user.id}/projects/`;
  }
  function publicId(user, body) {
    if (!UUID.test(body.projectId)) throw new Error("Invalid project ID.");
    if (body.kind === "source") return `${root(user)}${body.projectId}/source`;
    if (body.kind === "export" && UUID.test(body.exportId))
      return `${root(user)}${body.projectId}/exports/${body.exportId}`;
    throw new Error("Choose a source or exported clip.");
  }
  function assertOwned(user, id) {
    const suffix = String(id).slice(root(user).length);
    if (
      !String(id).startsWith(root(user)) ||
      !new RegExp(`^[a-f0-9-]{36}/(?:source|exports/[a-f0-9-]{36})$`, "i").test(
        suffix,
      )
    )
      throw new Error("Asset not found.");
  }
  function delivery(asset) {
    return client.utils.private_download_url(asset.public_id, asset.format, {
      ...options,
      resource_type: "video",
      type: "authenticated",
      expires_at: Math.floor(now() / 1000) + 300,
      attachment: true,
    });
  }
  return async (request) => {
    try {
      const url = new URL(request.url),
        action = url.searchParams.get("action") || "status";
      const method = ["status", "list", "download"].includes(action)
        ? "GET"
        : "POST";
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
        return json({ error: "Sign in before accessing cloud storage." }, 401);
      if (action === "status") {
        if (!configured) return json({ configured: false, connected: false });
        if (now() - lastPing > 30000) {
          await client.api.ping(options);
          lastPing = now();
        }
        return json({
          configured: true,
          connected: true,
          cloudName: env.CLOUDINARY_CLOUD_NAME,
        });
      }
      if (!configured)
        return json(
          {
            error:
              "Cloudinary is not connected yet. The account owner needs to finish its Vercel settings.",
          },
          503,
        );
      if (action === "sign") {
        const body = await request.json();
        if (
          !Number.isInteger(body.bytes) ||
          body.bytes < 1 ||
          body.bytes > MAX_BYTES
        )
          return json(
            { error: "Cloud backups are limited to 100 MB per file." },
            400,
          );
        const id = publicId(user, body);
        const params = {
          timestamp: Math.floor(now() / 1000),
          public_id: id,
          type: "authenticated",
          overwrite: false,
          allowed_formats: "mp4,mov,webm",
          context: `project_id=${body.projectId}|kind=${body.kind}`,
        };
        return json({
          cloudName: env.CLOUDINARY_CLOUD_NAME,
          apiKey: env.CLOUDINARY_API_KEY,
          params,
          signature: client.utils.api_sign_request(
            params,
            env.CLOUDINARY_API_SECRET,
          ),
        });
      }
      if (action === "confirm") {
        const body = await request.json(),
          id = publicId(user, body);
        const asset = await client.api.resource(id, {
          ...options,
          resource_type: "video",
          type: "authenticated",
        });
        if (asset.bytes > MAX_BYTES) {
          await client.uploader.destroy(id, {
            ...options,
            resource_type: "video",
            type: "authenticated",
            invalidate: true,
          });
          return json(
            {
              error: "The uploaded file exceeded the cloud storage size limit.",
            },
            400,
          );
        }
        return json({
          publicId: id,
          bytes: asset.bytes,
          format: asset.format,
          created: asset.created_at,
        });
      }
      if (action === "list") {
        const result = await client.api.resources({
          ...options,
          resource_type: "video",
          type: "authenticated",
          prefix: root(user),
          max_results: 100,
          context: true,
          next_cursor: url.searchParams.get("cursor") || undefined,
        });
        return json({
          assets: result.resources
            .filter((a) => a.public_id.startsWith(root(user)))
            .map((a) => ({
              publicId: a.public_id,
              projectId: a.public_id.slice(root(user).length).split("/")[0],
              kind: a.public_id.endsWith("/source") ? "source" : "export",
              name: a.original_filename || "Video",
              bytes: a.bytes,
              duration: a.duration,
              created: a.created_at,
            })),
          nextCursor: result.next_cursor || null,
        });
      }
      if (action === "download") {
        const id = url.searchParams.get("publicId");
        assertOwned(user, id);
        const asset = await client.api.resource(id, {
          ...options,
          resource_type: "video",
          type: "authenticated",
        });
        return json({ url: delivery(asset) });
      }
      if (action === "delete") {
        const body = await request.json();
        assertOwned(user, body.publicId);
        await client.uploader.destroy(body.publicId, {
          ...options,
          resource_type: "video",
          type: "authenticated",
          invalidate: true,
        });
        return json({ ok: true });
      }
      return json({ error: "Action unavailable." }, 404);
    } catch (e) {
      const message = [
        "Invalid project ID.",
        "Choose a source or exported clip.",
        "Asset not found.",
        "Invalid identity.",
      ].includes(e.message)
        ? e.message
        : "Cloudinary could not complete this request. Check the account connection and try again.";
      return json({ error: message }, message === e.message ? 400 : 503);
    }
  };
}
export default createCloudinaryHandler();
