// Serve only built assets on the origins embedded in the local agent networks.
// The generated Pages headers currently use exact paths, without wildcards.
import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { appDirOf, loadSites, originOf } from "./lib/sites.mjs";

const types = {
  ".html": "text/html; charset=utf-8",
  ".json": "application/json",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".hocon": "text/plain; charset=utf-8",
};

function readHeaders(dir) {
  const rules = new Map();
  let current;
  for (const line of readFileSync(join(dir, "_headers"), "utf8").split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (line.startsWith("/") && !line.includes("*")) {
      current = {};
      rules.set(line, current);
      continue;
    }
    const header = /^\s+([^:]+):\s*(.+)$/.exec(line);
    if (!current || !header) throw new Error(`Unsupported _headers rule: ${line}`);
    current[header[1]] = header[2];
  }
  return rules;
}

function serve(site) {
  const dir = join(appDirOf(site), "dist", site.kind === "desk" ? "" : site.id);
  const origin = originOf(site, "local");
  const { hostname, port } = new URL(origin);
  const headers = readHeaders(dir);
  const assets = new Map();
  for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || file.name === "_headers") continue;
    const path = join(file.parentPath, file.name);
    assets.set(path.slice(dir.length), readFileSync(path));
  }
  if (
    JSON.parse(assets.get("/agent-manifest.json")).llm_router.base_url !==
    origin + "/demo-llm/v1"
  ) {
    throw new Error("Run pnpm build:local before serving local sites.");
  }
  const server = createServer((req, res) => {
    const path = req.url.split("?")[0];
    const file = path === "/" ? "/index.html" : path;
    const data = assets.get(file);
    if (req.method !== "GET" && req.method !== "HEAD") return res.writeHead(405).end();
    if (!data) return res.writeHead(404).end();
    res.writeHead(200, {
      "Content-Type": types[extname(file)] ?? "application/octet-stream",
      "Cache-Control": "no-store",
      ...headers.get(path),
    });
    res.end(data);
  });
  server.on("error", (error) => {
    console.error(`Cannot serve ${origin}: ${error.message}`);
    process.exit(1);
  });
  server.listen(Number(port), hostname, () => console.log(`${site.name} at ${origin}/`));
}
// --only <site id> serves one site; pnpm local serves Northgate with wrangler instead.
const only = process.argv.includes("--only")
  ? process.argv[process.argv.indexOf("--only") + 1]
  : null;
const { desk, banks } = loadSites();
for (const site of [desk, ...banks]) if (!only || site.id === only) serve(site);
