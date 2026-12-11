# Skill Dashboard v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Claude Code 개인 사용자의 PC에서 스킬 목록·호출 빈도·겹침 묶음을 보여주고, 사용자가 만든 스킬을 보관·복원하며, 겹침 판단을 딥링크로 사용자의 Claude Code에 맡기는 Windows 설치형 프로그램을 만든다.

**Architecture:** Tauri 2 앱. Rust 모듈 5개(스캐너, 수집기, 겹침 계산, 보관, 분석 연결)가 SQLite 파일 하나를 공유하고, React 화면은 Tauri 명령으로만 Rust를 부른다. 프로그램은 Claude를 직접 실행하지 않고 `claude-cli://` 딥링크를 열 뿐이며, 요청·결과는 JSON 파일로 주고받는다.

**Tech Stack:** Tauri 2, Rust 1.90 (rusqlite bundled, serde, serde_json, sha2, walkdir, uuid, chrono, anyhow, tempfile), React + TypeScript + Vite, vitest + @testing-library/react, pnpm 10.

**Spec:** `docs/superpowers/specs/2026-12-11-skill-dashboard-design.md`

## Global Constraints

- 대상 OS는 Windows 11. 다른 OS 대응 코드를 넣지 않는다.
- 네트워크 통신 없음. HTTP 클라이언트 의존성을 추가하지 않는다.
- 프로그램은 `claude` 실행 파일을 실행하지 않는다. `~/.claude/.credentials.json`을 읽지 않는다.
- 데이터 폴더: `%APPDATA%\SkillDashboard\` (`data.db`, `archive\`, `workspace\requests\`, `workspace\results\`).
- Claude Code 데이터 폴더: 환경변수 `CLAUDE_CONFIG_DIR`가 있으면 그 값, 없으면 `%USERPROFILE%\.claude`.
- 대화 본문을 DB에 저장하지 않는다. 테스트 데이터에 실제 대화 내용을 쓰지 않는다.
- 제품명·창 제목은 `Skill Dashboard`. "Claude", "Anthropic"을 제품명·식별자에 넣지 않는다.
- 분석용 스킬 이름은 `skill-dashboard-judge`. 스킬 목록과 통계에서 제외한다.
- 보관 대상은 출처가 `personal` 또는 `project`인 스킬만.
- 화면 문구는 한국어.
- 의존성 버전은 `cargo add` / `pnpm add`가 고르는 최신 값을 쓴다. 버전 숫자를 손으로 적지 않는다.
- 커밋 메시지 끝에 `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>` 줄을 붙인다.
- 작업 브랜치: `feat/skill-dashboard-v1` (`design/skill-dashboard`에서 분기).

### 스펙에서 달라진 점 (의도적)

- `skills` 테이블에 "마지막 스캔에서 발견 여부" 열을 두지 않는다. 스캔할 때마다 테이블을 비우고 다시 채운다.
- `seen_projects` 테이블을 추가한다(세션 기록에서 본 작업 폴더 목록. 프로젝트 스킬을 찾을 경로로 쓴다).
- 슬래시 명령 호출은 수집 시점이 아니라 조회 시점에 스킬 이름과 대조한다. 수집 뒤에 스캔된 스킬의 과거 호출도 세기 위함이다.
- 결과 폴더 "감시"는 화면이 2초마다 확인 명령을 부르는 방식으로 한다.

## Review Focus

스펙이 직접 말하지 않지만 사용자가 부딪힐 가능성이 높은 입력. 각 항목의 테스트는 괄호 안 Task에 들어 있다.

1. Claude Code가 결과 파일을 쓰는 도중에 프로그램이 읽는 경우 → "형식 오류"로 확정하지 않고 대기 상태를 유지한다 (Task 7, `fresh_result_file_stays_pending`).
2. 결과 파일에 요청하지 않은 스킬 이름이나 다른 요청 ID가 들어 있는 경우 → 저장하지 않고 "형식 오류" (Task 7, `validate_rejects_*`).
3. 스킬 본문이 주입된 기록 안에 `<command-name>` 문자열이 인용돼 있는 경우 → 호출로 세지 않는다 (Task 3, `quoted_command_tag_is_not_counted`).
4. SKILL.md가 BOM·CRLF로 저장됐거나 UTF-8이 아닌 경우 → 목록에서 빠지지 않는다 (Task 2, `parses_bom_and_crlf`, `non_utf8_skill_is_listed`).
5. 목록에 있던 스킬 폴더가 보관 직전에 이미 사라진 경우 → 오류를 내고 보관 기록·빈 보관 폴더를 남기지 않는다 (Task 6, `archive_missing_folder_leaves_no_trace`).

---

## File Structure

```
package.json, vite.config.ts, vitest.config.ts, index.html      # Task 1 (스캐폴드) / Task 9
src/
  main.tsx                    # 스캐폴드 그대로
  App.tsx, App.css            # 탭 4개와 상태 로딩
  api.ts                      # 타입 + Tauri 명령 래퍼
  pages/SkillList.tsx         # 스킬 목록
  pages/SkillList.test.tsx
  pages/Overlaps.tsx          # 겹침 묶음 + 판단 요청
  pages/ArchivePage.tsx       # 보관함
  pages/StatusPage.tsx        # 상태·설정
src-tauri/
  tauri.conf.json, Cargo.toml
  src/main.rs                 # 스캐폴드 그대로
  src/lib.rs                  # AppState, 명령 등록
  src/paths.rs                # 경로 계산, 상수
  src/db.rs                   # 스키마, 설정 값 읽기·쓰기
  src/frontmatter.rs          # SKILL.md 머리말 해석
  src/scanner.rs              # 스킬 찾기 → skills 테이블
  src/ingest.rs               # 세션 기록 → invocations 테이블
  src/stats.rs                # 화면용 집계
  src/overlap.rs              # 설명문 유사도 묶음
  src/archive.rs              # 보관·복원
  src/bridge.rs               # 분석용 스킬 설치, 요청 파일, 딥링크, 결과 검사
  src/commands.rs             # Tauri 명령 (얇은 래퍼)
```

모든 Rust 테스트는 해당 파일 맨 아래 `#[cfg(test)] mod tests`에 둔다. 테스트 실행 명령은 저장소 루트에서 `cargo test --manifest-path src-tauri/Cargo.toml <필터>`.

---

### Task 0: 전제 확인 (스펙 9절)

코드를 쓰기 전에 두 전제를 이 PC에서 확인한다. 하나라도 실패하면 **구현을 멈추고** 사용자에게 보고한다.

**Files:**
- Modify: `docs/superpowers/specs/2026-12-11-skill-dashboard-design.md` (9절 아래에 결과 기록)

- [ ] **Step 1: 작업 브랜치 생성**

```bash
git checkout design/skill-dashboard && git checkout -b feat/skill-dashboard-v1
```

- [ ] **Step 2: 딥링크 등록 확인**

Run (PowerShell): `reg query "HKCU\Software\Classes\claude-cli"`
Expected: 키가 출력되고 종료 코드 0. 키가 없으면 사용자에게 터미널에서 `claude`를 한 번 실행해 메시지 하나를 보내 달라고 요청한 뒤 다시 확인한다.

- [ ] **Step 3: 딥링크를 프로그램과 같은 방법으로 열기**

```powershell
New-Item -ItemType Directory -Force "$env:APPDATA\SkillDashboard\workspace" | Out-Null
$cwd = [uri]::EscapeDataString("$env:APPDATA\SkillDashboard\workspace")
Start-Process "claude-cli://open?q=%2Fskill-dashboard-judge%20probe-1&cwd=$cwd"
```

사용자에게 다음 세 가지를 눈으로 확인해 달라고 요청한다.
1. 터미널 창에서 Claude Code가 열렸는가
2. 작업 폴더가 `...\AppData\Roaming\SkillDashboard\workspace`인가
3. 입력창에 `/skill-dashboard-judge probe-1`이 채워져 있고 자동 전송되지 않았는가

세 가지 모두 "예"여야 통과. 확인 후 사용자는 전송하지 않고 창을 닫는다.

- [ ] **Step 4: 스킬 폴더를 옮기면 노출에서 빠지는지 확인**

```powershell
$probe = "$env:USERPROFILE\.claude\skills\zz-sd-probe"
New-Item -ItemType Directory -Force $probe | Out-Null
Set-Content -Path "$probe\SKILL.md" -Encoding utf8 -Value "---`nname: zz-sd-probe`ndescription: Skill Dashboard probe. Do not use.`ndisable-model-invocation: true`n---`nprobe"
```

사용자에게 새 Claude Code 세션에서 `/zz-sd`를 입력해 자동완성에 `zz-sd-probe`가 보이는지 확인을 요청한다(보여야 함). 그다음:

```powershell
Move-Item $probe "$env:APPDATA\SkillDashboard\zz-sd-probe"
```

사용자에게 **새** 세션에서 같은 확인을 요청한다(보이지 않아야 함). 끝나면 정리:

```powershell
Remove-Item -Recurse -Force "$env:APPDATA\SkillDashboard\zz-sd-probe"
```

- [ ] **Step 5: 결과 기록 후 커밋**

스펙 9절 끝에 아래를 추가한다(실제 결과로 채운다. 실패 항목이 있으면 여기서 멈추고 보고).

```markdown
### 확인 결과 (날짜)

1. 딥링크: 통과 — 터미널 열림, 작업 폴더 일치, 명령 채워짐, 자동 전송 없음
2. 폴더 이동: 통과 — 이동 전 자동완성에 보임, 이동 후 새 세션에서 보이지 않음
```

```bash
git add docs/superpowers/specs/2026-12-11-skill-dashboard-design.md
git commit -m "docs: record deep link and folder-move probe results"
```

---

### Task 1: 프로젝트 뼈대, 경로, DB

**Files:**
- Create: 스캐폴드 전체, `src-tauri/src/paths.rs`, `src-tauri/src/db.rs`
- Modify: `src-tauri/src/lib.rs`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`

**Interfaces:**
- Produces:
  - `paths::JUDGE_SKILL: &str = "skill-dashboard-judge"`
  - `paths::Paths { pub claude_dir: PathBuf, pub data_dir: PathBuf }` (`Clone`), 메서드 `from_env() -> Option<Paths>`, `db_file()`, `archive_dir()`, `workspace_dir()`, `requests_dir()`, `results_dir()` (모두 `-> PathBuf`), `ensure_dirs() -> std::io::Result<()>`
  - `db::open(&Path) -> anyhow::Result<Connection>`, `db::open_in_memory() -> anyhow::Result<Connection>`
  - `db::get_setting(&Connection, &str) -> anyhow::Result<Option<String>>`, `db::set_setting(&Connection, &str, &str) -> anyhow::Result<()>`
  - `db::now_iso() -> String` (예: `2026-12-11T01:58:00.000Z`)
  - 테이블: `skills`, `invocations`, `ingest_files`, `seen_projects`, `archives`, `judgements`, `settings` (열 이름은 Step 5의 스키마)

- [ ] **Step 1: 스캐폴드 생성 후 저장소로 복사**

저장소 루트가 비어 있지 않으므로 임시 폴더에 만든 뒤 옮긴다.

```powershell
$tmp = Join-Path $env:TEMP "sd-scaffold"
Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
New-Item -ItemType Directory $tmp | Out-Null
Push-Location $tmp
pnpm create tauri-app@latest skill-dashboard --template react-ts --manager pnpm --identifier com.skilldashboard.app --yes
Pop-Location
Copy-Item -Recurse -Force "$tmp\skill-dashboard\*" .
Copy-Item -Force "$tmp\skill-dashboard\.gitignore" .
```

명령이 플래그를 거부하면 `pnpm create tauri-app@latest --help`로 현재 플래그 이름을 확인해 같은 값(React + TypeScript, pnpm, 식별자 `com.skilldashboard.app`)으로 다시 실행한다.

Expected: 루트에 `package.json`, `src/`, `src-tauri/`가 생긴다.

- [ ] **Step 2: 제품 설정 수정**

`src-tauri/tauri.conf.json`에서 아래 값만 바꾼다(다른 키는 스캐폴드 그대로).

```json
{
  "productName": "Skill Dashboard",
  "identifier": "com.skilldashboard.app",
  "app": { "windows": [{ "title": "Skill Dashboard", "width": 1100, "height": 720 }] },
  "bundle": { "targets": ["nsis"] }
}
```

- [ ] **Step 3: 의존성 추가와 첫 빌드**

```bash
pnpm install
cd src-tauri
cargo add rusqlite --features bundled
cargo add sha2 walkdir anyhow chrono
cargo add uuid --features v4
cargo add --dev tempfile
cd ..
pnpm build
```

Expected: `dist/` 폴더 생성(이후 `cargo test`가 `tauri::generate_context!`를 컴파일할 때 필요).

- [ ] **Step 4: 실패하는 테스트 작성**

`src-tauri/src/paths.rs`:

```rust
use std::path::PathBuf;

pub const JUDGE_SKILL: &str = "skill-dashboard-judge";

#[derive(Clone, Debug)]
pub struct Paths {
    pub claude_dir: PathBuf,
    pub data_dir: PathBuf,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derived_paths_live_under_data_dir() {
        let p = Paths { claude_dir: PathBuf::from("C:\\c"), data_dir: PathBuf::from("C:\\d") };
        assert_eq!(p.db_file(), PathBuf::from("C:\\d\\data.db"));
        assert_eq!(p.archive_dir(), PathBuf::from("C:\\d\\archive"));
        assert_eq!(p.requests_dir(), PathBuf::from("C:\\d\\workspace\\requests"));
        assert_eq!(p.results_dir(), PathBuf::from("C:\\d\\workspace\\results"));
    }

    #[test]
    fn ensure_dirs_creates_folders() {
        let tmp = tempfile::tempdir().unwrap();
        let p = Paths { claude_dir: tmp.path().join("c"), data_dir: tmp.path().join("d") };
        p.ensure_dirs().unwrap();
        assert!(p.archive_dir().is_dir());
        assert!(p.requests_dir().is_dir());
        assert!(p.results_dir().is_dir());
    }
}
```

`src-tauri/src/db.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schema_creates_all_tables() {
        let conn = open_in_memory().unwrap();
        for t in ["skills", "invocations", "ingest_files", "seen_projects", "archives", "judgements", "settings"] {
            let n: i64 = conn
                .query_row("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?1", [t], |r| r.get(0))
                .unwrap();
            assert_eq!(n, 1, "table {t} missing");
        }
    }

    #[test]
    fn settings_roundtrip_and_overwrite() {
        let conn = open_in_memory().unwrap();
        assert_eq!(get_setting(&conn, "k").unwrap(), None);
        set_setting(&conn, "k", "1").unwrap();
        set_setting(&conn, "k", "2").unwrap();
        assert_eq!(get_setting(&conn, "k").unwrap(), Some("2".to_string()));
    }

    #[test]
    fn open_twice_keeps_data() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("data.db");
        set_setting(&open(&file).unwrap(), "k", "v").unwrap();
        assert_eq!(get_setting(&open(&file).unwrap(), "k").unwrap(), Some("v".to_string()));
    }
}
```

`src-tauri/src/lib.rs`를 아래로 교체한다(스캐폴드의 `greet` 제거).

```rust
pub mod db;
pub mod paths;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
```

- [ ] **Step 5: 실패 확인**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: 컴파일 실패 (`db_file`, `open_in_memory` 등이 정의되지 않음). 첫 컴파일은 수 분 걸린다.

- [ ] **Step 6: 구현**

`src-tauri/src/paths.rs`의 `struct Paths` 아래에 추가:

```rust
impl Paths {
    pub fn from_env() -> Option<Paths> {
        let claude_dir = match std::env::var_os("CLAUDE_CONFIG_DIR") {
            Some(v) if !v.is_empty() => PathBuf::from(v),
            _ => PathBuf::from(std::env::var_os("USERPROFILE")?).join(".claude"),
        };
        let data_dir = PathBuf::from(std::env::var_os("APPDATA")?).join("SkillDashboard");
        Some(Paths { claude_dir, data_dir })
    }
    pub fn db_file(&self) -> PathBuf { self.data_dir.join("data.db") }
    pub fn archive_dir(&self) -> PathBuf { self.data_dir.join("archive") }
    pub fn workspace_dir(&self) -> PathBuf { self.data_dir.join("workspace") }
    pub fn requests_dir(&self) -> PathBuf { self.workspace_dir().join("requests") }
    pub fn results_dir(&self) -> PathBuf { self.workspace_dir().join("results") }
    pub fn ensure_dirs(&self) -> std::io::Result<()> {
        std::fs::create_dir_all(self.archive_dir())?;
        std::fs::create_dir_all(self.requests_dir())?;
        std::fs::create_dir_all(self.results_dir())
    }
}
```

`src-tauri/src/db.rs`의 테스트 모듈 위에 추가:

```rust
use anyhow::Result;
use rusqlite::{Connection, OptionalExtension};
use std::path::Path;

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS skills(
  id INTEGER PRIMARY KEY,
  invoke_name TEXT NOT NULL,
  source TEXT NOT NULL,
  path TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  has_frontmatter INTEGER NOT NULL,
  model_invocable INTEGER NOT NULL,
  user_invocable INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS invocations(
  id INTEGER PRIMARY KEY,
  invoke_name TEXT NOT NULL,
  ts TEXT NOT NULL,
  session_id TEXT NOT NULL,
  cwd TEXT NOT NULL,
  actor TEXT NOT NULL,
  source_id TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_invocations_ts ON invocations(ts);
CREATE TABLE IF NOT EXISTS ingest_files(
  path TEXT PRIMARY KEY,
  read_offset INTEGER NOT NULL,
  size INTEGER NOT NULL,
  parse_errors INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS seen_projects(path TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS archives(
  id TEXT PRIMARY KEY,
  invoke_name TEXT NOT NULL,
  original_path TEXT NOT NULL,
  archived_at TEXT NOT NULL,
  restored_at TEXT
);
CREATE TABLE IF NOT EXISTS judgements(
  request_id TEXT PRIMARY KEY,
  skills_json TEXT NOT NULL,
  status TEXT NOT NULL,
  result_json TEXT,
  requested_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
";

pub fn open(path: &Path) -> Result<Connection> {
    let conn = Connection::open(path)?;
    conn.execute_batch(SCHEMA)?;
    Ok(conn)
}

pub fn open_in_memory() -> Result<Connection> {
    let conn = Connection::open_in_memory()?;
    conn.execute_batch(SCHEMA)?;
    Ok(conn)
}

pub fn get_setting(conn: &Connection, key: &str) -> Result<Option<String>> {
    Ok(conn
        .query_row("SELECT value FROM settings WHERE key=?1", [key], |r| r.get(0))
        .optional()?)
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO settings(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        [key, value],
    )?;
    Ok(())
}

pub fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}
```

값의 뜻: `source`는 `personal | synced | project | plugin`, `actor`는 `user | model`, `judgements.status`는 `pending | done | invalid`.

- [ ] **Step 7: 통과 확인**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: 5 passed.

- [ ] **Step 8: 커밋**

```bash
git add -A
git commit -m "feat: scaffold Tauri app with paths and SQLite schema"
```

---

### Task 2: 머리말 해석과 스킬 스캐너

**Files:**
- Create: `src-tauri/src/frontmatter.rs`, `src-tauri/src/scanner.rs`
- Modify: `src-tauri/src/lib.rs` (`pub mod frontmatter; pub mod scanner;` 추가)

