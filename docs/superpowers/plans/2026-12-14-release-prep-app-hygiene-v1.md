# 판매 준비 1: 앱 안쪽 정리 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Skill Dashboard 설치 파일을 배포하기 전에 필요한 CSP, 게시자 정보, 사용권(EULA), 오픈소스 고지, 앱 안 "앱 정보" 표시를 갖춘다.

**Architecture:** 설정(`tauri.conf.json`, `Cargo.toml`)과 문서(`docs/legal/EULA.ko.txt`)는 정적 파일이며 회귀 방지용 시험(`src/release-config.test.ts`)이 값을 고정한다. 오픈소스 고지는 `scripts/gen-notices.mjs`가 `cargo tree`·`cargo metadata`·`pnpm licenses`로 만들어 `src-tauri/resources/THIRD_PARTY_NOTICES.txt`에 커밋한다(순수 함수는 `scripts/notices-lib.mjs`). 앱 정보는 상태·설정 화면의 새 카드(`AboutCard`)가 사용권·고지 파일을 `?raw` 동적 import로 읽어 보여 준다. 배포 전 점검은 `scripts/check-release.mjs`가 한다.

**Tech Stack:** Tauri 2 (`tauri.conf.json`, NSIS), Rust(cargo), React 19 + TypeScript, vitest + Testing Library, Node ESM 스크립트, pnpm 10.

**Spec:** `docs/superpowers/specs/2026-12-14-release-prep-app-hygiene-design.md` (사용자 승인 완료). 구현자는 이 계획과 스펙을 함께 읽는다.

## Global Constraints

- 게시자(제작자) 이름은 `bari`(활동명). `bundle.publisher = "bari"`, `bundle.copyright = "Copyright (c) 2026 bari"`, `Cargo.toml` `authors = ["bari"]`.
- 제품명 `Skill Dashboard`, 식별자 `com.skilldashboard.desktop`, 버전 `0.1.0`은 바꾸지 않는다. 제품명에 "Claude", "Anthropic"을 넣지 않는다.
- 사용권은 `docs/legal/EULA.ko.txt`(한국어), `bundle.licenseFile`로 설치 동의 화면에 표시, 설치 언어 `bundle.windows.nsis.languages = ["Korean"]`.
- 사용권의 문의처는 사용자가 정해야 하는 값이다. 값이 정해지기 전에는 파일에 정확히 `(문의처 입력 필요)` 문자열을 남기고, `pnpm check:release`가 이 문자열이 있으면 실패해야 한다(배포 차단 장치). 임의의 메일 주소를 만들어 넣지 않는다.
- 사용권은 "현재 이 앱은 사용자 PC 밖으로 데이터를 보내지 않는다"로 쓴다(새 버전 알림은 별도 스펙에서 갱신).
- CSP: 운영 값은 `default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src ipc: http://ipc.localhost; object-src 'none'; base-uri 'none'`. 개발용 `devCsp`는 개발 서버(`http://localhost:1420`, `ws://localhost:1420`)와 Vite 개발에 필요한 인라인 허용만 더한다. 인라인 스타일을 없애는 리팩터링은 하지 않는다.
- 설치 파일(`pnpm tauri build`)은 만들지 않는다. 푸시하지 않는다. 구현은 새 브랜치 `feat/release-prep-hygiene`에서 한다(`main`에 직접 커밋하지 않는다).
- 커밋 메시지 끝에 `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` 한 줄을 넣는다. 커밋 작성자는 기존 git 설정(noreply 주소)을 그대로 쓴다.
- 화면 문구는 한국어, 존댓말("~합니다"). 비유·은유를 쓰지 않는다.
- 셸: Git Bash의 `link`는 GNU 명령이라 cargo 빌드·검사는 PowerShell에서 `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cd /d C:\Users\user\Desktop\Project\myskilldashboard\src-tauri && cargo <인수>'` 형태로 실행한다. 이하 `CARGO(<인수>)`로 적는다. 이 명령의 vcvars 경로는 이 PC에서 확인된 값이다.
- 파일 편집은 Edit/Write 도구로 하고 읽어서 확인한다(셸 heredoc은 역슬래시를 바꾼다).

## Review Focus

1. **CSP가 앱 자체 자원을 막는 경우**(글꼴 woff2, React 인라인 스타일, 외부 파일 `theme-init.js`): 설정값 고정 시험(Task 2)과 실제 번들을 CSP 헤더와 함께 브라우저로 열어 위반이 없는지 보는 검증(Task 2 Step 6~8)이 소유한다. 반대로 외부 스크립트가 차단되는지도 본다.
2. **사용권의 문의처가 비어 있거나 자리표시로 남은 채 배포되는 경우**: `check:release`가 실패한다(Task 6 시험).
3. **고지 파일에서 구성요소가 빠지는 경우**: 생성기가 센 개수와 `cargo tree` 고유 개수를 비교하는 단계(Task 4 Step 9)와, 렌더 함수가 입력 개수를 그대로 머리글에 쓰는 시험(Task 4)이 소유한다.
4. **패키지에 라이선스 전문이 없는 구성요소**(이 PC에서 확인: alloc-stdlib, selectors, webview2-com, webview2-com-macros, webview2-com-sys 5개): 전문을 지어내지 않고 별도 절에 목록으로 남긴다(Task 4 시험). pretendard(글꼴)는 패키지에 라이선스 파일이 없어 `scripts/notice-overrides/`로 해결한다(Task 4 Step 7).
5. **앱 정보 패널의 불러오기 실패·늦은 응답·버전 읽기 실패**: Task 5 시험이 소유한다. 사용권을 열고 곧바로 고지를 열었을 때 늦게 도착한 앞 응답이 화면을 덮어쓰지 않아야 한다.

---

### Task 1: 브랜치, 게시자·저작권·제작자 표기

