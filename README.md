# Skill Dashboard

Claude Code 사용자의 PC에 있는 스킬 목록과 호출 빈도를 보여주고, 안 쓰는 스킬과 겹치는 스킬을 되돌릴 수 있게 보관하는 Windows 프로그램.

- 설계: `docs/superpowers/specs/2026-12-11-skill-dashboard-design.md`
- 네트워크 통신 없음. 데이터는 `%APPDATA%\SkillDashboard\`에만 저장.
- 프로그램은 Claude를 직접 호출하지 않는다. 겹침 판단은 `claude-cli://` 딥링크로 사용자의 Claude Code를 열어 사용자가 직접 실행한다. 명령은 Claude Code 입력란에 채워질 뿐이며, 사용자가 Enter를 눌러야 실행된다(자동 전송 없음).

## 개발

    pnpm install
    pnpm tauri dev

빌드에는 MSVC 빌드 도구와 Windows 11 SDK가 필요하다(`winget install Microsoft.WindowsSDK.10.0.26100`).

`@tauri-apps/api`는 2.12.5로 고정되어 있다. 설치된 Rust 툴체인(rustc 1.90)으로는 tauri 2.13을 빌드할 수 없기 때문이며, 툴체인을 올리기 전에는 `pnpm update`로 이 버전을 올리면 안 된다.

## 테스트

    cargo test --manifest-path src-tauri/Cargo.toml
    pnpm test

## 설치 파일 만들기

    pnpm tauri build

결과물: `src-tauri/target/release/bundle/nsis/`의 `*-setup.exe`. 코드 서명이 없어 설치 시 Windows SmartScreen 경고가 표시된다.
