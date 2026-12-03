// Fixes @react-pdf bugs that break complex scripts such as Sinhala (vowel signs
// and the virama land beside the letter instead of on it). Runs on postinstall,
// so Vercel builds get it too. Safe to run more than once; warns if the package
// changed upstream and a patch no longer applies. Each patch is explained below.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const patches = [
  {
    // 1. resolveRunYOffset replaces each glyph's yOffset (set by the font's mark
    //    positioning) with the run's sub/superscript offset. It should add to it.
    file: "node_modules/@react-pdf/textkit/lib/textkit.js",
    from: "        run.positions[i].yOffset = yOffset;",
    to: "        run.positions[i].yOffset = (run.positions[i].yOffset || 0) + yOffset;",
  },
  {
    // 2. Some Sinhala mark glyphs (u-sign.alt3, rakar.alt3) keep a real advance
    //    after fontkit attaches them with an offset, so a gap follows the letter.
    //    Drop that advance, and shift later marks of the same cluster by it,
    //    since fontkit measured their offsets from after it. Only mark attachment
    //    sets an xOffset, so other glyphs are untouched.
    file: "node_modules/@react-pdf/textkit/lib/textkit.js",
    from: `    return positions.map((position, i) => {
        const isLast = i === positions.length;
        const xSpacing = isLast ? 0 : characterSpacing;
        return {
            xAdvance: position.xAdvance * runScale + xSpacing,
            yAdvance: position.yAdvance * runScale,
            xOffset: position.xOffset * runScale,`,
    to: `    let carry = 0; // [patched] advance dropped from earlier marks of this cluster
    return positions.map((position, i) => {
        const isLast = i === positions.length;
        const xSpacing = isLast ? 0 : characterSpacing;
        const isMark = Boolean(position.xOffset);
        const xOffset = isMark ? position.xOffset + carry : 0;
        carry = isMark ? carry + position.xAdvance : 0;
        return {
            xAdvance: (isMark ? 0 : position.xAdvance) * runScale + xSpacing,
            yAdvance: position.yAdvance * runScale,
            xOffset: xOffset * runScale,`,
  },
  {
    // 3. render passes glyph offsets on unscaled while advances get scaled to
    //    1/1000 em, so offsets end up ~fontSize/1000 of their size (about zero).
    file: "node_modules/@react-pdf/render/lib/index.js",
    from: "        xOffset: pos.xOffset,\n        yOffset: pos.yOffset,\n        advanceWidth: glyphs[i].advanceWidth * advanceWidthScale,",
    to: "        xOffset: pos.xOffset * scale,\n        yOffset: pos.yOffset * scale,\n        advanceWidth: glyphs[i].advanceWidth * advanceWidthScale,",
  },
];

for (const p of patches) {
  const file = path.join(root, p.file);
  if (!existsSync(file)) {
    console.warn(`[patch-react-pdf] ${p.file} not found, skipped`);
    continue;
  }
  const src = readFileSync(file, "utf8");
  if (src.includes(p.to)) continue;
  if (!src.includes(p.from)) {
    console.warn(`[patch-react-pdf] ${p.file} changed upstream; check whether Sinhala PDFs still render correctly`);
    continue;
  }
  writeFileSync(file, src.replace(p.from, p.to));
  console.log(`[patch-react-pdf] patched ${p.file}`);
}
