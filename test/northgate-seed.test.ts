import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { BLOOD_GROUPS } from "../packages/blood-rules/src/index.js";
import northgate from "../sites/northgate.json";
// @ts-expect-error A plain Node script without type declarations.
import { GROUP_ORDER, SEED_FILE, seedSql } from "../scripts/northgate-seed.mjs";

it("keeps Northgate's D1 seed migration in step with sites/northgate.json", () => {
  expect(GROUP_ORDER).toEqual([...BLOOD_GROUPS]);
  expect(readFileSync(SEED_FILE, "utf8")).toBe(seedSql(northgate));
});