**Interfaces:**
- Consumes: `paths::{Paths, JUDGE_SKILL}`, `db::{get_setting, set_setting}`, 테이블 `skills`, `seen_projects`
- Produces:
  - `frontmatter::Frontmatter { name: Option<String>, description: Option<String>, disable_model_invocation: bool, user_invocable: Option<bool> }` (`Default`), `frontmatter::parse(&str) -> Option<Frontmatter>`
  - `scanner::scan(&mut Connection, &Paths) -> anyhow::Result<usize>` — `skills` 테이블을 비우고 다시 채운 뒤 행 수 반환
  - `scanner::extra_dirs(&Connection) -> anyhow::Result<Vec<String>>` — 설정 `extra_dirs`(JSON 배열 문자열)
  - 설정 키 `plugins_warning` = `"1"`(설치 목록 형식 오류) 또는 `"0"`

- [ ] **Step 1: 머리말 테스트 작성**

`src-tauri/src/frontmatter.rs`:

```rust
#[derive(Debug, Default, PartialEq)]
pub struct Frontmatter {
    pub name: Option<String>,
    pub description: Option<String>,
    pub disable_model_invocation: bool,
    pub user_invocable: Option<bool>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_basic_fields() {
        let fm = parse("---\nname: deep\ndescription: \"무거운 작업\"\ndisable-model-invocation: true\nuser-invocable: false\n---\nbody").unwrap();
        assert_eq!(fm.name.as_deref(), Some("deep"));
        assert_eq!(fm.description.as_deref(), Some("무거운 작업"));
        assert!(fm.disable_model_invocation);
        assert_eq!(fm.user_invocable, Some(false));
    }

    #[test]
    fn missing_name_is_none() {
        let fm = parse("---\ndescription: only desc\n---\n").unwrap();
        assert_eq!(fm.name, None);
        assert_eq!(fm.user_invocable, None);
    }

    #[test]
    fn folded_and_continued_descriptions_join_with_spaces() {
        let fm = parse("---\ndescription: >\n  first line\n  second line\nname: x\n---\n").unwrap();
        assert_eq!(fm.description.as_deref(), Some("first line second line"));
        let fm = parse("---\ndescription: first\n  second\n---\n").unwrap();
        assert_eq!(fm.description.as_deref(), Some("first second"));
    }

    #[test]
    fn nested_maps_do_not_leak_into_fields() {
        let fm = parse("---\nmetadata:\n  name: inner\nname: outer\n---\n").unwrap();
        assert_eq!(fm.name.as_deref(), Some("outer"));
    }

    #[test]
    fn parses_bom_and_crlf() {
        let fm = parse("\u{feff}---\r\nname: win\r\ndescription: crlf file\r\n---\r\nbody").unwrap();
        assert_eq!(fm.name.as_deref(), Some("win"));
        assert_eq!(fm.description.as_deref(), Some("crlf file"));
    }

    #[test]
    fn no_frontmatter_returns_none() {
        assert_eq!(parse("# Agent: x\nbody"), None);
        assert_eq!(parse("---\nname: never closed\n"), None);
        assert_eq!(parse(""), None);
    }
}
```

- [ ] **Step 2: 실패 확인**

`lib.rs`에 `pub mod frontmatter;` 추가 후
Run: `cargo test --manifest-path src-tauri/Cargo.toml frontmatter`
Expected: 컴파일 실패 (`parse` 없음).

- [ ] **Step 3: 머리말 구현**

`frontmatter.rs`의 구조체 아래에 추가:

```rust
fn unquote(s: &str) -> String {
    let s = s.trim();
    let b = s.as_bytes();
    if b.len() >= 2 && (b[0] == b'"' || b[0] == b'\'') && b[b.len() - 1] == b[0] {
        s[1..s.len() - 1].to_string()
    } else {
        s.to_string()
    }
}

pub fn parse(text: &str) -> Option<Frontmatter> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut lines = text.lines();
    if lines.next()?.trim_end() != "---" {
        return None;
    }
    let mut block: Vec<&str> = Vec::new();
    let mut closed = false;
    for line in lines {
        if line.trim_end() == "---" {
            closed = true;
            break;
        }
        block.push(line);
    }
    if !closed {
        return None;
    }

    let mut fm = Frontmatter::default();
    let mut i = 0;
    while i < block.len() {
        let line = block[i];
        i += 1;
        let indented = line.starts_with(' ') || line.starts_with('\t');
        if indented || line.trim().is_empty() {
            continue;
        }
        let Some((key, rest)) = line.split_once(':') else { continue };
        let rest = rest.trim();
        let is_block = rest.is_empty() || rest.starts_with('>') || rest.starts_with('|');
        let mut parts: Vec<String> = Vec::new();
        if !is_block {
            parts.push(rest.to_string());
        }
        while i < block.len() {
            let next = block[i];
            if !(next.starts_with(' ') || next.starts_with('\t') || next.trim().is_empty()) {
                break;
            }
            if !next.trim().is_empty() {
                parts.push(next.trim().to_string());
            }
            i += 1;
        }
        let value = unquote(&parts.join(" "));
        match key.trim() {
            "name" => fm.name = Some(value),
            "description" => fm.description = Some(value),
            "disable-model-invocation" => fm.disable_model_invocation = value == "true",
            "user-invocable" => fm.user_invocable = Some(value == "true"),
            _ => {}
        }
    }
    Some(fm)
}
```

참고: `metadata:` 아래 들여쓴 `name: inner`는 `metadata` 키의 이어지는 줄로 소비되므로 최상위 `name`을 덮지 않는다.

- [ ] **Step 4: 머리말 통과 확인**

Run: `cargo test --manifest-path src-tauri/Cargo.toml frontmatter`
Expected: 6 passed.

- [ ] **Step 5: 스캐너 테스트 작성**

`src-tauri/src/scanner.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use std::fs;
    use std::path::Path;

    fn write(path: &Path, text: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn skill(name: &str, desc: &str) -> String {
        format!("---\nname: {name}\ndescription: {desc}\n---\nbody of {name}")
    }

    fn setup() -> (tempfile::TempDir, Paths, rusqlite::Connection) {
        let tmp = tempfile::tempdir().unwrap();
        let paths = Paths { claude_dir: tmp.path().join(".claude"), data_dir: tmp.path().join("data") };
        fs::create_dir_all(&paths.claude_dir).unwrap();
        (tmp, paths, db::open_in_memory().unwrap())
    }

    fn names(conn: &rusqlite::Connection, source: &str) -> Vec<String> {
        let mut st = conn.prepare("SELECT invoke_name FROM skills WHERE source=?1 ORDER BY invoke_name").unwrap();
        st.query_map([source], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect()
    }

    #[test]
    fn finds_personal_and_synced_skills() {
        let (_t, paths, mut conn) = setup();
        let skills = paths.claude_dir.join("skills");
        write(&skills.join("deep/SKILL.md"), &skill("deep", "d"));
        write(&skills.join("deep/nested/SKILL.md"), &skill("nested", "n"));
        write(&skills.join("empty-folder/notes.md"), "no skill file");
        write(&skills.join("synced/u1_u2/docx/SKILL.md"), &skill("docx", "word"));
        write(&skills.join(JUDGE_SKILL).join("SKILL.md"), &skill(JUDGE_SKILL, "judge"));
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "personal"), vec!["deep"]);
        assert_eq!(names(&conn, "synced"), vec!["docx"]);
    }

    #[test]
    fn name_falls_back_to_folder_and_missing_frontmatter_is_flagged() {
        let (_t, paths, mut conn) = setup();
        let skills = paths.claude_dir.join("skills");
        write(&skills.join("keropin/SKILL.md"), "---\ndescription: no name here\n---\n");
        write(&skills.join("plain/SKILL.md"), "# just markdown");
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "personal"), vec!["keropin", "plain"]);
        let (desc, has): (String, bool) = conn
            .query_row("SELECT description, has_frontmatter FROM skills WHERE invoke_name='plain'", [], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap();
        assert_eq!(desc, "");
        assert!(!has);
    }

    #[test]
    fn non_utf8_skill_is_listed() {
        let (_t, paths, mut conn) = setup();
        let file = paths.claude_dir.join("skills/legacy/SKILL.md");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, [b'-', b'-', b'-', b'\n', 0xff, 0xfe, b'\n']).unwrap();
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "personal"), vec!["legacy"]);
    }

    #[test]
    fn plugin_skills_come_only_from_installed_paths() {
        let (tmp, paths, mut conn) = setup();
        let cache = paths.claude_dir.join("plugins/cache/m/superpowers");
        write(&cache.join("6.4.1/skills/brainstorming/SKILL.md"), &skill("brainstorming", "new"));
        write(&cache.join("5.0.6/skills/brainstorming/SKILL.md"), &skill("brainstorming", "old"));
        let install = cache.join("6.4.1").to_string_lossy().replace('\\', "\\\\");
        write(
            &paths.claude_dir.join("plugins/installed_plugins.json"),
            &format!("{{\"version\":2,\"plugins\":{{\"superpowers@m\":[{{\"scope\":\"user\",\"installPath\":\"{install}\"}}]}}}}"),
        );
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "plugin"), vec!["superpowers:brainstorming"]);
        let desc: String = conn.query_row("SELECT description FROM skills WHERE source='plugin'", [], |r| r.get(0)).unwrap();
        assert_eq!(desc, "new");
        assert_eq!(db::get_setting(&conn, "plugins_warning").unwrap().as_deref(), Some("0"));
        drop(tmp);
    }

    #[test]
    fn malformed_plugin_list_sets_warning_and_scan_continues() {
        let (_t, paths, mut conn) = setup();
        write(&paths.claude_dir.join("plugins/installed_plugins.json"), "[1,2,3]");
        write(&paths.claude_dir.join("skills/a/SKILL.md"), &skill("a", "x"));
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "personal"), vec!["a"]);
        assert_eq!(db::get_setting(&conn, "plugins_warning").unwrap().as_deref(), Some("1"));
    }

    #[test]
    fn project_skills_and_commands_from_seen_and_extra_dirs() {
        let (tmp, paths, mut conn) = setup();
        // 임시 폴더의 상위(예: 사용자 홈)에 .git이 있어도 조상 탐색이 임시 폴더에서 멈추게 한다.
        fs::create_dir_all(tmp.path().join(".git")).unwrap();
        let repo = tmp.path().join("repo");
        fs::create_dir_all(repo.join(".git")).unwrap();
        write(&repo.join(".claude/skills/build/SKILL.md"), &skill("build", "b"));
        write(&repo.join(".claude/commands/ship.md"), "---\ndescription: ship it\n---\n");
        write(&repo.join(".claude/commands/frontend/component.md"), "make component");
        let sub = repo.join("apps/web");
        fs::create_dir_all(&sub).unwrap();
        conn.execute("INSERT INTO seen_projects(path) VALUES(?1)", [sub.to_string_lossy().to_string()]).unwrap();
        conn.execute("INSERT INTO seen_projects(path) VALUES(?1)", [tmp.path().join("gone").to_string_lossy().to_string()]).unwrap();

        let extra = tmp.path().join("extra");
        write(&extra.join(".claude/skills/lint/SKILL.md"), &skill("lint", "l"));
        let json = serde_json::to_string(&vec![extra.to_string_lossy().to_string()]).unwrap();
        db::set_setting(&conn, "extra_dirs", &json).unwrap();

        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "project"), vec!["build", "frontend:component", "lint", "ship"]);
    }

    #[test]
    fn rescan_replaces_rows_and_does_not_duplicate() {
        let (_t, paths, mut conn) = setup();
        let dir = paths.claude_dir.join("skills/a");
        write(&dir.join("SKILL.md"), &skill("a", "x"));
        assert_eq!(scan(&mut conn, &paths).unwrap(), 1);
        assert_eq!(scan(&mut conn, &paths).unwrap(), 1);
        fs::remove_dir_all(&dir).unwrap();
        assert_eq!(scan(&mut conn, &paths).unwrap(), 0);
    }
}
```

- [ ] **Step 6: 실패 확인**

`lib.rs`에 `pub mod scanner;` 추가 후
Run: `cargo test --manifest-path src-tauri/Cargo.toml scanner`
Expected: 컴파일 실패 (`scan`, `Paths`, `JUDGE_SKILL` 미정의).

- [ ] **Step 7: 스캐너 구현**

`scanner.rs` 맨 위에 추가:

```rust
use crate::paths::{Paths, JUDGE_SKILL};
use crate::{db, frontmatter};
use anyhow::Result;
use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

struct Found {
    invoke_name: String,
    source: &'static str,
    path: PathBuf,
    description: String,
    content_hash: String,
    has_frontmatter: bool,
    model_invocable: bool,
    user_invocable: bool,
}

fn read_skill(path: &Path, fallback: &str, source: &'static str, prefix: Option<&str>) -> Option<Found> {
    let bytes = std::fs::read(path).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    let parsed = frontmatter::parse(&text);
    let has_frontmatter = parsed.is_some();
    let fm = parsed.unwrap_or_default();
    let name = fm.name.filter(|n| !n.trim().is_empty()).unwrap_or_else(|| fallback.to_string());
    let invoke_name = match prefix {
        Some(p) => format!("{p}:{name}"),
        None => name,
    };
    Some(Found {
        invoke_name,
        source,
        path: path.to_path_buf(),
        description: fm.description.unwrap_or_default(),
        content_hash: Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect(),
        has_frontmatter,
        model_invocable: !fm.disable_model_invocation,
        user_invocable: fm.user_invocable.unwrap_or(true),
    })
}

/// `dir` 바로 아래 폴더 중 SKILL.md가 있는 것만 읽는다.
fn skills_in(dir: &Path, source: &'static str, prefix: Option<&str>, skip: &[&str], out: &mut Vec<Found>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if skip.contains(&name.as_str()) {
            continue;
        }
        let md = entry.path().join("SKILL.md");
        if md.is_file() {
            out.extend(read_skill(&md, &name, source, prefix));
        }
    }
}

/// `.claude/commands` 아래 md 파일. 하위 폴더는 콜론으로 잇는다 (frontend/component.md → frontend:component).
fn commands_in(dir: &Path, out: &mut Vec<Found>) {
    for entry in WalkDir::new(dir).into_iter().filter_map(|e| e.ok()) {
        let path = entry.path();
        if !entry.file_type().is_file() || path.extension().map_or(true, |x| x != "md") {
            continue;
        }
        let Ok(rel) = path.strip_prefix(dir) else { continue };
        let name = rel
            .with_extension("")
            .components()
            .map(|c| c.as_os_str().to_string_lossy().to_string())
            .collect::<Vec<_>>()
            .join(":");
        if let Some(mut found) = read_skill(path, &name, "project", None) {
            found.invoke_name = name;
            out.push(found);
        }
    }
}

/// 시작 폴더와, 상위에 .git이 있으면 그 폴더까지의 조상들.
fn candidates(start: &Path) -> Vec<PathBuf> {
    let mut chain = Vec::new();
    for dir in start.ancestors() {
        chain.push(dir.to_path_buf());
        if dir.join(".git").exists() {
            return chain;
        }
    }
    vec![start.to_path_buf()]
}

/// (플러그인 이름, 설치 경로, 프로젝트 경로). 파일이 없으면 빈 목록, 형식이 다르면 Err.
fn installed_plugins(claude_dir: &Path) -> std::result::Result<Vec<(String, PathBuf, Option<String>)>, ()> {
    let file = claude_dir.join("plugins").join("installed_plugins.json");
    let Ok(text) = std::fs::read_to_string(&file) else { return Ok(Vec::new()) };
    let value: serde_json::Value = serde_json::from_str(&text).map_err(|_| ())?;
    let plugins = value.get("plugins").and_then(|p| p.as_object()).ok_or(())?;
    let mut out = Vec::new();
    for (key, entries) in plugins {
        let name = key.split('@').next().unwrap_or(key).to_string();
        for entry in entries.as_array().map(|a| a.as_slice()).unwrap_or(&[]) {
            if let Some(install) = entry.get("installPath").and_then(|v| v.as_str()) {
                let project = entry.get("projectPath").and_then(|v| v.as_str()).map(String::from);
                out.push((name.clone(), PathBuf::from(install), project));
            }
        }
    }
    Ok(out)
}

pub fn extra_dirs(conn: &Connection) -> Result<Vec<String>> {
    Ok(match db::get_setting(conn, "extra_dirs")? {
        Some(json) => serde_json::from_str(&json).unwrap_or_default(),
        None => Vec::new(),
    })
}

pub fn scan(conn: &mut Connection, paths: &Paths) -> Result<usize> {
    let claude = &paths.claude_dir;
    let claude_key = claude.to_string_lossy().to_lowercase();
    let mut found: Vec<Found> = Vec::new();

    let personal = claude.join("skills");
    skills_in(&personal, "personal", None, &["synced", JUDGE_SKILL], &mut found);

    for entry in WalkDir::new(personal.join("synced")).min_depth(3).max_depth(3).into_iter().filter_map(|e| e.ok()) {
        if entry.file_name() == "SKILL.md" {
            let fallback = entry.path().parent().and_then(|p| p.file_name()).map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            found.extend(read_skill(entry.path(), &fallback, "synced", None));
        }
    }

    let mut roots: Vec<PathBuf> = Vec::new();
    match installed_plugins(claude) {
        Ok(list) => {
            db::set_setting(conn, "plugins_warning", "0")?;
            for (name, install, project) in list {
                skills_in(&install.join("skills"), "plugin", Some(&name), &[], &mut found);
                roots.extend(project.map(PathBuf::from));
            }
        }
        Err(()) => db::set_setting(conn, "plugins_warning", "1")?,
    }
    {
        let mut st = conn.prepare("SELECT path FROM seen_projects")?;
        for row in st.query_map([], |r| r.get::<_, String>(0))? {
            roots.push(PathBuf::from(row?));
        }
    }
    roots.extend(extra_dirs(conn)?.into_iter().map(PathBuf::from));

    let mut visited: HashSet<String> = HashSet::new();
    for root in roots {
        for dir in candidates(&root) {
            let dot = dir.join(".claude");
            let key = dot.to_string_lossy().to_lowercase();
            if key == claude_key || !visited.insert(key) {
                continue;
            }
            skills_in(&dot.join("skills"), "project", None, &[], &mut found);
            commands_in(&dot.join("commands"), &mut found);
        }
    }

    let tx = conn.transaction()?;
    tx.execute("DELETE FROM skills", [])?;
    let mut seen_paths: HashSet<String> = HashSet::new();
    let mut count = 0;
    for f in &found {
        let path = f.path.to_string_lossy().to_string();
        if !seen_paths.insert(path.to_lowercase()) {
            continue;
        }
        tx.execute(
            "INSERT INTO skills(invoke_name,source,path,description,content_hash,has_frontmatter,model_invocable,user_invocable)
             VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
            params![f.invoke_name, f.source, path, f.description, f.content_hash, f.has_frontmatter, f.model_invocable, f.user_invocable],
        )?;
        count += 1;
    }
    tx.commit()?;
    Ok(count)
}
```

`serde_json`은 스캐폴드의 `Cargo.toml`에 이미 있다. 없으면 `cargo add serde_json`과 `cargo add serde --features derive`를 실행한다.

- [ ] **Step 8: 통과 확인**

Run: `cargo test --manifest-path src-tauri/Cargo.toml scanner`
Expected: 7 passed.

- [ ] **Step 9: 커밋**

```bash
git add -A
git commit -m "feat: parse skill frontmatter and scan exposed skills"
```

---

### Task 3: 세션 기록 수집기

**Files:**
- Create: `src-tauri/src/ingest.rs`
- Modify: `src-tauri/src/lib.rs` (`pub mod ingest;`)

