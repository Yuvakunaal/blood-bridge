// Browser checks run the real bank API against a fresh SQLite D1 adapter.
// Communicate over stdin/stdout only. No listening socket or local Wrangler state.
import { loadSites } from "./lib/sites.mjs";
import { createInterface } from "node:readline";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  logLevel: "silent",
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { apiFetch } = await server.ssrLoadModule("/apps/blood-bank/test/api-fetch.ts");
  const site = loadSites().banks.find((b) => b.id === (process.argv[2] ?? "northgate"));
  if (!site) throw new Error("Unknown bank");
  const api = apiFetch({ site });
  for await (const line of createInterface({ input: process.stdin })) {
    const { path, method, body } = JSON.parse(line);
    const response = await api.fetch(site.origins.local + "/api/" + path, {
      method,
      headers: { "content-type": "application/json" },
      body,
    });
    process.stdout.write(
      JSON.stringify({ status: response.status, data: await response.json() }) + "\n",
    );
  }
  api.db.sqlite.close();
} finally {
  await server.close();
}
