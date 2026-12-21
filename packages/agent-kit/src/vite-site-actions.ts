import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/*
 * Serve and build the site's actions module at /site-actions.js, the URL the manifest's
 * actions.module names and the runtime imports.
 *
 * The page and the actions must share one copy of the site's state (agentify-website,
 * site_actions.md, "Import it by the same URL"). So the actions are a second entry of the
 * same build: both entries import the store as one shared chunk, by one URL. In dev, the
 * plugin answers /site-actions.js with the TypeScript source, which imports the store by
 * the same /src/... URL the page uses.
 */

const PUBLIC_PATH = "/site-actions.js";

export function siteActions(source = "src/agent/site-actions.ts"): Plugin {
  let root = process.cwd();
  let target: "local" | "prod" | undefined;
  return {
    name: "bb-site-actions",
    enforce: "pre",
    // Both local conformance and Pages use vite build. Match the agent manifest
    // rendered immediately before this build instead of inferring from NODE_ENV.
    load(id) {
      if (
        !target ||
        !id.startsWith(path.resolve(root, "../../sites") + path.sep) ||
        !id.endsWith(".json")
      )
        return;
      const site = JSON.parse(readFileSync(id, "utf8"));
      const origin = site.origins[target];
      if (!origin) throw new Error("Missing site origin for " + target);
      site.origins = { local: origin, prod: target === "prod" ? origin : null };
      return JSON.stringify(site);
    },
    configResolved(config) {
      root = config.root;
      if (config.command === "build") {
        const manifest = JSON.parse(
          readFileSync(path.join(config.publicDir, "agent-manifest.json"), "utf8"),
        );
        target = new URL(manifest.llm_router.base_url).protocol === "https:" ? "prod" : "local";
      }
    },
    config(config) {
      const base = config.root ?? process.cwd();
      return {
        build: {
          rollupOptions: {
            input: {
              index: path.resolve(base, "index.html"),
              "site-actions": path.resolve(base, source),
            },
            // Keep registerActions: by default an app build drops an entry's exports.
            preserveEntrySignatures: "strict",
            output: {
              entryFileNames: (chunk) =>
                chunk.name === "site-actions" ? "site-actions.js" : "assets/[name]-[hash].js",
            },
          },
        },
      };
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.headers.host === "localhost:8090") {
          res.writeHead(302, { Location: "http://127.0.0.1:8090" + (req.url ?? "/") });
          return res.end();
        }
        if (req.url === PUBLIC_PATH || req.url?.startsWith(`${PUBLIC_PATH}?`)) {
          req.url = `/${path.relative(root, path.resolve(root, source)).split(path.sep).join("/")}`;
        }
        next();
      });
    },
  };
}

// A new URL forces the browser's separate favicon cache to notice artwork changes.
// Both Vite dev and the Pages build use the files emitted by pnpm agent:build.
export function siteIcons(): Plugin {
  let dir: string;
  return {
    name: "bb-site-icons",
    configResolved(config) {
      dir = config.publicDir;
    },
    transformIndexHtml(html) {
      const name = readdirSync(dir).find((file) => /^[a-f0-9]{12}-favicon\.svg$/.test(file));
      if (!name) throw new Error("Missing site icons. Run pnpm agent:build.");
      const prefix = name.split("-")[0];
      return html.replace(
        /href="\/(favicon\.svg|favicon\.png|apple-touch-icon\.png)"/g,
        `href="/${prefix}-$1"`,
      );
    },
  };
}
