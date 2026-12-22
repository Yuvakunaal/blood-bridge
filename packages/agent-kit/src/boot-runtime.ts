import { installProviderBoundary } from "./provider.js";
import type { BootResult } from "./runtime-types.js";

/*
 * Boot the agentic-web runtime into a mount element, once per element.
 *
 * The runtime is loaded from the site's own runtime/ folder by URL, as the skill's
 * site.js does, never bundled: it must stay the unchanged copy that sync-runtime.mjs
 * verifies, and runtime/trusted-types.js must load by exactly one URL. React's
 * StrictMode runs effects twice in development, so the boot is cached per element.
 */

const booted = new WeakMap<HTMLElement, Promise<BootResult>>();

export interface BootOptions {
  /** The folder that holds agent-manifest.json, such as "http://127.0.0.1:8090/". */
  siteBase: string;
  /** Origins of the partner sites this page may contact. An AI provider is never one. */
  partners?: readonly string[];
  /** Runs once, after boot and before the visitor can type: install site hooks here. */
  onBoot?: (result: BootResult) => void;
}

export function bootRuntime(
  mount: HTMLElement,
  { siteBase, partners, onBoot }: BootOptions,
): Promise<BootResult> {
  const existing = booted.get(mount);
  if (existing) return existing;
  const promise = (async () => {
    installProviderBoundary(partners);
    const runtimeUrl = new URL("runtime/index.js", siteBase).href;
    const { boot } = (await import(/* @vite-ignore */ runtimeUrl)) as {
      boot: (
        root: HTMLElement,
        opts: { originUrl: string; sandboxWorkerUrl: string },
      ) => Promise<BootResult>;
    };
    const result = await boot(mount, {
      originUrl: siteBase,
      sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
    });
    onBoot?.(result);
    return result;
  })();
  booted.set(mount, promise);
  return promise;
}