**Files:**
- Modify: `src-tauri/tauri.conf.json`(`bundle`에 `publisher`, `copyright` 추가)
- Modify: `src-tauri/Cargo.toml`(`authors`, `description`)
- Create: `src/release-config.test.ts`

**Interfaces:**
- Consumes: 없음.
- Produces: `src/release-config.test.ts`(이후 Task 2, 3이 같은 파일에 시험을 덧붙인다). 이 파일은 `conf`(파싱된 `tauri.conf.json`)를 모듈 상단에 둔다.

- [ ] **Step 1: 새 브랜치를 만든다**

Run (Bash): `cd /c/Users/user/Desktop/Project/myskilldashboard && git checkout -b feat/release-prep-hygiene && git branch --show-current`
Expected: `feat/release-prep-hygiene`

- [ ] **Step 2: 실패하는 시험을 쓴다** — `src/release-config.test.ts` 새 파일:

```ts
import { expect, test } from "vitest";
import tauriConfRaw from "../src-tauri/tauri.conf.json?raw";
import cargoToml from "../src-tauri/Cargo.toml?raw";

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
```

- [ ] **Step 3: 실패를 확인한다**

Run: `cd /c/Users/user/Desktop/Project/myskilldashboard && pnpm exec vitest run src/release-config.test.ts`
Expected: FAIL(`publisher`가 undefined, `authors`가 `["Skill Dashboard"]`). 만약 `?raw` 가져오기 자체가 실패하면(모듈을 찾지 못함 등) 원인을 보고하고, `node:fs`의 `readFileSync`로 바꾸는 대안은 `@types/node`가 없어 `tsc`가 실패하므로 쓰지 말고 컨트롤러에게 보고한다.

- [ ] **Step 4: 설정을 바꾼다**

`src-tauri/tauri.conf.json`의 `"bundle"` 객체에서 `"targets": ["nsis"],` 다음 줄에 두 키를 더한다:

```json
    "publisher": "bari",
    "copyright": "Copyright (c) 2026 bari",
```

`src-tauri/Cargo.toml` 4~5번째 줄을 바꾼다:

```toml
description = "Claude Code 스킬 사용 현황 대시보드"
authors = ["bari"]
```

- [ ] **Step 5: 시험 통과와 설정 유효성을 확인한다**

Run: `cd /c/Users/user/Desktop/Project/myskilldashboard && pnpm exec vitest run src/release-config.test.ts`
Expected: 3 passed.

Run: `CARGO(check)` (PowerShell, 위 Global Constraints 형태)
Expected: `Finished` 로 끝난다. 빌드 스크립트가 `tauri.conf.json`을 읽어 검증하므로 설정 오류가 있으면 여기서 실패한다.

- [ ] **Step 6: 커밋**

```bash
cd /c/Users/user/Desktop/Project/myskilldashboard
git add src/release-config.test.ts src-tauri/tauri.conf.json src-tauri/Cargo.toml
git commit -m "feat: set publisher, copyright and crate metadata to bari

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: CSP 적용과 실제 번들 검증

**Files:**
- Modify: `src-tauri/tauri.conf.json`(`app.security.csp`, `app.security.devCsp`)
- Modify: `src/release-config.test.ts`(시험 덧붙임)
- 임시(커밋하지 않음): 스크래치패드의 `serve-dist.mjs`, 모의 빌드 산출물

**Interfaces:**
- Consumes: Task 1의 `src/release-config.test.ts`와 모듈 상단의 `conf`.
- Produces: 확정된 CSP 문자열(운영/개발). Task 6의 `check-release`가 `csp`가 null이 아님을 점검한다.

- [ ] **Step 1: 실패하는 시험을 덧붙인다** — `src/release-config.test.ts` 끝에:

```ts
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
  expect(d["object-src"]).toEqual(["'none'"]);
  expect(csp).not.toContain("*");
});
```

- [ ] **Step 2: 실패를 확인한다**

Run: `cd /c/Users/user/Desktop/Project/myskilldashboard && pnpm exec vitest run src/release-config.test.ts`
Expected: 새 시험 2개 FAIL(`csp`가 null이라 `directives`가 오류).

- [ ] **Step 3: CSP를 설정한다**

`src-tauri/tauri.conf.json`의 `"security": { "csp": null }` 블록을 아래로 바꾼다:

```json
    "security": {
      "csp": "default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src ipc: http://ipc.localhost; object-src 'none'; base-uri 'none'",
      "devCsp": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src ipc: http://ipc.localhost http://localhost:1420 ws://localhost:1420; object-src 'none'; base-uri 'none'"
    }
```

(개발용은 Vite가 개발 중에 인라인 스크립트·스타일을 넣기 때문에 `'unsafe-inline'`을 허용한다. 운영 값에는 넣지 않는다.)

- [ ] **Step 4: 시험 통과와 설정 유효성**

Run: `pnpm exec vitest run src/release-config.test.ts` → 5 passed.
Run: `CARGO(check)` → `Finished`.

- [ ] **Step 5: 커밋**

```bash
cd /c/Users/user/Desktop/Project/myskilldashboard
git add src/release-config.test.ts src-tauri/tauri.conf.json
git commit -m "feat: restrict the webview with a content security policy

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 6 (컨트롤러가 직접 수행; 서브에이전트에게 맡기지 않는다): 실제 번들을 운영 CSP 헤더로 서빙한다**

브라우저 도구가 필요해 컨트롤러 세션이 수행한다. 스크래치패드에 `serve-dist.mjs`를 만든다:

