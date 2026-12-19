// Run both sites on this computer, as they run on Pages:
//   Blood Bridge  http://127.0.0.1:8090/  (built files, scripts/serve-local.mjs)
//   Northgate     http://localhost:8081/  (built files + Pages Functions + local D1,
//                                          wrangler pages dev)
//
//   pnpm local            build both sites for local origins, migrate, then serve
//   pnpm local --no-build serve the last local build
//
// Ctrl-C stops both. Nothing here uses a Cloudflare account or any key.
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { ROOT } from "./lib/sites.mjs";
import { BANK_DIR, WRANGLER, migrateLocal, pagesDevArgs } from "./northgate-d1.mjs";

if (!process.argv.includes("--no-build")) {
  const build = spawnSync("pnpm", ["build:local"], { cwd: ROOT, stdio: "inherit" });
  if (build.status !== 0) process.exit(1);
}
migrateLocal();

const children = [
  spawn(
    process.execPath,
    [path.join(ROOT, "scripts", "serve-local.mjs"), "--only", "blood-bridge"],
    {
      cwd: ROOT,
      stdio: "inherit",
    },
  ),
  spawn(WRANGLER, pagesDevArgs("dist/northgate", 8081), {
    cwd: BANK_DIR,
    stdio: "inherit",
    env: { ...process.env, CI: "1" },
  }),
];
const stop = () => {
  for (const child of children) child.kill("SIGINT");
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
for (const child of children)
  child.on("exit", (code) => {
    if (code) {
      stop();
      process.exitCode = code;
    }
  });
setTimeout(() => {
  console.log("\nBlood Bridge  http://127.0.0.1:8090/");
  console.log(
    "Northgate     http://localhost:8081/  (staff: http://localhost:8081/?persona=staff)",
  );
  console.log("Press Ctrl-C to stop both.\n");
}, 4000);