**Interfaces:**
- Consumes: `paths::{Paths, JUDGE_SKILL}`, `db::{get_setting, set_setting, now_iso}`, 테이블 `invocations`, `ingest_files`, `seen_projects`
- Produces:
  - `ingest::ingest(&mut Connection, &Paths) -> anyhow::Result<usize>` — 새로 추가된 호출 수. 설정 `last_ingest`를 현재 시각으로, `first_record`를 본 기록 중 가장 이른 시각으로 갱신
  - `ingest::ingest_file(&Connection, &Path, workspace: &Path) -> anyhow::Result<usize>`
  - `invocations.invoke_name`에는 슬래시 명령 이름이 앞의 `/` 없이 들어간다. 내장 명령(`model` 등)도 들어가며 조회 단계(Task 4)에서 걸러진다.

세션 기록 한 줄의 형태(이 PC에서 확인한 구조. 필드는 더 많지만 아래만 쓴다):

- Claude 호출: `{"type":"assistant","timestamp":"…","sessionId":"…","cwd":"…","uuid":"…","message":{"content":[{"type":"tool_use","id":"toolu_…","name":"Skill","input":{"skill":"superpowers:brainstorming"}}]}}`
- 사용자 호출: `{"type":"user","timestamp":"…","sessionId":"…","cwd":"…","uuid":"…","message":{"content":"<command-message>deep</command-message>\n<command-name>/deep</command-name>"}}`
- 스킬 본문 주입 기록: `type`이 `user`이고 `isMeta`가 `true`

- [ ] **Step 1: 실패하는 테스트 작성**

`src-tauri/src/ingest.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use serde_json::json;
    use std::fs::{self, OpenOptions};
    use std::io::Write;
    use std::path::PathBuf;

    fn model_call(id: &str, skill: &str, ts: &str, cwd: &str) -> String {
        json!({"type":"assistant","timestamp":ts,"sessionId":"s1","cwd":cwd,"uuid":format!("u-{id}"),
               "message":{"content":[{"type":"text","text":"hi"},{"type":"tool_use","id":id,"name":"Skill","input":{"skill":skill}}]}})
        .to_string()
    }

    fn user_call(uuid: &str, command: &str, ts: &str) -> String {
        json!({"type":"user","timestamp":ts,"sessionId":"s1","cwd":"C:\\proj","uuid":uuid,
               "message":{"content":format!("<command-message>x</command-message>\n<command-name>{command}</command-name>")}})
        .to_string()
    }

    fn setup() -> (tempfile::TempDir, PathBuf, PathBuf, rusqlite::Connection) {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("session.jsonl");
        let workspace = tmp.path().join("data").join("workspace");
        (tmp, file, workspace, db::open_in_memory().unwrap())
    }

    fn append(file: &PathBuf, text: &str) {
        let mut f = OpenOptions::new().create(true).append(true).open(file).unwrap();
        f.write_all(text.as_bytes()).unwrap();
    }

    fn rows(conn: &rusqlite::Connection) -> Vec<(String, String)> {
        let mut st = conn.prepare("SELECT invoke_name, actor FROM invocations ORDER BY id").unwrap();
        st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(|r| r.unwrap()).collect()
    }

    #[test]
    fn extracts_model_and_user_calls() {
        let (_t, file, ws, conn) = setup();
        append(&file, &format!("{}\n{}\n", model_call("t1", "superpowers:brainstorming", "2026-11-01T00:00:00.000Z", "C:\\proj"), user_call("u1", "/deep", "2026-11-02T00:00:00.000Z")));
        assert_eq!(ingest_file(&conn, &file, &ws).unwrap(), 2);
        assert_eq!(rows(&conn), vec![("superpowers:brainstorming".into(), "model".into()), ("deep".into(), "user".into())]);
        let n: i64 = conn.query_row("SELECT COUNT(*) FROM seen_projects WHERE path='C:\\proj'", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1);
        assert_eq!(db::get_setting(&conn, "first_record").unwrap().as_deref(), Some("2026-11-01T00:00:00.000Z"));
    }

    #[test]
    fn second_run_adds_nothing_and_append_adds_only_new() {
        let (_t, file, ws, conn) = setup();
        append(&file, &format!("{}\n", model_call("t1", "a", "2026-11-01T00:00:00.000Z", "C:\\proj")));
        assert_eq!(ingest_file(&conn, &file, &ws).unwrap(), 1);
        assert_eq!(ingest_file(&conn, &file, &ws).unwrap(), 0);
        append(&file, &format!("{}\n", model_call("t2", "b", "2026-11-03T00:00:00.000Z", "C:\\proj")));
        assert_eq!(ingest_file(&conn, &file, &ws).unwrap(), 1);
        assert_eq!(rows(&conn).len(), 2);
    }

    #[test]
    fn incomplete_last_line_is_read_on_next_run() {
        let (_t, file, ws, conn) = setup();
        let line = model_call("t1", "a", "2026-11-01T00:00:00.000Z", "C:\\proj");
        let (head, tail) = line.split_at(line.len() / 2);
        append(&file, head);
        assert_eq!(ingest_file(&conn, &file, &ws).unwrap(), 0);
        append(&file, &format!("{tail}\n"));
        assert_eq!(ingest_file(&conn, &file, &ws).unwrap(), 1);
        let errors: i64 = conn.query_row("SELECT parse_errors FROM ingest_files", [], |r| r.get(0)).unwrap();
        assert_eq!(errors, 0);
    }

    #[test]
    fn broken_lines_and_unknown_types_are_skipped_and_counted() {
        let (_t, file, ws, conn) = setup();
        append(&file, "{not json}\n");
        append(&file, "{\"type\":\"future-record\",\"shape\":[1,2,3]}\n");
        append(&file, "\n");
        append(&file, &format!("{}\n", model_call("t1", "a", "2026-11-01T00:00:00.000Z", "C:\\proj")));
        assert_eq!(ingest_file(&conn, &file, &ws).unwrap(), 1);
        let errors: i64 = conn.query_row("SELECT parse_errors FROM ingest_files", [], |r| r.get(0)).unwrap();
        assert_eq!(errors, 1);
    }

    #[test]
    fn shrunk_file_is_reread_without_duplicates() {
        let (_t, file, ws, conn) = setup();
        append(&file, &format!("{}\n{}\n", model_call("t1", "a", "2026-11-01T00:00:00.000Z", "C:\\proj"), model_call("t2", "b", "2026-11-02T00:00:00.000Z", "C:\\proj")));
        ingest_file(&conn, &file, &ws).unwrap();
        fs::write(&file, format!("{}\n", model_call("t3", "c", "2026-11-03T00:00:00.000Z", "C:\\proj"))).unwrap();
        assert_eq!(ingest_file(&conn, &file, &ws).unwrap(), 1);
        assert_eq!(rows(&conn).len(), 3);
    }

    #[test]
    fn same_tool_use_in_two_files_counts_once() {
        let (tmp, file, ws, conn) = setup();
        let line = format!("{}\n", model_call("t1", "a", "2026-11-01T00:00:00.000Z", "C:\\proj"));
        append(&file, &line);
        let copy = tmp.path().join("resumed.jsonl");
        append(&copy, &line);
        ingest_file(&conn, &file, &ws).unwrap();
        assert_eq!(ingest_file(&conn, &copy, &ws).unwrap(), 0);
    }

    #[test]
    fn quoted_command_tag_is_not_counted() {
        let (_t, file, ws, conn) = setup();
        let meta = json!({"type":"user","isMeta":true,"timestamp":"2026-11-01T00:00:00.000Z","sessionId":"s1","cwd":"C:\\proj","uuid":"m1",
                          "message":{"content":"<command-name>/fake</command-name> injected skill body"}}).to_string();
        let quoted = json!({"type":"user","timestamp":"2026-11-01T00:00:01.000Z","sessionId":"s1","cwd":"C:\\proj","uuid":"q1",
                            "message":{"content":"문서에 `<command-name>/model</command-name>` 태그가 나온다고 설명해줘"}}).to_string();
        let array = json!({"type":"user","timestamp":"2026-11-01T00:00:02.000Z","sessionId":"s1","cwd":"C:\\proj","uuid":"a1",
                           "message":{"content":[{"type":"text","text":"<command-name>/work</command-name>"}]}}).to_string();
        append(&file, &format!("{meta}\n{quoted}\n{array}\n"));
        assert_eq!(ingest_file(&conn, &file, &ws).unwrap(), 1);
        assert_eq!(rows(&conn), vec![("work".into(), "user".into())]);
    }

    #[test]
    fn workspace_sessions_and_judge_skill_are_excluded() {
        let (_t, file, ws, conn) = setup();
        let ws_text = ws.to_string_lossy().to_uppercase().replace('\\', "/");
        append(&file, &format!("{}\n", model_call("t1", "a", "2026-11-01T00:00:00.000Z", &ws_text)));
        append(&file, &format!("{}\n", user_call("u1", "/skill-dashboard-judge", "2026-11-01T00:00:01.000Z")));
        assert_eq!(ingest_file(&conn, &file, &ws).unwrap(), 0);
        let n: i64 = conn.query_row("SELECT COUNT(*) FROM seen_projects WHERE path LIKE '%WORKSPACE%'", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn ingest_walks_projects_folder_including_subagents() {
        let tmp = tempfile::tempdir().unwrap();
        let paths = Paths { claude_dir: tmp.path().join(".claude"), data_dir: tmp.path().join("data") };
        let proj = paths.claude_dir.join("projects").join("C--proj");
        fs::create_dir_all(proj.join("s1").join("subagents")).unwrap();
        fs::write(proj.join("s1.jsonl"), format!("{}\n", model_call("t1", "a", "2026-11-01T00:00:00.000Z", "C:\\proj"))).unwrap();
        fs::write(proj.join("s1").join("subagents").join("agent-x.jsonl"), format!("{}\n", model_call("t2", "b", "2026-11-02T00:00:00.000Z", "C:\\proj"))).unwrap();
        fs::write(proj.join("notes.txt"), "ignored").unwrap();
        let mut conn = db::open_in_memory().unwrap();
        assert_eq!(ingest(&mut conn, &paths).unwrap(), 2);
        assert!(db::get_setting(&conn, "last_ingest").unwrap().is_some());
    }
}
```

- [ ] **Step 2: 실패 확인**

`lib.rs`에 `pub mod ingest;` 추가 후
Run: `cargo test --manifest-path src-tauri/Cargo.toml ingest`
Expected: 컴파일 실패 (`ingest_file`, `ingest` 없음).

- [ ] **Step 3: 구현**

`ingest.rs` 맨 위에 추가:

```rust
use crate::db;
use crate::paths::{Paths, JUDGE_SKILL};
use anyhow::Result;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::Value;
use std::fs::File;
use std::io::{BufRead, BufReader, Seek, SeekFrom};
use std::path::Path;
use walkdir::WalkDir;

#[derive(Deserialize)]
struct Head {
    #[serde(rename = "type")]
    kind: Option<String>,
    timestamp: Option<String>,
    cwd: Option<String>,
    #[serde(rename = "sessionId")]
    session_id: Option<String>,
    uuid: Option<String>,
    #[serde(rename = "isMeta")]
    is_meta: Option<bool>,
}

#[derive(Default)]
struct FileCtx {
    added: usize,
    errors: i64,
    min_ts: Option<String>,
}

fn same_dir(a: &str, b: &Path) -> bool {
    let norm = |s: &str| s.replace('/', "\\").trim_end_matches('\\').to_lowercase();
    norm(a) == norm(&b.to_string_lossy())
}

/// 본문이 명령 태그로 시작할 때만 명령 이름을 돌려준다. 본문 중간에 인용된 태그는 무시한다.
fn command_name(content: &str) -> Option<String> {
    let t = content.trim_start();
    if !(t.starts_with("<command-name>") || t.starts_with("<command-message>")) {
        return None;
    }
    let start = t.find("<command-name>")? + "<command-name>".len();
    let end = start + t[start..].find("</command-name>")?;
    let name = t[start..end].trim().trim_start_matches('/').to_string();
    if name.is_empty() { None } else { Some(name) }
}

fn insert(conn: &Connection, name: &str, ts: &str, session: &str, cwd: &str, actor: &str, source_id: &str) -> Result<usize> {
    if name == JUDGE_SKILL || ts.is_empty() {
        return Ok(0);
    }
    Ok(conn.execute(
        "INSERT OR IGNORE INTO invocations(invoke_name,ts,session_id,cwd,actor,source_id) VALUES(?1,?2,?3,?4,?5,?6)",
        params![name, ts, session, cwd, actor, source_id],
    )?)
}

fn process_line(conn: &Connection, line: &[u8], workspace: &Path, ctx: &mut FileCtx) -> Result<()> {
    let Ok(text) = std::str::from_utf8(line) else {
        ctx.errors += 1;
        return Ok(());
    };
    let text = text.trim();
    if text.is_empty() {
        return Ok(());
    }
    let Ok(head) = serde_json::from_str::<Head>(text) else {
        ctx.errors += 1;
        return Ok(());
    };
    if let Some(ts) = &head.timestamp {
        if ctx.min_ts.as_ref().map_or(true, |m| ts < m) {
            ctx.min_ts = Some(ts.clone());
        }
    }
    let cwd = head.cwd.as_deref().unwrap_or("");
    if !cwd.is_empty() {
        if same_dir(cwd, workspace) {
            return Ok(());
        }
        conn.execute("INSERT OR IGNORE INTO seen_projects(path) VALUES(?1)", [cwd])?;
    }
    let kind = head.kind.as_deref().unwrap_or("");
    let ts = head.timestamp.as_deref().unwrap_or("");
    let session = head.session_id.as_deref().unwrap_or("");

    if kind == "assistant" && text.contains("\"Skill\"") {
        let Ok(v) = serde_json::from_str::<Value>(text) else {
            ctx.errors += 1;
            return Ok(());
        };
        for item in v["message"]["content"].as_array().map(|a| a.as_slice()).unwrap_or(&[]) {
            if item["type"] == "tool_use" && item["name"] == "Skill" {
                if let (Some(id), Some(skill)) = (item["id"].as_str(), item["input"]["skill"].as_str()) {
                    ctx.added += insert(conn, skill, ts, session, cwd, "model", id)?;
                }
            }
        }
    } else if kind == "user" && head.is_meta != Some(true) && text.contains("<command-name>") {
        let Ok(v) = serde_json::from_str::<Value>(text) else {
            ctx.errors += 1;
            return Ok(());
        };
        let body = match &v["message"]["content"] {
            Value::String(s) => Some(s.clone()),
            Value::Array(items) => items.iter().find_map(|i| if i["type"] == "text" { i["text"].as_str().map(String::from) } else { None }),
            _ => None,
        };
        if let (Some(body), Some(uuid)) = (body, head.uuid.as_deref()) {
            if let Some(name) = command_name(&body) {
                ctx.added += insert(conn, &name, ts, session, cwd, "user", uuid)?;
            }
        }
    }
    Ok(())
}

pub fn ingest_file(conn: &Connection, file: &Path, workspace: &Path) -> Result<usize> {
    let key = file.to_string_lossy().to_string();
    let size = std::fs::metadata(file)?.len() as i64;
    let prev: Option<(i64, i64)> = conn
        .query_row("SELECT read_offset, parse_errors FROM ingest_files WHERE path=?1", [&key], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()?;
    let (mut pos, mut errors) = match prev {
        Some((offset, errs)) if offset <= size => (offset, errs),
        _ => (0, 0),
    };
    if pos == size {
        return Ok(0);
    }
    let mut f = File::open(file)?;
    f.seek(SeekFrom::Start(pos as u64))?;
    let mut reader = BufReader::new(f);
    let mut ctx = FileCtx::default();
    let mut buf: Vec<u8> = Vec::new();
    loop {
        buf.clear();
        let n = reader.read_until(b'\n', &mut buf)?;
        if n == 0 || buf.last() != Some(&b'\n') {
            break;
        }
        process_line(conn, &buf, workspace, &mut ctx)?;
        pos += n as i64;
    }
    errors += ctx.errors;
    conn.execute(
        "INSERT INTO ingest_files(path,read_offset,size,parse_errors) VALUES(?1,?2,?3,?4)
         ON CONFLICT(path) DO UPDATE SET read_offset=excluded.read_offset, size=excluded.size, parse_errors=excluded.parse_errors",
        params![key, pos, size, errors],
    )?;
    if let Some(ts) = ctx.min_ts {
        let current = db::get_setting(conn, "first_record")?;
        if current.as_ref().map_or(true, |c| &ts < c) {
            db::set_setting(conn, "first_record", &ts)?;
        }
    }
    Ok(ctx.added)
}

pub fn ingest(conn: &mut Connection, paths: &Paths) -> Result<usize> {
    let root = paths.claude_dir.join("projects");
    let workspace = paths.workspace_dir();
    let tx = conn.transaction()?;
    let mut added = 0;
    for entry in WalkDir::new(&root).into_iter().filter_map(|e| e.ok()) {
        if entry.file_type().is_file() && entry.path().extension().map_or(false, |x| x == "jsonl") {
            if let Ok(n) = ingest_file(&tx, entry.path(), &workspace) {
                added += n;
            }
        }
    }
    db::set_setting(&tx, "last_ingest", &db::now_iso())?;
    tx.commit()?;
    Ok(added)
}
```

동작 메모: 읽기에 실패한 파일은 건너뛴다. 그 파일에서 이미 넣은 호출은 남지만 읽은 위치가 갱신되지 않아 다음 수집 때 다시 읽고, `source_id` 유일 제약이 중복을 막는다.

- [ ] **Step 4: 통과 확인**

Run: `cargo test --manifest-path src-tauri/Cargo.toml ingest`
Expected: 9 passed.

- [ ] **Step 5: 커밋**

```bash
git add -A
git commit -m "feat: ingest skill invocations from session transcripts incrementally"
```

---

### Task 4: 화면용 집계

**Files:**
- Create: `src-tauri/src/stats.rs`
- Modify: `src-tauri/src/lib.rs` (`pub mod stats;`)

**Interfaces:**
- Consumes: 테이블 `skills`, `invocations`
- Produces (모두 `Serialize`, `#[serde(rename_all = "camelCase")]`):
  - `stats::Location { path: String, archivable: bool }`
  - `stats::SkillRow { invoke_name: String, source: String, description: String, has_frontmatter: bool, locations: Vec<Location>, calls_user: i64, calls_model: i64, last_used: Option<String> }`
  - `stats::UnknownRow { invoke_name: String, calls: i64, last_used: Option<String> }`
  - `stats::SkillReport { rows: Vec<SkillRow>, unknown: Vec<UnknownRow> }`
  - `stats::report(&Connection, since: Option<&str>) -> anyhow::Result<SkillReport>` — `since`는 ISO 시각 문자열. 그 시각 이후 호출만 센다.

규칙:
- 이름이 같고 본문 해시가 같은 스킬은 한 행으로 묶고 `locations`에 경로를 모은다.
- 호출 이름이 스킬 이름과 같으면 그 스킬. 접두어 없는 호출 이름이 플러그인 스킬 정확히 하나의 뒷부분과 같으면 그 스킬.
- 어디에도 연결되지 않는 호출 중 `actor`가 `model`인 것만 `unknown`에 모은다. `user`인 것(내장 명령)은 버린다.
- 이름이 같고 본문이 다른 행(예: 프로젝트마다 다른 버전)은 같은 횟수를 나눠 갖지 않고 각각 전체 횟수를 표시한다.
- 정렬: 총 호출 수 내림차순, 같으면 이름 오름차순.