```js
import http from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";

const [, , dirArg, port, cspFile] = process.argv;
const dir = resolve(dirArg);
const csp = readFileSync(cspFile, "utf8").trim();
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml" };

http
  .createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]);
    if (p === "/") p = "/index.html";
    const f = resolve(join(dir, p));
    if (!f.startsWith(dir) || !existsSync(f) || !statSync(f).isFile()) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { "content-type": types[extname(f)] || "application/octet-stream", "content-security-policy": csp });
    res.end(readFileSync(f));
  })
  .listen(Number(port));
```

모의 데이터로 번들을 만들고(실제 화면 전체가 동작), 운영 CSP를 파일로 뽑아 서빙한다(포트 1432):

```bash
cd /c/Users/user/Desktop/Project/myskilldashboard
pnpm exec vite build --mode mock --outDir "<스크래치패드>/dist-mock" --emptyOutDir
node -e "process.stdout.write(JSON.parse(require('fs').readFileSync('src-tauri/tauri.conf.json','utf8')).app.security.csp)" > "<스크래치패드>/csp.txt"
node "<스크래치패드>/serve-dist.mjs" "<스크래치패드>/dist-mock" 1432 "<스크래치패드>/csp.txt" &
```

- [ ] **Step 7 (컨트롤러): 위반이 없는지 본다**

Chrome 도구로 `http://localhost:1432/`를 열고, 4개 화면(스킬 목록, 유사 스킬 그룹, 보관함, 상태·설정)을 차례로 누르고 스킬 하나를 선택해 상세 패널과 "의도·개선 분석" 영역까지 연 뒤 콘솔 메시지에서 `Refused|Content Security`를 검색한다.
Expected: 위반 메시지 0건이고 글꼴(한글)이 정상 표시된다. 위반이 있으면 어느 지시문이 막았는지 기록하고 CSP 문자열을 최소한으로 고쳐 Step 1의 시험과 Global Constraints의 문자열도 함께 갱신한다(스펙 4.1의 "최종 문자열은 실제 창으로 확정"에 해당).

- [ ] **Step 8 (컨트롤러): 외부 자원이 차단되는지 본다**

같은 페이지 콘솔에서 아래를 실행하고 `Refused to`가 나오는지 본다:

```js
const s = document.createElement("script"); s.src = "https://example.com/x.js"; document.head.appendChild(s);
const i = document.createElement("img"); i.src = "https://example.com/x.png"; document.body.appendChild(i);
fetch("https://example.com/").catch((e) => String(e));
```

Expected: 세 시도 모두 CSP 위반으로 차단된다. 끝나면 서버 프로세스(포트 1432)를 종료하고 브라우저 탭을 닫는다. 이 단계의 결과(위반 0건 여부, 차단 확인)를 컨트롤러 기록에 남긴다. 실제 Tauri 창에서의 확인(Tauri 내부 통신 `ipc:`)은 이 단계로 대체되지 않으며 최종 사용자 확인 항목이다.

---

### Task 3: 사용권(EULA)과 설치 마법사 설정

**Files:**
- Create: `docs/legal/EULA.ko.txt`
- Modify: `src-tauri/tauri.conf.json`(`bundle.licenseFile`, `bundle.windows.nsis.languages`)
- Modify: `src/release-config.test.ts`(시험 덧붙임)

**Interfaces:**
- Consumes: `src/release-config.test.ts`의 `conf`.
- Produces: `docs/legal/EULA.ko.txt`(Task 5가 `?raw`로 읽고, Task 6의 `check-release`가 `(문의처 입력 필요)` 포함 여부를 점검한다). 문의처 자리표시 문자열은 정확히 `(문의처 입력 필요)`.

- [ ] **Step 1: 실패하는 시험을 덧붙인다**

`src/release-config.test.ts` 맨 위 import 아래에 `eula` 가져오기를 추가한다:

```ts
import eula from "../docs/legal/EULA.ko.txt?raw";
```

파일 끝에:

```ts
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
```

- [ ] **Step 2: 실패를 확인한다**

Run: `pnpm exec vitest run src/release-config.test.ts` → FAIL(`EULA.ko.txt`를 찾지 못함).

- [ ] **Step 3: 사용권 문서를 쓴다** — `docs/legal/EULA.ko.txt`(UTF-8, 줄바꿈 LF) 새 파일, 내용 전체:

