import { z } from "zod";
import { BankSiteSchema } from "@bb/schemas";
import northgate from "../../../sites/northgate.json";
import riverside from "../../../sites/riverside.json";
import hillview from "../../../sites/hillview.json";
import type { Env } from "./d1.js";
import { restore } from "./maintenance.js";

z.config({ jitless: true });
export default {
  async scheduled(event: { scheduledTime: number }, env: Env) {
    const runs = await Promise.allSettled(
      [northgate, riverside, hillview].map(async (config) => {
        const site = BankSiteSchema.parse(config);
        const db = env[site.database.binding];
        if (!db) throw new Error("Missing binding " + site.database.binding);
        const result = await restore(db, site, new Date(event.scheduledTime), true);
        console.log(site.id, result.ok ? "seed restored" : "already restored");
      }),
    );
    const failures = runs.filter((r) => r.status === "rejected");
    if (failures.length)
      throw new AggregateError(
        failures.map((f) => f.reason),
        "Bank maintenance incomplete",
      );
  },
};
