// Copy the agentify-website skill's browser runtime into each site's public folder,
// unchanged, and prove every copy is byte-identical to the skill's.
//
//   node scripts/sync-runtime.mjs           copy, then verify
//   node scripts/sync-runtime.mjs --check   verify only; exit 1 on any difference
//
// The runtime is never edited here (agentify-website SKILL.md, "Rules").
import { createHash } from "node:crypto";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { SKILL_DIR, loadSites, publicDirOf } from "./lib/sites.mjs";

const SOURCE = path.join(SKILL_DIR, "runtime");

/** Every file under a folder, as a map of relative path to sha256. */
function digests(dir) {
  const out = new Map();
  const walk = (current) => {
    for (const name of readdirSync(current)) {
      const file = path.join(current, name);
      if (statSync(file).isDirectory()) walk(file);
      else
        out.set(
          path.relative(dir, file),
          createHash("sha256").update(readFileSync(file)).digest("hex"),
        );
    }
  };
  walk(dir);
  return out;
}

/** The differences between the skill's runtime and one copy, as readable lines. */
export function compareRuntime(copy) {
  if (!existsSync(copy)) return [`${copy} is missing.`];
  const want = digests(SOURCE);
  const have = digests(copy);
  const problems = [];
  for (const [file, hash] of want) {
    if (!have.has(file)) problems.push(`${file} is missing`);
    else if (have.get(file) !== hash) problems.push(`${file} differs from the skill's copy`);
  }
  for (const file of have.keys())
    if (!want.has(file)) problems.push(`${file} is not in the skill's runtime`);
  return problems;
}

export function runtimeTargets() {
  const { desk, banks } = loadSites();
  return [desk, ...banks].map((site) => ({ site, dir: path.join(publicDirOf(site), "runtime") }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const checkOnly = process.argv.includes("--check");
  let failed = false;
  for (const { site, dir } of runtimeTargets()) {
    if (!checkOnly) {
      rmSync(dir, { recursive: true, force: true });
      cpSync(SOURCE, dir, { recursive: true });
    }
    const problems = compareRuntime(dir);
    if (problems.length) {
      failed = true;
      console.error(`ERROR: ${site.id} runtime: ${problems.join("; ")}`);
    } else {
      console.log(
        `OK: ${path.relative(process.cwd(), dir)} is identical to the skill's runtime (${digests(dir).size} files).`,
      );
    }
  }
  process.exit(failed ? 1 : 0);
}