- [ ] **Step 1: 실패하는 테스트 작성**

`src-tauri/src/stats.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn skill(conn: &Connection, name: &str, source: &str, path: &str, hash: &str) {
        conn.execute(
            "INSERT INTO skills(invoke_name,source,path,description,content_hash,has_frontmatter,model_invocable,user_invocable)
             VALUES(?1,?2,?3,'desc',?4,1,1,1)",
            [name, source, path, hash],
        )
        .unwrap();
    }

    fn call(conn: &Connection, id: &str, name: &str, actor: &str, ts: &str) {
        conn.execute(
            "INSERT INTO invocations(invoke_name,ts,session_id,cwd,actor,source_id) VALUES(?1,?2,'s','C:\\p',?3,?4)",
            [name, ts, actor, id],
        )
        .unwrap();
    }

    fn row<'a>(r: &'a SkillReport, name: &str) -> &'a SkillRow {
        r.rows.iter().find(|x| x.invoke_name == name).unwrap()
    }

    #[test]
    fn counts_by_actor_and_keeps_latest_use() {
        let conn = db::open_in_memory().unwrap();
        skill(&conn, "deep", "personal", "C:\\s\\deep\\SKILL.md", "h1");
        skill(&conn, "idle", "personal", "C:\\s\\idle\\SKILL.md", "h2");
        call(&conn, "1", "deep", "user", "2026-11-01T00:00:00.000Z");
        call(&conn, "2", "deep", "model", "2026-11-05T00:00:00.000Z");
        call(&conn, "3", "deep", "user", "2026-11-03T00:00:00.000Z");
        let r = report(&conn, None).unwrap();
        let deep = row(&r, "deep");
        assert_eq!((deep.calls_user, deep.calls_model), (2, 1));
        assert_eq!(deep.last_used.as_deref(), Some("2026-11-05T00:00:00.000Z"));
        let idle = row(&r, "idle");
        assert_eq!((idle.calls_user, idle.calls_model, idle.last_used.clone()), (0, 0, None));
        assert_eq!(r.rows[0].invoke_name, "deep");
    }

    #[test]
    fn since_filters_old_calls() {
        let conn = db::open_in_memory().unwrap();
        skill(&conn, "deep", "personal", "C:\\s\\deep\\SKILL.md", "h1");
        call(&conn, "1", "deep", "user", "2026-10-01T00:00:00.000Z");
        call(&conn, "2", "deep", "user", "2026-12-01T00:00:00.000Z");
        let r = report(&conn, Some("2026-11-15T00:00:00.000Z")).unwrap();
        assert_eq!(row(&r, "deep").calls_user, 1);
    }

    #[test]
    fn bare_name_resolves_to_single_plugin_skill_only() {
        let conn = db::open_in_memory().unwrap();
        skill(&conn, "superpowers:brainstorming", "plugin", "C:\\p\\a\\SKILL.md", "h1");
        skill(&conn, "one:review", "plugin", "C:\\p\\b\\SKILL.md", "h2");
        skill(&conn, "two:review", "plugin", "C:\\p\\c\\SKILL.md", "h3");
        call(&conn, "1", "brainstorming", "model", "2026-11-01T00:00:00.000Z");
        call(&conn, "2", "superpowers:brainstorming", "user", "2026-11-02T00:00:00.000Z");
        call(&conn, "3", "review", "model", "2026-11-03T00:00:00.000Z");
        let r = report(&conn, None).unwrap();
        let b = row(&r, "superpowers:brainstorming");
        assert_eq!((b.calls_user, b.calls_model), (1, 1));
        assert_eq!(row(&r, "one:review").calls_model, 0);
        assert_eq!(r.unknown.len(), 1);
        assert_eq!(r.unknown[0].invoke_name, "review");
    }

    #[test]
    fn unmatched_user_commands_are_dropped_and_model_calls_become_unknown() {
        let conn = db::open_in_memory().unwrap();
        call(&conn, "1", "model", "user", "2026-11-01T00:00:00.000Z");
        call(&conn, "2", "deleted-skill", "model", "2026-11-02T00:00:00.000Z");
        call(&conn, "3", "deleted-skill", "model", "2026-11-04T00:00:00.000Z");
        let r = report(&conn, None).unwrap();
        assert!(r.rows.is_empty());
        assert_eq!(r.unknown.len(), 1);
        assert_eq!(r.unknown[0].calls, 2);
        assert_eq!(r.unknown[0].last_used.as_deref(), Some("2026-11-04T00:00:00.000Z"));
    }

    #[test]
    fn identical_copies_merge_and_archivable_follows_source() {
        let conn = db::open_in_memory().unwrap();
        skill(&conn, "build", "project", "C:\\a\\.claude\\skills\\build\\SKILL.md", "same");
        skill(&conn, "build", "project", "C:\\b\\.claude\\skills\\build\\SKILL.md", "same");
        skill(&conn, "build", "project", "C:\\c\\.claude\\skills\\build\\SKILL.md", "different");
        skill(&conn, "docx", "synced", "C:\\s\\synced\\x\\docx\\SKILL.md", "h9");
        skill(&conn, "p:x", "plugin", "C:\\p\\x\\SKILL.md", "h8");
        let r = report(&conn, None).unwrap();
        let builds: Vec<&SkillRow> = r.rows.iter().filter(|x| x.invoke_name == "build").collect();
        assert_eq!(builds.len(), 2);
        let mut sizes: Vec<usize> = builds.iter().map(|b| b.locations.len()).collect();
        sizes.sort();
        assert_eq!(sizes, vec![1, 2]);
        assert!(builds[0].locations[0].archivable);
        assert!(!row(&r, "docx").locations[0].archivable);
        assert!(!row(&r, "p:x").locations[0].archivable);
    }
}
```

- [ ] **Step 2: 실패 확인**

`lib.rs`에 `pub mod stats;` 추가 후
Run: `cargo test --manifest-path src-tauri/Cargo.toml stats`
Expected: 컴파일 실패 (`report` 없음).

- [ ] **Step 3: 구현**

`stats.rs` 맨 위에 추가:

```rust
use anyhow::Result;
use rusqlite::Connection;
use serde::Serialize;
use std::collections::{HashMap, HashSet};

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Location {
    pub path: String,
    pub archivable: bool,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SkillRow {
    pub invoke_name: String,
    pub source: String,
    pub description: String,
    pub has_frontmatter: bool,
    pub locations: Vec<Location>,
    pub calls_user: i64,
    pub calls_model: i64,
    pub last_used: Option<String>,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UnknownRow {
    pub invoke_name: String,
    pub calls: i64,
    pub last_used: Option<String>,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SkillReport {
    pub rows: Vec<SkillRow>,
    pub unknown: Vec<UnknownRow>,
}

#[derive(Default)]
struct Counts {
    user: i64,
    model: i64,
    last: Option<String>,
}

fn later(current: &mut Option<String>, candidate: String) {
    if current.as_ref().map_or(true, |c| &candidate > c) {
        *current = Some(candidate);
    }
}

pub fn report(conn: &Connection, since: Option<&str>) -> Result<SkillReport> {
    let mut st = conn.prepare(
        "SELECT invoke_name, source, path, description, content_hash, has_frontmatter FROM skills ORDER BY invoke_name, path",
    )?;
    let skills: Vec<(String, String, String, String, String, bool)> = st
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))?
        .collect::<rusqlite::Result<_>>()?;

    let names: HashSet<String> = skills.iter().map(|s| s.0.clone()).collect();
    let mut by_bare: HashMap<String, HashSet<String>> = HashMap::new();
    for name in &names {
        if let Some((_, bare)) = name.rsplit_once(':') {
            by_bare.entry(bare.to_string()).or_default().insert(name.clone());
        }
    }
    let resolve = |name: &str| -> Option<String> {
        if names.contains(name) {
            return Some(name.to_string());
        }
        if name.contains(':') {
            return None;
        }
        match by_bare.get(name) {
            Some(set) if set.len() == 1 => set.iter().next().cloned(),
            _ => None,
        }
    };

    let mut counts: HashMap<String, Counts> = HashMap::new();
    let mut unknown: HashMap<String, (i64, Option<String>)> = HashMap::new();
    let mut q = conn.prepare(
        "SELECT invoke_name, actor, COUNT(*), MAX(ts) FROM invocations
         WHERE (?1 IS NULL OR ts >= ?1) GROUP BY invoke_name, actor",
    )?;
    let grouped = q.query_map([since], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?, r.get::<_, String>(3)?))
    })?;
    for item in grouped {
        let (name, actor, n, last) = item?;
        match resolve(&name) {
            Some(full) => {
                let c = counts.entry(full).or_default();
                if actor == "user" { c.user += n } else { c.model += n }
                later(&mut c.last, last);
            }
            None if actor == "model" => {
                let u = unknown.entry(name).or_insert((0, None));
                u.0 += n;
                later(&mut u.1, last);
            }
            None => {}
        }
    }

    let mut rows: Vec<SkillRow> = Vec::new();
    let mut index: HashMap<(String, String), usize> = HashMap::new();
    for (name, source, path, description, hash, has_frontmatter) in skills {
        let location = Location { path, archivable: source == "personal" || source == "project" };
        match index.get(&(name.clone(), hash.clone())) {
            Some(&i) => rows[i].locations.push(location),
            None => {
                let c = counts.get(&name);
                index.insert((name.clone(), hash), rows.len());
                rows.push(SkillRow {
                    invoke_name: name,
                    source,
                    description,
                    has_frontmatter,
                    locations: vec![location],
                    calls_user: c.map_or(0, |c| c.user),
                    calls_model: c.map_or(0, |c| c.model),
                    last_used: c.and_then(|c| c.last.clone()),
                });
            }
        }
    }
    rows.sort_by(|a, b| {
        (b.calls_user + b.calls_model)
            .cmp(&(a.calls_user + a.calls_model))
            .then_with(|| a.invoke_name.cmp(&b.invoke_name))
    });

    let mut unknown: Vec<UnknownRow> = unknown
        .into_iter()
        .map(|(invoke_name, (calls, last_used))| UnknownRow { invoke_name, calls, last_used })
        .collect();
    unknown.sort_by(|a, b| b.calls.cmp(&a.calls).then_with(|| a.invoke_name.cmp(&b.invoke_name)));

    Ok(SkillReport { rows, unknown })
}
```

- [ ] **Step 4: 통과 확인**

Run: `cargo test --manifest-path src-tauri/Cargo.toml stats`
Expected: 5 passed.

- [ ] **Step 5: 커밋**

```bash
git add -A
git commit -m "feat: aggregate skill usage report with name resolution"
```

---

### Task 5: 겹침 후보 계산

**Files:**
- Create: `src-tauri/src/overlap.rs`
- Modify: `src-tauri/src/lib.rs` (`pub mod overlap;`)

**Interfaces:**
- Consumes: 테이블 `skills`
- Produces:
  - `overlap::THRESHOLD: f64` (초기값 `0.35`, Task 10에서 실데이터로 조정)
  - `overlap::similarity(&str, &str) -> f64` — 0.0~1.0
  - `overlap::OverlapGroup { members: Vec<String>, max_similarity: f64 }` (`Serialize`, camelCase)
  - `overlap::groups(&[(String, String, String)]) -> Vec<OverlapGroup>` — 입력은 (호출 이름, 설명, 본문 해시)
  - `overlap::compute(&Connection) -> anyhow::Result<Vec<OverlapGroup>>`

규칙: 설명이 빈 스킬 제외. 호출 이름이 같은 항목은 첫 번째만 남긴다(같은 스킬의 다른 버전끼리 겹침으로 잡히지 않게). 본문 해시가 같은 쌍은 비교하지 않는다. 겹침 관계로 이어진 스킬을 한 묶음으로 한다. 묶음 정렬은 `max_similarity` 내림차순, 묶음 안 이름은 오름차순.

- [ ] **Step 1: 실패하는 테스트 작성**

`src-tauri/src/overlap.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;

    fn item(name: &str, desc: &str, hash: &str) -> (String, String, String) {
        (name.to_string(), desc.to_string(), hash.to_string())
    }

    #[test]
    fn similarity_bounds() {
        assert_eq!(similarity("임원 보고 문서를 쓴다", "임원 보고 문서를 쓴다"), 1.0);
        assert_eq!(similarity("임원  보고\n문서", "임원 보고 문서"), 1.0);
        assert_eq!(similarity("Create PDF files", "create pdf FILES"), 1.0);
        assert!(similarity("임원 보고 문서를 쓴다", "Kubernetes pod restart") < 0.05);
        assert_eq!(similarity("", "abc"), 0.0);
        assert_eq!(similarity("a", "a"), 0.0);
    }

    #[test]
    fn similar_descriptions_group_and_unrelated_do_not() {
        let out = groups(&[
            item("exec-report", "임원 대상 보고 문서를 쓰거나 고칠 때 사용한다", "h1"),
            item("tone-rewrite", "임원 대상 보고 문서의 톤을 고칠 때 사용한다", "h2"),
            item("pdf", "Read, merge and split PDF files", "h3"),
        ]);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].members, vec!["exec-report", "tone-rewrite"]);
        assert!(out[0].max_similarity >= THRESHOLD);
    }

    #[test]
    fn chains_merge_into_one_group() {
        let a = "스프레드시트 파일을 읽고 편집하고 차트를 만든다";
        let b = "스프레드시트 파일을 읽고 편집하고 정리한다";
        let c = "문서 파일을 읽고 편집하고 정리한다";
        assert!(similarity(a, b) >= THRESHOLD && similarity(b, c) >= THRESHOLD);
        let out = groups(&[item("a", a, "1"), item("b", b, "2"), item("c", c, "3")]);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].members, vec!["a", "b", "c"]);
    }

    #[test]
    fn empty_descriptions_same_names_and_same_hashes_are_not_compared() {
        let d = "임원 대상 보고 문서를 쓰거나 고칠 때 사용한다";
        assert!(groups(&[item("a", "", "1"), item("b", "", "2")]).is_empty());
        assert!(groups(&[item("p:x", d, "1"), item("p:x", d, "2")]).is_empty());
        assert!(groups(&[item("a", d, "same"), item("b", d, "same")]).is_empty());
    }
}
```

- [ ] **Step 2: 실패 확인**

`lib.rs`에 `pub mod overlap;` 추가 후
Run: `cargo test --manifest-path src-tauri/Cargo.toml overlap`
Expected: 컴파일 실패.

- [ ] **Step 3: 구현**

`overlap.rs` 맨 위에 추가:

```rust
use anyhow::Result;
use rusqlite::Connection;
use serde::Serialize;
use std::collections::{BTreeMap, HashSet};

pub const THRESHOLD: f64 = 0.35;

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OverlapGroup {
    pub members: Vec<String>,
    pub max_similarity: f64,
}

fn bigrams(text: &str) -> HashSet<(char, char)> {
    let normalized: Vec<char> = text
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .collect();
    normalized.windows(2).map(|w| (w[0], w[1])).collect()
}

pub fn similarity(a: &str, b: &str) -> f64 {
    let (x, y) = (bigrams(a), bigrams(b));
    if x.is_empty() || y.is_empty() {
        return 0.0;
    }
    let both = x.intersection(&y).count() as f64;
    both / (x.len() as f64 + y.len() as f64 - both)
}

fn find(parent: &mut Vec<usize>, i: usize) -> usize {
    if parent[i] != i {
        let root = find(parent, parent[i]);
        parent[i] = root;
    }
    parent[i]
}

pub fn groups(items: &[(String, String, String)]) -> Vec<OverlapGroup> {
    let mut seen: HashSet<&str> = HashSet::new();
    let kept: Vec<&(String, String, String)> = items
        .iter()
        .filter(|(name, desc, _)| !desc.trim().is_empty() && seen.insert(name.as_str()))
        .collect();
    let sets: Vec<HashSet<(char, char)>> = kept.iter().map(|(_, desc, _)| bigrams(desc)).collect();

    let mut parent: Vec<usize> = (0..kept.len()).collect();
    let mut best: Vec<f64> = vec![0.0; kept.len()];
    for i in 0..kept.len() {
        for j in (i + 1)..kept.len() {
            if kept[i].2 == kept[j].2 || sets[i].is_empty() || sets[j].is_empty() {
                continue;
            }
            let both = sets[i].intersection(&sets[j]).count() as f64;
            let sim = both / (sets[i].len() as f64 + sets[j].len() as f64 - both);
            if sim >= THRESHOLD {
                best[i] = best[i].max(sim);
                best[j] = best[j].max(sim);
                let (a, b) = (find(&mut parent, i), find(&mut parent, j));
                parent[a] = b;
            }
        }
    }

    let mut buckets: BTreeMap<usize, (Vec<String>, f64)> = BTreeMap::new();
    for i in 0..kept.len() {
        let root = find(&mut parent, i);
        let bucket = buckets.entry(root).or_insert((Vec::new(), 0.0));
        bucket.0.push(kept[i].0.clone());
        bucket.1 = bucket.1.max(best[i]);
    }
    let mut out: Vec<OverlapGroup> = buckets
        .into_values()
        .filter(|(members, _)| members.len() > 1)
        .map(|(mut members, max_similarity)| {
            members.sort();
            OverlapGroup { members, max_similarity }
        })
        .collect();
    out.sort_by(|a, b| b.max_similarity.partial_cmp(&a.max_similarity).unwrap_or(std::cmp::Ordering::Equal));
    out
}

pub fn compute(conn: &Connection) -> Result<Vec<OverlapGroup>> {
    let mut st = conn.prepare("SELECT invoke_name, description, content_hash FROM skills ORDER BY invoke_name, path")?;
    let items: Vec<(String, String, String)> = st
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(groups(&items))
}
```

유사도는 두 글자쌍 집합의 교집합 크기 ÷ 합집합 크기다.

- [ ] **Step 4: 통과 확인**

Run: `cargo test --manifest-path src-tauri/Cargo.toml overlap`
Expected: 4 passed. `chains_merge_into_one_group`의 첫 `assert!`가 실패하면 예시 문장이 기준값을 넘지 못한 것이므로, 기준값이 아니라 **테스트의 예시 문장**을 서로 더 비슷하게 고친다.

- [ ] **Step 5: 커밋**

```bash
git add -A
git commit -m "feat: group skills with similar descriptions"
```

---

### Task 6: 보관·복원

**Files:**
- Create: `src-tauri/src/archive.rs`
- Modify: `src-tauri/src/lib.rs` (`pub mod archive;`)

**Interfaces:**
- Consumes: `paths::Paths`, `db::now_iso`, 테이블 `skills`, `archives`
- Produces:
  - `archive::ArchiveEntry { id, invoke_name, original_path, archived_at: String, restored_at: Option<String> }` (`Serialize`, camelCase)
  - `archive::archive(&Connection, &Paths, skill_path: &str) -> anyhow::Result<String>` — `skill_path`는 `skills.path` 값. 보관 ID 반환
  - `archive::restore(&Connection, &Paths, id: &str) -> anyhow::Result<()>`
  - `archive::list(&Connection) -> anyhow::Result<Vec<ArchiveEntry>>` — 복원되지 않은 것만, 최근 보관 순
  - `archive::copy_verify_remove(&Path, &Path) -> anyhow::Result<()>`

