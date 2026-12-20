import { BankSiteSchema } from "@bb/schemas";
import northgate from "../../../../sites/northgate.json";
import riverside from "../../../../sites/riverside.json";
import hillview from "../../../../sites/hillview.json";
import { createApp } from "../../server/app.js";
import type { Env } from "../../server/d1.js";

// Pages projects share this entry point. Only the project's own D1 binding
// selects an API. A request cannot switch databases through headers or input.
const banks = [northgate, riverside, hillview].map((config) => {
  const site = BankSiteSchema.parse(config);
  return { site, app: createApp({ site }) };
});

interface PagesContext {
  request: Request;
  env: Env;
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export function onRequest(context: PagesContext) {
  const bound = banks.filter(({ site }) => context.env[site.database.binding]);
  const selected = bound[0];
  const origin = new URL(context.request.url).origin;
  const owner = banks.find(
    ({ site }) => site.origins.local === origin || site.origins.prod === origin,
  );
  if (!selected || bound.length !== 1 || (owner && owner !== selected))
    return Response.json({ ok: false, reason: "Check this bank's D1 binding." }, { status: 503 });
  return selected.app.fetch(context.request, context.env, {
    waitUntil: (promise: Promise<unknown>) => context.waitUntil(promise),
    passThroughOnException: () => context.passThroughOnException(),
    props: {},
  });
}
