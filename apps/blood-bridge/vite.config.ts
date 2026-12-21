import { siteActions, siteIcons } from "@bb/agent-kit/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Blood Bridge is served on 127.0.0.1:8090 (8080 is often taken, here by Jenkins) and the
// banks on other host names, so the runtime's saved key cookie never reaches a bank
// (agentify-website, "Two linked sites"). public/ holds the generated agent files
// (pnpm agent:build); site-actions.js is a second entry of this build.
export default defineConfig({
  plugins: [react(), tailwindcss(), siteActions(), siteIcons()],
  server: { host: "127.0.0.1", port: 8090, strictPort: true },
  preview: { host: "127.0.0.1", port: 8090, strictPort: true },
});
