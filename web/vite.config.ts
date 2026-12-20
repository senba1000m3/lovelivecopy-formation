import { songPreviews } from "./songPreviews";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "VITE_");
  const base = env.VITE_BASE || "/";
  return {
    base,
    plugins: [react(), tailwindcss(), songPreviews(base, env.VITE_SITE_ORIGIN)],
    resolve: {
      alias: {
        "@shared": decodeURIComponent(new URL("../shared", import.meta.url).pathname),
      },
    },
    server: {
      host: true,
      allowedHosts: true,
      fs: {
        allow: [".."],
      },
    },
    test: {
      environment: "node",
      include: ["src/__tests__/**/*.test.ts"],
    },
  };
});
