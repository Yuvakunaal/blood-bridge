import { BankSiteSchema } from "@bb/schemas";
import siteConfig from "../../../../sites/northgate.json";
import { createApp } from "../../server/app.js";
import type { Env } from "../../server/d1.js";

/*
 * Cloudflare Pages Function for every /api/* path on Northgate's origin. Pages runs it
 * only for /api/*: every other path is a static file with the generated _headers.
 * The Northgate Pages project's root directory is apps/blood-bank, so this folder is
 * its functions/ folder (docs/plan-m2.md, decision 1).
 */
const app = createApp({ site: BankSiteSchema.parse(siteConfig) });

interface PagesContext {
  request: Request;
  env: Env;
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export const onRequest = (context: PagesContext) =>
  app.fetch(context.request, context.env, {
    waitUntil: (promise: Promise<unknown>) => context.waitUntil(promise),
    passThroughOnException: () => context.passThroughOnException(),
    props: {},
  });