```
Skill Dashboard 사용권 계약

시행일: 2026-12-14
제공자: bari (이하 "제공자")
문의처: (문의처 입력 필요)

이 문서는 Skill Dashboard(이하 "프로그램")를 설치해 사용하는 분(이하 "사용자")과 제공자 사이의 사용 조건입니다. 설치를 계속하면 이 조건에 동의한 것으로 봅니다. 동의하지 않으면 설치를 중단해 주세요.

1. 사용 허락
제공자는 사용자가 프로그램을 사용자 본인의 컴퓨터에서 개인적인 용도로 사용할 수 있는 비독점적 권리를 줍니다. 이 권리는 다른 사람에게 넘기거나 빌려줄 수 없습니다. 프로그램의 저작권과 그 밖의 권리는 제공자에게 있습니다.

2. 제한
사용자는 제공자의 서면 허락 없이 프로그램을 복제해 다른 사람에게 배포하거나 판매·대여할 수 없습니다. 법이 허용하는 범위를 넘어 프로그램을 분해하거나 역설계해서는 안 됩니다. 프로그램에 포함된 오픈소스 구성요소에는 프로그램의 "오픈소스 고지"에 적힌 각각의 라이선스가 적용되며, 이 문서는 그 권리를 제한하지 않습니다.

3. 프로그램이 하는 일과 읽는 데이터
(1) 프로그램은 사용자 컴퓨터의 Claude Code 데이터 폴더(기본값 사용자 폴더의 .claude)에 있는 스킬 폴더와 세션 기록을 읽어 스킬 목록, 호출 횟수, 최근 사용일, 설명이 비슷한 스킬 묶음을 보여 줍니다. 세션 기록은 읽기만 하며 수정하지 않습니다.
(2) 호출 횟수와 시각 같은 집계 정보는 프로그램 전용 데이터베이스(사용자 컴퓨터의 %APPDATA%\SkillDashboard 폴더)에 저장됩니다. 세션 기록 속 대화 내용은 이 데이터베이스에 저장하지 않습니다.
(3) 사용자가 "Claude Code로 분석 요청"을 누르면 프로그램은 해당 스킬이 호출되기 직전에 사용자가 쓴 글의 일부(글마다 최대 300자, 최근 호출 최대 30건)를 임시 요청 파일로 씁니다. 그 뒤 사용자의 Claude Code를 열어 사용자가 직접 Enter를 눌러 실행하게 합니다. 프로그램은 Claude를 직접 호출하지 않습니다. 요청 파일은 결과를 받았을 때, 결과 형식이 맞지 않을 때, 사용자가 요청을 취소했을 때, 요청 후 24시간이 지났을 때 삭제됩니다.
(4) 분석이나 판단 기능을 처음 쓸 때 사용자가 동의하면 프로그램은 Claude Code의 스킬 폴더에 분석용 스킬 파일을 설치합니다. 이 스킬은 사용자가 직접 실행할 때만 동작하고 결과 파일 하나만 씁니다.
(5) Claude Code가 요청 파일을 읽어 처리하는 과정은 Claude Code의 동작 방식과 Anthropic의 약관 및 개인정보 처리 방침을 따르며, 프로그램은 그 처리에 관여하지 않습니다.
(6) 이 문서의 시행일 현재 프로그램은 사용자 컴퓨터 밖으로 데이터를 보내지 않습니다. 이 사항이 바뀌면 이 문서를 고쳐 새 버전과 함께 알립니다.

4. 보관 기능
프로그램의 "보관" 기능은 사용자가 고른 스킬 폴더를 프로그램의 보관 위치로 옮기고, "복원"은 원래 위치로 되돌립니다. 플러그인으로 설치된 스킬은 보관할 수 없습니다. 사용자는 보관하거나 복원하기 전에 해당 스킬이 필요한 작업이 없는지 직접 확인해야 합니다.

5. Anthropic과의 관계
프로그램은 Anthropic의 제품이 아니며 Anthropic과 제휴하거나 Anthropic의 보증을 받지 않았습니다. "Claude"와 "Claude Code"는 Anthropic의 상표입니다.

6. 보증의 부인
프로그램은 법이 허용하는 최대한의 범위에서 "있는 그대로" 제공됩니다. 제공자는 프로그램이 특정 목적에 맞는다는 점, 오류가 없다는 점, 호출 횟수와 분석 결과가 정확하다는 점을 보증하지 않습니다. Claude Code의 기록 형식이 바뀌면 프로그램이 일부 기능을 쓰지 못할 수 있습니다.

7. 책임의 제한
제공자는 프로그램의 사용 또는 사용 불능으로 생긴 손해(스킬 폴더를 옮기거나 되돌리는 과정에서의 파일 손실 포함)에 대해 법이 허용하는 최대한의 범위에서 책임을 지지 않습니다. 다만 법령이 책임을 제한할 수 없다고 정한 경우에는 그 법령에 따릅니다.

8. 구매와 환불
프로그램의 구매와 환불은 프로그램을 구매한 판매 채널의 정책을 따릅니다.

9. 종료
사용자가 이 조건을 어기면 사용 허락은 자동으로 끝납니다. 사용자는 언제든지 프로그램을 삭제해 사용을 끝낼 수 있습니다.

10. 준거법
이 문서는 대한민국 법을 따릅니다.

11. 문서의 변경
제공자는 새 버전의 프로그램과 함께 이 문서를 고칠 수 있습니다. 고친 문서는 그 버전을 설치할 때 다시 보여 드립니다.
```

- [ ] **Step 4: 설치 마법사 설정**

`src-tauri/tauri.conf.json`의 `"bundle"`에 두 가지를 더한다(`"copyright"` 다음):

```json
    "licenseFile": "../docs/legal/EULA.ko.txt",
    "windows": {
      "nsis": {
        "languages": ["Korean"]
      }
    },
```

(이미 `"windows"` 키가 있다면 합친다. 지금은 없다.)

- [ ] **Step 5: 시험 통과와 설정 유효성**

Run: `pnpm exec vitest run src/release-config.test.ts` → 7 passed.
Run: `CARGO(check)` → `Finished`(빌드 스크립트가 `licenseFile` 경로를 확인한다).

- [ ] **Step 6: 커밋**