동작:
- 옮길 대상: `skill_path`의 파일 이름이 `SKILL.md`이면 그 상위 폴더, 아니면(명령 파일) 그 파일 하나.
- 보관 위치: `<archive_dir>\<보관ID>\<대상 이름>`. 같은 폴더에 `origin.json`(`{"id","invokeName","originalPath","archivedAt"}`)을 쓴다.
- 이름 바꾸기가 Windows 오류 17(다른 드라이브)로 실패할 때만 복사 방식으로 넘어간다. 다른 오류(잠김 등)는 아무것도 바꾸지 않고 오류를 돌려준다.
- 복사 방식: 복사 → 파일별 내용 비교 → 원본 삭제. 복사·비교가 실패하면 복사본을 지우고 원본을 그대로 둔다. 원본 삭제가 실패하면 검증된 복사본을 **지우지 않고** 두 경로를 오류 메시지에 적는다(이미 일부 지워진 원본을 유일한 사본으로 만들지 않기 위해).

- [ ] **Step 1: 실패하는 테스트 작성**

`src-tauri/src/archive.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use std::fs;

    fn setup() -> (tempfile::TempDir, Paths, Connection) {
        let tmp = tempfile::tempdir().unwrap();
        let paths = Paths { claude_dir: tmp.path().join(".claude"), data_dir: tmp.path().join("data") };
        paths.ensure_dirs().unwrap();
        (tmp, paths, db::open_in_memory().unwrap())
    }

    fn add_skill(conn: &Connection, paths: &Paths, name: &str, source: &str) -> String {
        let dir = paths.claude_dir.join("skills").join(name);
        fs::create_dir_all(dir.join("references")).unwrap();
        fs::write(dir.join("SKILL.md"), format!("skill {name}")).unwrap();
        fs::write(dir.join("references").join("a.md"), "ref").unwrap();
        let path = dir.join("SKILL.md").to_string_lossy().to_string();
        conn.execute(
            "INSERT INTO skills(invoke_name,source,path,description,content_hash,has_frontmatter,model_invocable,user_invocable)
             VALUES(?1,?2,?3,'d','h',1,1,1)",
            [name, source, &path],
        )
        .unwrap();
        path
    }

    #[test]
    fn archive_then_restore_roundtrip() {
        let (_t, paths, conn) = setup();
        let path = add_skill(&conn, &paths, "deep", "personal");
        let dir = paths.claude_dir.join("skills").join("deep");

        let id = archive(&conn, &paths, &path).unwrap();
        assert!(!dir.exists());
        assert!(paths.archive_dir().join(&id).join("deep").join("references").join("a.md").is_file());
        assert!(paths.archive_dir().join(&id).join("origin.json").is_file());
        let left: i64 = conn.query_row("SELECT COUNT(*) FROM skills", [], |r| r.get(0)).unwrap();
        assert_eq!(left, 0);
        let entries = list(&conn).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].invoke_name, "deep");

        restore(&conn, &paths, &id).unwrap();
        assert_eq!(fs::read_to_string(dir.join("SKILL.md")).unwrap(), "skill deep");
        assert_eq!(fs::read_to_string(dir.join("references").join("a.md")).unwrap(), "ref");
        assert!(!paths.archive_dir().join(&id).exists());
        assert!(list(&conn).unwrap().is_empty());
    }

    #[test]
    fn command_file_is_archived_as_single_file() {
        let (_t, paths, conn) = setup();
        let commands = paths.claude_dir.join("commands");
        fs::create_dir_all(&commands).unwrap();
        fs::write(commands.join("ship.md"), "ship").unwrap();
        fs::write(commands.join("other.md"), "other").unwrap();
        let path = commands.join("ship.md").to_string_lossy().to_string();
        conn.execute(
            "INSERT INTO skills(invoke_name,source,path,description,content_hash,has_frontmatter,model_invocable,user_invocable)
             VALUES('ship','project',?1,'d','h',1,1,1)",
            [&path],
        )
        .unwrap();
        let id = archive(&conn, &paths, &path).unwrap();
        assert!(!commands.join("ship.md").exists());
        assert!(commands.join("other.md").exists());
        restore(&conn, &paths, &id).unwrap();
        assert_eq!(fs::read_to_string(commands.join("ship.md")).unwrap(), "ship");
    }

    #[test]
    fn plugin_synced_and_unknown_paths_are_refused() {
        let (_t, paths, conn) = setup();
        let plugin = add_skill(&conn, &paths, "p", "plugin");
        let synced = add_skill(&conn, &paths, "s", "synced");
        assert!(archive(&conn, &paths, &plugin).is_err());
        assert!(archive(&conn, &paths, &synced).is_err());
        assert!(archive(&conn, &paths, "C:\\not\\in\\table\\SKILL.md").is_err());
        assert!(paths.claude_dir.join("skills").join("p").exists());
        assert!(list(&conn).unwrap().is_empty());
    }

    #[test]
    fn restore_refuses_when_original_path_is_taken() {
        let (_t, paths, conn) = setup();
        let path = add_skill(&conn, &paths, "deep", "personal");
        let id = archive(&conn, &paths, &path).unwrap();
        let dir = paths.claude_dir.join("skills").join("deep");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("SKILL.md"), "newer").unwrap();

        assert!(restore(&conn, &paths, &id).is_err());
        assert_eq!(fs::read_to_string(dir.join("SKILL.md")).unwrap(), "newer");
        assert!(paths.archive_dir().join(&id).join("deep").join("SKILL.md").is_file());
        assert_eq!(list(&conn).unwrap().len(), 1);
    }

    #[test]
    fn restore_recreates_missing_parent_and_refuses_second_restore() {
        let (_t, paths, conn) = setup();
        let path = add_skill(&conn, &paths, "deep", "personal");
        let id = archive(&conn, &paths, &path).unwrap();
        fs::remove_dir_all(paths.claude_dir.join("skills")).unwrap();
        restore(&conn, &paths, &id).unwrap();
        assert!(paths.claude_dir.join("skills").join("deep").join("SKILL.md").is_file());
        assert!(restore(&conn, &paths, &id).is_err());
    }

    #[test]
    fn archive_missing_folder_leaves_no_trace() {
        let (_t, paths, conn) = setup();
        let path = add_skill(&conn, &paths, "gone", "personal");
        fs::remove_dir_all(paths.claude_dir.join("skills").join("gone")).unwrap();
        assert!(archive(&conn, &paths, &path).is_err());
        assert!(list(&conn).unwrap().is_empty());
        assert_eq!(fs::read_dir(paths.archive_dir()).unwrap().count(), 0);
    }

    #[test]
    fn copy_verify_remove_moves_tree() {
        let tmp = tempfile::tempdir().unwrap();
        let src = tmp.path().join("src");
        fs::create_dir_all(src.join("sub")).unwrap();
        fs::write(src.join("a.txt"), "a").unwrap();
        fs::write(src.join("sub").join("b.txt"), "b").unwrap();
        let dst = tmp.path().join("dst");
        copy_verify_remove(&src, &dst).unwrap();
        assert!(!src.exists());
        assert_eq!(fs::read_to_string(dst.join("sub").join("b.txt")).unwrap(), "b");

        let file = tmp.path().join("one.md");
        fs::write(&file, "one").unwrap();
        copy_verify_remove(&file, &tmp.path().join("moved.md")).unwrap();
        assert!(!file.exists());
        assert_eq!(fs::read_to_string(tmp.path().join("moved.md")).unwrap(), "one");
    }
}
```

- [ ] **Step 2: 실패 확인**

`lib.rs`에 `pub mod archive;` 추가 후
Run: `cargo test --manifest-path src-tauri/Cargo.toml archive`
Expected: 컴파일 실패.

- [ ] **Step 3: 구현**

`archive.rs` 맨 위에 추가:

```rust
use crate::db;
use crate::paths::Paths;
use anyhow::{anyhow, bail, Context, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

const ERROR_NOT_SAME_DEVICE: i32 = 17;

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveEntry {
    pub id: String,
    pub invoke_name: String,
    pub original_path: String,
    pub archived_at: String,
    pub restored_at: Option<String>,
}

fn remove_any(path: &Path) -> std::io::Result<()> {
    if path.is_dir() { fs::remove_dir_all(path) } else { fs::remove_file(path) }
}

fn copy_and_verify(src: &Path, dst: &Path) -> Result<()> {
    if src.is_file() {
        fs::copy(src, dst)?;
        if fs::read(src)? != fs::read(dst)? {
            bail!("복사한 파일 내용이 원본과 다릅니다: {}", dst.display());
        }
        return Ok(());
    }
    for entry in WalkDir::new(src) {
        let entry = entry?;
        let target = dst.join(entry.path().strip_prefix(src)?);
        if entry.file_type().is_dir() {
            fs::create_dir_all(&target)?;
        } else {
            fs::copy(entry.path(), &target)?;
            if fs::read(entry.path())? != fs::read(&target)? {
                bail!("복사한 파일 내용이 원본과 다릅니다: {}", target.display());
            }
        }
    }
    Ok(())
}

pub fn copy_verify_remove(src: &Path, dst: &Path) -> Result<()> {
    if let Err(e) = copy_and_verify(src, dst) {
        let _ = remove_any(dst);
        return Err(e);
    }
    remove_any(src).with_context(|| {
        format!("복사는 끝났지만 원본을 지우지 못했습니다. 원본: {} / 복사본: {}", src.display(), dst.display())
    })
}

fn move_path(src: &Path, dst: &Path) -> Result<()> {
    match fs::rename(src, dst) {
        Ok(()) => Ok(()),
        Err(e) if e.raw_os_error() == Some(ERROR_NOT_SAME_DEVICE) => copy_verify_remove(src, dst),
        Err(e) => Err(anyhow!("옮기지 못했습니다 ({e}): {}", src.display())),
    }
}

/// skills.path → 실제로 옮길 대상 (SKILL.md면 상위 폴더, 명령 파일이면 그 파일).
fn target_of(skill_path: &str) -> PathBuf {
    let path = PathBuf::from(skill_path);
    if path.file_name().map_or(false, |n| n == "SKILL.md") {
        path.parent().map(Path::to_path_buf).unwrap_or(path)
    } else {
        path
    }
}

pub fn archive(conn: &Connection, paths: &Paths, skill_path: &str) -> Result<String> {
    let row: Option<(String, String)> = conn
        .query_row("SELECT invoke_name, source FROM skills WHERE path=?1", [skill_path], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()?;
    let Some((invoke_name, source)) = row else { bail!("목록에 없는 스킬입니다: {skill_path}") };
    if source != "personal" && source != "project" {
        bail!("플러그인 스킬과 계정 동기화 스킬은 보관할 수 없습니다");
    }
    let target = target_of(skill_path);
    let base = target.file_name().ok_or_else(|| anyhow!("경로가 올바르지 않습니다: {skill_path}"))?.to_owned();
    if !target.exists() {
        bail!("스킬 위치를 찾지 못했습니다: {}", target.display());
    }

    let id = uuid::Uuid::new_v4().to_string();
    let slot = paths.archive_dir().join(&id);
    fs::create_dir_all(&slot)?;
    let dest = slot.join(&base);
    if let Err(e) = move_path(&target, &dest) {
        let _ = fs::remove_dir_all(&slot);
        return Err(e);
    }

    let original = target.to_string_lossy().to_string();
    let archived_at = db::now_iso();
    let record = (|| -> Result<()> {
        let origin = serde_json::json!({"id": id, "invokeName": invoke_name, "originalPath": original, "archivedAt": archived_at});
        fs::write(slot.join("origin.json"), serde_json::to_string_pretty(&origin)?)?;
        conn.execute(
            "INSERT INTO archives(id,invoke_name,original_path,archived_at) VALUES(?1,?2,?3,?4)",
            params![id, invoke_name, original, archived_at],
        )?;
        conn.execute("DELETE FROM skills WHERE path=?1", [skill_path])?;
        Ok(())
    })();
    if let Err(e) = record {
        let _ = move_path(&dest, &target);
        let _ = fs::remove_dir_all(&slot);
        return Err(e);
    }
    Ok(id)
}

pub fn restore(conn: &Connection, paths: &Paths, id: &str) -> Result<()> {
    let original: Option<String> = conn
        .query_row("SELECT original_path FROM archives WHERE id=?1 AND restored_at IS NULL", [id], |r| r.get(0))
        .optional()?;
    let Some(original) = original else { bail!("보관 기록을 찾지 못했거나 이미 복원했습니다") };
    let original = PathBuf::from(original);
    if original.exists() {
        bail!("원래 위치에 같은 이름이 이미 있습니다: {}", original.display());
    }
    let base = original.file_name().ok_or_else(|| anyhow!("보관 기록의 경로가 올바르지 않습니다"))?;
    let slot = paths.archive_dir().join(id);
    let stored = slot.join(base);
    if !stored.exists() {
        bail!("보관된 파일을 찾지 못했습니다: {}", stored.display());
    }
    if let Some(parent) = original.parent() {
        fs::create_dir_all(parent)?;
    }
    move_path(&stored, &original)?;
    conn.execute("UPDATE archives SET restored_at=?1 WHERE id=?2", params![db::now_iso(), id])?;
    let _ = fs::remove_dir_all(&slot);
    Ok(())
}

pub fn list(conn: &Connection) -> Result<Vec<ArchiveEntry>> {
    let mut st = conn.prepare(
        "SELECT id, invoke_name, original_path, archived_at, restored_at FROM archives
         WHERE restored_at IS NULL ORDER BY archived_at DESC",
    )?;
    let rows = st
        .query_map([], |r| {
            Ok(ArchiveEntry { id: r.get(0)?, invoke_name: r.get(1)?, original_path: r.get(2)?, archived_at: r.get(3)?, restored_at: r.get(4)? })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(rows)
}
```

- [ ] **Step 4: 통과 확인**

Run: `cargo test --manifest-path src-tauri/Cargo.toml archive`
Expected: 7 passed.

- [ ] **Step 5: 커밋**

```bash
git add -A
git commit -m "feat: archive and restore user skills reversibly"
```

---

### Task 7: 분석 연결 (딥링크)

**Files:**
- Create: `src-tauri/src/bridge.rs`
- Modify: `src-tauri/src/lib.rs` (`pub mod bridge;`)

**Interfaces:**
- Consumes: `paths::{Paths, JUDGE_SKILL}`, `db::now_iso`, `stats::report`, 테이블 `skills`, `judgements`
- Produces:
  - `bridge::judge_installed(&Paths) -> bool`
  - `bridge::install_judge_skill(&Paths) -> anyhow::Result<()>`
  - `bridge::create_request(&Connection, &Paths, names: &[String]) -> anyhow::Result<String>` — 요청 ID
  - `bridge::slash_command(request_id: &str) -> String` — `/skill-dashboard-judge <id>`
  - `bridge::deep_link_url(request_id: &str, workspace: &Path) -> String`
  - `bridge::deep_link_registered() -> bool`
  - `bridge::open_deep_link(url: &str) -> bool`
  - `bridge::validate(text: &str, request_id: &str, requested: &[String]) -> Result<serde_json::Value, String>`
  - `bridge::collect_results(&Connection, &Paths, min_age: Duration) -> anyhow::Result<usize>` — 상태가 바뀐 요청 수
  - `bridge::Judgement { request_id: String, skills: Vec<String>, status: String, result: Option<serde_json::Value>, requested_at: String, completed_at: Option<String> }` (`Serialize`, camelCase)
  - `bridge::list_judgements(&Connection) -> anyhow::Result<Vec<Judgement>>` — 최근 요청 순
  - `bridge::cancel(&Connection, &Paths, request_id: &str) -> anyhow::Result<()>`

요청 파일(`<requests_dir>\<id>.json`) 형식:

```json
{
  "requestId": "…",
  "resultPath": "C:\\…\\workspace\\results\\<id>.json",
  "skills": [
    { "name": "exec-report", "skillFiles": ["C:\\…\\SKILL.md"], "calls": { "last30": 2, "last90": 5, "all": 5 } }
  ]
}
```

결과 검사 규칙(하나라도 어기면 "형식 오류"):
- 최상위가 객체, `requestId`가 요청 ID와 같음, `summary`가 문자열
- `skills`가 비어 있지 않은 배열이고 각 항목의 `name`이 요청한 이름 중 하나, `verdict`가 `keep`·`archive`·`merge` 중 하나, `reason`이 문자열
- 같은 `name`이 두 번 나오지 않음

- [ ] **Step 1: 실패하는 테스트 작성**

