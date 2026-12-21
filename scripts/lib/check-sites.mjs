import { loadSites, ROOT } from "./sites.mjs";
export async function checkSites(dir) {
  const { createServer } = await import("vite");
  const server = await createServer({
    configFile: false,
    root: ROOT,
    server: { middlewareMode: true, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { SiteConfigSchema } = await server.ssrLoadModule("/packages/schemas/src/index.ts");
    return loadSites(dir, SiteConfigSchema);
  } finally {
    await server.close();
  }
}
