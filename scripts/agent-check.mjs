// Check every site's agent files without writing anything:
// the runtime copies match the skill's, and build_network.mjs --check passes.
//
//   node scripts/agent-check.mjs
import path from "node:path";
import { buildNetwork } from "./lib/build-network.mjs";
import { ROOT, loadSites } from "./lib/sites.mjs";
import { compareRuntime, runtimeTargets } from "./sync-runtime.mjs";

let ok = true;
for (const { site, dir } of runtimeTargets()) {
  const problems = compareRuntime(dir);
  if (problems.length) {
    ok = false;
    console.error(`ERROR: ${site.id} runtime: ${problems.join("; ")}. Run pnpm agent:build.`);
  } else {
    console.log(`OK: ${path.relative(ROOT, dir)} is identical to the skill's runtime.`);
  }
}

const { desk, banks } = loadSites();
for (const site of [desk, ...banks]) {
  console.log(`\n== build_network.mjs --check: ${site.id} (${site.networkName})`);
  ok = buildNetwork(site, { check: true }) && ok;
}
console.log(ok ? "\nAll agent files are up to date." : "\nAgent check failed.");
process.exit(ok ? 0 : 1);
