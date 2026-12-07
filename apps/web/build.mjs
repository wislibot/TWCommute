// Builds twcommute.com into dist/: the English page at / and the Chinese one at /zh-tw/, from one
// template (src/index.html) and a strings file per language. No dependencies: `node build.mjs`.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, "src");
const dist = join(root, "dist");
const template = readFileSync(join(src, "index.html"), "utf8");

const escapeHtml = (s) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
for (const [file, out] of [
  ["en.json", "index.html"],
  ["zh-TW.json", "zh-tw/index.html"],
]) {
  const strings = JSON.parse(readFileSync(join(src, "strings", file), "utf8"));
  const html = template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in strings)) throw new Error(`${file}: missing "${key}"`);
    return escapeHtml(strings[key]);
  });
  mkdirSync(dirname(join(dist, out)), { recursive: true });
  writeFileSync(join(dist, out), html);
}
for (const f of ["styles.css", "main.js", "img", "fonts"]) cpSync(join(src, f), join(dist, f), { recursive: true });
console.log("built", dist);
