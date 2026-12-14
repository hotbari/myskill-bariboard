import { expect, test } from "vitest";
import tauriConfRaw from "../src-tauri/tauri.conf.json?raw";
import cargoToml from "../src-tauri/Cargo.toml?raw";
import eula from "../docs/legal/EULA.ko.txt?raw";
import notices from "../src-tauri/resources/THIRD_PARTY_NOTICES.txt?raw";
import pkgRaw from "../package.json?raw";

const conf = JSON.parse(tauriConfRaw);

test("publisher and copyright name the author", () => {
  expect(conf.bundle.publisher).toBe("bari");
  expect(conf.bundle.copyright).toBe("Copyright (c) 2026 bari");
});

test("Cargo.toml has the real author and description", () => {
  expect(cargoToml).toMatch(/^authors = \["bari"\]\r?$/m);
  expect(cargoToml).toMatch(/^description = "Claude Code 스킬 사용 현황 대시보드"\r?$/m);
});

test("product name and identifier are unchanged and avoid vendor names", () => {
  expect(conf.productName).toBe("Skill Dashboard");
  expect(conf.identifier).toBe("com.skilldashboard.desktop");
  expect(conf.productName).not.toMatch(/claude|anthropic/i);
});

function directives(csp: string): Record<string, string[]> {
  return Object.fromEntries(
    csp
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const [name, ...values] = s.split(/\s+/);
        return [name, values];
      }),
  );
}

test("production CSP allows only bundled resources and Tauri IPC", () => {
  const csp: string = conf.app.security.csp;
  const d = directives(csp);
  expect(d["default-src"]).toEqual(["'self'"]);
  expect(d["script-src"]).toEqual(["'self'"]);
  expect(d["style-src"]).toEqual(["'self'"]);
  expect(d["style-src-attr"]).toEqual(["'unsafe-inline'"]);
  // Vite가 작은 글꼴 조각(woff2)을 CSS 안에 data: 주소로 넣기 때문에 font-src 에 data: 가 필요하다.
  expect(d["font-src"]).toEqual(["'self'", "data:"]);
  expect(d["img-src"]).toEqual(["'self'", "data:"]);
  expect(d["connect-src"]).toEqual(["ipc:", "http://ipc.localhost"]);
  expect(d["object-src"]).toEqual(["'none'"]);
  expect(d["base-uri"]).toEqual(["'none'"]);
  expect(csp).not.toContain("*");
});

test("dev CSP exists and only widens for the dev server", () => {
  const csp: string = conf.app.security.devCsp;
  const d = directives(csp);
  expect(d["connect-src"]).toEqual(expect.arrayContaining(["ipc:", "http://ipc.localhost", "http://localhost:1420", "ws://localhost:1420"]));
  expect(d["font-src"]).toEqual(["'self'", "data:"]);
  expect(d["object-src"]).toEqual(["'none'"]);
  expect(csp).not.toContain("*");
});

test("installer shows the EULA in Korean", () => {
  expect(conf.bundle.licenseFile).toBe("../docs/legal/EULA.ko.txt");
  expect(conf.bundle.windows.nsis.languages).toEqual(["Korean"]);
});

test("EULA names the provider, the vendor disclaimer, and the data it touches", () => {
  expect(eula).toContain("제공자: bari");
  expect(eula).toContain("문의처:");
  expect(eula).toContain("Anthropic");
  expect(eula).toContain("보증");
  expect(eula).toContain("세션 기록");
  expect(eula).toContain("요청 파일");
  expect(eula.length).toBeGreaterThan(1500);
});

test("EULA discloses that written file paths are stored and contents are not", () => {
  expect(eula).toContain("쓰거나 고친 파일의 경로");
  expect(eula).toContain("파일 내용은 저장하지 않습니다");
  // 기존 "다만 … 분석 결과는 저장되며" 문장이 대화 내용과 대비되도록, 사이에 새 문장을 끼우지 않는다.
  expect(eula).toContain("대화 내용은 이 데이터베이스에 저장하지 않습니다. 다만 사용자가 분석을 요청해");
});

test("EULA describes what the app reads, what it stores and when files are removed accurately", () => {
  expect(eula).toContain("세션 기록에 나온 프로젝트 폴더");
  expect(eula).toContain("분석 결과");
  expect(eula).toContain("다음에 프로그램을 실행할 때");
  expect(eula).toContain("결과 파일 하나만 쓰도록 작성되어 있습니다");
});

test("a release script runs the release check before the Tauri build", () => {
  const scripts = JSON.parse(pkgRaw).scripts;
  expect(scripts.release).toMatch(/^pnpm check:release && pnpm tauri build/);
});

test("every bundled component has a license text and the Microsoft WebView2 SDK is credited", () => {
  expect(notices).not.toContain("라이선스 전문이 패키지에 없는 구성요소");
  expect(notices).toContain("Copyright (C) Microsoft Corporation");
});
