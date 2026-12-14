import { execFileSync, execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { flagStrongCopyleft, parseCargoTree, pickLicenseFileNames, renderNotices } from "./notices-lib.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TAURI = join(ROOT, "src-tauri");
const OUT = join(TAURI, "resources", "THIRD_PARTY_NOTICES.txt");
const OVERRIDES = join(ROOT, "scripts", "notice-overrides");
const TARGET = "x86_64-pc-windows-msvc";

function run(cmd, args, cwd) {
  // pnpm 은 Windows 에서 .cmd 라 셸이 필요하다(인수는 이 파일의 고정 값뿐이다). cargo 는 `|` 가 든 인수를 넘기므로 셸을 쓰지 않는다.
  if (cmd === "pnpm") return execSync(`pnpm ${args.join(" ")}`, { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
  return execFileSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
}

function readTexts(dir) {
  if (!dir || !existsSync(dir)) return [];
  const names = readdirSync(dir).filter((f) => statSync(join(dir, f)).isFile());
  return pickLicenseFileNames(names).map((f) => readFileSync(join(dir, f), "utf8"));
}

function overrideTexts(name) {
  const file = join(OVERRIDES, `${name.replace(/^@/, "").replace(/\//g, "__")}.txt`);
  return existsSync(file) ? [readFileSync(file, "utf8")] : [];
}

function rustComponents() {
  const treeOut = run("cargo", ["tree", "-e", "normal", "--prefix", "none", "--format", "{p}|{l}", "--target", TARGET], TAURI);
  const tree = parseCargoTree(treeOut, "skill-dashboard");
  const meta = JSON.parse(run("cargo", ["metadata", "--format-version", "1", "--filter-platform", TARGET], TAURI));
  const packages = new Map(meta.packages.map((p) => [`${p.name}@${p.version}`, p]));
  return tree.map((t) => {
    const p = packages.get(`${t.name}@${t.version}`);
    if (!p) throw new Error(`cargo metadata에 ${t.name} ${t.version} 이 없습니다`);
    const found = readTexts(dirname(p.manifest_path));
    return {
      ecosystem: "rust",
      name: t.name,
      version: t.version,
      license: t.license || p.license || "",
      texts: found.length > 0 ? found : overrideTexts(t.name),
      sourceUrl: p.repository || `https://crates.io/crates/${t.name}/${t.version}`,
    };
  });
}

function jsComponents() {
  const data = JSON.parse(run("pnpm", ["licenses", "list", "--prod", "--json"], ROOT));
  const out = [];
  for (const [license, entries] of Object.entries(data)) {
    for (const e of entries) {
      e.versions.forEach((version, i) => {
        const found = readTexts(e.paths[i]);
        out.push({
          ecosystem: "js",
          name: e.name,
          version,
          license,
          texts: found.length > 0 ? found : overrideTexts(e.name),
          sourceUrl: e.homepage || "",
        });
      });
    }
  }
  return out;
}

const components = [...rustComponents(), ...jsComponents()];
const text = renderNotices(components);
const strong = flagStrongCopyleft(components);
const noText = components.filter((c) => c.texts.length === 0);
console.log(
  `Rust ${components.filter((c) => c.ecosystem === "rust").length}개, JavaScript ${components.filter((c) => c.ecosystem === "js").length}개, 라이선스 전문 없음 ${noText.length}개`,
);
if (strong.length > 0) {
  console.warn("강한 카피레프트 라이선스만 있는 구성요소(사용자에게 보고 필요):");
  for (const c of strong) console.warn(`  ${c.name} ${c.version} — ${c.license}`);
}

if (process.argv.includes("--check")) {
  const current = existsSync(OUT) ? readFileSync(OUT, "utf8").replace(/\r\n/g, "\n") : "";
  if (current !== text) {
    console.error("고지 파일이 최신이 아닙니다. pnpm notices 를 실행하세요.");
    process.exit(1);
  }
  console.log("고지 파일이 최신입니다.");
} else {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, text);
  console.log(`${OUT} 을 만들었습니다.`);
}