```bash
cd /c/Users/user/Desktop/Project/myskilldashboard
git add docs/legal/EULA.ko.txt src-tauri/tauri.conf.json src/release-config.test.ts
git commit -m "feat: Korean EULA shown by the installer with a Korean installer language

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: 오픈소스 고지 생성기

**Files:**
- Create: `scripts/notices-lib.mjs`(순수 함수)
- Create: `scripts/notices-lib.test.mjs`
- Create: `scripts/gen-notices.mjs`
- Create: `scripts/notice-overrides/pretendard.txt`(패키지에 라이선스 파일이 없는 글꼴용)
- Create(생성물, 커밋): `src-tauri/resources/THIRD_PARTY_NOTICES.txt`
- Modify: `package.json`(scripts `notices`, `notices:check`)
- Modify: `src-tauri/tauri.conf.json`(`bundle.resources`)

**Interfaces:**
- Consumes: 없음(`cargo`, `pnpm`이 PATH에 있어야 함. 이 PC에서 확인: `cargo tree`, `cargo metadata`, `pnpm licenses list --prod --json` 모두 동작).
- Produces:
  - `scripts/notices-lib.mjs`: `pickLicenseFileNames(names: string[]): string[]`, `parseCargoTree(output: string, rootName: string): {name, version, license}[]`, `flagStrongCopyleft(components): component[]`, `mplComponents(components): component[]`, `renderNotices(components): string`. component 형태: `{ ecosystem: "rust" | "js", name, version, license, texts: string[], sourceUrl: string }`.
  - `src-tauri/resources/THIRD_PARTY_NOTICES.txt`: Task 5가 `?raw`로 읽고, Task 6이 `gen-notices.mjs --check`로 최신 여부를 점검한다.
  - `gen-notices.mjs --check`: 파일이 최신이면 종료 코드 0, 아니면 1.

- [ ] **Step 1: 실패하는 시험을 쓴다** — `scripts/notices-lib.test.mjs` 새 파일:

```js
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
  expect(pickLicenseFileNames(["Cargo.toml", "LICENSE-MIT", "LICENSE-APACHE", "COPYING", "README.md", "NOTICE", "license.txt", "licenses.rs"])).toEqual(
    ["COPYING", "LICENSE-APACHE", "LICENSE-MIT", "NOTICE", "license.txt"],
  );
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
```

- [ ] **Step 2: 실패를 확인한다**

Run: `cd /c/Users/user/Desktop/Project/myskilldashboard && pnpm exec vitest run scripts/notices-lib.test.mjs`
Expected: FAIL(`notices-lib.mjs`를 찾지 못함).

- [ ] **Step 3: 순수 함수를 쓴다** — `scripts/notices-lib.mjs` 새 파일:

```js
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

export function renderNotices(components) {
  const sorted = [...components].sort((a, b) => cmp(a.ecosystem, b.ecosystem) || byName(a, b));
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
```

- [ ] **Step 4: 시험 통과를 확인한다**

Run: `pnpm exec vitest run scripts/notices-lib.test.mjs` → 8 passed.
시험이 구현의 오류를 드러내면(예: 정렬 순서, 정규식) 시험의 기대값이 아니라 구현을 고친다. 다만 시험의 기대값이 이 계획의 의도(위 Interfaces)와 다르면 컨트롤러에게 보고한다.

- [ ] **Step 5: 생성기를 쓴다** — `scripts/gen-notices.mjs` 새 파일:

```js
import { execFileSync } from "node:child_process";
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
  // pnpm 은 Windows 에서 .cmd 라 셸이 필요하다. cargo 는 `|` 가 든 인수를 넘기므로 셸을 쓰지 않는다.
  return execFileSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 1 << 28, shell: cmd === "pnpm" });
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
console.log(`Rust ${components.filter((c) => c.ecosystem === "rust").length}개, JavaScript ${components.filter((c) => c.ecosystem === "js").length}개, 라이선스 전문 없음 ${noText.length}개`);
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
```

- [ ] **Step 6: 스크립트 등록과 리소스 설정**

`package.json`의 `"scripts"`에 두 줄을 더한다(`"tauri": "tauri"` 앞에):

```json
    "notices": "node scripts/gen-notices.mjs",
    "notices:check": "node scripts/gen-notices.mjs --check",
```

`src-tauri/tauri.conf.json`의 `"bundle"`에 더한다(`"licenseFile"` 다음):

```json
    "resources": ["resources/THIRD_PARTY_NOTICES.txt"],
```

(경로는 `src-tauri` 기준이다.)

- [ ] **Step 7: pretendard 라이선스 파일을 만든다**

pretendard 패키지(`node_modules/pretendard`)에는 라이선스 파일이 없다(이 PC에서 확인). 글꼴 고지를 지어내지 않고 아래 순서로 만든다.
1. `grep -n -i "copyright\|SIL Open Font\|OFL" node_modules/pretendard/README.md` 를 실행해 패키지가 밝힌 저작권 문구와 라이선스 이름을 읽는다.
2. `node_modules/@fontsource/jetbrains-mono/LICENSE` 에서 `This Font Software is licensed under the SIL Open Font License, Version 1.1.` 로 시작하는 줄부터 파일 끝까지가 OFL 1.1 표준 본문이다. 이 본문을 그대로 복사한다.
3. `scripts/notice-overrides/pretendard.txt` 를 만든다: 1번에서 읽은 저작권 문구를 그대로 첫머리에 옮겨 쓰고, 빈 줄 하나 뒤에 2번 본문을 붙인다.
README에서 저작권 문구를 찾지 못하면 임의로 쓰지 말고 컨트롤러에게 보고한다(저작권자 이름을 추정하지 않는다).

- [ ] **Step 8: 생성하고 결과를 읽는다**

Run: `cd /c/Users/user/Desktop/Project/myskilldashboard && pnpm notices`
Expected: `Rust N개, JavaScript M개, 라이선스 전문 없음 K개` 한 줄(이 PC 사전 조사 기준 Rust 약 217개(루트 제외), 전문 없음 5개 안팎)과 `을 만들었습니다`. `강한 카피레프트` 경고가 나오면 목록을 최종 보고에 그대로 적는다(대체하지 않는다).
파일을 읽어(`Read`) 머리글, MPL 안내(`selectors`), 구성요소 목록, 라이선스 전문 묶음, "전문이 패키지에 없는 구성요소" 절이 모두 있는지 확인한다. `pretendard`가 전문 있는 쪽에 들어갔는지 확인한다.

- [ ] **Step 9: 개수와 최신 여부 확인**

Run: `cd /c/Users/user/Desktop/Project/myskilldashboard/src-tauri && cargo tree -e normal --prefix none --format "{p}" --target x86_64-pc-windows-msvc | sed -E 's/ \(\*\)$//' | sort -u | wc -l`
Expected: Step 8이 출력한 Rust 개수 + 1(루트 크레이트). 다르면 원인을 찾는다.
Run: `cd /c/Users/user/Desktop/Project/myskilldashboard && pnpm notices:check` → `고지 파일이 최신입니다.`, 종료 코드 0.
Run: `grep -n "patch" src-tauri/Cargo.toml` → 출력 없음(MPL 크레이트를 수정 없이 쓴다는 고지 문구의 근거). 출력이 있으면 보고한다.
Run: `CARGO(check)` → `Finished`(`resources` 경로 검증).

- [ ] **Step 10: 커밋**

```bash
cd /c/Users/user/Desktop/Project/myskilldashboard
git add scripts package.json src-tauri/resources src-tauri/tauri.conf.json
git commit -m "feat: generated third-party notices with license texts and a freshness check

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: 앱 정보 카드(상태·설정 화면)

