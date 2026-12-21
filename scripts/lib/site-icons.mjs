import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

// Cutouts are transparent so the same silhouette works as a page mask and a tab icon.
const drop = "M16 0C12 6 2 11 2 18a14 14 0 0 0 28 0C30 11 20 6 16 0Z";
const marks = {
  bridge:
    "M6 2C5 11 0 13 0 21a6 8 0 0 0 12 0C12 13 7 11 6 2ZM26 2C25 11 20 13 20 21a6 8 0 0 0 12 0C32 13 27 11 26 2Z",
  gate: "M0 31V16a16 16 0 0 1 32 0v15h-7V16a9 9 0 0 0-18 0v15ZM16 12q-5 7-5 10a5 5 0 0 0 10 0q0-3-5-10Z",
  waves:
    drop +
    "M5 16Q10 13 16 16T27 16V19Q22 22 16 19T5 19ZM6 22Q11 19 16 22T26 22V25Q21 28 16 25T6 25Z",
  peaks: drop + "M6 23l7-11 4 7 3-4 6 8Z",
};

// ICO directory with a PNG payload at each common Windows tab and shortcut size.
async function ico(svg) {
  const sizes = [16, 32, 48];
  const directory = Buffer.alloc(6 + 16 * sizes.length);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(sizes.length, 4);
  const frames = await Promise.all(
    sizes.map((size) => sharp(svg, { density: 144 }).resize(size).png().toBuffer()),
  );
  let offset = directory.length;
  frames.forEach((frame, i) => {
    const pos = 6 + i * 16;
    directory[pos] = directory[pos + 1] = sizes[i];
    directory.writeUInt16LE(1, pos + 4);
    directory.writeUInt16LE(32, pos + 6);
    directory.writeUInt32LE(frame.length, pos + 8);
    directory.writeUInt32LE(offset, pos + 12);
    offset += frame.length;
  });
  return Buffer.concat([directory, ...frames]);
}

export async function writeIcons(site, dir) {
  const { logo, accent } = site.kind === "desk" ? { logo: "bridge", accent: "#B42318" } : site;
  if (!Object.hasOwn(marks, logo) || !/^#[0-9a-f]{6}$/i.test(accent))
    throw new Error("Invalid site icon");
  const lightInk = accent.replace(/[0-9a-f]{2}/gi, (pair) =>
    Math.round(parseInt(pair, 16) * 0.55 + 255 * 0.45).toString(16),
  );
  const deck = logo === "bridge" ? '<path d="M7 12Q16 7 25 12V16Q16 11 7 16ZM8 19H24V22H8Z"/>' : "";
  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="${accent}"><style>@media(prefers-color-scheme:dark){svg{fill:${lightInk}}}</style><path fill-rule="evenodd" d="${marks[logo]}"/>${deck}</svg>`,
  );
  const png = await sharp(svg).png().toBuffer();
  const apple = await sharp(svg, { density: 324 })
    .flatten({ background: "white" })
    .extend({ top: 18, bottom: 18, left: 18, right: 18, background: "white" })
    .png()
    .toBuffer();
  const hash = createHash("sha256")
    .update(svg)
    .update(png)
    .update(apple)
    .digest("hex")
    .slice(0, 12);
  // Retain the conventional URLs for older bookmarks and direct browser requests.
  for (const [name, data] of [
    ["favicon.svg", svg],
    ["favicon.png", png],
    ["apple-touch-icon.png", apple],
  ]) {
    await writeFile(path.join(dir, name), data);
    await writeFile(path.join(dir, `${hash}-${name}`), data);
  }
  await writeFile(path.join(dir, "favicon.ico"), await ico(svg));
}