`src-tauri/src/bridge.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use std::fs;

    fn setup() -> (tempfile::TempDir, Paths, Connection) {
        let tmp = tempfile::tempdir().unwrap();
        let paths = Paths { claude_dir: tmp.path().join(".claude"), data_dir: tmp.path().join("data") };
        fs::create_dir_all(&paths.claude_dir).unwrap();
        paths.ensure_dirs().unwrap();
        let conn = db::open_in_memory().unwrap();
        for (name, path) in [("a", "C:\\s\\a\\SKILL.md"), ("b", "C:\\s\\b\\SKILL.md")] {
            conn.execute(
                "INSERT INTO skills(invoke_name,source,path,description,content_hash,has_frontmatter,model_invocable,user_invocable)
                 VALUES(?1,'personal',?2,'d',?1,1,1,1)",
                [name, path],
            )
            .unwrap();
        }
        (tmp, paths, conn)
    }

    fn names() -> Vec<String> {
        vec!["a".to_string(), "b".to_string()]
    }

    fn good(id: &str) -> String {
        serde_json::json!({"requestId": id, "summary": "요약",
            "skills": [{"name":"a","verdict":"keep","reason":"r"},{"name":"b","verdict":"archive","reason":"r"}]})
        .to_string()
    }

    #[test]
    fn install_writes_user_only_skill() {
        let (_t, paths, _c) = setup();
        assert!(!judge_installed(&paths));
        install_judge_skill(&paths).unwrap();
        assert!(judge_installed(&paths));
        let text = fs::read_to_string(paths.claude_dir.join("skills").join(JUDGE_SKILL).join("SKILL.md")).unwrap();
        assert!(text.starts_with("---\nname: skill-dashboard-judge\n"));
        assert!(text.contains("disable-model-invocation: true"));
        assert!(text.contains("$ARGUMENTS"));
    }

    #[test]
    fn create_request_writes_file_and_pending_row() {
        let (_t, paths, conn) = setup();
        conn.execute(
            "INSERT INTO invocations(invoke_name,ts,session_id,cwd,actor,source_id) VALUES('a',?1,'s','C:\\p','user','x1')",
            [db::now_iso()],
        )
        .unwrap();
        let id = create_request(&conn, &paths, &names()).unwrap();
        let v: serde_json::Value = serde_json::from_str(&fs::read_to_string(paths.requests_dir().join(format!("{id}.json"))).unwrap()).unwrap();
        assert_eq!(v["requestId"], id.as_str());
        assert_eq!(v["resultPath"].as_str().unwrap(), paths.results_dir().join(format!("{id}.json")).to_string_lossy());
        assert_eq!(v["skills"][0]["name"], "a");
        assert_eq!(v["skills"][0]["skillFiles"][0], "C:\\s\\a\\SKILL.md");
        assert_eq!(v["skills"][0]["calls"]["last30"], 1);
        assert_eq!(v["skills"][1]["calls"]["all"], 0);
        let list = list_judgements(&conn).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].status, "pending");
        assert_eq!(list[0].skills, names());
    }

    #[test]
    fn create_request_needs_two_known_skills() {
        let (_t, paths, conn) = setup();
        assert!(create_request(&conn, &paths, &["a".to_string()]).is_err());
        assert!(create_request(&conn, &paths, &["a".to_string(), "nope".to_string()]).is_err());
        assert!(list_judgements(&conn).unwrap().is_empty());
    }

    #[test]
    fn deep_link_is_percent_encoded() {
        let url = deep_link_url("abc-123", Path::new("C:\\Users\\홍 길동\\AppData\\Roaming\\SkillDashboard\\workspace"));
        assert!(url.starts_with("claude-cli://open?q=%2Fskill-dashboard-judge%20abc-123&cwd=C%3A%5CUsers%5C"));
        assert!(!url.contains(' '));
        assert!(!url.contains('\\'));
        assert!(url.contains("%ED%99%8D%20"));
        assert_eq!(slash_command("abc-123"), "/skill-dashboard-judge abc-123");
    }

    #[test]
    fn validate_accepts_good_result_with_bom() {
        let text = format!("\u{feff}{}", good("id1"));
        assert!(validate(&text, "id1", &names()).is_ok());
    }

    #[test]
    fn validate_rejects_wrong_id_unknown_skill_bad_verdict_and_duplicates() {
        assert!(validate(&good("other"), "id1", &names()).is_err());
        let unknown = serde_json::json!({"requestId":"id1","summary":"s","skills":[{"name":"zzz","verdict":"keep","reason":"r"}]}).to_string();
        assert!(validate(&unknown, "id1", &names()).is_err());
        let verdict = serde_json::json!({"requestId":"id1","summary":"s","skills":[{"name":"a","verdict":"delete","reason":"r"}]}).to_string();
        assert!(validate(&verdict, "id1", &names()).is_err());
        let dup = serde_json::json!({"requestId":"id1","summary":"s","skills":[{"name":"a","verdict":"keep","reason":"r"},{"name":"a","verdict":"merge","reason":"r"}]}).to_string();
        assert!(validate(&dup, "id1", &names()).is_err());
        let empty = serde_json::json!({"requestId":"id1","summary":"s","skills":[]}).to_string();
        assert!(validate(&empty, "id1", &names()).is_err());
        assert!(validate("[1,2]", "id1", &names()).is_err());
        assert!(validate("{\"requestId\":\"id1\"", "id1", &names()).is_err());
    }

    #[test]
    fn collect_marks_done_and_invalid() {
        let (_t, paths, conn) = setup();
        let ok = create_request(&conn, &paths, &names()).unwrap();
        let bad = create_request(&conn, &paths, &names()).unwrap();
        let waiting = create_request(&conn, &paths, &names()).unwrap();
        fs::write(paths.results_dir().join(format!("{ok}.json")), good(&ok)).unwrap();
        fs::write(paths.results_dir().join(format!("{bad}.json")), "not json").unwrap();

        assert_eq!(collect_results(&conn, &paths, Duration::ZERO).unwrap(), 2);
        let list = list_judgements(&conn).unwrap();
        let status = |id: &str| list.iter().find(|j| j.request_id == id).unwrap().status.clone();
        assert_eq!(status(&ok), "done");
        assert_eq!(status(&bad), "invalid");
        assert_eq!(status(&waiting), "pending");
        let done = list.iter().find(|j| j.request_id == ok).unwrap();
        assert_eq!(done.result.as_ref().unwrap()["skills"][1]["verdict"], "archive");
        assert!(done.completed_at.is_some());
        assert!(list.iter().find(|j| j.request_id == bad).unwrap().result.is_none());
        assert_eq!(collect_results(&conn, &paths, Duration::ZERO).unwrap(), 0);
    }

    #[test]
    fn fresh_result_file_stays_pending() {
        let (_t, paths, conn) = setup();
        let id = create_request(&conn, &paths, &names()).unwrap();
        fs::write(paths.results_dir().join(format!("{id}.json")), "{\"requestId\":").unwrap();
        assert_eq!(collect_results(&conn, &paths, Duration::from_secs(3600)).unwrap(), 0);
        assert_eq!(list_judgements(&conn).unwrap()[0].status, "pending");
    }

    #[test]
    fn cancel_removes_row_and_request_file() {
        let (_t, paths, conn) = setup();
        let id = create_request(&conn, &paths, &names()).unwrap();
        cancel(&conn, &paths, &id).unwrap();
        assert!(list_judgements(&conn).unwrap().is_empty());
        assert!(!paths.requests_dir().join(format!("{id}.json")).exists());
    }
}
```

- [ ] **Step 2: 실패 확인**

`lib.rs`에 `pub mod bridge;` 추가 후
Run: `cargo test --manifest-path src-tauri/Cargo.toml bridge`
Expected: 컴파일 실패.

- [ ] **Step 3: 구현**

`bridge.rs` 맨 위에 추가:

```rust
use crate::paths::{Paths, JUDGE_SKILL};
use crate::{db, stats};
use anyhow::{bail, Result};
use rusqlite::{params, Connection};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs;
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;
use std::time::Duration;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const JUDGE_SKILL_MD: &str = "---
name: skill-dashboard-judge
description: Skill Dashboard 프로그램이 만든 겹치는 스킬 판단 요청을 처리한다. 사용자가 /skill-dashboard-judge <요청ID> 로 직접 실행할 때만 쓴다.
disable-model-invocation: true
---

# 겹치는 스킬 판단

요청 ID: $ARGUMENTS

1. 현재 작업 폴더의 `requests/<요청ID>.json` 을 읽는다. 파일이 없으면 그 사실만 알리고 멈춘다.
2. 요청 파일의 `skills` 각 항목에 대해 `skillFiles` 의 SKILL.md 를 모두 읽는다.
3. 스킬들의 목적, 발동 조건, 하는 일이 실제로 겹치는지 판단한다. `calls` 는 최근 30일 / 90일 / 전체 호출 횟수다.
4. 스킬마다 다음 중 하나를 고른다.
   - `keep`: 그대로 둔다
   - `archive`: 다른 스킬이 같은 일을 하므로 보관해도 된다
   - `merge`: 다른 스킬과 하나로 합치는 것이 낫다
5. 요청 파일의 `resultPath` 경로에 아래 형식의 JSON 파일 하나만 쓴다. `name` 은 요청 파일의 `name` 과 글자 그대로 같아야 하고, 요청에 있는 모든 스킬을 한 번씩 넣는다. `reason` 은 한국어 세 문장 이내로 쓴다.

```json
{
  \"requestId\": \"<요청ID>\",
  \"skills\": [
    { \"name\": \"<스킬 이름>\", \"verdict\": \"keep\", \"reason\": \"<이유>\" }
  ],
  \"summary\": \"<묶음 전체에 대한 한 문단 요약>\"
}
```

6. 결과 파일 외에는 어떤 파일도 만들거나 고치거나 지우지 않는다. 스킬 폴더를 옮기거나 지우지 않는다.
7. 다 쓰면 Skill Dashboard 창으로 돌아가 결과를 확인하라고 안내한다.
";

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Judgement {
    pub request_id: String,
    pub skills: Vec<String>,
    pub status: String,
    pub result: Option<Value>,
    pub requested_at: String,
    pub completed_at: Option<String>,
}

fn judge_file(paths: &Paths) -> std::path::PathBuf {
    paths.claude_dir.join("skills").join(JUDGE_SKILL).join("SKILL.md")
}

pub fn judge_installed(paths: &Paths) -> bool {
    judge_file(paths).is_file()
}

pub fn install_judge_skill(paths: &Paths) -> Result<()> {
    let file = judge_file(paths);
    fs::create_dir_all(file.parent().expect("judge skill path has a parent"))?;
    fs::write(file, JUDGE_SKILL_MD)?;
    Ok(())
}

fn days_ago(days: i64) -> String {
    (chrono::Utc::now() - chrono::Duration::days(days)).to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub fn create_request(conn: &Connection, paths: &Paths, names: &[String]) -> Result<String> {
    if names.len() < 2 {
        bail!("판단을 요청하려면 스킬이 둘 이상 필요합니다");
    }
    let all = stats::report(conn, None)?;
    let last30 = stats::report(conn, Some(&days_ago(30)))?;
    let last90 = stats::report(conn, Some(&days_ago(90)))?;
    let total = |r: &stats::SkillReport, name: &str| -> i64 {
        r.rows.iter().find(|x| x.invoke_name == name).map_or(0, |x| x.calls_user + x.calls_model)
    };

    let mut skills = Vec::new();
    for name in names {
        let files: Vec<String> = all
            .rows
            .iter()
            .filter(|x| &x.invoke_name == name)
            .flat_map(|x| x.locations.iter().map(|l| l.path.clone()))
            .collect();
        if files.is_empty() {
            bail!("목록에 없는 스킬입니다: {name}");
        }
        skills.push(json!({
            "name": name,
            "skillFiles": files,
            "calls": { "last30": total(&last30, name), "last90": total(&last90, name), "all": total(&all, name) }
        }));
    }

    let id = uuid::Uuid::new_v4().to_string();
    let result_path = paths.results_dir().join(format!("{id}.json"));
    let request = json!({ "requestId": id, "resultPath": result_path.to_string_lossy(), "skills": skills });
    fs::create_dir_all(paths.requests_dir())?;
    fs::create_dir_all(paths.results_dir())?;
    fs::write(paths.requests_dir().join(format!("{id}.json")), serde_json::to_string_pretty(&request)?)?;
    conn.execute(
        "INSERT INTO judgements(request_id,skills_json,status,requested_at) VALUES(?1,?2,'pending',?3)",
        params![id, serde_json::to_string(names)?, db::now_iso()],
    )?;
    Ok(id)
}

pub fn slash_command(request_id: &str) -> String {
    format!("/{JUDGE_SKILL} {request_id}")
}

fn percent_encode(text: &str) -> String {
    let mut out = String::new();
    for b in text.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

pub fn deep_link_url(request_id: &str, workspace: &Path) -> String {
    format!(
        "claude-cli://open?q={}&cwd={}",
        percent_encode(&slash_command(request_id)),
        percent_encode(&workspace.to_string_lossy())
    )
}

pub fn deep_link_registered() -> bool {
    Command::new("reg")
        .args(["query", r"HKCU\Software\Classes\claude-cli"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

/// `rundll32 url.dll,FileProtocolHandler`는 이 PC에서 Claude Code를 열지 못했고 PowerShell `Start-Process`는 열었다 (Task 0).
/// 주소는 모든 비영숫자를 `%XX`로 인코딩하므로 작은따옴표 안에 그대로 넣어도 안전하다.
pub fn open_deep_link(url: &str) -> bool {
    Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", &format!("Start-Process '{url}'")])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .is_ok()
}

pub fn validate(text: &str, request_id: &str, requested: &[String]) -> std::result::Result<Value, String> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let value: Value = serde_json::from_str(text).map_err(|e| format!("JSON이 아닙니다: {e}"))?;
    if !value.is_object() {
        return Err("최상위가 객체가 아닙니다".into());
    }
    if value["requestId"].as_str() != Some(request_id) {
        return Err("requestId가 요청과 다릅니다".into());
    }
    if !value["summary"].is_string() {
        return Err("summary가 문자열이 아닙니다".into());
    }
    let items = value["skills"].as_array().filter(|a| !a.is_empty()).ok_or("skills가 비어 있습니다")?;
    let mut seen: HashSet<&str> = HashSet::new();
    for item in items {
        let name = item["name"].as_str().ok_or("name이 문자열이 아닙니다")?;
        if !requested.iter().any(|r| r == name) {
            return Err(format!("요청하지 않은 스킬입니다: {name}"));
        }
        if !seen.insert(name) {
            return Err(format!("같은 스킬이 두 번 나옵니다: {name}"));
        }
        if !matches!(item["verdict"].as_str(), Some("keep" | "archive" | "merge")) {
            return Err(format!("verdict 값이 올바르지 않습니다: {name}"));
        }
        if !item["reason"].is_string() {
            return Err(format!("reason이 문자열이 아닙니다: {name}"));
        }
    }
    Ok(value)
}

/// 대기 중인 요청의 결과 파일을 확인한다. 마지막 수정 후 `min_age`가 지나지 않은 파일은 아직 쓰는 중으로 보고 건너뛴다.
pub fn collect_results(conn: &Connection, paths: &Paths, min_age: Duration) -> Result<usize> {
    let mut st = conn.prepare("SELECT request_id, skills_json FROM judgements WHERE status='pending'")?;
    let pending: Vec<(String, String)> = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<rusqlite::Result<_>>()?;
    let mut changed = 0;
    for (id, skills_json) in pending {
        let file = paths.results_dir().join(format!("{id}.json"));
        let Ok(meta) = fs::metadata(&file) else { continue };
        let age = meta.modified().ok().and_then(|m| m.elapsed().ok()).unwrap_or(Duration::MAX);
        if age < min_age {
            continue;
        }
        let Ok(bytes) = fs::read(&file) else { continue };
        let requested: Vec<String> = serde_json::from_str(&skills_json).unwrap_or_default();
        match validate(&String::from_utf8_lossy(&bytes), &id, &requested) {
            Ok(value) => conn.execute(
                "UPDATE judgements SET status='done', result_json=?1, completed_at=?2 WHERE request_id=?3",
                params![value.to_string(), db::now_iso(), id],
            )?,
            Err(_) => conn.execute(
                "UPDATE judgements SET status='invalid', completed_at=?1 WHERE request_id=?2",
                params![db::now_iso(), id],
            )?,
        };
        changed += 1;
    }
    Ok(changed)
}

pub fn list_judgements(conn: &Connection) -> Result<Vec<Judgement>> {
    let mut st = conn.prepare(
        "SELECT request_id, skills_json, status, result_json, requested_at, completed_at FROM judgements ORDER BY requested_at DESC, rowid DESC",
    )?;
    let rows = st
        .query_map([], |r| {
            let skills_json: String = r.get(1)?;
            let result_json: Option<String> = r.get(3)?;
            Ok(Judgement {
                request_id: r.get(0)?,
                skills: serde_json::from_str(&skills_json).unwrap_or_default(),
                status: r.get(2)?,
                result: result_json.and_then(|t| serde_json::from_str(&t).ok()),
                requested_at: r.get(4)?,
                completed_at: r.get(5)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(rows)
}

pub fn cancel(conn: &Connection, paths: &Paths, request_id: &str) -> Result<()> {
    conn.execute("DELETE FROM judgements WHERE request_id=?1", [request_id])?;
    let _ = fs::remove_file(paths.requests_dir().join(format!("{request_id}.json")));
    let _ = fs::remove_file(paths.results_dir().join(format!("{request_id}.json")));
    Ok(())
}
```

- [ ] **Step 4: 통과 확인**

Run: `cargo test --manifest-path src-tauri/Cargo.toml bridge`
Expected: 9 passed.

- [ ] **Step 5: 커밋**

```bash
git add -A
git commit -m "feat: judgement requests via deep link with result validation"
```

---

### Task 8: Tauri 명령과 앱 상태

**Files:**
- Create: `src-tauri/src/commands.rs`
- Modify: `src-tauri/src/lib.rs`

**Interfaces:**
- Consumes: Task 1~7의 모든 공개 함수
- Produces (화면이 부르는 명령. 인자 이름은 JS에서 camelCase):

| 명령 | 인자 | 반환 |
|---|---|---|
| `refresh` | 없음 | `Status` |
| `get_status` | 없음 | `Status` |
| `get_report` | `since: Option<String>` | `SkillReport` |
| `get_overlaps` | 없음 | `Vec<OverlapGroup>` |
| `archive_skill` | `path: String` | `String` (보관 ID) |
| `list_archives` | 없음 | `Vec<ArchiveEntry>` |
| `restore_archive` | `id: String` | `()` |
| `set_extra_dirs` | `dirs: Vec<String>` | `()` |
| `install_judge` | 없음 | `()` |
| `request_judgement` | `names: Vec<String>` | `JudgeStart` |
| `poll_judgements` | 없음 | `Vec<Judgement>` |
| `cancel_judgement` | `requestId: String` | `()` |

  - `Status { claude_dir_found: bool, claude_dir: String, last_ingest: Option<String>, first_record: Option<String>, parse_errors: i64, ingest_failed_files: i64, plugins_warning: bool, extra_dirs: Vec<String>, judge_installed: bool, deep_link_registered: bool }` (camelCase). `ingest_failed_files`는 Task 3의 설정 키 `ingest_failed_files`(없으면 0)
  - `JudgeStart { request_id: String, command: String, opened: bool }` (camelCase)
  - 모든 명령의 오류 타입은 `String`.

- [ ] **Step 1: 실패하는 테스트 작성**

명령 함수는 `tauri::State`가 필요해 직접 테스트하지 않는다. 명령이 부르는 조립 함수 두 개를 테스트한다. `src-tauri/src/commands.rs`:

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::Mutex;

    fn state() -> (tempfile::TempDir, AppState) {
        let tmp = tempfile::tempdir().unwrap();
        let paths = Paths { claude_dir: tmp.path().join(".claude"), data_dir: tmp.path().join("data") };
        paths.ensure_dirs().unwrap();
        let conn = db::open_in_memory().unwrap();
        (tmp, AppState { db: Mutex::new(conn), paths })
    }

    #[test]
    fn refresh_without_claude_dir_reports_not_found() {
        let (_t, st) = state();
        let status = do_refresh(&st).unwrap();
        assert!(!status.claude_dir_found);
        assert_eq!(status.last_ingest, None);
    }

    #[test]
    fn refresh_ingests_then_scans_project_seen_in_transcripts() {
        let (tmp, st) = state();
        let repo = tmp.path().join("repo");
        // 조상 탐색이 repo에서 멈추게 한다(임시 폴더 상위에 .git이 있을 수 있다).
        fs::create_dir_all(repo.join(".git")).unwrap();
        fs::create_dir_all(repo.join(".claude").join("skills").join("build")).unwrap();
        fs::write(repo.join(".claude").join("skills").join("build").join("SKILL.md"), "---\nname: build\ndescription: b\n---\n").unwrap();
        let proj = st.paths.claude_dir.join("projects").join("p");
        fs::create_dir_all(&proj).unwrap();
        let line = serde_json::json!({"type":"assistant","timestamp":"2026-11-01T00:00:00.000Z","sessionId":"s","cwd":repo.to_string_lossy(),"uuid":"u",
            "message":{"content":[{"type":"tool_use","id":"t1","name":"Skill","input":{"skill":"build"}}]}});
        fs::write(proj.join("s.jsonl"), format!("{line}\n{{broken\n")).unwrap();

        let status = do_refresh(&st).unwrap();
        assert!(status.claude_dir_found);
        assert!(status.last_ingest.is_some());
        assert_eq!(status.first_record.as_deref(), Some("2026-11-01T00:00:00.000Z"));
        assert_eq!(status.parse_errors, 1);
        assert_eq!(status.ingest_failed_files, 0);
        assert!(!status.plugins_warning);

        let conn = st.db.lock().unwrap();
        let report = stats::report(&conn, None).unwrap();
        assert_eq!(report.rows.len(), 1);
        assert_eq!(report.rows[0].invoke_name, "build");
        assert_eq!(report.rows[0].calls_model, 1);
    }
}
```

- [ ] **Step 2: 실패 확인**

`lib.rs`를 Step 3의 내용으로 먼저 바꾸면 `commands` 모듈이 비어 있어
Run: `cargo test --manifest-path src-tauri/Cargo.toml commands`
Expected: 컴파일 실패 (`do_refresh`, `AppState` 사용처 미정의).

- [ ] **Step 3: 구현**

`src-tauri/src/lib.rs` 전체:

```rust
pub mod archive;
pub mod bridge;
pub mod commands;
pub mod db;
pub mod frontmatter;
pub mod ingest;
pub mod overlap;
pub mod paths;
pub mod scanner;
pub mod stats;

use std::sync::Mutex;