**Files:**
- Create: `src/legal.ts`
- Create: `src/pages/AboutCard.tsx`
- Create: `src/pages/AboutCard.test.tsx`
- Create: `src/dev/mockApp.ts`
- Modify: `src/api.ts`(`appVersion` 추가)
- Modify: `src/pages/StatusPage.tsx`(카드 추가)
- Modify: `vite.config.ts`(모의 모드 별칭 추가)
- Modify: `src/styles/base.css`(카드 스타일)

**Interfaces:**
- Consumes: `docs/legal/EULA.ko.txt`(Task 3), `src-tauri/resources/THIRD_PARTY_NOTICES.txt`(Task 4), `conf.bundle.publisher`(Task 1).
- Produces:
  - `api.appVersion(): Promise<string>` (`src/api.ts`).
  - `loadEula(): Promise<string>`, `loadNotices(): Promise<string>` (`src/legal.ts`).
  - `export const PUBLISHER = "bari"`, `export default function AboutCard({ loaders? }: { loaders?: Record<"eula" | "notices", () => Promise<string>> })` (`src/pages/AboutCard.tsx`).

- [ ] **Step 1: 실패하는 시험을 쓴다** — `src/pages/AboutCard.test.tsx` 새 파일:

```tsx
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import tauriConfRaw from "../../src-tauri/tauri.conf.json?raw";

const appVersion = vi.fn();
vi.mock("../api", async (original) => {
  const actual = await original<typeof import("../api")>();
  return { ...actual, api: { ...actual.api, appVersion: () => appVersion() } };
});

import AboutCard from "./AboutCard";

const conf = JSON.parse(tauriConfRaw);

beforeEach(() => appVersion.mockReset().mockResolvedValue("0.1.0"));
afterEach(cleanup);

const loaders = (eula: () => Promise<string>, notices: () => Promise<string>) => ({ eula, notices });

test("shows the version and the same publisher as the bundle config", async () => {
  render(<AboutCard loaders={loaders(async () => "E", async () => "N")} />);
  expect(await screen.findByText("0.1.0")).toBeTruthy();
  expect(screen.getByText(conf.bundle.publisher)).toBeTruthy();
});

test("a failed version lookup shows a dash instead of breaking the card", async () => {
  appVersion.mockRejectedValue(new Error("no tauri"));
  render(<AboutCard loaders={loaders(async () => "E", async () => "N")} />);
  expect(await screen.findByText("앱 정보")).toBeTruthy();
  await waitFor(() => expect(screen.getByText("-")).toBeTruthy());
});

test("opens the EULA text and closes it again", async () => {
  render(<AboutCard loaders={loaders(async () => "사용권 본문입니다", async () => "N")} />);
  fireEvent.click(screen.getByRole("button", { name: "사용권 보기" }));
  expect(await screen.findByText("사용권 본문입니다")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "닫기" }));
  expect(screen.queryByText("사용권 본문입니다")).toBeNull();
});

test("a loading failure shows an error and can be retried", async () => {
  const eula = vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce("두 번째는 성공");
  render(<AboutCard loaders={loaders(eula, async () => "N")} />);
  fireEvent.click(screen.getByRole("button", { name: "사용권 보기" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "사용권 보기" }));
  expect(await screen.findByText("두 번째는 성공")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a late answer for a document that is no longer open does not overwrite the current one", async () => {
  let resolveEula: (t: string) => void = () => {};
  const eula = () => new Promise<string>((r) => (resolveEula = r));
  render(<AboutCard loaders={loaders(eula, async () => "고지 본문")} />);
  fireEvent.click(screen.getByRole("button", { name: "사용권 보기" }));
  fireEvent.click(screen.getByRole("button", { name: "오픈소스 고지 보기" }));
  expect(await screen.findByText("고지 본문")).toBeTruthy();
  resolveEula("늦게 온 사용권");
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText("늦게 온 사용권")).toBeNull();
  expect(screen.getByText("고지 본문")).toBeTruthy();
});
```

- [ ] **Step 2: 실패를 확인한다**

Run: `pnpm exec vitest run src/pages/AboutCard.test.tsx` → FAIL(`AboutCard`를 찾지 못함).

- [ ] **Step 3: 구현을 쓴다**

`src/legal.ts` 새 파일:

```ts
// 사용권과 오픈소스 고지는 크기가 클 수 있어 패널을 열 때 불러온다(별도 묶음으로 나뉜다).
export const loadEula = () => import("../docs/legal/EULA.ko.txt?raw").then((m) => m.default);
export const loadNotices = () => import("../src-tauri/resources/THIRD_PARTY_NOTICES.txt?raw").then((m) => m.default);
```

`src/api.ts` 맨 위 import 한 줄을 더하고 `api` 객체에 한 줄을 더한다:

```ts
import { getVersion } from "@tauri-apps/api/app";
```
```ts
  appVersion: () => getVersion(),
```
(`export const api = {` 블록의 첫 항목 앞에 둔다.)

`src/dev/mockApp.ts` 새 파일:

