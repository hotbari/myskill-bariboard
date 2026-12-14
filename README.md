# Skill Dashboard

Claude Code 사용자의 PC에 있는 스킬 목록과 호출 빈도를 보여주고, 안 쓰는 스킬과 겹치는 스킬을 되돌릴 수 있게 보관하는 Windows 프로그램.

- 설계: `docs/superpowers/specs/2026-12-11-skill-dashboard-design.md`
- 네트워크 통신 없음. 데이터는 `%APPDATA%\SkillDashboard\`에만 저장.
- 프로그램은 Claude를 직접 호출하지 않는다. 겹침 판단은 `claude-cli://` 딥링크로 사용자의 Claude Code를 열어 사용자가 직접 실행한다. 명령은 Claude Code 입력란에 채워질 뿐이며, 사용자가 Enter를 눌러야 실행된다(자동 전송 없음).

### 의도·개선 분석

스킬 목록에서 스킬을 눌러 상세 패널을 열고 "Claude Code로 분석 요청"을 누르면, 앱이 그 스킬을 부를 때 사용자가 한 말(호출당 최대 300자, 최근 30개)을 세션 기록에서 뽑아 임시 요청 파일에 쓰고 사용자의 Claude Code를 엽니다. Enter를 누르면 Claude Code가 설명문과 쓰임을 비교해 결과 파일을 쓰고, 앱이 그것을 보여 줍니다. 앱은 사용자의 말을 데이터베이스에 저장하지 않으며, 요청 파일은 결과를 받거나 취소하거나 24시간이 지나면 지웁니다. 분석 결과는 읽기 전용 제안이고 앱이 SKILL.md를 고치지 않습니다. 세션 기록(기본 30일 보관)이 이미 삭제된 호출은 말을 읽을 수 없어 통계만 반영됩니다.

### 결과물 모아보기

"결과물" 화면은 스킬을 부른 뒤 60분 안에 Claude Code가 쓴 파일(Write)과 고친 파일(Edit)을 스킬별로 모아 보여 줍니다. 세션 기록의 도구 호출 순서로 추정한 것이라 스킬과 무관한 파일이 섞일 수 있습니다. 앱은 파일 경로와 시각만 저장하고 파일 내용은 저장하지 않으며, 파일을 열거나 옮기지 않고 탐색기에서 위치만 보여 줍니다. 서브에이전트가 쓴 파일은 포함하지 않습니다.

## 개발

    pnpm install
    pnpm tauri dev

빌드에는 MSVC 빌드 도구와 Windows 11 SDK가 필요하다(`winget install Microsoft.WindowsSDK.10.0.26100`).

`@tauri-apps/api`는 2.12.5로 고정되어 있다. 설치된 Rust 툴체인(rustc 1.90)으로는 tauri 2.13을 빌드할 수 없기 때문이며, 툴체인을 올리기 전에는 `pnpm update`로 이 버전을 올리면 안 된다.

## 테스트

    cargo test --manifest-path src-tauri/Cargo.toml
    pnpm test

## 설치 파일 만들기

    pnpm release

`pnpm release`는 `pnpm check:release`를 먼저 실행하고 통과해야 `pnpm tauri build`를 실행합니다. 점검 없이 시험용 설치 파일만 만들 때는 `pnpm tauri build`를 직접 실행합니다.

결과물: `src-tauri/target/release/bundle/nsis/`의 `*-setup.exe`. 코드 서명이 없어 설치 시 Windows SmartScreen 경고가 표시된다.

## 릴리스 점검

배포용 설치 파일을 만들기 전에 `pnpm check:release`를 실행합니다. 게시자, CSP, 사용권 파일, 설치 언어, 사용권의 문의처, 오픈소스 고지 파일의 최신 여부, 고지 파일 안의 Microsoft WebView2 SDK 라이선스 전문을 확인하며, 문제가 있으면 종료 코드 1로 끝납니다. 의존성을 바꾼 뒤에는 `pnpm notices`로 고지 파일(`src-tauri/resources/THIRD_PARTY_NOTICES.txt`)을 다시 만들어 함께 커밋합니다.
