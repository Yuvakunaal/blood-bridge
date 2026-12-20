// Serve the desk and each independent Pages site with its own local D1 database.
import { spawn, spawnSync } from "node:child_process";
import { ROOT, loadSites } from "./lib/sites.mjs";
import { migrateLocal, startBank } from "./northgate-d1.mjs";

if (!process.argv.includes("--no-build")) {
  const build = spawnSync("pnpm", ["build:local"], { cwd: ROOT, stdio: "inherit" });
  if (build.status !== 0) process.exit(1);
}
const { desk, banks } = loadSites();
for (const bank of banks) migrateLocal(bank);
const children = [
  spawn(process.execPath, ["scripts/serve-local.mjs", "--only", desk.id], {
    cwd: ROOT,
    stdio: "inherit",
  }),
];
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill("SIGINT");
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
function watch(child) {
  child.on("exit", (code) => {
    if (!stopping) {
      process.exitCode = code || 1;
      stop();
    }
  });
}
watch(children[0]);
// Wrangler picks an internal socket during startup. Let each worker bind before
// starting the next one so concurrent processes cannot pick the same socket.
for (const bank of banks) {
  if (stopping) break;
  const child = startBank(bank);
  children.push(child);
  watch(child);
  let ready = false;
  for (let i = 0; i < 120 && !stopping; i++) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    try {
      const response = await fetch(bank.origins.local + "/api/stock", {
        signal: AbortSignal.timeout(1500),
      });
      if (response.ok && (await response.json()).bank.id === bank.id) {
        ready = true;
        break;
      }
    } catch {
      /* Worker is still starting. */
    }
  }
  if (!ready && !stopping) {
    stop();
    throw new Error(bank.name + " did not serve its own stock");
  }
}
if (!stopping) {
  for (const site of [desk, ...banks]) console.log(site.name, site.origins.local + "/");
  console.log("Press Ctrl-C to stop all four sites.");
}
