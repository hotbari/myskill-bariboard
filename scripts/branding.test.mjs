import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const conf = JSON.parse(readFileSync(join(ROOT, "src-tauri", "tauri.conf.json"), "utf8"));
const fromConf = (p) => join(ROOT, "src-tauri", p);

function bmpInfo(path) {
  const b = readFileSync(path);
  return { magic: b.toString("latin1", 0, 2), width: b.readInt32LE(18), height: b.readInt32LE(22), bits: b.readUInt16LE(28), compression: b.readUInt32LE(30) };
}

test("installer header image is a 150x57 uncompressed 24-bit BMP", () => {
  const p = conf.bundle?.windows?.nsis?.headerImage;
  expect(p).toBeTruthy();
  expect(bmpInfo(fromConf(p))).toMatchObject({ magic: "BM", width: 150, height: 57, bits: 24, compression: 0 });
});

test("installer sidebar image is a 164x314 uncompressed 24-bit BMP", () => {
  const p = conf.bundle?.windows?.nsis?.sidebarImage;
  expect(p).toBeTruthy();
  expect(bmpInfo(fromConf(p))).toMatchObject({ magic: "BM", width: 164, height: 314, bits: 24, compression: 0 });
});

test("icon.ico holds 16, 32, 48 and 256 pixel images", () => {
  const ico = readFileSync(fromConf("icons/icon.ico"));
  const count = ico.readUInt16LE(4);
  const sizes = [];
  for (let i = 0; i < count; i++) sizes.push(ico[6 + i * 16] || 256);
  for (const s of [16, 32, 48, 256]) expect(sizes).toContain(s);
});

test("browser tab icon is the app icon, not the Vite default", () => {
  const html = readFileSync(join(ROOT, "index.html"), "utf8");
  expect(html).not.toContain("vite.svg");
  expect(html).toMatch(/<link rel="icon"[^>]*href="\/app-icon\.svg"/);
});

test("branding sources exist next to the generated images", () => {
  for (const f of ["app-icon.svg", "installer-header.svg", "installer-sidebar.svg"]) {
    expect(readFileSync(join(ROOT, "branding", f), "utf8")).toContain("<svg");
  }
});
