import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import northgate from "../sites/northgate.json";
import riverside from "../sites/riverside.json";
import hillview from "../sites/hillview.json";
import desk from "../sites/blood-bridge.json";
import worker from "../apps/blood-bank/wrangler.nightly.example.json";

const read = (file: string) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
it("maps the live sites and scheduled sample maintenance to the published bank configs", () => {
  const record = read("docs/deployment.md").split("## Step 3")[0]!;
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

it("takes visitors to all live sites and includes the captured walkthrough", () => {
  const readme = read("README.md");
  for (const site of [desk, northgate, riverside, hillview])
    expect(readme).toContain("](" + site.origins.prod + "/)");
  expect(readme).toContain(
    "git clone --recurse-submodules https://github.com/Yuvakunaal/blood-bridge.git",
  );
  for (const capture of ["activity", "comparison", "approved", "staff"]) {
    const path = "docs/screenshots/" + capture + ".png";
    expect(readme).toContain("](" + path + ")");
    expect(
      readFileSync(new URL("../" + path, import.meta.url))
        .subarray(1, 4)
        .toString(),
    ).toBe("PNG");
  }
});

it("ends the submission walkthrough with all four live sites and a safe sample request", () => {
  const draft = read("docs/submission.md");
  expect(draft).toContain("Sample data. Not for clinical use.");
  const walkthrough = draft.split("## Test it in 3 minutes")[1]!;
  expect(walkthrough).toContain("4 units of O negative, needed within 3 hours");
  expect(walkthrough).toContain("Break it");
  for (const site of [desk, northgate, riverside, hillview])
    expect(walkthrough.trim().split("\n").at(-1)).toContain(site.origins.prod + "/");
});
