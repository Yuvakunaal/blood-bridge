// Build every site's agent files for one environment:
// sync the runtime, render the templates, then let the skill's build_network.mjs write
// the network JSON, discovery files and bridge page. Ends with the same check as
// `pnpm agent:check`.
//
//   node scripts/agent-build.mjs [--env local|prod]
import { spawnSync } from "node:child_process";
import path from "node:path";
import { buildNetwork } from "./lib/build-network.mjs";
import { ROOT, envFromArgs, loadSites } from "./lib/sites.mjs";
import { renderAll } from "./render-agent-files.mjs";

const env = envFromArgs(process.argv);
const sync = spawnSync(process.execPath, [path.join(ROOT, "scripts", "sync-runtime.mjs")], {
  cwd: ROOT,
  stdio: "inherit",
});
if (sync.status !== 0) process.exit(1);

for (const [id, ...files] of await renderAll(env))
  console.log(`Rendered ${id} (${env}): ${files.join(", ")}`);

const { desk, banks } = loadSites();
let ok = true;
for (const site of [desk, ...banks]) {
  console.log(`\n== Build ${site.id}: ${site.networkName}`);
  ok = buildNetwork(site, { check: false }) && ok;
}
process.exit(ok ? 0 : 1);
