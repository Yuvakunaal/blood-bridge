import { siteActions, siteIcons } from "@bb/agent-kit/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

// One codebase, built once per bank: `vite --mode northgate` builds Northgate from
// sites/northgate.json, with that bank's generated agent files from public/northgate/
// (pnpm agent:build). Banks are served on a different host name from Blood Bridge
// (localhost, not 127.0.0.1), so the runtime's key cookie never reaches them.
export default defineConfig(({ mode }) => {
  if (mode === "development" || mode === "production") {
    throw new Error("Pick a bank with --mode, for example: vite --mode northgate");
  }
  const siteFile = fileURLToPath(new URL(`../../sites/${mode}.json`, import.meta.url));
  const config = JSON.parse(readFileSync(siteFile, "utf8"));
  if (config.kind !== "bank" || config.id !== mode) throw new Error("Invalid bank mode");
  const port = Number(new URL(config.origins.local).port);
  return {
    resolve: { alias: { "#bank-site": siteFile } },
    plugins: [react(), tailwindcss(), siteActions(), siteIcons()],
    publicDir: `public/${mode}`,
    // Wrangler serves each API on its own port (Northgate starts at 8788)
    // with the local D1 database. The dev server passes /api through to it, same-origin.
    server: {
      host: "localhost",
      port,
      strictPort: true,
      proxy: { "/api": { target: `http://localhost:${8788 + port - 8081}`, changeOrigin: false } },
    },
    preview: { host: "localhost", port, strictPort: true },
    build: { outDir: `dist/${mode}`, emptyOutDir: true },
  };
});
