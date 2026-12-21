import { writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const drop = '<path d="M16 1C13 6 4 13 4 19a12 12 0 0 0 24 0C28 13 19 6 16 1Z"/>';
const marks = {
  bridge:
    '<path d="M6 4Q0 15 0 20a6 6 0 0 0 12 0Q12 15 6 4Zm20 0q-6 11-6 16a6 6 0 0 0 12 0Q32 15 26 4Z"/><path d="M6 22a10 10 0 0 1 20 0h-4a6 6 0 0 0-12 0Z"/>',
  gate: '<path d="M2 29V16a14 14 0 0 1 28 0v13h-6V16a8 8 0 0 0-16 0v13ZM16 12q-5 7-5 10a5 5 0 0 0 10 0q0-3-5-10Z"/>',
  waves:
    drop +
    '<path fill="none" stroke="white" stroke-width="2.5" d="M6 18q5-3 10 0t10 0M7 24q4-3 9 0t9 0"/>',
  peaks: drop + '<path fill="white" d="M6 23l7-11 4 7 3-4 6 8Z"/>',
};

export async function writeIcons(site, dir) {
  const { logo, accent } = site.kind === "desk" ? { logo: "bridge", accent: "#B42318" } : site;
  if (!Object.hasOwn(marks, logo) || !/^#[0-9a-f]{6}$/i.test(accent)) {
    throw new Error("Invalid site icon");
  }
  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="${accent}">${marks[logo]}</svg>`,
  );
  await writeFile(path.join(dir, "favicon.svg"), svg);
  await sharp(svg).png().toFile(path.join(dir, "favicon.png"));
  await sharp(svg, { density: 324 })
    .flatten({ background: "white" })
    .extend({ top: 18, bottom: 18, left: 18, right: 18, background: "white" })
    .png()
    .toFile(path.join(dir, "apple-touch-icon.png"));
}
