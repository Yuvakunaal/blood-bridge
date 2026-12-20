// Render each site's agent files from its app's agent/ templates and sites/*.json, for
// one environment, into the app's public folder (which Vite copies unchanged).
//
//   node scripts/render-agent-files.mjs [--env local|prod]
//
// Writes per site: <network>.hocon, agent-manifest.json, links.json, _headers and the
// app's static/ files. For each bank it also bundles bridge/bridge-actions.js, with that
// bank's site file and the desk's origin built in. scripts/agent-build.mjs then runs the
// skill's build_network.mjs, which writes the network JSON, discovery files and bridge page.
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { ROOT, appDirOf, envFromArgs, loadSites, originOf, publicDirOf } from "./lib/sites.mjs";

/** Replace @@NAME@@ tokens. A JSON value given for a quoted token replaces the quotes too. */
function fill(text, tokens, file) {
  let out = text;
  for (const [name, value] of Object.entries(tokens)) {
    if (typeof value !== "string") out = out.replaceAll(`"@@${name}@@"`, JSON.stringify(value));
    else out = out.replaceAll(`@@${name}@@`, value);
  }
  const left = out.match(/@@[A-Z_]+@@/);
  if (left) throw new Error(`${file}: token ${left[0]} has no value.`);
  return out;
}

/** Empty a public folder, keeping the runtime copy that sync-runtime.mjs manages. */
function clean(dir) {
  mkdirSync(dir, { recursive: true });
  for (const name of readdirSync(dir)) {
    if (name !== "runtime") rmSync(path.join(dir, name), { recursive: true, force: true });
  }
}

function render(site, { template, out, tokens }) {
  const source = path.join(appDirOf(site), "agent", template);
  const text = fill(readFileSync(source, "utf8"), tokens, path.relative(process.cwd(), source));
  if (out.endsWith(".json")) JSON.parse(text);
  writeFileSync(path.join(publicDirOf(site), out), text);
  return out;
}

// The early theme script must run before paint. Only its exact contents may
// execute inline. Never put this document policy on the partner bridge frame.
function pagePolicy(site, peers) {
  const html = readFileSync(path.join(appDirOf(site), "index.html"), "utf8");
  const hashes = Array.from(
    html.matchAll(/<script>([\s\S]*?)<\/script>/g),
    ([, code]) => "'sha256-" + createHash("sha256").update(code).digest("base64") + "'",
  );
  return [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self' " + hashes.join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "connect-src 'self' https: " + peers.join(" "),
    "frame-src 'self' " + peers.join(" "),
  ].join("; ");
}

function copyStatic(site) {
  const dir = path.join(appDirOf(site), "static");
  if (existsSync(dir)) cpSync(dir, publicDirOf(site), { recursive: true });
}

/** Bundle the bank's bridge actions into one self-contained file, as the bridge frame needs. */
async function bundleBridgeActions(bank, deskOrigin, bankOrigin) {
  const appDir = appDirOf(bank);
  const { build } = await import("vite");
  await build({
    configFile: false,
    root: appDir,
    publicDir: false,
    logLevel: "warn",
    define: {
      __BANK_SITE__: JSON.stringify({
        ...bank,
        origins: { local: bankOrigin, prod: bankOrigin.startsWith("https:") ? bankOrigin : null },
      }),
      __BANK_PAGE__: JSON.stringify(`${bankOrigin}/`),
      __CALLER_ORIGINS__: JSON.stringify([deskOrigin]),
      // The hold window renders with React; library builds leave this to the consumer.
      "process.env.NODE_ENV": JSON.stringify("production"),
    },
    build: {
      outDir: path.join(publicDirOf(bank), "bridge"),
      emptyOutDir: false,
      minify: false,
      lib: {
        entry: path.join(appDir, "src", "agent", "bridge-actions.ts"),
        formats: ["es"],
        fileName: () => "bridge-actions.js",
      },
      // The hold window is its own chunk, bridge/write-window.js, loaded only in the window.
      rollupOptions: { output: { chunkFileNames: "[name].js" } },
    },
  });
  return "bridge/bridge-actions.js";
}

