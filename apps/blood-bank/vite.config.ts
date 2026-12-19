import { siteActions } from "@bb/agent-kit/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// One codebase, built once per bank: `vite --mode northgate` builds Northgate from
// sites/northgate.json, with that bank's generated agent files from public/northgate/
// (pnpm agent:build). Banks are served on a different host name from Blood Bridge
// (localhost, not 127.0.0.1), so the runtime's key cookie never reaches them.
export default defineConfig(({ mode }) => {
  if (mode === "development" || mode === "production") {
    throw new Error("Pick a bank with --mode, for example: vite --mode northgate");
  }
  return {
    plugins: [react(), tailwindcss(), siteActions()],
    publicDir: `public/${mode}`,
    // The bank's API runs in wrangler (pnpm --filter @bb/blood-bank dev:api, port 8788)
    // with the local D1 database. The dev server passes /api through to it, same-origin.
    server: {
      host: "localhost",
      port: 8081,
      strictPort: true,
      proxy: { "/api": { target: "http://localhost:8788", changeOrigin: false } },
    },
    preview: { host: "localhost", port: 8081, strictPort: true },
    build: { outDir: `dist/${mode}`, emptyOutDir: true },
  };
});
