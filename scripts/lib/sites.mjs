// The sites this repo builds, read from sites/*.json, and where each one's files go.
// The apps check these files against @bb/schemas when they load; this module only needs
// the fields the agent build uses.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const SKILL_DIR = path.join(ROOT, "agentic-web", "skills", "agentify-website");
export const ENVS = ["local", "prod"];

/** Every site file, desk first. */
export function loadSites() {
  const dir = path.join(ROOT, "sites");
  const sites = readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => JSON.parse(readFileSync(path.join(dir, name), "utf8")));
  const desk = sites.find((s) => s.kind === "desk");
  const banks = sites.filter((s) => s.kind === "bank").sort((a, b) => a.id.localeCompare(b.id));
  if (!desk) throw new Error("sites/ has no desk site (kind: desk).");
  for (const field of [
    "id",
    "networkName",
    "origins.local",
    "origins.prod",
    "unitPrefix",
    "holdPrefix",
    "database.binding",
    "database.name",
  ]) {
    const values = [desk, ...banks]
      .map((site) => field.split(".").reduce((value, key) => value?.[key], site))
      .filter(Boolean);
    if (new Set(values).size !== values.length) throw new Error("Duplicate site config: " + field);
  }
  return { desk, banks };
}

/** A site's origin for this environment. Production needs the live https origin set. */
export function originOf(site, env) {
  const origin = env === "prod" ? site.origins.prod : site.origins.local;
  if (!origin) {
    throw new Error(
      `sites/${site.id}.json has no origins.${env}. Set it before building for ${env}.`,
    );
  }
  return origin;
}

/** The folder each site's agent files are written to: the app's Vite public folder. */
export function publicDirOf(site) {
  return site.kind === "desk"
    ? path.join(ROOT, "apps", "blood-bridge", "public")
    : path.join(ROOT, "apps", "blood-bank", "public", site.id);
}

/** The app folder that holds a site's templates (agent/) and static files (static/). */
export function appDirOf(site) {
  return path.join(ROOT, "apps", site.kind === "desk" ? "blood-bridge" : "blood-bank");
}

/** Read --env local|prod from the arguments. Local is the default. */
export function envFromArgs(argv) {
  const index = argv.indexOf("--env");
  const env = index >= 0 ? argv[index + 1] : "local";
  if (!ENVS.includes(env)) throw new Error(`--env must be one of ${ENVS.join(", ")}.`);
  return env;
}
