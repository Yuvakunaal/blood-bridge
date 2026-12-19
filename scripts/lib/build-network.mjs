// Run the agentify-website skill's build_network.mjs for one site, unchanged.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { ROOT, SKILL_DIR, publicDirOf } from "./sites.mjs";

export function buildNetwork(site, { check }) {
  const dir = publicDirOf(site);
  const args = [
    path.join(SKILL_DIR, "scripts", "build_network.mjs"),
    path.relative(ROOT, path.join(dir, `${site.networkName}.hocon`)),
    "--manifest",
    path.relative(ROOT, path.join(dir, "agent-manifest.json")),
  ];
  if (check) args.push("--check");
  const result = spawnSync(process.execPath, args, { cwd: ROOT, stdio: "inherit" });
  return result.status === 0;
}