```ts
// 개발 전용: pnpm dev:mock 일 때만 @tauri-apps/api/app 대신 쓴다. 배포 빌드에는 들어가지 않는다.
export async function getVersion(): Promise<string> {
  return "0.1.0";
}
```

`vite.config.ts`의 모의 별칭 한 줄을 바꾼다:

```ts
  resolve:
    mode === "mock"
      ? { alias: { "@tauri-apps/api/core": "/src/dev/mockCore.ts", "@tauri-apps/api/app": "/src/dev/mockApp.ts" } }
      : {},
```

`src/pages/AboutCard.tsx` 새 파일:

```tsx
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { loadEula, loadNotices } from "../legal";

export const PUBLISHER = "bari";

type Doc = "eula" | "notices";
const TITLE: Record<Doc, string> = { eula: "사용권", notices: "오픈소스 고지" };

interface Props {
  loaders?: Record<Doc, () => Promise<string>>;
}

export default function AboutCard({ loaders = { eula: loadEula, notices: loadNotices } }: Props) {
  const [version, setVersion] = useState<string | null>(null);
  const [open, setOpen] = useState<Doc | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const ticket = useRef(0);

  useEffect(() => {
    let live = true;
    api.appVersion().then(
      (v) => live && setVersion(v),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);

  function show(doc: Doc) {
    const mine = ++ticket.current;
    setOpen(doc);
    setText(null);
    setFailed(false);
    loaders[doc]().then(
      (t) => {
        if (ticket.current === mine) setText(t);
      },
      () => {
        if (ticket.current === mine) setFailed(true);
      },
    );
  }

  function close() {
    ticket.current++;
    setOpen(null);
  }

  return (
    <div className="card card-wide">
      <h3>앱 정보</h3>
      <dl>
        <dt>버전</dt>
        <dd>{version ?? "-"}</dd>
        <dt>게시자</dt>
        <dd>{PUBLISHER}</dd>
      </dl>
      <div className="card-actions">
        <button onClick={() => show("eula")}>사용권 보기</button>
        <button onClick={() => show("notices")}>오픈소스 고지 보기</button>
      </div>
      {open && (
        <section className="legal" aria-label={TITLE[open]}>
          <div className="legal-head">
            <h4>{TITLE[open]}</h4>
            <button onClick={close}>닫기</button>
          </div>
          {failed ? (
            <p className="error" role="alert">
              문서를 불러오지 못했습니다. 다시 눌러 주세요.
            </p>
          ) : text === null ? (
            <p className="note" role="status">
              불러오는 중…
            </p>
          ) : (
            <pre className="legal-text" tabIndex={0}>
              {text}
            </pre>
          )}
        </section>
      )}
    </div>
  );
}
```

`src/pages/StatusPage.tsx`: 상단 import에 `import AboutCard from "./AboutCard";`를 더하고, `</div>`(두 번째 `.card` 닫는 태그) 바로 뒤, `.cards` 닫기 직전에 `<AboutCard />` 를 더한다. 즉 "판단 요청 연결" 카드의 `</div>` 다음 줄, `</div>`(cards 닫기) 앞.

`src/styles/base.css` 끝에 더한다:

```css
/* ---------- 상태 화면: 앱 정보(사용권·오픈소스 고지 보기) ---------- */
.card-wide {
  grid-column: 1 / -1;
}
.card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-3);
}
.legal {
  margin-top: var(--space-3);
  padding-top: var(--space-3);
  border-top: 1px solid var(--border);
}
.legal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}
.legal-head h4 {
  margin: 0;
  font-size: 0.9375rem;
}
.legal-text {
  max-height: 320px;
  overflow: auto;
  margin: var(--space-2) 0 0;
  padding: var(--space-3);
  border-radius: var(--radius-control);
  background: var(--surface-2);
  font: inherit;
  font-size: 0.8125rem;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
```

- [ ] **Step 4: 시험 통과를 확인한다**

Run: `pnpm exec vitest run src/pages/AboutCard.test.tsx` → 5 passed.
Run: `pnpm test` → 전체 통과(기존 47개 + 이 계획에서 추가한 시험). `StatusPage`를 열어 보는 기존 시험이 있으면 `api.appVersion`이 실제 Tauri 호출로 실패하더라도 카드가 `-`로 처리하므로 통과해야 한다.
Run: `pnpm build` → `tsc`와 `vite build` 통과. 사용권·고지가 별도 묶음(chunk)으로 나뉘는지 출력의 `dist/assets/` 목록으로 확인한다(`EULA`/`THIRD_PARTY` 내용이 든 파일이 `index-*.js`와 별개로 보임).

- [ ] **Step 5: 커밋**

```bash
cd /c/Users/user/Desktop/Project/myskilldashboard
git add src scripts vite.config.ts
git commit -m "feat: app info card with version, publisher, EULA and open-source notices

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: 배포 전 점검 스크립트, 문서, 최종 검증

**Files:**
- Create: `scripts/release-lib.mjs`
- Create: `scripts/release-lib.test.mjs`
- Create: `scripts/check-release.mjs`
- Modify: `package.json`(scripts `check:release`)
- Modify: `README.md`(릴리스 점검 절 추가)
- Modify: `docs/design/design-system.md`(앱 정보 카드 한 줄)

**Interfaces:**
- Consumes: `docs/legal/EULA.ko.txt`(Task 3), `src-tauri/tauri.conf.json`(Task 1~3), `pnpm notices:check`(Task 4).
- Produces: `evaluateRelease({ conf, eula }): string[]`(문제 목록, 비어 있으면 통과), `pnpm check:release`(문제가 있으면 종료 코드 1).

- [ ] **Step 1: 실패하는 시험을 쓴다** — `scripts/release-lib.test.mjs` 새 파일:

```js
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
```

- [ ] **Step 2: 실패를 확인한다**

Run: `pnpm exec vitest run scripts/release-lib.test.mjs` → FAIL(`release-lib.mjs`를 찾지 못함).

- [ ] **Step 3: 구현을 쓴다**

`scripts/release-lib.mjs` 새 파일:

```js
export const CONTACT_PLACEHOLDER = "(문의처 입력 필요)";

