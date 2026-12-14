import { createHash } from "node:crypto";

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const byName = (a, b) => cmp(a.name, b.name) || cmp(a.version, b.version);
const norm = (t) => t.replace(/\r\n/g, "\n").trim();

export const LICENSE_FILE_RE = /^(LICEN[CS]E|COPYING|UNLICENSE|NOTICE)([-_.].*)?$/i;

// 라이선스 전문으로 볼 만한 파일 이름만 고른다(정렬해서 결과가 항상 같게 한다).
export function pickLicenseFileNames(names) {
  return names.filter((n) => LICENSE_FILE_RE.test(n)).sort();
}

// `cargo tree --prefix none --format "{p}|{l}"` 출력을 읽는다. 같은 크레이트는 하나로 합치고 루트 크레이트는 뺀다.
export function parseCargoTree(output, rootName) {
  const seen = new Map();
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^(\S+) v(\S+)(?: \([^)]*\))*\|(.*?)(?: \(\*\))?$/);
    if (!m) throw new Error(`cargo tree 줄을 해석하지 못했습니다: ${line}`);
    const [, name, version, license] = m;
    if (name === rootName) continue;
    seen.set(`${name}@${version}`, { name, version, license: license.trim() });
  }
  return [...seen.values()].sort(byName);
}

// 허용 가능한 대안 없이 강한 카피레프트(GPL 계열, SSPL, 비영리 제한)만 있는 구성요소.
export function flagStrongCopyleft(components) {
  return components.filter((c) => {
    const alternatives = c.license.split(/\s+OR\s+|\s*\/\s*/);
    return alternatives.every((a) => /GPL|SSPL|-NC/.test(a));
  });
}

export function mplComponents(components) {
  return components.filter((c) => /MPL/.test(c.license));
}

const LABEL = { rust: "Rust", js: "JavaScript" };
const ORDER = { rust: 0, js: 1 };

export function renderNotices(components) {
  const sorted = [...components].sort((a, b) => cmp(ORDER[a.ecosystem], ORDER[b.ecosystem]) || byName(a, b));
  const withText = sorted.filter((c) => c.texts.length > 0);
  const withoutText = sorted.filter((c) => c.texts.length === 0);
  const count = (eco) => sorted.filter((c) => c.ecosystem === eco).length;

  const groups = new Map();
  for (const c of withText) {
    for (const t of c.texts) {
      const text = norm(t);
      const key = createHash("sha256").update(text).digest("hex");
      if (!groups.has(key)) groups.set(key, { text, members: [] });
      const label = `${c.name} ${c.version}`;
      const g = groups.get(key);
      if (!g.members.includes(label)) g.members.push(label);
    }
  }
  const groupList = [...groups.values()].sort((a, b) => cmp(a.members[0], b.members[0]));

  const lines = [];
  lines.push("Skill Dashboard 오픈소스 고지", "");
  lines.push("이 프로그램은 아래 오픈소스 구성요소를 포함합니다. 각 구성요소의 저작권은 해당 저작권자에게 있으며, 라이선스 전문은 이 문서 아래쪽에 있습니다.", "");
  lines.push(`구성요소 수: Rust ${count("rust")}개, JavaScript ${count("js")}개`, "");

  const mpl = mplComponents(sorted);
  if (mpl.length > 0) {
    lines.push("Mozilla Public License 2.0이 적용되는 구성요소: 이 프로그램은 아래 구성요소를 수정 없이 그대로 사용합니다. 소스 코드는 아래 주소에서 받을 수 있습니다.");
    for (const c of mpl) lines.push(`- ${c.name} ${c.version}: https://crates.io/crates/${c.name}/${c.version}`);
    lines.push("");
  }

  lines.push("==== 구성요소 목록 ====", "");
  for (const c of sorted) lines.push(`[${LABEL[c.ecosystem]}] ${c.name} ${c.version} — ${c.license || "라이선스 표기 없음"}`);
  lines.push("", "==== 라이선스 전문 ====", "");
  for (const g of groupList) {
    lines.push(`---- 다음 구성요소에 적용: ${g.members.join(", ")} ----`, "", g.text, "");
  }
  if (withoutText.length > 0) {
    lines.push(`==== 라이선스 전문이 패키지에 없는 구성요소 (${withoutText.length}개) ====`, "");
    lines.push("아래 구성요소는 패키지에 라이선스 파일이 들어 있지 않습니다. 표기된 라이선스 이름과 저장소 주소를 적어 둡니다.", "");
    for (const c of withoutText) lines.push(`${c.name} ${c.version} — ${c.license || "라이선스 표기 없음"} — ${c.sourceUrl || "저장소 주소 없음"}`);
    lines.push("");
  }
  return lines.join("\n");
}
