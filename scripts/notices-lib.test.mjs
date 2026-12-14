import { expect, test } from "vitest";
import { flagStrongCopyleft, mplComponents, parseCargoTree, pickLicenseFileNames, renderNotices } from "./notices-lib.mjs";

const TREE = [
  "skill-dashboard v0.1.0 (C:\\x\\src-tauri)|",
  "serde v1.0.230|MIT OR Apache-2.0",
  "serde v1.0.230|MIT OR Apache-2.0 (*)",
  "serde_derive v1.0.230 (proc-macro)|MIT OR Apache-2.0",
  "selectors v0.38.0|MPL-2.0",
].join("\n");

test("parseCargoTree dedupes, drops the root crate and handles markers", () => {
  const list = parseCargoTree(TREE, "skill-dashboard");
  expect(list.map((c) => `${c.name}@${c.version}`)).toEqual(["selectors@0.38.0", "serde@1.0.230", "serde_derive@1.0.230"]);
  expect(list.find((c) => c.name === "selectors").license).toBe("MPL-2.0");
});

test("parseCargoTree rejects lines it cannot read instead of skipping them", () => {
  expect(() => parseCargoTree("garbage line", "skill-dashboard")).toThrow(/해석하지 못했습니다/);
});

test("pickLicenseFileNames keeps license-like names only", () => {
  expect(pickLicenseFileNames(["Cargo.toml", "LICENSE-MIT", "LICENSE-APACHE", "COPYING", "README.md", "NOTICE", "license.txt", "licenses.rs"])).toEqual([
    "COPYING",
    "LICENSE-APACHE",
    "LICENSE-MIT",
    "NOTICE",
    "license.txt",
  ]);
});

const comp = (over) => ({ ecosystem: "rust", name: "a", version: "1.0.0", license: "MIT", texts: ["MIT text"], sourceUrl: "", ...over });

test("renderNotices groups identical license texts and lists every component", () => {
  const out = renderNotices([
    comp({ name: "a" }),
    comp({ name: "b", version: "2.0.0", texts: ["MIT text\r\n"] }),
    comp({ name: "c", license: "Apache-2.0", texts: ["Apache text"] }),
    comp({ ecosystem: "js", name: "react", version: "19.0.0", texts: ["MIT text"] }),
  ]);
  expect(out).toContain("구성요소 수: Rust 3개, JavaScript 1개");
  expect(out).toContain("[Rust] a 1.0.0 — MIT");
  expect(out).toContain("[JavaScript] react 19.0.0 — MIT");
  expect(out.match(/MIT text/g)).toHaveLength(1);
  expect(out).toContain("a 1.0.0, b 2.0.0, react 19.0.0");
  expect(out).toContain("Apache text");
});

test("renderNotices lists components without a license text instead of inventing one", () => {
  const out = renderNotices([comp({ name: "nofile", license: "MIT", texts: [], sourceUrl: "https://example.test/repo" })]);
  expect(out).toContain("라이선스 전문이 패키지에 없는 구성요소 (1개)");
  expect(out).toContain("nofile 1.0.0 — MIT — https://example.test/repo");
});

test("renderNotices output is deterministic regardless of input order", () => {
  const a = [comp({ name: "x" }), comp({ name: "y", texts: ["Other"] })];
  expect(renderNotices(a)).toBe(renderNotices([...a].reverse()));
});

test("renderNotices tells where MPL-licensed source can be obtained", () => {
  const out = renderNotices([comp({ name: "selectors", version: "0.38.0", license: "MPL-2.0", texts: ["MPL text"] })]);
  expect(out).toContain("Mozilla Public License");
  expect(out).toContain("https://crates.io/crates/selectors/0.38.0");
});

test("flagStrongCopyleft flags only components without a permissive alternative", () => {
  const list = [
    comp({ name: "ok", license: "MIT OR Apache-2.0" }),
    comp({ name: "dual", license: "GPL-3.0-only OR MIT" }),
    comp({ name: "bad", license: "GPL-3.0-only" }),
    comp({ name: "lgpl", license: "LGPL-2.1-only" }),
  ];
  expect(flagStrongCopyleft(list).map((c) => c.name)).toEqual(["bad", "lgpl"]);
  expect(mplComponents([comp({ license: "MPL-2.0" }), comp({ name: "z" })])).toHaveLength(1);
});
