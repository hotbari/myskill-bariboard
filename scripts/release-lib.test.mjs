import { expect, test } from "vitest";
import { evaluateRelease } from "./release-lib.mjs";

const goodConf = {
  bundle: { publisher: "bari", copyright: "Copyright (c) 2026 bari", licenseFile: "../docs/legal/EULA.ko.txt", windows: { nsis: { languages: ["Korean"] } } },
  app: { security: { csp: "default-src 'self'", devCsp: "default-src 'self'" } },
};

test("passes when everything is filled in", () => {
  expect(evaluateRelease({ conf: goodConf, eula: "문의처: bari@example.test\n본문" })).toEqual([]);
});

test("fails while the EULA contact placeholder is still there", () => {
  const problems = evaluateRelease({ conf: goodConf, eula: "문의처: (문의처 입력 필요)" });
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain("문의처");
});

test("fails when the CSP is missing or the publisher is empty", () => {
  const conf = { ...goodConf, bundle: { ...goodConf.bundle, publisher: "" }, app: { security: { csp: null } } };
  const problems = evaluateRelease({ conf, eula: "문의처: a" });
  expect(problems.some((p) => p.includes("게시자"))).toBe(true);
  expect(problems.some((p) => p.includes("CSP"))).toBe(true);
});

test("fails when the license file or installer language is not set", () => {
  const conf = { ...goodConf, bundle: { ...goodConf.bundle, licenseFile: undefined, windows: undefined } };
  const problems = evaluateRelease({ conf, eula: "문의처: a" });
  expect(problems.some((p) => p.includes("사용권 파일"))).toBe(true);
  expect(problems.some((p) => p.includes("설치 언어"))).toBe(true);
});

test("fails while the Microsoft WebView2 SDK license text is still a placeholder in the notices", () => {
  const problems = evaluateRelease({ conf: goodConf, eula: "문의처: a", notices: "x (Microsoft WebView2 SDK 라이선스 전문 입력 필요) y" });
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain("WebView2");
});
