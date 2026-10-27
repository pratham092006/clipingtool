export default {
  fetch: () =>
    Response.json(
      {
        ok: true,
        processingMode: "browser",
        auth: "supabase",
        mediaStorage: "browser",
      },
      { headers: { "Cache-Control": "no-store" } },
    ),
};
