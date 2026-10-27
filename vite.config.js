import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  envDir: process.env.ENV_DIR || process.cwd(),
  optimizeDeps: {
    exclude: ["@ffmpeg/ffmpeg"],
    include: ["@huggingface/transformers"],
  },
  plugins: [react()],
  worker: { format: "es" },
  server: { host: "127.0.0.1" },
  build: {
    target: "es2022",
    rollupOptions: {
      output: { manualChunks: { supabase: ["@supabase/supabase-js"] } },
    },
  },
});
