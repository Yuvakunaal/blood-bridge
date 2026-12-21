import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { expect, it } from "vitest";
// @ts-expect-error Plain Node build script.
import { writeIcons } from "../scripts/lib/site-icons.mjs";
import desk from "../sites/blood-bridge.json";
import northgate from "../sites/northgate.json";
import riverside from "../sites/riverside.json";
import hillview from "../sites/hillview.json";

it("renders distinct site marks and correctly sized fallback and touch icons", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "site-icons-"));
  const shapes = new Set<string>();
  try {
    for (const site of [desk, northgate, riverside, hillview]) {
      await writeIcons(site, dir);
      const svg = readFileSync(path.join(dir, "favicon.svg"), "utf8");
      const color = "accent" in site ? site.accent : "#B42318";
      expect(svg).toContain(color);
      const pixels = await sharp(Buffer.from(svg))
        .resize(16, 16)
        .extractChannel("alpha")
        .raw()
        .toBuffer();
      const filled = [...pixels.keys()].filter((i) => pixels[i]! > 16);
      for (const axis of [filled.map((i) => i % 16), filled.map((i) => Math.floor(i / 16))]) {
        expect(Math.max(...axis) - Math.min(...axis) + 1).toBeGreaterThanOrEqual(14);
      }
      shapes.add(svg.replace(color, ""));
      expect(await sharp(path.join(dir, "favicon.png")).metadata()).toMatchObject({
        width: 32,
        height: 32,
        format: "png",
      });
      expect(await sharp(path.join(dir, "apple-touch-icon.png")).metadata()).toMatchObject({
        width: 180,
        height: 180,
        hasAlpha: false,
      });
    }
    expect(shapes.size).toBe(4);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
