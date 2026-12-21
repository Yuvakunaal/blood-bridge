import { readdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
      expect(svg).toContain(`fill="${color}"`);
      expect(svg).not.toContain("prefers-color-scheme");
      const pixels = await sharp(Buffer.from(svg))
        .resize(16, 16)
        .extractChannel("alpha")
        .raw()
        .toBuffer();
      const filled = [...pixels.keys()].filter((i) => pixels[i]! > 16);
      for (const axis of [filled.map((i) => i % 16), filled.map((i) => Math.floor(i / 16))]) {
        expect(Math.max(...axis) - Math.min(...axis) + 1).toBeGreaterThanOrEqual(14);
      }
      shapes.add(svg.slice(svg.indexOf("<path")));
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

it("changes icon URLs with the artwork and embeds real 16, 32 and 48 px ICO frames", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "bb-tab-"));
  try {
    const prefixes = new Set<string>();
    for (const site of [
      desk,
      northgate,
      hillview,
      riverside,
      { ...northgate, accent: "#334455" },
    ]) {
      await writeIcons(site, dir);
      const name = readdirSync(dir).find(
        (file) => /^[0-9a-f]{12}-favicon\.svg$/.test(file) && !prefixes.has(file.slice(0, 12)),
      );
      expect(name).toBeDefined();
      const hash = name!.slice(0, 12);
      prefixes.add(hash);
      for (const file of ["favicon.svg", "favicon.png", "apple-touch-icon.png"]) {
        expect(readFileSync(path.join(dir, hash + "-" + file))).toEqual(
          readFileSync(path.join(dir, file)),
        );
      }
      const ico = readFileSync(path.join(dir, "favicon.ico"));
      expect(ico.readUInt16LE(2)).toBe(1);
      expect(ico.readUInt16LE(4)).toBe(3);
      for (const [i, size] of [16, 32, 48].entries()) {
        const entry = 6 + i * 16;
        const start = ico.readUInt32LE(entry + 12);
        const data = ico.subarray(start, start + ico.readUInt32LE(entry + 8));
        expect(await sharp(data).metadata()).toMatchObject({
          width: size,
          height: size,
          format: "png",
          hasAlpha: true,
        });
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