pub struct AppState {
    pub db: Mutex<rusqlite::Connection>,
    pub paths: paths::Paths,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let paths = paths::Paths::from_env().expect("USERPROFILE 또는 APPDATA 환경변수를 찾지 못했습니다");
    paths.ensure_dirs().expect("데이터 폴더를 만들지 못했습니다");
    let conn = db::open(&paths.db_file()).expect("데이터베이스를 열지 못했습니다");

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(AppState { db: Mutex::new(conn), paths })
        .invoke_handler(tauri::generate_handler![
            commands::refresh,
            commands::get_status,
            commands::get_report,
            commands::get_overlaps,
            commands::archive_skill,
            commands::list_archives,
            commands::restore_archive,
            commands::set_extra_dirs,
            commands::install_judge,
            commands::request_judgement,
            commands::poll_judgements,
            commands::cancel_judgement,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
```

`src-tauri/src/commands.rs` 맨 위에 추가:

```rust
use crate::paths::Paths;
use crate::{archive, bridge, db, ingest, overlap, scanner, stats, AppState};
use serde::Serialize;
use std::time::Duration;
use tauri::State;

/// 결과 파일이 마지막으로 수정된 뒤 이만큼 지나야 읽는다.
const RESULT_MIN_AGE: Duration = Duration::from_secs(2);

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub claude_dir_found: bool,
    pub claude_dir: String,
    pub last_ingest: Option<String>,
    pub first_record: Option<String>,
    pub parse_errors: i64,
    pub ingest_failed_files: i64,
    pub plugins_warning: bool,
    pub extra_dirs: Vec<String>,
    pub judge_installed: bool,
    pub deep_link_registered: bool,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct JudgeStart {
    pub request_id: String,
    pub command: String,
    pub opened: bool,
}

fn text<T>(result: anyhow::Result<T>) -> Result<T, String> {
    result.map_err(|e| format!("{e:#}"))
}

pub fn status_of(state: &AppState) -> anyhow::Result<Status> {
    let conn = state.db.lock().unwrap();
    let parse_errors: i64 = conn.query_row("SELECT COALESCE(SUM(parse_errors),0) FROM ingest_files", [], |r| r.get(0))?;
    Ok(Status {
        claude_dir_found: state.paths.claude_dir.is_dir(),
        claude_dir: state.paths.claude_dir.to_string_lossy().to_string(),
        last_ingest: db::get_setting(&conn, "last_ingest")?,
        first_record: db::get_setting(&conn, "first_record")?,
        parse_errors,
        ingest_failed_files: db::get_setting(&conn, "ingest_failed_files")?.and_then(|v| v.parse().ok()).unwrap_or(0),
        plugins_warning: db::get_setting(&conn, "plugins_warning")?.as_deref() == Some("1"),
        extra_dirs: scanner::extra_dirs(&conn)?,
        judge_installed: bridge::judge_installed(&state.paths),
        deep_link_registered: bridge::deep_link_registered(),
    })
}

pub fn do_refresh(state: &AppState) -> anyhow::Result<Status> {
    if state.paths.claude_dir.is_dir() {
        let mut conn = state.db.lock().unwrap();
        ingest::ingest(&mut conn, &state.paths)?;
        scanner::scan(&mut conn, &state.paths)?;
    }
    status_of(state)
}

#[tauri::command(async)]
pub fn refresh(state: State<'_, AppState>) -> Result<Status, String> {
    text(do_refresh(&state))
}

#[tauri::command]
pub fn get_status(state: State<'_, AppState>) -> Result<Status, String> {
    text(status_of(&state))
}

#[tauri::command]
pub fn get_report(state: State<'_, AppState>, since: Option<String>) -> Result<stats::SkillReport, String> {
    let conn = state.db.lock().unwrap();
    text(stats::report(&conn, since.as_deref()))
}

#[tauri::command]
pub fn get_overlaps(state: State<'_, AppState>) -> Result<Vec<overlap::OverlapGroup>, String> {
    let conn = state.db.lock().unwrap();
    text(overlap::compute(&conn))
}

#[tauri::command]
pub fn archive_skill(state: State<'_, AppState>, path: String) -> Result<String, String> {
    let conn = state.db.lock().unwrap();
    text(archive::archive(&conn, &state.paths, &path))
}

#[tauri::command]
pub fn list_archives(state: State<'_, AppState>) -> Result<Vec<archive::ArchiveEntry>, String> {
    let conn = state.db.lock().unwrap();
    text(archive::list(&conn))
}

#[tauri::command]
pub fn restore_archive(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let mut conn = state.db.lock().unwrap();
    text(archive::restore(&conn, &state.paths, &id))?;
    text(scanner::scan(&mut conn, &state.paths)).map(|_| ())
}

#[tauri::command]
pub fn set_extra_dirs(state: State<'_, AppState>, dirs: Vec<String>) -> Result<(), String> {
    let cleaned: Vec<String> = dirs.into_iter().map(|d| d.trim().to_string()).filter(|d| !d.is_empty()).collect();
    let conn = state.db.lock().unwrap();
    text(db::set_setting(&conn, "extra_dirs", &serde_json::to_string(&cleaned).map_err(|e| e.to_string())?))
}

#[tauri::command]
pub fn install_judge(state: State<'_, AppState>) -> Result<(), String> {
    text(bridge::install_judge_skill(&state.paths))
}

#[tauri::command]
pub fn request_judgement(state: State<'_, AppState>, names: Vec<String>) -> Result<JudgeStart, String> {
    if !bridge::judge_installed(&state.paths) {
        return Err("분석용 스킬이 설치되지 않았습니다".to_string());
    }
    let request_id = {
        let conn = state.db.lock().unwrap();
        text(bridge::create_request(&conn, &state.paths, &names))?
    };
    let opened = bridge::deep_link_registered()
        && bridge::open_deep_link(&bridge::deep_link_url(&request_id, &state.paths.workspace_dir()));
    Ok(JudgeStart { command: bridge::slash_command(&request_id), request_id, opened })
}

#[tauri::command]
pub fn poll_judgements(state: State<'_, AppState>) -> Result<Vec<bridge::Judgement>, String> {
    let conn = state.db.lock().unwrap();
    text(bridge::collect_results(&conn, &state.paths, RESULT_MIN_AGE))?;
    text(bridge::list_judgements(&conn))
}

#[tauri::command]
pub fn cancel_judgement(state: State<'_, AppState>, request_id: String) -> Result<(), String> {
    let conn = state.db.lock().unwrap();
    text(bridge::cancel(&conn, &state.paths, &request_id))
}
```

`use crate::paths::Paths;`는 테스트 모듈에서만 쓰인다. 컴파일러가 미사용 경고를 내면 그 줄을 테스트 모듈 안으로 옮긴다.

- [ ] **Step 4: 통과 확인**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: 전체 통과 (paths 2, db 3, frontmatter 6, scanner 7, ingest 9, stats 5, overlap 4, archive 7, bridge 9, commands 2 = 54 passed), 경고 0.

- [ ] **Step 5: 커밋**

```bash
git add -A
git commit -m "feat: expose Tauri commands and app state"
```

---

### Task 9: 화면

**Files:**
- Create: `src/api.ts`, `src/pages/SkillList.tsx`, `src/pages/SkillList.test.tsx`, `src/pages/Overlaps.tsx`, `src/pages/ArchivePage.tsx`, `src/pages/StatusPage.tsx`, `vitest.config.ts`
- Modify: `src/App.tsx`, `src/App.css`, `package.json` (`"test": "vitest run"` 스크립트)

**Interfaces:**
- Consumes: Task 8의 명령 12개와 반환 타입
- Produces: `api` 객체(명령 래퍼), 화면 4개. 모든 페이지 컴포넌트는 `{ status: Status; onChanged: () => void }` props를 받는다(`SkillList`, `Overlaps`, `ArchivePage`는 `version: number`도 받아 값이 바뀌면 데이터를 다시 읽는다).

- [ ] **Step 1: 테스트 도구 설치와 설정**

```bash
pnpm add -D vitest jsdom @testing-library/react @testing-library/dom
```

`vitest.config.ts`:

```ts
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: { environment: "jsdom" },
});
```

`package.json`의 `scripts`에 `"test": "vitest run"` 추가.

- [ ] **Step 2: API 타입과 래퍼 작성**

`src/api.ts`:

```ts
import { invoke } from "@tauri-apps/api/core";

export type Source = "personal" | "synced" | "project" | "plugin";

export interface Location {
  path: string;
  archivable: boolean;
}

export interface SkillRow {
  invokeName: string;
  source: Source;
  description: string;
  hasFrontmatter: boolean;
  locations: Location[];
  callsUser: number;
  callsModel: number;
  lastUsed: string | null;
}

export interface UnknownRow {
  invokeName: string;
  calls: number;
  lastUsed: string | null;
}

export interface SkillReport {
  rows: SkillRow[];
  unknown: UnknownRow[];
}

export interface Status {
  claudeDirFound: boolean;
  claudeDir: string;
  lastIngest: string | null;
  firstRecord: string | null;
  parseErrors: number;
  ingestFailedFiles: number;
  pluginsWarning: boolean;
  extraDirs: string[];
  judgeInstalled: boolean;
  deepLinkRegistered: boolean;
}

export interface OverlapGroup {
  members: string[];
  maxSimilarity: number;
}

export interface ArchiveEntry {
  id: string;
  invokeName: string;
  originalPath: string;
  archivedAt: string;
  restoredAt: string | null;
}

export type Verdict = "keep" | "archive" | "merge";

export interface JudgeResult {
  requestId: string;
  skills: { name: string; verdict: Verdict; reason: string }[];
  summary: string;
}

export interface Judgement {
  requestId: string;
  skills: string[];
  status: "pending" | "done" | "invalid";
  result: JudgeResult | null;
  requestedAt: string;
  completedAt: string | null;
}

export interface JudgeStart {
  requestId: string;
  command: string;
  opened: boolean;
}

export const api = {
  refresh: () => invoke<Status>("refresh"),
  getStatus: () => invoke<Status>("get_status"),
  getReport: (since: string | null) => invoke<SkillReport>("get_report", { since }),
  getOverlaps: () => invoke<OverlapGroup[]>("get_overlaps"),
  archiveSkill: (path: string) => invoke<string>("archive_skill", { path }),
  listArchives: () => invoke<ArchiveEntry[]>("list_archives"),
  restoreArchive: (id: string) => invoke<void>("restore_archive", { id }),
  setExtraDirs: (dirs: string[]) => invoke<void>("set_extra_dirs", { dirs }),
  installJudge: () => invoke<void>("install_judge"),
  requestJudgement: (names: string[]) => invoke<JudgeStart>("request_judgement", { names }),
  pollJudgements: () => invoke<Judgement[]>("poll_judgements"),
  cancelJudgement: (requestId: string) => invoke<void>("cancel_judgement", { requestId }),
};

export const SOURCE_LABEL: Record<Source, string> = {
  personal: "개인",
  synced: "계정 동기화",
  project: "프로젝트",
  plugin: "플러그인",
};

export function day(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "-";
}
```

- [ ] **Step 3: 실패하는 화면 테스트 작성**

`src/pages/SkillList.test.tsx`:

```tsx
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SkillReport, Status } from "../api";

const getReport = vi.fn();
const archiveSkill = vi.fn();
vi.mock("../api", async (original) => {
  const actual = await original<typeof import("../api")>();
  return { ...actual, api: { ...actual.api, getReport: (s: string | null) => getReport(s), archiveSkill: (p: string) => archiveSkill(p) } };
});

import SkillList from "./SkillList";

const status: Status = {
  claudeDirFound: true, claudeDir: "C:\\c", lastIngest: "2026-12-11T00:00:00.000Z", firstRecord: "2026-10-01T08:24:00.000Z",
  parseErrors: 0, ingestFailedFiles: 0, pluginsWarning: false, extraDirs: [], judgeInstalled: false, deepLinkRegistered: true,
};

const report: SkillReport = {
  rows: [
    { invokeName: "deep", source: "personal", description: "무거운 작업", hasFrontmatter: true,
      locations: [{ path: "C:\\c\\skills\\deep\\SKILL.md", archivable: true }], callsUser: 3, callsModel: 1, lastUsed: "2026-12-01T00:00:00.000Z" },
    { invokeName: "idle", source: "personal", description: "안 쓰는 스킬", hasFrontmatter: true,
      locations: [{ path: "C:\\c\\skills\\idle\\SKILL.md", archivable: true }], callsUser: 0, callsModel: 0, lastUsed: null },
    { invokeName: "superpowers:brainstorming", source: "plugin", description: "설계", hasFrontmatter: true,
      locations: [{ path: "C:\\p\\SKILL.md", archivable: false }], callsUser: 0, callsModel: 0, lastUsed: null },
  ],
  unknown: [{ invokeName: "deleted-skill", calls: 2, lastUsed: "2026-11-01T00:00:00.000Z" }],
};

beforeEach(() => {
  getReport.mockReset().mockResolvedValue(report);
  archiveSkill.mockReset().mockResolvedValue("id-1");
});
afterEach(cleanup);

test("shows rows, the record start date and unknown skills", async () => {
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  expect(await screen.findByText("deep")).toBeTruthy();
  expect(screen.getByText("idle")).toBeTruthy();
  expect(screen.getByText(/2026-10-01 이후 기록 기준/)).toBeTruthy();
  expect(screen.getByText("deleted-skill")).toBeTruthy();
  expect(getReport).toHaveBeenCalledWith(null);
});

test("zero-call filter hides used skills", async () => {
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  await screen.findByText("deep");
  fireEvent.click(screen.getByLabelText("호출 0회만"));
  expect(screen.queryByText("deep")).toBeNull();
  expect(screen.getByText("idle")).toBeTruthy();
});

test("source filter keeps only the chosen source", async () => {
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  await screen.findByText("deep");
  fireEvent.change(screen.getByLabelText("출처"), { target: { value: "plugin" } });
  expect(screen.queryByText("deep")).toBeNull();
  expect(screen.getByText("superpowers:brainstorming")).toBeTruthy();
});

test("changing the period reloads with a cutoff date", async () => {
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  await screen.findByText("deep");
  fireEvent.change(screen.getByLabelText("기간"), { target: { value: "30" } });
  await screen.findByText("deep");
  const since = getReport.mock.calls[getReport.mock.calls.length - 1][0] as string;
  const days = (Date.now() - new Date(since).getTime()) / 86_400_000;
  expect(Math.round(days)).toBe(30);
});

test("archive button is disabled for plugin skills and calls archive for personal ones", async () => {
  const onChanged = vi.fn();
  render(<SkillList status={status} version={0} onChanged={onChanged} />);
  await screen.findByText("deep");
  const buttons = screen.getAllByRole("button", { name: "보관" }) as HTMLButtonElement[];
  expect(buttons.map((b) => b.disabled)).toEqual([false, false, true]);
  fireEvent.click(buttons[1]);
  await vi.waitFor(() => expect(archiveSkill).toHaveBeenCalledWith("C:\\c\\skills\\idle\\SKILL.md"));
  await vi.waitFor(() => expect(onChanged).toHaveBeenCalled());
});

test("archive failure shows the error text", async () => {
  archiveSkill.mockRejectedValue("옮기지 못했습니다");
  render(<SkillList status={status} version={0} onChanged={() => {}} />);
  await screen.findByText("deep");
  fireEvent.click(screen.getAllByRole("button", { name: "보관" })[0]);
  expect(await screen.findByText(/옮기지 못했습니다/)).toBeTruthy();
});
```

- [ ] **Step 4: 실패 확인**

Run: `pnpm test`
Expected: FAIL — `./SkillList` 모듈을 찾지 못함.

- [ ] **Step 5: 스킬 목록 화면 구현**

`src/pages/SkillList.tsx`:

```tsx
import { useEffect, useState } from "react";
import { api, day, SOURCE_LABEL, type SkillReport, type Source, type Status } from "../api";

type Period = "30" | "90" | "all";

function sinceFor(period: Period): string | null {
  if (period === "all") return null;
  return new Date(Date.now() - Number(period) * 86_400_000).toISOString();
}

const WHY_NOT: Record<Source, string> = {
  personal: "",
  project: "",
  plugin: "플러그인 스킬은 플러그인 단위로만 끌 수 있습니다",
  synced: "계정 동기화 스킬은 계정에서 다시 내려옵니다",
};

interface Props {
  status: Status;
  version: number;
  onChanged: () => void;
}

export default function SkillList({ status, version, onChanged }: Props) {
  const [period, setPeriod] = useState<Period>("all");
  const [zeroOnly, setZeroOnly] = useState(false);
  const [source, setSource] = useState<Source | "all">("all");
  const [report, setReport] = useState<SkillReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    api.getReport(sinceFor(period)).then(
      (r) => live && setReport(r),
      (e) => live && setError(String(e)),
    );
    return () => {
      live = false;
    };
  }, [period, version]);

  async function archive(path: string) {
    setError("");
    try {
      await api.archiveSkill(path);
      onChanged();
    } catch (e) {
      setError(String(e));
    }
  }

  if (!report) return <p>{error || "불러오는 중…"}</p>;

  const rows = report.rows.filter(
    (r) => (!zeroOnly || r.callsUser + r.callsModel === 0) && (source === "all" || r.source === source),
  );

  return (
    <section>
      <div className="toolbar">
        <label>
          기간{" "}
          <select aria-label="기간" value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
            <option value="30">최근 30일</option>
            <option value="90">최근 90일</option>
            <option value="all">전체</option>
          </select>
        </label>
        <label>
          출처{" "}
          <select aria-label="출처" value={source} onChange={(e) => setSource(e.target.value as Source | "all")}>
            <option value="all">전체</option>
            <option value="personal">개인</option>
            <option value="project">프로젝트</option>
            <option value="plugin">플러그인</option>
            <option value="synced">계정 동기화</option>
          </select>
        </label>
        <label>
          <input type="checkbox" aria-label="호출 0회만" checked={zeroOnly} onChange={(e) => setZeroOnly(e.target.checked)} /> 호출 0회만
        </label>
        <span className="note">{day(status.firstRecord)} 이후 기록 기준 · 스킬 {rows.length}개</span>
      </div>
      {error && <p className="error">{error}</p>}
      <table>
        <thead>
          <tr>
            <th>이름</th>
            <th>출처</th>
            <th>호출</th>
            <th>사용자 / Claude</th>
            <th>최근 사용</th>
            <th>위치</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.invokeName}|${r.locations[0].path}`}>
              <td>
                <strong>{r.invokeName}</strong>
                {!r.hasFrontmatter && <span className="badge">머리말 없음</span>}
                <div className="desc">{r.description}</div>
              </td>
              <td>{SOURCE_LABEL[r.source]}</td>
              <td>{r.callsUser + r.callsModel}</td>
              <td>
                {r.callsUser} / {r.callsModel}
              </td>
              <td>{day(r.lastUsed)}</td>
              <td>
                {r.locations.map((l) => (
                  <div key={l.path} className="location">
                    <code title={l.path}>{l.path}</code>
                    <button disabled={!l.archivable} title={l.archivable ? "" : WHY_NOT[r.source]} onClick={() => archive(l.path)}>
                      보관
                    </button>
                  </div>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {report.unknown.length > 0 && (
        <>
          <h3>목록에 없는 스킬</h3>
          <p className="note">호출 기록은 있지만 지금은 찾을 수 없는 스킬입니다.</p>
          <table>
            <tbody>
              {report.unknown.map((u) => (
                <tr key={u.invokeName}>
                  <td>{u.invokeName}</td>
                  <td>{u.calls}회</td>
                  <td>{day(u.lastUsed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
```

