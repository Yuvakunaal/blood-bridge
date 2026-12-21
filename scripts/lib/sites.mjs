// The sites this repo builds, read from sites/*.json, and where each one's files go.
// Full schema validation is shared by the checker and the renderer.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const SKILL_DIR = path.join(ROOT, "agentic-web", "skills", "agentify-website");
export const ENVS = ["local", "prod"];

/** Every site file, desk first. */
export function loadSites(dir = path.join(ROOT, "sites"), schema) {
  const seen = new Map();
  const sites = [];
  for (const name of readdirSync(dir)
    .filter((n) => n.endsWith(".json"))
    .sort()) {
    const file = "sites/" + name;
    let site;
    try {
      site = JSON.parse(readFileSync(path.join(dir, name), "utf8"));
    } catch {
      throw new Error(file + ": cannot read valid JSON.");
    }
    if (!site || !["desk", "bank"].includes(site.kind))
      throw new Error(file + ": kind must be desk or bank.");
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
      let value = field.split(".").reduce((obj, key) => obj?.[key], site);
      if (value == null) continue;
      let namespace = field;
      if (field.startsWith("origins.")) {
        namespace = "origin";
        try {
          value = new URL(value).origin;
        } catch {
          throw new Error(file + ": invalid " + field);
        }
      }
      if (field.endsWith("Prefix")) namespace = "prefix";
      const key = namespace + ":" + value;
      const previous = seen.get(key);
      if (previous) throw new Error(file + ": duplicate " + field + " conflicts with " + previous);
      seen.set(key, file + " " + field);
    }
    if (schema) {
      const result = schema.safeParse(site);
      if (!result.success)
        throw new Error(
          file +
            ": " +
            result.error.issues.map((i) => i.path.join(".") + " " + i.message).join(", "),
        );
    }
    if (name !== site.id + ".json") throw new Error(file + ": filename must match id " + site.id);
    sites.push(site);
  }
  const desks = sites.filter((s) => s.kind === "desk");
  if (desks.length !== 1) throw new Error("sites/ requires exactly one desk (kind: desk).");
  return {
    desk: desks[0],
    banks: sites.filter((s) => s.kind === "bank").sort((a, b) => a.id.localeCompare(b.id)),
  };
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
