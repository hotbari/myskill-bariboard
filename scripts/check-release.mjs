import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateRelease } from "./release-lib.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const conf = JSON.parse(readFileSync(join(ROOT, "src-tauri", "tauri.conf.json"), "utf8"));
const eula = readFileSync(join(ROOT, "docs", "legal", "EULA.ko.txt"), "utf8");

const notices = readFileSync(join(ROOT, "src-tauri", "resources", "THIRD_PARTY_NOTICES.txt"), "utf8");
const problems = evaluateRelease({ conf, eula, notices });

try {
  execSync("pnpm notices:check", { cwd: ROOT, stdio: "inherit" });
} catch {
  problems.push("오픈소스 고지 파일이 최신이 아닙니다(pnpm notices 실행).");
}

if (problems.length > 0) {
  console.error("\n배포 전에 해결해야 할 것:");
  for (const p of problems) console.error(`- ${p}`);
  process.exit(1);
}
console.log("\n배포 전 점검을 통과했습니다.");
