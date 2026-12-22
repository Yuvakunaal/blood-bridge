import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { appDirOf, loadSites, ROOT, originOf } from "./lib/sites.mjs";
import { stageDatabase } from "./northgate-d1.mjs";
import { compareRuntime } from "./sync-runtime.mjs";
import { assertPublicAsset } from "./lib/pages-assets.mjs";

const { desk, banks } = loadSites();
const site = [desk, ...banks].find((s) => s.id === process.argv[2]);
if (!site) throw new Error("Unknown site ID");
const bank = site.kind === "bank";
const run = (args) => execFileSync(process.execPath, args, { cwd: ROOT, stdio: "inherit" });
run(["scripts/agent-build.mjs", "--env", "prod"]);
const app = appDirOf(site);
execFileSync("pnpm", ["--dir", app, bank ? `build:${site.id}` : "build"], { stdio: "inherit" });
const dir = join(app, "dist", bank ? site.id : "");
const required = [
  "index.html",
  "404.html",
  "_headers",
  "agent-manifest.json",
  "agent-mcp.json",
  "links.json",
  "site-actions.js",
  site.networkName + ".network.json",
  site.networkName + ".hocon",
  ".well-known/nsdeploy.json",
  ".well-known/nsdeploy-agent.json",
  "bridge/action-bridge.html",
  "bridge/agent-manifest.json",
  bank ? "bridge/bridge-actions.js" : "demo-sw.js",
];
for (const file of required) {
  const data = readFileSync(join(dir, file), "utf8");
  if (!data.trim()) throw new Error("Empty " + file);
  if (file.endsWith(".json")) JSON.parse(data);
}
// Each bank's Pages project (root directory apps/blood-bank) deploys its API from
// functions/ and needs the D1 migrations applied once (docs/deployment.md).
if (bank) {
  stageDatabase(site);
  for (const file of [
    "functions/api/[[route]].ts",
    "migrations/0001_init.sql",
    "migrations/0002_seed.sql",
    "migrations/0003_split_holds.sql",
    "migrations/0004_request_guard.sql",
    "migrations/0005_active_children.sql",
    "migrations/0006_demo.sql",
  ])
    if (!readFileSync(join(app, file), "utf8").trim()) throw new Error("Empty " + file);
}
const manifest = JSON.parse(readFileSync(join(dir, "agent-manifest.json"), "utf8"));
if (manifest.llm_router.base_url !== originOf(site, "prod") + "/demo-llm/v1")
  throw new Error("Unexpected router origin");
// Upstream includes loopback detection and example URLs. Require a byte-identical
// runtime instead of rewriting it. Check every other text file, including bundles.
const changes = compareRuntime(join(dir, "runtime"));
if (changes.length) throw new Error(changes.join(", "));
for (const file of readdirSync(dir, { recursive: true })) {
  const full = join(dir, file);
  if (
    !statSync(full).isFile() ||
    file.split(/[\\/]/)[0] === "runtime" ||
    /\.(woff2|png|ico)$/.test(file)
  )
    continue;
  assertPublicAsset(file, readFileSync(full, "utf8"));
}
console.log(
  "Verified Pages output:",
  relative(ROOT, dir),
  required.length,
  "required files and unchanged runtime",
);