export async function renderAll(env) {
  const { desk, banks } = loadSites();
  // Validate the same schema used by the browser and Functions before writing any output.
  // Vite's validation server otherwise defaults NODE_ENV to development, which
  // makes the subsequent bridge build request React's development JSX helpers.
  process.env.NODE_ENV = "production";
  const { createServer } = await import("vite");
  const server = await createServer({
    configFile: false,
    root: ROOT,
    server: { middlewareMode: true, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { BankSiteSchema } = await server.ssrLoadModule("/packages/schemas/src/index.ts");
    for (const bank of banks) BankSiteSchema.parse(bank);
  } finally {
    await server.close();
  }
  const deskOrigin = originOf(desk, env);
  const written = [];

  clean(publicDirOf(desk));
  copyStatic(desk);
  const { build } = await import("vite");
  await build({
    configFile: false,
    publicDir: false,
    logLevel: "warn",
    build: {
      outDir: publicDirOf(desk),
      emptyOutDir: false,
      lib: {
        entry: path.join(ROOT, "packages/agent-kit/src/demo-model/worker.ts"),
        formats: ["es"],
        fileName: () => "demo-sw.js",
      },
    },
  });
  // Only publish partners the desk can actually contact. Step 4 expands this list.
  const peers = banks.filter((bank) => bank.id === "northgate");
  const bankTokens = Object.fromEntries(
    banks.flatMap((bank) => {
      const key = bank.id.toUpperCase().replace(/[^A-Z0-9]/g, "_");
      return [
        [`${key}_NETWORK_URL`, `${originOf(bank, env)}/${bank.networkName}`],
        [`${key}_NAME`, bank.name],
      ];
    }),
  );
  const deskTokens = {
    ...bankTokens,
    PAGE_POLICY: pagePolicy(
      desk,
      peers.map((bank) => originOf(bank, env)),
    ),
    NETWORK: desk.networkName,
    DEMO_ROUTER: `${deskOrigin}/demo-llm/v1`,
    ALLOWED_PEERS: peers.map((bank) => originOf(bank, env)),
  };
  written.push([
    desk.id,
    "demo-sw.js",
    render(desk, {
      template: `${desk.networkName}.hocon.tmpl`,
      out: `${desk.networkName}.hocon`,
      tokens: deskTokens,
    }),
    render(desk, {
      template: "agent-manifest.tmpl.json",
      out: "agent-manifest.json",
      tokens: deskTokens,
    }),
    render(desk, { template: "links.tmpl.json", out: "links.json", tokens: deskTokens }),
    render(desk, { template: "_headers.tmpl", out: "_headers", tokens: deskTokens }),
  ]);

  for (const bank of banks) {
    const bankOrigin = originOf(bank, env);
    clean(publicDirOf(bank));
    copyStatic(bank);
    const tokens = {
      PAGE_POLICY: pagePolicy(bank, []),
      NETWORK: bank.networkName,
      BANK_NAME: bank.name,
      BANK_AGENT: bank.agentName,
      ACCENT: bank.accent,
      DEMO_ROUTER: `${bankOrigin}/demo-llm/v1`,
    };
    written.push([
      bank.id,
      render(bank, { template: "bank.hocon.tmpl", out: `${bank.networkName}.hocon`, tokens }),
      render(bank, { template: "agent-manifest.tmpl.json", out: "agent-manifest.json", tokens }),
      render(bank, { template: "links.tmpl.json", out: "links.json", tokens }),
      render(bank, { template: "_headers.tmpl", out: "_headers", tokens }),
      await bundleBridgeActions(bank, deskOrigin, bankOrigin),
    ]);
  }
  return written;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const env = envFromArgs(process.argv);
  const written = await renderAll(env);
  for (const [id, ...files] of written) console.log(`Rendered ${id} (${env}): ${files.join(", ")}`);
}