// 배포 전에 채워져 있어야 하는 값을 점검한다. 문제 목록(빈 배열이면 통과)을 돌려준다.
export function evaluateRelease({ conf, eula }) {
  const problems = [];
  if (!conf?.bundle?.publisher) problems.push("게시자(bundle.publisher)가 비어 있습니다.");
  if (!conf?.app?.security?.csp) problems.push("CSP(app.security.csp)가 설정되지 않았습니다.");
  if (!conf?.bundle?.licenseFile) problems.push("사용권 파일(bundle.licenseFile)이 설정되지 않았습니다.");
  if (!conf?.bundle?.windows?.nsis?.languages?.length) problems.push("설치 언어(bundle.windows.nsis.languages)가 설정되지 않았습니다.");
  if (eula.includes(CONTACT_PLACEHOLDER)) problems.push("사용권의 문의처가 아직 입력되지 않았습니다.");
  return problems;
}
```

`scripts/check-release.mjs` 새 파일:

```js
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateRelease } from "./release-lib.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const conf = JSON.parse(readFileSync(join(ROOT, "src-tauri", "tauri.conf.json"), "utf8"));
const eula = readFileSync(join(ROOT, "docs", "legal", "EULA.ko.txt"), "utf8");

const problems = evaluateRelease({ conf, eula });

try {
  execFileSync("pnpm", ["notices:check"], { cwd: ROOT, stdio: "inherit", shell: true });
} catch {
  problems.push("오픈소스 고지 파일이 최신이 아닙니다(pnpm notices 실행).");
}

if (problems.length > 0) {
  console.error("\n배포 전에 해결해야 할 것:");
  for (const p of problems) console.error(`- ${p}`);
  process.exit(1);
}
console.log("\n배포 전 점검을 통과했습니다.");
```

`package.json`의 `"scripts"`에 더한다(`"notices:check"` 다음): `"check:release": "node scripts/check-release.mjs",`

- [ ] **Step 4: 시험과 점검 결과를 확인한다**

Run: `pnpm exec vitest run scripts/release-lib.test.mjs` → 4 passed.
Run: `cd /c/Users/user/Desktop/Project/myskilldashboard && pnpm check:release`
Expected: **실패(종료 코드 1)** 하고 출력에 "사용권의 문의처가 아직 입력되지 않았습니다."만 남는다(게시자, CSP, 사용권 파일, 설치 언어, 고지 최신 여부는 통과). 이것이 의도된 상태다: 사용자가 문의처를 정하기 전에는 배포 점검이 막는다. 다른 문제가 함께 나오면 해당 Task의 누락이므로 고친다.

- [ ] **Step 5: 문서를 갱신한다**

`README.md`를 먼저 읽고(Read) 구성을 확인한 뒤, 파일 끝에 아래 절을 더한다(기존 절의 제목 단계에 맞춘다):

```
## 릴리스 점검

배포용 설치 파일을 만들기 전에 `pnpm check:release`를 실행합니다. 게시자, CSP, 사용권 파일, 설치 언어, 사용권의 문의처, 오픈소스 고지 파일의 최신 여부를 확인하며, 문제가 있으면 종료 코드 1로 끝납니다. 의존성을 바꾼 뒤에는 `pnpm notices`로 고지 파일(`src-tauri/resources/THIRD_PARTY_NOTICES.txt`)을 다시 만들어 함께 커밋합니다.
```

`docs/design/design-system.md`를 먼저 읽고, 상태·설정 화면을 설명하는 곳에 아래 한 줄을 더한다(해당 절이 없으면 화면별 설명 목록의 끝에):

```
- 상태·설정의 "앱 정보" 카드는 카드 격자 전체 폭을 쓰고(`.card-wide`), 사용권·오픈소스 고지는 카드 안 읽기 전용 패널(`.legal-text`, 최대 높이 320px, 안에서 스크롤)로 열린다.
```

- [ ] **Step 5b: 최종 전체 검증**

Run: `cd /c/Users/user/Desktop/Project/myskilldashboard && pnpm test` → 전체 통과.
Run: `pnpm build` → 통과.
Run: `CARGO(test)` → 기존 Rust 테스트 128개 통과(1개 무시), 경고 0.
Run: `CARGO(check)` → `Finished`.
Run: `git status --short` → 비어 있어야 한다(커밋 전 변경만 남아 있으면 Step 6에서 커밋).

- [ ] **Step 6: 커밋**

```bash
cd /c/Users/user/Desktop/Project/myskilldashboard
git add scripts package.json README.md docs/design/design-system.md
git commit -m "feat: pre-release check that blocks on the missing EULA contact, plus docs

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## 사용자 확인 항목 (구현 후, 컨트롤러가 사용자에게 요청)

1. 개발 실행(`pnpm tauri dev`)에서 상태·설정 화면의 "앱 정보" 카드를 열어 사용권·오픈소스 고지가 보이는지, 창 콘솔(F12)에 `Refused to` 가 없는지 확인. (실제 Tauri 창의 `ipc:` 연결 확인은 이것이 유일한 확인이다.)
2. 사용권의 문의처를 정해 알려 주기(파일의 `(문의처 입력 필요)`를 바꾼 뒤 `pnpm check:release` 통과).
3. 설치 파일 생성을 승인하면(이 계획 범위 밖) 설치 마법사가 한국어로 나오고 사용권의 한글이 깨지지 않는지, 설치 목록의 게시자가 `bari`인지 확인.