- [ ] **Step 6: 통과 확인**

Run: `pnpm test`
Expected: 6 passed.

- [ ] **Step 7: 겹침 묶음 화면**

`src/pages/Overlaps.tsx`:

```tsx
import { useEffect, useState } from "react";
import { api, type Judgement, type OverlapGroup, type SkillReport, type Status, type Verdict } from "../api";

const VERDICT_LABEL: Record<Verdict, string> = { keep: "유지", archive: "보관 권고", merge: "통합 권고" };
const STATUS_LABEL: Record<Judgement["status"], string> = { pending: "대기 중", done: "완료", invalid: "형식 오류" };

interface Props {
  status: Status;
  version: number;
  onChanged: () => void;
}

export default function Overlaps({ status, version, onChanged }: Props) {
  const [groups, setGroups] = useState<OverlapGroup[]>([]);
  const [report, setReport] = useState<SkillReport | null>(null);
  const [judgements, setJudgements] = useState<Judgement[]>([]);
  const [consentFor, setConsentFor] = useState<string[] | null>(null);
  const [manual, setManual] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api.getOverlaps().then(setGroups, (e) => setError(String(e)));
    api.getReport(null).then(setReport, (e) => setError(String(e)));
    api.pollJudgements().then(setJudgements, (e) => setError(String(e)));
  }, [version]);

  const waiting = judgements.some((j) => j.status === "pending");
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => api.pollJudgements().then(setJudgements, () => {}), 2000);
    return () => clearInterval(timer);
  }, [waiting]);

  async function request(names: string[]) {
    setError("");
    setManual("");
    try {
      const start = await api.requestJudgement(names);
      if (!start.opened) setManual(start.command);
      setJudgements(await api.pollJudgements());
    } catch (e) {
      setError(String(e));
    }
  }

  async function ask(names: string[]) {
    if (status.judgeInstalled) await request(names);
    else setConsentFor(names);
  }

  async function consent() {
    const names = consentFor;
    setConsentFor(null);
    if (!names) return;
    try {
      await api.installJudge();
      onChanged();
      await request(names);
    } catch (e) {
      setError(String(e));
    }
  }

  async function archive(path: string) {
    setError("");
    try {
      await api.archiveSkill(path);
      onChanged();
    } catch (e) {
      setError(String(e));
    }
  }

  async function cancel(requestId: string) {
    await api.cancelJudgement(requestId);
    setJudgements(await api.pollJudgements());
  }

  const latestFor = (members: string[]) => judgements.find((j) => j.skills.join("|") === members.join("|"));
  const rowsOf = (name: string) => report?.rows.filter((r) => r.invokeName === name) ?? [];

  return (
    <section>
      {error && <p className="error">{error}</p>}
      {consentFor && (
        <div className="panel">
          <p>
            판단을 받으려면 분석용 스킬 하나를 <code>{status.claudeDir}\skills\skill-dashboard-judge</code> 에 설치해야 합니다. 이 스킬은 사용자가
            직접 실행할 때만 동작하며, 결과 파일 하나만 씁니다.
          </p>
          <button onClick={consent}>설치하고 계속</button> <button onClick={() => setConsentFor(null)}>취소</button>
        </div>
      )}
      {manual && (
        <div className="panel">
          <p>
            Claude Code를 자동으로 열지 못했습니다. Claude Code를 한 번 실행해 메시지를 보내면 이후부터 자동으로 열립니다. 지금은 아래 폴더에서
            Claude Code를 열고 명령을 직접 입력해 주세요.
          </p>
          <p>
            폴더: <code>%APPDATA%\SkillDashboard\workspace</code>
          </p>
          <input readOnly value={manual} onFocus={(e) => e.target.select()} />{" "}
          <button onClick={() => navigator.clipboard.writeText(manual).catch(() => {})}>명령 복사</button>
        </div>
      )}
      {groups.length === 0 && <p>설명이 겹치는 스킬 묶음이 없습니다.</p>}
      {groups.map((g) => {
        const j = latestFor(g.members);
        return (
          <article key={g.members.join("|")} className="group">
            <header>
              <strong>유사도 {Math.round(g.maxSimilarity * 100)}%</strong>
              <button disabled={j?.status === "pending"} onClick={() => ask(g.members)}>
                Claude Code로 판단 요청
              </button>
              {j && <span className="badge">{STATUS_LABEL[j.status]}</span>}
              {j?.status === "pending" && <button onClick={() => cancel(j.requestId)}>요청 취소</button>}
            </header>
            {j?.status === "pending" && <p className="note">열린 Claude Code 창에서 Enter를 누르면 판단이 시작됩니다.</p>}
            {j?.status === "invalid" && (
              <p className="error">
                결과 형식이 맞지 않습니다: <code>%APPDATA%\SkillDashboard\workspace\results\{j.requestId}.json</code>
              </p>
            )}
            {j?.result && <p>{j.result.summary}</p>}
            <div className="members">
              {g.members.map((name) => {
                const verdict = j?.result?.skills.find((s) => s.name === name);
                return (
                  <div key={name} className="member">
                    <strong>{name}</strong>
                    {rowsOf(name).map((r) => (
                      <div key={r.locations[0].path}>
                        <div className="desc">{r.description}</div>
                        <div className="note">호출 {r.callsUser + r.callsModel}회</div>
                        {r.locations.map((l) => (
                          <div key={l.path} className="location">
                            <code title={l.path}>{l.path}</code>
                            <button disabled={!l.archivable} onClick={() => archive(l.path)}>
                              보관
                            </button>
                          </div>
                        ))}
                      </div>
                    ))}
                    {verdict && (
                      <p>
                        <span className="badge">{VERDICT_LABEL[verdict.verdict]}</span> {verdict.reason}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </article>
        );
      })}
    </section>
  );
}
```

- [ ] **Step 8: 보관함과 상태 화면**

`src/pages/ArchivePage.tsx`:

```tsx
import { useEffect, useState } from "react";
import { api, day, type ArchiveEntry } from "../api";

interface Props {
  version: number;
  onChanged: () => void;
}

export default function ArchivePage({ version, onChanged }: Props) {
  const [entries, setEntries] = useState<ArchiveEntry[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api.listArchives().then(setEntries, (e) => setError(String(e)));
  }, [version]);

  async function restore(id: string) {
    setError("");
    try {
      await api.restoreArchive(id);
      onChanged();
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <section>
      {error && <p className="error">{error}</p>}
      {entries.length === 0 && <p>보관한 스킬이 없습니다.</p>}
      <table>
        <tbody>
          {entries.map((a) => (
            <tr key={a.id}>
              <td>
                <strong>{a.invokeName}</strong>
              </td>
              <td>
                <code>{a.originalPath}</code>
              </td>
              <td>{day(a.archivedAt)}</td>
              <td>
                <button onClick={() => restore(a.id)}>복원</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
```

`src/pages/StatusPage.tsx`:

```tsx
import { useState } from "react";
import { api, day, type Status } from "../api";

interface Props {
  status: Status;
  busy: boolean;
  onRefresh: () => void;
}

export default function StatusPage({ status, busy, onRefresh }: Props) {
  const [dirs, setDirs] = useState(status.extraDirs.join("\n"));
  const [error, setError] = useState("");

  async function save() {
    setError("");
    try {
      await api.setExtraDirs(dirs.split("\n"));
      onRefresh();
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <section>
      {error && <p className="error">{error}</p>}
      <table>
        <tbody>
          <tr>
            <td>Claude Code 데이터 폴더</td>
            <td>
              <code>{status.claudeDir}</code>
            </td>
          </tr>
          <tr>
            <td>기록 시작일</td>
            <td>{day(status.firstRecord)}</td>
          </tr>
          <tr>
            <td>마지막 수집</td>
            <td>{status.lastIngest ? new Date(status.lastIngest).toLocaleString() : "-"}</td>
          </tr>
          <tr>
            <td>해석하지 못한 기록 줄</td>
            <td>{status.parseErrors}건</td>
          </tr>
          <tr>
            <td>Claude Code 딥링크</td>
            <td>{status.deepLinkRegistered ? "등록됨" : "등록 안 됨 (Claude Code를 한 번 실행하면 등록됩니다)"}</td>
          </tr>
          <tr>
            <td>분석용 스킬</td>
            <td>{status.judgeInstalled ? "설치됨" : "설치 안 됨"}</td>
          </tr>
        </tbody>
      </table>
      {status.ingestFailedFiles > 0 && (
        <p className="error">세션 기록 파일 {status.ingestFailedFiles}개를 읽지 못했습니다. 그 파일의 호출 횟수가 빠져 있을 수 있습니다. 다른 프로그램이 파일을 쓰고 있지 않은지 확인하고 새로 고침하세요.</p>
      )}
      {status.pluginsWarning && <p className="error">플러그인 설치 목록 형식을 읽지 못해 플러그인 스킬을 표시하지 않았습니다.</p>}
      <h3>추가로 스캔할 프로젝트 폴더</h3>
      <p className="note">한 줄에 폴더 하나. 세션 기록에 나온 프로젝트는 자동으로 포함됩니다.</p>
      <textarea rows={5} value={dirs} onChange={(e) => setDirs(e.target.value)} />
      <div>
        <button onClick={save}>저장하고 새로 고침</button>{" "}
        <button disabled={busy} onClick={onRefresh}>
          {busy ? "수집 중…" : "새로 고침"}
        </button>
      </div>
    </section>
  );
}
```

- [ ] **Step 9: 앱 껍데기**

`src/App.tsx` 전체:

```tsx
import { useCallback, useEffect, useState } from "react";
import { api, type Status } from "./api";
import SkillList from "./pages/SkillList";
import Overlaps from "./pages/Overlaps";
import ArchivePage from "./pages/ArchivePage";
import StatusPage from "./pages/StatusPage";
import "./App.css";

type Tab = "skills" | "overlaps" | "archive" | "status";
const TABS: [Tab, string][] = [
  ["skills", "스킬 목록"],
  ["overlaps", "겹침 묶음"],
  ["archive", "보관함"],
  ["status", "상태·설정"],
];

export default function App() {
  const [tab, setTab] = useState<Tab>("skills");
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(true);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      setStatus(await api.refresh());
      setVersion((v) => v + 1);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const changed = useCallback(async () => {
    try {
      setStatus(await api.getStatus());
      setVersion((v) => v + 1);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  if (error && !status) return <main><p className="error">{error}</p></main>;
  if (!status) return <main><p>세션 기록을 읽는 중입니다. 처음 실행할 때는 시간이 걸릴 수 있습니다…</p></main>;
  if (!status.claudeDirFound) {
    return (
      <main>
        <h2>Claude Code 데이터 폴더를 찾지 못했습니다</h2>
        <p>
          찾은 위치: <code>{status.claudeDir}</code>
        </p>
        <p>Claude Code를 설치하고 한 번 실행한 뒤 다시 열어 주세요.</p>
      </main>
    );
  }

  return (
    <main>
      <nav>
        {TABS.map(([key, label]) => (
          <button key={key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
        <button disabled={busy} onClick={refresh}>
          {busy ? "수집 중…" : "새로 고침"}
        </button>
      </nav>
      {error && <p className="error">{error}</p>}
      {tab === "skills" && <SkillList status={status} version={version} onChanged={changed} />}
      {tab === "overlaps" && <Overlaps status={status} version={version} onChanged={changed} />}
      {tab === "archive" && <ArchivePage version={version} onChanged={refresh} />}
      {tab === "status" && <StatusPage status={status} busy={busy} onRefresh={refresh} />}
    </main>
  );
}
```

`src/App.css` 전체:

```css
:root { font-family: "Segoe UI", "Malgun Gothic", sans-serif; font-size: 14px; color: #1f2328; background: #fff; }
main { padding: 16px; }
nav { display: flex; gap: 8px; margin-bottom: 16px; border-bottom: 1px solid #d0d7de; padding-bottom: 8px; }
nav button.active { font-weight: 700; border-color: #0969da; color: #0969da; }
button { padding: 4px 10px; border: 1px solid #d0d7de; border-radius: 6px; background: #f6f8fa; cursor: pointer; }
button:disabled { opacity: 0.5; cursor: not-allowed; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; vertical-align: top; padding: 6px 8px; border-bottom: 1px solid #eaeef2; }
code { font-size: 12px; word-break: break-all; }
textarea, input[readonly] { width: 100%; box-sizing: border-box; font-family: Consolas, monospace; }
.toolbar { display: flex; gap: 16px; align-items: center; margin-bottom: 8px; }
.note { color: #57606a; font-size: 12px; }
.desc { color: #57606a; max-width: 420px; }
.error { color: #cf222e; }
.badge { margin-left: 6px; padding: 1px 6px; border-radius: 10px; background: #ddf4ff; font-size: 12px; }
.location { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
.location code { max-width: 320px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.panel { border: 1px solid #d4a72c; background: #fff8c5; padding: 8px 12px; border-radius: 6px; margin-bottom: 12px; }
.group { border: 1px solid #d0d7de; border-radius: 6px; padding: 12px; margin-bottom: 12px; }
.group header { display: flex; gap: 12px; align-items: center; }
.members { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; margin-top: 8px; }
.member { border-top: 2px solid #eaeef2; padding-top: 6px; }
```

- [ ] **Step 10: 타입 검사, 테스트, 실행 확인**

Run: `pnpm build && pnpm test`
Expected: 타입 오류 없음, 6 passed.

Run: `pnpm tauri dev`
Expected: 창이 열리고 스킬 목록이 표시된다. 탭 4개를 한 번씩 눌러 오류 문구가 없는지 확인한 뒤 창을 닫는다.

- [ ] **Step 11: 커밋**

```bash
git add -A
git commit -m "feat: dashboard screens for skills, overlaps, archive and status"
```

---

### Task 10: 실데이터 대조, 기준값 조정, 설치 파일

**Files:**
- Modify: `src-tauri/src/overlap.rs` (`THRESHOLD` 값, 필요할 때만)
- Create: `README.md`

- [ ] **Step 1: 실데이터 수치 대조**

`pnpm tauri dev`로 실행한 뒤 다른 터미널에서 DB를 직접 확인한다(`sqlite3`가 없으면 화면 수치로 대신 확인).

```powershell
sqlite3 "$env:APPDATA\SkillDashboard\data.db" "SELECT actor, COUNT(*) FROM invocations GROUP BY actor; SELECT source, COUNT(*) FROM skills GROUP BY source; SELECT SUM(parse_errors) FROM ingest_files;"
```

Expected:
- `model` 호출 수가 사전 조사 값 44건 이상(조사 이후 세션만큼 늘어남). 44보다 적으면 수집기 문제이므로 멈추고 원인을 찾는다.
- `plugin` 스킬 수가 348(캐시 전체)보다 뚜렷이 적다.
- 해석 실패 건수가 0 또는 극소수. 수백 건이면 형식 변화를 의심하고 멈춘다.

- [ ] **Step 2: 화면에서 상식 확인**

- 스킬 목록에서 `superpowers:brainstorming`의 호출 수가 1 이상인지
- "호출 0회만" 필터가 동작하는지
- `skill-dashboard-judge`가 목록에 없는지

- [ ] **Step 3: 겹침 기준값 조정**

겹침 묶음 화면을 본다.
- 무관한 스킬이 한 묶음으로 크게 뭉쳐 있으면(묶음 하나에 10개 이상) `THRESHOLD`를 0.05씩 올린다.
- 누가 봐도 겹치는 쌍(`exec-report` / `tone-rewrite` / `report-mail` 류)이 안 묶이면 0.05씩 내린다.
- 값을 바꾼 뒤 `cargo test --manifest-path src-tauri/Cargo.toml overlap`이 통과하는지 확인한다. 실패하면 테스트의 예시 문장을 새 기준에 맞게 고친다.
- 최종 값과 그때 묶음 수를 커밋 메시지에 적는다.

- [ ] **Step 4: 보관·복원 실제 확인**

테스트용 스킬로만 한다(사용자의 실제 스킬로 하지 않는다).

```powershell
$probe = "$env:USERPROFILE\.claude\skills\zz-sd-e2e"
New-Item -ItemType Directory -Force $probe | Out-Null
Set-Content -Path "$probe\SKILL.md" -Encoding utf8 -Value "---`nname: zz-sd-e2e`ndescription: Skill Dashboard end-to-end probe.`ndisable-model-invocation: true`n---`nprobe"
```

화면에서 새로 고침 → `zz-sd-e2e` 보관 → 폴더가 사라졌는지 확인 → 보관함에서 복원 → 폴더와 SKILL.md가 돌아왔는지 확인 → `Remove-Item -Recurse -Force $probe`.

- [ ] **Step 5: 딥링크 왕복 확인 (사용자와 함께)**

겹침 묶음 하나에서 "Claude Code로 판단 요청" → 설치 동의 → Claude Code 창이 열리고 명령이 채워졌는지 → 사용자가 Enter → 결과가 화면에 표시되는지. 이 확인으로 생긴 세션이 스킬 목록 통계에 잡히지 않는지도 새로 고침 후 확인한다.

- [ ] **Step 6: README 작성**

`README.md`:

```markdown
# Skill Dashboard

Claude Code 사용자의 PC에 있는 스킬 목록과 호출 빈도를 보여주고, 안 쓰는 스킬과 겹치는 스킬을 되돌릴 수 있게 보관하는 Windows 프로그램.

- 설계: `docs/superpowers/specs/2026-12-11-skill-dashboard-design.md`
- 네트워크 통신 없음. 데이터는 `%APPDATA%\SkillDashboard\`에만 저장.
- 프로그램은 Claude를 직접 호출하지 않는다. 겹침 판단은 `claude-cli://` 딥링크로 사용자의 Claude Code를 열어 사용자가 직접 실행한다.

## 개발

    pnpm install
    pnpm tauri dev

## 테스트

    cargo test --manifest-path src-tauri/Cargo.toml
    pnpm test

## 설치 파일 만들기

    pnpm tauri build

결과물: `src-tauri/target/release/bundle/nsis/`의 `*-setup.exe`. 코드 서명이 없어 설치 시 Windows SmartScreen 경고가 표시된다.
```

- [ ] **Step 7: 설치 파일 빌드와 설치 확인**

Run: `pnpm tauri build`
Expected: `src-tauri/target/release/bundle/nsis/` 아래에 `*-setup.exe` 하나.

사용자에게 설치 파일 실행 → 설치 → 시작 메뉴에서 실행 → 스킬 목록 표시 확인 → Windows "앱 및 기능"에서 제거까지 확인을 요청한다.

- [ ] **Step 8: 전체 테스트 후 커밋**

Run: `cargo test --manifest-path src-tauri/Cargo.toml && pnpm test`
Expected: 전부 통과.

```bash
git add -A
git commit -m "chore: tune overlap threshold on real data and add README"
```

---

## 스펙 대응표

| 스펙 절 | Task |
|---|---|
| 4.1 스킬 스캐너 | 2 |
| 4.2 세션 기록 수집기 | 3 (집계·이름 연결은 4) |
| 4.3 겹침 후보 계산 | 5, 10(기준값) |
| 4.4 보관·복원 | 6 |
| 4.5 분석 연결 | 7, 8(`request_judgement`), 9(동의 창·명령 복사) |
| 5 저장 구조 | 1 |
| 6 화면 | 9 |
| 7 오류 처리 | 2(플러그인 목록), 3(해석 실패), 6(파일 작업), 7(결과 형식), 9(데이터 폴더 없음) |
| 8 테스트 | 각 Task, 10(실데이터·수동) |
| 9 구현 첫 단계 확인 | 0 |
