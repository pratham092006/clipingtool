export default {
  fetch: () =>
    Response.json(
      {
        ok: true,
        processingMode: "browser",
        auth: "supabase",
        mediaStorage: "browser",
        cloudBackupConfigured: Boolean(
          process.env.CLOUDINARY_CLOUD_NAME &&
          process.env.CLOUDINARY_API_KEY &&
          process.env.CLOUDINARY_API_SECRET,
        ),
      },
      { headers: { "Cache-Control": "no-store" } },
    ),
};
