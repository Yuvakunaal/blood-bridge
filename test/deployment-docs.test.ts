import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import northgate from "../sites/northgate.json";
import riverside from "../sites/riverside.json";
import hillview from "../sites/hillview.json";
import desk from "../sites/blood-bridge.json";
import worker from "../apps/blood-bank/wrangler.nightly.example.json";

const read = (file: string) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
it("maps the live sites and scheduled sample maintenance to the published bank configs", () => {
  const record = read("docs/runbook-m3.md").split("## Step 3")[0]!;
  expect(record).toContain(desk.origins.prod);
  expect(record).toContain(worker.name);
  expect(record).toContain(worker.triggers.crons[0]!);
  for (const site of [northgate, riverside, hillview]) {
    const line = record.split("\n").find((l) => l.includes(site.origins.prod));
    expect(line).toContain(site.database.binding);
    expect(line).toContain("| " + site.database.name + " |");
    expect(worker.d1_databases).toContainEqual(
      expect.objectContaining({
        binding: site.database.binding,
        database_name: site.database.name,
      }),
    );
  }
});
