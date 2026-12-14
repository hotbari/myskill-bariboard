# 스킬 결과물 모아보기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 세션 기록의 `Write`·`Edit` 호출을 "직전에 불린 스킬"에 귀속해 저장하고, "결과물" 화면에서 Write와 Edit을 구분해 보여 준다.

**Architecture:** Rust 수집기(`ingest.rs`)가 줄 단위로 읽다가 `Skill` 호출이면 세션별 "현재 스킬" 상태(`artifact_state`)를 갱신하고, `Write`/`Edit` 호출이면 규칙(60분 창, 제외 경로, 서브에이전트 제외)을 통과한 것만 `artifact_events`에 넣는다. 새 모듈 `artifacts.rs`가 귀속·목록·탐색기 열기를 맡고, Tauri 명령 2개와 React 화면 1개가 이를 보여 준다. 새 패키지와 새 외부 통신은 없다.

**Tech Stack:** Tauri 2, Rust(rusqlite, chrono, serde_json — 모두 기존 의존성), React 19 + TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-12-14-skill-artifacts-design.md` (사용자 승인 완료)

## Global Constraints

- 새 Cargo·npm 패키지를 추가하지 않는다. 오픈소스 고지(`THIRD_PARTY_NOTICES.txt`)가 바뀌면 안 된다(`pnpm notices:check` 통과).
- 새 외부 통신 없음. 파일 내용은 저장하지 않는다. 파일을 여는 동작은 만들지 않는다(탐색기 위치 보기, 경로 복사만).
- 귀속 규칙(스펙 §4): `Write`→`write`, `Edit`→`edit`. 직전 `Skill` 호출의 스킬에 붙이고, 다음 `Skill` 호출이 나오면 바뀐다. 스킬 호출 전 쓰기, 기준 시각보다 앞선 쓰기, 기준 시각에서 **3600초 초과**(60분 정각 포함, 60분 1초는 제외) 쓰기, 절대 경로가 아닌 경로, 경로 조각에 `.claude`가 있거나 `\appdata\local\temp\`가 들어 있는 경로(대소문자 무시)는 모으지 않는다.
- 분석용 스킬(`JUDGE_SKILL`, `INTENT_SKILL`) 호출은 현재 스킬을 지운다(그 뒤 쓰기는 어느 스킬에도 붙지 않는다).
- 서브에이전트 기록(`"isSidechain":true`)의 `Skill`·`Write`·`Edit`은 결과물 귀속에서 제외한다. 기존 호출 횟수 집계는 바꾸지 않는다.
- `ingest()`의 반환값(호출 기록 추가 수)과 기존 시험의 기대값은 바뀌면 안 된다. 결과물 추가 건수는 그 값에 더하지 않는다.
- 사용권(EULA) 3(2)에 저장 항목을 더한다. 법률 검토를 받은 문서가 아니라는 점은 그대로다.
- Rust는 Windows 전용이다(`std::os::windows`, `explorer.exe`). 화면 문구·주석은 한국어.
- cargo는 PowerShell에서 `cmd /c 'call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul && cd /d C:\Users\user\Desktop\Project\myskilldashboard\src-tauri && cargo <인자>'` 형태로만 실행한다(이하 `CARGO <인자>`로 줄여 쓴다).
- 커밋 작성자는 noreply 주소 그대로(이미 설정됨). 커밋 메시지 끝에 `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. 푸시·병합은 사용자 지시 전에 하지 않는다. 설치 파일은 만들지 않는다.

## 스펙과 다르게 정한 것 (실행 전에 읽을 것)

- **Ruling A:** 스펙 §3은 "기존 수집기가 서브에이전트 기록을 구분하는 방식을 따른다"고 썼지만, 읽어 보니 기존 수집기는 구분하지 않는다(`Head`에 해당 필드가 없다). 이 PC의 기록에서 서브에이전트 파일의 줄은 `"isSidechain":true`, 메인 세션 파일은 `false`임을 확인했다. 그래서 `Head`에 `isSidechain`을 더해 사용한다. 호출 횟수 집계는 그대로 둔다. Task 5에서 스펙 문구를 고친다.
- **Ruling B:** 수집기는 파일을 읽은 위치(`read_offset`)부터 이어 읽으므로, 세션의 "현재 스킬"을 메모리에만 두면 다음 수집에서 사라진다. 스펙 §5에 없던 표 `artifact_state(session_id, invoke_name, base_ts)`를 더한다. 백필(과거 다시 읽기) 때는 이 표도 비운다. 그렇지 않으면 과거 줄이 파일 끝 시점의 상태와 비교되어 버려진다. Task 5에서 스펙에 반영한다.
- **Ruling C:** 파일 존재 확인은 DB 잠금(`Mutex`)을 쥔 채 하지 않는다(네트워크 경로가 느릴 수 있어 다른 명령이 막힌다). `list_rows`(잠금 안)와 `fill_exists`(잠금 밖)로 나눈다.

## Review Focus

1. 같은 파일에 Write와 Edit이 섞이면 한 줄에 두 배지가 나온다. (Task 3 `list_rows`, Task 4 배지 시험)
2. 한 파일이 여러 스킬 아래에서 쓰이면 스킬마다 별도 줄이다. (Task 3)
3. 결과물이 많아도(30줄) 25개씩 나뉜다. (Task 4)
4. 존재 확인이 DB 잠금 밖에서 일어난다(`list_rows`는 `exists:false`를 돌려주고 `fill_exists`만 채운다). (Task 3)
5. 백필은 한 번만 일어나고, 과거 줄이 이전 실행의 "현재 스킬"에 영향받지 않는다. (Task 2)
6. 경로에 공백·쉼표·한글이 있어도 탐색기 인자가 올바르게 인용된다. (Task 3)
7. `file_path`가 문자열이 아니거나 없는 호출은 오류 없이 무시된다. (Task 2)

---

### Task 1: 저장 표와 귀속 규칙 (`artifacts.rs` 핵심)

**Files:**
- Modify: `src-tauri/src/db.rs` (SCHEMA에 표 2개 추가)
- Create: `src-tauri/src/artifacts.rs`
- Modify: `src-tauri/src/lib.rs` (`pub mod artifacts;`)
- Test: `src-tauri/src/artifacts.rs`의 `mod tests`

**Interfaces:**
- Consumes: `crate::paths::{JUDGE_SKILL, INTENT_SKILL}`, `crate::db`.
- Produces (Task 2·3이 쓴다):
  - `pub const WINDOW_SECS: i64 = 3600;`
  - `pub fn path_key(path: &str) -> String`
  - `pub fn is_excluded_path(path: &str) -> bool` (절대 경로가 아니어도 true)
  - `pub fn note_skill(conn: &Connection, session: &str, name: &str, ts: &str) -> Result<()>`
  - `pub fn record_write(conn: &Connection, kind: &str, path: &str, ts: &str, session: &str, cwd: &str, source_id: &str) -> Result<usize>` (kind는 `"write"` 또는 `"edit"`, 저장하면 1, 아니면 0)

- [ ] **Step 0: 브랜치 만들기**

```bash
cd /c/Users/user/Desktop/Project/myskilldashboard && git checkout -b feat/skill-artifacts && git status -sb | head -2
```
Expected: `## feat/skill-artifacts`

- [ ] **Step 1: 시험 작성 (RED)** — `src-tauri/src/artifacts.rs`를 새로 만들고 아래 전체를 넣는다(구현은 아직 없고 시험만 있어 컴파일이 실패한다).

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn events(conn: &Connection) -> Vec<(String, String, String)> {
        let mut st = conn.prepare("SELECT invoke_name, kind, path FROM artifact_events ORDER BY id").unwrap();
        st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap().map(|r| r.unwrap()).collect()
    }

    #[test]
    fn new_tables_exist_in_a_fresh_database() {
        let conn = db::open_in_memory().unwrap();
        conn.query_row("SELECT COUNT(*) FROM artifact_events", [], |r| r.get::<_, i64>(0)).unwrap();
        conn.query_row("SELECT COUNT(*) FROM artifact_state", [], |r| r.get::<_, i64>(0)).unwrap();
    }

    #[test]
    fn path_key_ignores_slash_direction_case_and_trailing_slash() {
        assert_eq!(path_key("C:/Work/Doc.md"), path_key("c:\\work\\doc.MD"));
        assert_eq!(path_key("C:\\work\\"), "c:\\work");
    }

    #[test]
    fn excluded_paths() {
        assert!(is_excluded_path("docs/a.md"));
        assert!(is_excluded_path("a.md"));
        assert!(is_excluded_path("C:\\Users\\u\\.claude\\plans\\x.md"));
        assert!(is_excluded_path("C:/Users/u/.CLAUDE/x.md"));
        assert!(is_excluded_path("C:\\Users\\u\\AppData\\Local\\Temp\\claude\\x.txt"));
        assert!(!is_excluded_path("C:\\Users\\u\\Desktop\\보고서 초안.md"));
        assert!(!is_excluded_path("C:\\proj\\.claude-notes\\x.md"));
        assert!(!is_excluded_path("\\\\server\\share\\x.md"));
    }

    #[test]
    fn write_after_a_skill_is_attributed_to_it() {
        let conn = db::open_in_memory().unwrap();
        note_skill(&conn, "s1", "deep", "2026-12-01T10:00:00.000Z").unwrap();
        assert_eq!(record_write(&conn, "write", "C:\\p\\a.md", "2026-12-01T10:05:00.000Z", "s1", "C:\\p", "t1").unwrap(), 1);
        assert_eq!(record_write(&conn, "edit", "C:\\p\\a.md", "2026-12-01T10:06:00.000Z", "s1", "C:\\p", "t2").unwrap(), 1);
        assert_eq!(events(&conn), vec![("deep".into(), "write".into(), "C:\\p\\a.md".into()), ("deep".into(), "edit".into(), "C:\\p\\a.md".into())]);
    }

    #[test]
    fn next_skill_takes_over() {
        let conn = db::open_in_memory().unwrap();
        note_skill(&conn, "s1", "a", "2026-12-01T10:00:00.000Z").unwrap();
        note_skill(&conn, "s1", "b", "2026-12-01T10:10:00.000Z").unwrap();
        record_write(&conn, "write", "C:\\p\\x.md", "2026-12-01T10:11:00.000Z", "s1", "", "t1").unwrap();
        assert_eq!(events(&conn)[0].0, "b");
    }

    #[test]
    fn no_skill_yet_or_write_before_the_skill_is_ignored() {
        let conn = db::open_in_memory().unwrap();
        assert_eq!(record_write(&conn, "write", "C:\\p\\x.md", "2026-12-01T09:00:00.000Z", "s1", "", "t0").unwrap(), 0);
        note_skill(&conn, "s1", "a", "2026-12-01T10:00:00.000Z").unwrap();
        assert_eq!(record_write(&conn, "write", "C:\\p\\x.md", "2026-12-01T09:59:59.000Z", "s1", "", "t1").unwrap(), 0);
        assert!(events(&conn).is_empty());
    }

    #[test]
    fn window_is_inclusive_at_sixty_minutes_and_exclusive_one_second_later() {
        let conn = db::open_in_memory().unwrap();
        note_skill(&conn, "s1", "a", "2026-12-01T10:00:00.000Z").unwrap();
        assert_eq!(record_write(&conn, "write", "C:\\p\\in.md", "2026-12-01T11:00:00.000Z", "s1", "", "t1").unwrap(), 1);
        assert_eq!(record_write(&conn, "write", "C:\\p\\out.md", "2026-12-01T11:00:01.000Z", "s1", "", "t2").unwrap(), 0);
    }

    #[test]
    fn excluded_paths_and_unknown_kinds_are_not_stored() {
        let conn = db::open_in_memory().unwrap();
        note_skill(&conn, "s1", "a", "2026-12-01T10:00:00.000Z").unwrap();
        for (i, p) in ["C:\\Users\\u\\.claude\\x.md", "C:\\Users\\u\\AppData\\Local\\Temp\\x", "rel/x.md"].iter().enumerate() {
            assert_eq!(record_write(&conn, "write", p, "2026-12-01T10:01:00.000Z", "s1", "", &format!("e{i}")).unwrap(), 0);
        }
        assert_eq!(record_write(&conn, "read", "C:\\p\\x.md", "2026-12-01T10:01:00.000Z", "s1", "", "k").unwrap(), 0);
        assert!(events(&conn).is_empty());
    }

    #[test]
    fn same_tool_call_is_stored_once() {
        let conn = db::open_in_memory().unwrap();
        note_skill(&conn, "s1", "a", "2026-12-01T10:00:00.000Z").unwrap();
        assert_eq!(record_write(&conn, "write", "C:\\p\\x.md", "2026-12-01T10:01:00.000Z", "s1", "", "t1").unwrap(), 1);
        assert_eq!(record_write(&conn, "write", "C:\\p\\x.md", "2026-12-01T10:01:00.000Z", "s1", "", "t1").unwrap(), 0);
    }

    #[test]
    fn analysis_skills_clear_the_current_skill() {
        let conn = db::open_in_memory().unwrap();
        note_skill(&conn, "s1", "a", "2026-12-01T10:00:00.000Z").unwrap();
        note_skill(&conn, "s1", crate::paths::JUDGE_SKILL, "2026-12-01T10:02:00.000Z").unwrap();
        assert_eq!(record_write(&conn, "write", "C:\\p\\x.md", "2026-12-01T10:03:00.000Z", "s1", "", "t1").unwrap(), 0);
    }

    #[test]
    fn an_older_skill_record_does_not_replace_a_newer_one() {
        let conn = db::open_in_memory().unwrap();
        note_skill(&conn, "s1", "newer", "2026-12-01T10:30:00.000Z").unwrap();
        note_skill(&conn, "s1", "older", "2026-12-01T10:00:00.000Z").unwrap();
        record_write(&conn, "write", "C:\\p\\x.md", "2026-12-01T10:31:00.000Z", "s1", "", "t1").unwrap();
        assert_eq!(events(&conn)[0].0, "newer");
    }
}
```

- [ ] **Step 2: 시험이 실패하는지 확인**

`lib.rs`에 `pub mod artifacts;`를 `pub mod archive;` 다음 줄에 넣는다. 그다음 실행:

Run: `CARGO test artifacts`
Expected: 컴파일 실패(`path_key`, `note_skill` 등을 찾을 수 없음). 이는 구현이 없어서 나는 실패다.

- [ ] **Step 3: 표 추가** — `src-tauri/src/db.rs`의 `SCHEMA` 문자열에서 `CREATE TABLE IF NOT EXISTS settings(...)` 줄 바로 아래(`";` 앞)에 추가:

```sql
CREATE TABLE IF NOT EXISTS artifact_events(
  id INTEGER PRIMARY KEY,
  invoke_name TEXT NOT NULL,
  path TEXT NOT NULL,
  path_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  ts TEXT NOT NULL,
  session_id TEXT NOT NULL,
  cwd TEXT NOT NULL,
  source_id TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_artifact_events_group ON artifact_events(invoke_name, path_key);
CREATE TABLE IF NOT EXISTS artifact_state(
  session_id TEXT PRIMARY KEY,
  invoke_name TEXT NOT NULL,
  base_ts TEXT NOT NULL
);
```

- [ ] **Step 4: 구현** — `artifacts.rs` 맨 위(시험 모듈 앞)에 넣는다.

```rust
use crate::paths::{INTENT_SKILL, JUDGE_SKILL};
use anyhow::Result;
use chrono::DateTime;
use rusqlite::{params, Connection, OptionalExtension};

/// 스킬 호출 뒤 이 시간(초)을 넘긴 쓰기는 그 스킬의 결과물로 보지 않는다(60분).
pub const WINDOW_SECS: i64 = 3600;

/// 같은 파일을 하나로 묶는 키. 역슬래시로 통일하고 소문자로 만들며 끝의 구분자를 뗀다.
pub fn path_key(path: &str) -> String {
    path.replace('/', "\\").trim_end_matches('\\').to_lowercase()
}

/// 절대 경로(드라이브 또는 UNC)가 아니거나, 경로 조각에 `.claude`가 있거나, 임시 폴더 안이면 true.
pub fn is_excluded_path(path: &str) -> bool {
    let p = path.replace('/', "\\");
    let b = p.as_bytes();
    let drive = b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'\\';
    if !(drive || p.starts_with("\\\\")) {
        return true;
    }
    let lower = p.to_lowercase();
    lower.split('\\').any(|c| c == ".claude") || lower.contains("\\appdata\\local\\temp\\")
}

/// 세션의 "현재 스킬"을 갱신한다. 더 오래된 호출은 새 것을 덮지 않는다. 분석용 스킬은 현재 스킬을 지운다.
pub fn note_skill(conn: &Connection, session: &str, name: &str, ts: &str) -> Result<()> {
    if session.is_empty() || ts.is_empty() {
        return Ok(());
    }
    if name == JUDGE_SKILL || name == INTENT_SKILL {
        conn.execute("DELETE FROM artifact_state WHERE session_id=?1", [session])?;
        return Ok(());
    }
    conn.execute(
        "INSERT INTO artifact_state(session_id,invoke_name,base_ts) VALUES(?1,?2,?3)
         ON CONFLICT(session_id) DO UPDATE SET invoke_name=excluded.invoke_name, base_ts=excluded.base_ts
         WHERE excluded.base_ts >= artifact_state.base_ts",
        params![session, name, ts],
    )?;
    Ok(())
}

/// 쓰기 한 건을 규칙에 따라 현재 스킬에 붙여 저장한다. 저장했으면 1, 아니면 0.
pub fn record_write(conn: &Connection, kind: &str, path: &str, ts: &str, session: &str, cwd: &str, source_id: &str) -> Result<usize> {
    if (kind != "write" && kind != "edit") || ts.is_empty() || session.is_empty() || is_excluded_path(path) {
        return Ok(0);
    }
    let state: Option<(String, String)> = conn
        .query_row("SELECT invoke_name, base_ts FROM artifact_state WHERE session_id=?1", [session], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()?;
    let Some((name, base)) = state else { return Ok(0) };
    let (Ok(t), Ok(b)) = (DateTime::parse_from_rfc3339(ts), DateTime::parse_from_rfc3339(&base)) else {
        return Ok(0);
    };
    let secs = (t - b).num_seconds();
    if secs < 0 || secs > WINDOW_SECS {
        return Ok(0);
    }
    Ok(conn.execute(
        "INSERT OR IGNORE INTO artifact_events(invoke_name,path,path_key,kind,ts,session_id,cwd,source_id) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
        params![name, path, path_key(path), kind, ts, session, cwd, source_id],
    )?)
}
```

- [ ] **Step 5: 시험 통과 확인**

Run: `CARGO test artifacts`
Expected: `artifacts::tests::` 시험 11개 통과.

- [ ] **Step 6: 전체 Rust 시험 확인**

Run: `CARGO test`
Expected: 기존 128개 + 새 11개 = 139개 통과, 1개 무시.

- [ ] **Step 7: 커밋**

```bash
cd /c/Users/user/Desktop/Project/myskilldashboard && git add src-tauri/src/artifacts.rs src-tauri/src/db.rs src-tauri/src/lib.rs && git commit -q -m "feat: artifact tables and attribution rules (Write/Edit after a skill call)

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: 수집기 연결과 백필

**Files:**
- Modify: `src-tauri/src/ingest.rs` (`Head`, `process_line`, `ingest`, 시험)
- Test: `src-tauri/src/ingest.rs`의 `mod tests`

**Interfaces:**
- Consumes: Task 1의 `artifacts::{note_skill, record_write}`.
- Produces: `ingest::ingest`가 `artifact_events`·`artifact_state`를 채운다. 설정 키 `artifacts_backfill_done`(값 `"1"`). `ingest`·`ingest_file`의 시그니처와 반환값(호출 기록 추가 수)은 그대로다.

- [ ] **Step 1: 시험 작성 (RED)** — `ingest.rs`의 `mod tests` 안, 기존 `rows` 함수 아래에 도우미와 시험을 추가한다.

```rust
    fn tool_call(id: &str, name: &str, input: serde_json::Value, ts: &str, sidechain: bool) -> String {
        json!({"type":"assistant","isSidechain":sidechain,"timestamp":ts,"sessionId":"s1","cwd":"C:\\proj","uuid":format!("u-{id}"),
               "message":{"content":[{"type":"tool_use","id":id,"name":name,"input":input}]}})
        .to_string()
    }

    fn write_line(id: &str, path: &str, ts: &str) -> String {
        tool_call(id, "Write", json!({"file_path":path,"content":"x"}), ts, false)
    }

    fn edit_line(id: &str, path: &str, ts: &str) -> String {
        // 실제 기록처럼 file_path보다 replace_all이 앞에 오는 키 순서를 흉내 낸다.
        tool_call(id, "Edit", json!({"replace_all":false,"file_path":path,"old_string":"a","new_string":"b"}), ts, false)
    }

    fn artifact_rows(conn: &rusqlite::Connection) -> Vec<(String, String, String)> {
        let mut st = conn.prepare("SELECT invoke_name, kind, path FROM artifact_events ORDER BY id").unwrap();
        st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap().map(|r| r.unwrap()).collect()
    }

    #[test]
    fn writes_and_edits_follow_the_latest_skill() {
        let (_t, file, ws, conn) = setup();
        append(
            &file,
            &format!(
                "{}\n{}\n{}\n{}\n{}\n",
                model_call("k1", "a", "2026-12-01T10:00:00.000Z", "C:\\proj"),
                write_line("w1", "C:\\proj\\보고서 초안.md", "2026-12-01T10:05:00.000Z"),
                edit_line("e1", "C:\\proj\\보고서 초안.md", "2026-12-01T10:06:00.000Z"),
                model_call("k2", "b", "2026-12-01T10:10:00.000Z", "C:\\proj"),
                write_line("w2", "C:\\proj\\x.md", "2026-12-01T10:11:00.000Z"),
            ),
        );
        assert_eq!(ingest_file(&conn, &file, &ws).unwrap(), 2); // 호출 기록 2건만 센다
        assert_eq!(
            artifact_rows(&conn),
            vec![
                ("a".into(), "write".into(), "C:\\proj\\보고서 초안.md".into()),
                ("a".into(), "edit".into(), "C:\\proj\\보고서 초안.md".into()),
                ("b".into(), "write".into(), "C:\\proj\\x.md".into()),
            ]
        );
    }

    #[test]
    fn writes_before_any_skill_are_ignored() {
        let (_t, file, ws, conn) = setup();
        append(&file, &format!("{}\n{}\n", write_line("w0", "C:\\proj\\x.md", "2026-12-01T09:00:00.000Z"), model_call("k1", "a", "2026-12-01T10:00:00.000Z", "C:\\proj")));
        ingest_file(&conn, &file, &ws).unwrap();
        assert!(artifact_rows(&conn).is_empty());
    }

    #[test]
    fn subagent_records_neither_set_the_skill_nor_count_as_writes() {
        let (_t, file, ws, conn) = setup();
        let sidechain_skill = json!({"type":"assistant","isSidechain":true,"timestamp":"2026-12-01T10:01:00.000Z","sessionId":"s1","cwd":"C:\\proj","uuid":"u-sc",
            "message":{"content":[{"type":"tool_use","id":"ks","name":"Skill","input":{"skill":"sub-skill"}}]}}).to_string();
        append(
            &file,
            &format!(
                "{}\n{}\n{}\n{}\n",
                model_call("k1", "main-skill", "2026-12-01T10:00:00.000Z", "C:\\proj"),
                sidechain_skill,
                tool_call("ws", "Write", json!({"file_path":"C:\\proj\\sub.md"}), "2026-12-01T10:02:00.000Z", true),
                write_line("wm", "C:\\proj\\main.md", "2026-12-01T10:03:00.000Z"),
            ),
        );
        ingest_file(&conn, &file, &ws).unwrap();
        assert_eq!(artifact_rows(&conn), vec![("main-skill".into(), "write".into(), "C:\\proj\\main.md".into())]);
        assert_eq!(rows(&conn).len(), 2); // 서브에이전트의 Skill 호출은 기존처럼 호출 횟수에 들어간다
    }

    #[test]
    fn current_skill_survives_an_incremental_read() {
        let (_t, file, ws, conn) = setup();
        append(&file, &format!("{}\n", model_call("k1", "a", "2026-12-01T10:00:00.000Z", "C:\\proj")));
        ingest_file(&conn, &file, &ws).unwrap();
        append(&file, &format!("{}\n", write_line("w1", "C:\\proj\\x.md", "2026-12-01T10:05:00.000Z")));
        ingest_file(&conn, &file, &ws).unwrap();
        assert_eq!(artifact_rows(&conn).len(), 1);
    }

    #[test]
    fn same_write_in_two_files_is_stored_once() {
        let (tmp, file, ws, conn) = setup();
        let text = format!("{}\n{}\n", model_call("k1", "a", "2026-12-01T10:00:00.000Z", "C:\\proj"), write_line("w1", "C:\\proj\\x.md", "2026-12-01T10:05:00.000Z"));
        append(&file, &text);
        let copy = tmp.path().join("resumed.jsonl");
        append(&copy, &text);
        ingest_file(&conn, &file, &ws).unwrap();
        ingest_file(&conn, &copy, &ws).unwrap();
        assert_eq!(artifact_rows(&conn).len(), 1);
    }

    #[test]
    fn missing_or_non_string_file_path_is_ignored_without_error() {
        let (_t, file, ws, conn) = setup();
        append(
            &file,
            &format!(
                "{}\n{}\n{}\n{}\n",
                model_call("k1", "a", "2026-12-01T10:00:00.000Z", "C:\\proj"),
                tool_call("w1", "Write", json!({"content":"x"}), "2026-12-01T10:01:00.000Z", false),
                tool_call("w2", "Write", json!({"file_path":42}), "2026-12-01T10:02:00.000Z", false),
                tool_call("w3", "Edit", json!({"file_path":null}), "2026-12-01T10:03:00.000Z", false),
            ),
        );
        ingest_file(&conn, &file, &ws).unwrap();
        assert!(artifact_rows(&conn).is_empty());
        let errors: i64 = conn.query_row("SELECT parse_errors FROM ingest_files", [], |r| r.get(0)).unwrap();
        assert_eq!(errors, 0);
    }

    fn project_with(paths_root: &Paths, text: &str) {
        let proj = paths_root.claude_dir.join("projects").join("C--proj");
        fs::create_dir_all(&proj).unwrap();
        fs::write(proj.join("s1.jsonl"), text).unwrap();
    }

    #[test]
    fn first_ingest_rereads_old_files_once_without_double_counting_calls() {
        let tmp = tempfile::tempdir().unwrap();
        let paths = Paths { claude_dir: tmp.path().join(".claude"), data_dir: tmp.path().join("data") };
        let text = format!("{}\n{}\n", model_call("k1", "a", "2026-12-01T10:00:00.000Z", "C:\\proj"), write_line("w1", "C:\\proj\\x.md", "2026-12-01T10:05:00.000Z"));
        project_with(&paths, &text);
        let mut conn = db::open_in_memory().unwrap();

        // 이전 버전이 이미 이 파일을 끝까지 읽은 상태를 만든다(결과물 수집 기능이 없던 때).
        let file = paths.claude_dir.join("projects").join("C--proj").join("s1.jsonl");
        let size = fs::metadata(&file).unwrap().len() as i64;
        conn.execute("INSERT INTO ingest_files(path,read_offset,size,parse_errors) VALUES(?1,?2,?2,0)", params![file.to_string_lossy().to_string(), size]).unwrap();
        conn.execute("INSERT INTO invocations(invoke_name,ts,session_id,cwd,actor,source_id) VALUES('a','2026-12-01T10:00:00.000Z','s1','C:\\proj','model','k1')", []).unwrap();
        // 이전 실행이 남긴 낡은 "현재 스킬"이 과거 줄 판정에 새어 들면 안 된다.
        conn.execute("INSERT INTO artifact_state(session_id,invoke_name,base_ts) VALUES('s1','stale','2026-12-31T00:00:00.000Z')", []).unwrap();

        assert_eq!(ingest(&mut conn, &paths).unwrap(), 0); // 호출 기록은 이미 있어 새로 늘지 않는다
        assert_eq!(artifact_rows(&conn), vec![("a".into(), "write".into(), "C:\\proj\\x.md".into())]);
        let calls: i64 = conn.query_row("SELECT COUNT(*) FROM invocations", [], |r| r.get(0)).unwrap();
        assert_eq!(calls, 1);
        assert_eq!(db::get_setting(&conn, "artifacts_backfill_done").unwrap().as_deref(), Some("1"));

        // 두 번째 수집은 다시 읽지 않는다: 지운 행이 되살아나지 않는다.
        conn.execute("DELETE FROM artifact_events", []).unwrap();
        ingest(&mut conn, &paths).unwrap();
        assert!(artifact_rows(&conn).is_empty());
    }
```

- [ ] **Step 2: 시험이 실패하는지 확인**

Run: `CARGO test ingest::tests`
Expected: 새 시험 중 `writes_and_edits_follow_the_latest_skill`, `current_skill_survives_an_incremental_read`, `first_ingest_rereads_old_files_once_without_double_counting_calls` 등이 FAIL(`artifact_rows`가 비어 있음). 기존 시험은 통과.

- [ ] **Step 3: 구현** — `ingest.rs`에서 세 곳을 고친다.

(1) 맨 위 `use`에 `crate::artifacts` 추가:

```rust
use crate::artifacts;
use crate::db;
```

(2) `Head`에 필드 추가(`is_meta` 아래):

```rust
    #[serde(rename = "isSidechain")]
    is_sidechain: Option<bool>,
```

(3) `process_line`의 `Skill` 분기(88~99줄)를 통째로 아래로 바꾼다. `else if kind == "user"` 분기는 그대로 둔다.

```rust
    if kind == "assistant" && (text.contains("\"Skill\"") || text.contains("\"name\":\"Write\"") || text.contains("\"name\":\"Edit\"")) {
        let Ok(v) = serde_json::from_str::<Value>(text) else {
            ctx.errors += 1;
            return Ok(());
        };
        let main_thread = head.is_sidechain != Some(true);
        for item in v["message"]["content"].as_array().map(|a| a.as_slice()).unwrap_or(&[]) {
            if item["type"] != "tool_use" {
                continue;
            }
            let Some(id) = item["id"].as_str() else { continue };
            match item["name"].as_str() {
                Some("Skill") => {
                    if let Some(skill) = item["input"]["skill"].as_str() {
                        ctx.added += insert(conn, skill, ts, session, cwd, "model", id)?;
                        if main_thread {
                            artifacts::note_skill(conn, session, skill, ts)?;
                        }
                    }
                }
                Some(tool @ ("Write" | "Edit")) if main_thread => {
                    if let Some(path) = item["input"]["file_path"].as_str() {
                        artifacts::record_write(conn, &tool.to_lowercase(), path, ts, session, cwd, id)?;
                    }
                }
                _ => {}
            }
        }
    } else if kind == "user" && head.is_meta != Some(true) && text.contains("<command-name>") {
```
(마지막 줄은 기존 `else if` 줄이다. 그 아래 본문은 건드리지 않는다.)

(4) `ingest()`에서 백필 추가. `let tx = conn.transaction()?;` 바로 아래에:

```rust
    // 결과물 수집이 생기기 전에 끝까지 읽은 파일을 한 번 처음부터 다시 읽는다. 낡은 "현재 스킬"도 함께 비운다.
    if db::get_setting(&tx, "artifacts_backfill_done")?.is_none() {
        tx.execute("DELETE FROM ingest_files", [])?;
        tx.execute("DELETE FROM artifact_state", [])?;
    }
```
그리고 `db::set_setting(&tx, "last_ingest", ...)?;` 바로 아래에:

```rust
    db::set_setting(&tx, "artifacts_backfill_done", "1")?;
```

- [ ] **Step 4: 시험 통과 확인**

Run: `CARGO test ingest::tests`
Expected: 기존 ingest 시험과 새 시험 7개 모두 통과.

- [ ] **Step 5: 전체 Rust 시험**

Run: `CARGO test`
Expected: 전부 통과(이전 139개 + 새 7개 = 146개, 무시 1개). 실패가 있으면 이름을 보고한다.

- [ ] **Step 6: 커밋**

```bash
cd /c/Users/user/Desktop/Project/myskilldashboard && git add src-tauri/src/ingest.rs && git commit -q -m "feat: collect Write/Edit after skill calls during ingest, with one-time backfill

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: 목록·탐색기 열기와 Tauri 명령

**Files:**
- Modify: `src-tauri/src/artifacts.rs` (목록, 탐색기 열기 추가)
- Modify: `src-tauri/src/commands.rs` (명령 2개)
- Modify: `src-tauri/src/lib.rs` (핸들러 등록)
- Test: `artifacts.rs`의 `mod tests`

**Interfaces:**
- Consumes: Task 1의 표와 `path_key`.
- Produces:
  - `pub struct ArtifactRow { invoke_name: String, path: String, file_name: String, folder: String, writes: i64, edits: i64, last_ts: String, exists: bool }` (`Serialize`, camelCase)
  - `pub fn list_rows(conn: &Connection) -> Result<Vec<ArtifactRow>>` (`exists`는 항상 `false`)
  - `pub fn fill_exists(rows: &mut [ArtifactRow])`
  - `pub fn reveal_arg(path: &str, is_file: bool) -> String`
  - `pub fn reveal(conn: &Connection, path: &str) -> Result<()>`
  - Tauri 명령 `list_artifacts() -> Vec<ArtifactRow>`, `reveal_artifact(path: String) -> ()`

- [ ] **Step 1: 시험 작성 (RED)** — `artifacts.rs`의 `mod tests` 안 마지막에 추가:

```rust
    fn put(conn: &Connection, skill: &str, kind: &str, path: &str, ts: &str, id: &str) {
        conn.execute(
            "INSERT INTO artifact_events(invoke_name,path,path_key,kind,ts,session_id,cwd,source_id) VALUES(?1,?2,?3,?4,?5,'s1','',?6)",
            params![skill, path, path_key(path), kind, ts, id],
        )
        .unwrap();
    }

    #[test]
    fn list_separates_write_and_edit_counts_and_merges_the_same_file() {
        let conn = db::open_in_memory().unwrap();
        put(&conn, "a", "write", "C:\\Work\\Doc.md", "2026-12-01T10:00:00.000Z", "1");
        put(&conn, "a", "edit", "c:/work/doc.md", "2026-12-01T10:05:00.000Z", "2");
        put(&conn, "a", "edit", "C:\\work\\DOC.md", "2026-12-01T10:06:00.000Z", "3");
        let rows = list_rows(&conn).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!((rows[0].writes, rows[0].edits), (1, 2));
        assert_eq!(rows[0].last_ts, "2026-12-01T10:06:00.000Z");
        assert_eq!(rows[0].path, "C:\\work\\DOC.md"); // 가장 최근 기록의 표기를 보여 준다
        assert_eq!((rows[0].file_name.as_str(), rows[0].folder.as_str()), ("DOC.md", "C:\\work"));
    }

    #[test]
    fn the_same_file_under_two_skills_is_two_rows_newest_first() {
        let conn = db::open_in_memory().unwrap();
        put(&conn, "a", "write", "C:\\p\\x.md", "2026-12-01T10:00:00.000Z", "1");
        put(&conn, "b", "edit", "C:\\p\\x.md", "2026-12-02T10:00:00.000Z", "2");
        let rows = list_rows(&conn).unwrap();
        assert_eq!(rows.iter().map(|r| r.invoke_name.as_str()).collect::<Vec<_>>(), vec!["b", "a"]);
        assert_eq!((rows[0].writes, rows[0].edits, rows[1].writes, rows[1].edits), (0, 1, 1, 0));
    }

    #[test]
    fn existence_is_checked_outside_the_query() {
        let tmp = tempfile::tempdir().unwrap();
        let real = tmp.path().join("있는 파일.md");
        std::fs::write(&real, "x").unwrap();
        let conn = db::open_in_memory().unwrap();
        put(&conn, "a", "write", &real.to_string_lossy(), "2026-12-01T10:00:00.000Z", "1");
        put(&conn, "a", "write", &tmp.path().join("없는 파일.md").to_string_lossy(), "2026-12-01T09:00:00.000Z", "2");
        let mut rows = list_rows(&conn).unwrap();
        assert!(rows.iter().all(|r| !r.exists), "list_rows는 파일 시스템을 건드리지 않는다");
        fill_exists(&mut rows);
        assert_eq!(rows.iter().map(|r| r.exists).collect::<Vec<_>>(), vec![true, false]);
    }

    #[test]
    fn reveal_argument_quotes_paths_with_spaces_and_commas() {
        assert_eq!(reveal_arg("C:/내 문서/a, b.md", true), "/select,\"C:\\내 문서\\a, b.md\"");
        assert_eq!(reveal_arg("C:/내 문서", false), "\"C:\\내 문서\"");
    }

    #[test]
    fn reveal_refuses_paths_that_were_never_recorded() {
        let conn = db::open_in_memory().unwrap();
        let err = reveal(&conn, "C:\\Windows\\System32\\cmd.exe").unwrap_err();
        assert!(err.to_string().contains("기록에 없는"), "{err}");
    }
```
또한 `mod tests` 맨 위 `use super::*;` 아래에 `use rusqlite::params;`가 이미 상위에서 들어오므로 추가 필요 없다(`super::*`가 `params`를 포함).

- [ ] **Step 2: 시험이 실패하는지 확인**

Run: `CARGO test artifacts`
Expected: 컴파일 실패(`list_rows`, `fill_exists`, `reveal_arg`, `reveal` 없음).

- [ ] **Step 3: 구현** — `artifacts.rs` 시험 모듈 앞에 추가하고, 파일 맨 위 `use` 블록을 아래처럼 바꾼다.

`use` 블록(기존 `use` 줄들을 이것으로 교체):

```rust
use crate::paths::{INTENT_SKILL, JUDGE_SKILL};
use anyhow::{bail, Result};
use chrono::DateTime;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;
```

추가 코드:

```rust
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactRow {
    pub invoke_name: String,
    pub path: String,
    pub file_name: String,
    pub folder: String,
    pub writes: i64,
    pub edits: i64,
    pub last_ts: String,
    pub exists: bool,
}

fn split_path(path: &str) -> (String, String) {
    let n = path.replace('/', "\\");
    match n.rsplit_once('\\') {
        Some((dir, file)) => (file.to_string(), dir.to_string()),
        None => (n, String::new()),
    }
}

/// 스킬·파일 단위로 묶은 목록(최근 순). `exists`는 항상 false이며 `fill_exists`가 채운다(DB 잠금 밖에서 하려고 나눴다).
pub fn list_rows(conn: &Connection) -> Result<Vec<ArtifactRow>> {
    let mut st = conn.prepare(
        "SELECT e.invoke_name,
                (SELECT p.path FROM artifact_events p WHERE p.invoke_name=e.invoke_name AND p.path_key=e.path_key ORDER BY p.ts DESC, p.id DESC LIMIT 1),
                SUM(e.kind='write'), SUM(e.kind='edit'), MAX(e.ts)
         FROM artifact_events e GROUP BY e.invoke_name, e.path_key
         ORDER BY MAX(e.ts) DESC, e.invoke_name",
    )?;
    let rows = st
        .query_map([], |r| {
            let path: String = r.get(1)?;
            let (file_name, folder) = split_path(&path);
            Ok(ArtifactRow { invoke_name: r.get(0)?, path, file_name, folder, writes: r.get(2)?, edits: r.get(3)?, last_ts: r.get(4)?, exists: false })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

pub fn fill_exists(rows: &mut [ArtifactRow]) {
    for r in rows {
        r.exists = Path::new(&r.path).is_file();
    }
}

/// 탐색기에 넘길 인자 한 개. 공백·쉼표가 있어도 한 덩어리가 되도록 직접 따옴표를 붙인다.
pub fn reveal_arg(path: &str, is_file: bool) -> String {
    let p = path.replace('/', "\\");
    if is_file { format!("/select,\"{p}\"") } else { format!("\"{p}\"") }
}

/// 기록된 경로만 연다. 파일이 있으면 탐색기에서 선택한 상태로, 없으면 상위 폴더를 연다.
pub fn reveal(conn: &Connection, path: &str) -> Result<()> {
    let known: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM artifact_events WHERE path=?1)", [path], |r| r.get(0))?;
    if !known {
        bail!("기록에 없는 경로입니다");
    }
    let p = Path::new(path);
    let arg = if p.is_file() {
        reveal_arg(path, true)
    } else if let Some(dir) = p.parent().filter(|d| d.is_dir()) {
        reveal_arg(&dir.to_string_lossy(), false)
    } else {
        bail!("파일과 폴더가 모두 없습니다");
    };
    // 탐색기는 정상 동작에도 종료 코드 1을 돌려줄 수 있어 결과를 기다리지 않는다.
    Command::new("explorer.exe").raw_arg(arg).spawn()?;
    Ok(())
}
```

`commands.rs`: 맨 위 `use crate::{...}`에 `artifacts`를 더해 `use crate::{archive, artifacts, bridge, db, ingest, intent, overlap, scanner, stats, AppState};`로 바꾸고, `poll_intent_analyses` 함수 아래(`#[cfg(test)]` 위)에 추가:

```rust
#[tauri::command(async)]
pub fn list_artifacts(state: State<'_, AppState>) -> Result<Vec<artifacts::ArtifactRow>, String> {
    // 파일 존재 확인은 느릴 수 있어(네트워크 경로) DB 잠금을 놓은 뒤에 한다.
    let mut rows = {
        let conn = state.db.lock().unwrap();
        text(artifacts::list_rows(&conn))?
    };
    artifacts::fill_exists(&mut rows);
    Ok(rows)
}

#[tauri::command(async)]
pub fn reveal_artifact(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let conn = state.db.lock().unwrap();
    text(artifacts::reveal(&conn, &path))
}
```

`lib.rs`: `generate_handler![...]` 목록 끝(`commands::poll_intent_analyses,` 아래)에 추가:

```rust
            commands::list_artifacts,
            commands::reveal_artifact,
```

- [ ] **Step 4: 시험 통과 확인**

Run: `CARGO test artifacts`
Expected: artifacts 시험 16개 통과(Task 1의 11개 + 5개).

- [ ] **Step 5: 전체 Rust 시험과 컴파일 확인**

Run: `CARGO test`
Expected: 전부 통과(151개, 무시 1개). 컴파일 경고가 새로 생기면 보고한다.

- [ ] **Step 6: 커밋**

```bash
cd /c/Users/user/Desktop/Project/myskilldashboard && git add src-tauri/src && git commit -q -m "feat: list_artifacts and reveal_artifact commands (existence checked outside the DB lock)

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: "결과물" 화면

**Files:**
- Modify: `src/api.ts` (타입과 호출 2개)
- Modify: `src/ui/icons.tsx` (`IconFolder`, `IconCopy`, `IconFile`)
- Create: `src/pages/ArtifactsPage.tsx`
- Modify: `src/App.tsx` (탭 추가)
- Modify: `src/styles/base.css` (배지 스타일)
- Test: `src/pages/ArtifactsPage.test.tsx`, `src/App.test.tsx`

**Interfaces:**
- Consumes: Task 3 명령(`list_artifacts`, `reveal_artifact`)의 camelCase 응답.
- Produces: `api.listArtifacts(): Promise<ArtifactRow[]>`, `api.revealArtifact(path: string): Promise<void>`, `export interface ArtifactRow`(필드는 Rust와 동일), 컴포넌트 `ArtifactsPage({ version }: { version: number })`, 앱 탭 `artifacts`("결과물").

- [ ] **Step 1: 시험 작성 (RED)** — `src/pages/ArtifactsPage.test.tsx`:

```tsx
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ArtifactRow } from "../api";

const listArtifacts = vi.fn();
const revealArtifact = vi.fn();
vi.mock("../api", async (original) => {
  const actual = await original<typeof import("../api")>();
  return { ...actual, api: { ...actual.api, listArtifacts: () => listArtifacts(), revealArtifact: (p: string) => revealArtifact(p) } };
});

import ArtifactsPage from "./ArtifactsPage";
import { ToastProvider } from "../ui/Toast";

const row = (over: Partial<ArtifactRow> = {}): ArtifactRow => ({
  invokeName: "deep", path: "C:\\work\\a.md", fileName: "a.md", folder: "C:\\work",
  writes: 1, edits: 0, lastTs: "2026-12-10T01:00:00.000Z", exists: true, ...over,
});
const view = () => render(<ToastProvider><ArtifactsPage version={0} /></ToastProvider>);
const rowOf = (name: string) => screen.getByText(name).closest("[role=row]") as HTMLElement;

beforeEach(() => {
  listArtifacts.mockReset().mockResolvedValue([]);
  revealArtifact.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

test("shows an empty state when nothing was collected", async () => {
  view();
  expect(await screen.findByText("아직 모인 결과물이 없습니다")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});

test("shows Write and Edit counts as separate badges and hides a zero count", async () => {
  listArtifacts.mockResolvedValue([row({ fileName: "both.md", writes: 3, edits: 12 }), row({ fileName: "edit-only.md", path: "C:\\work\\e.md", writes: 0, edits: 2 })]);
  view();
  await screen.findByText("both.md");
  const both = within(rowOf("both.md"));
  expect(both.getByText("Write 3")).toBeTruthy();
  expect(both.getByText("Edit 12")).toBeTruthy();
  const editOnly = within(rowOf("edit-only.md"));
  expect(editOnly.getByText("Edit 2")).toBeTruthy();
  expect(editOnly.queryByText(/^Write/)).toBeNull();
});

test("kind filter separates files with Write from Edit-only files", async () => {
  listArtifacts.mockResolvedValue([
    row({ fileName: "a.md", path: "C:\\w\\a.md", writes: 2, edits: 0 }),
    row({ fileName: "b.md", path: "C:\\w\\b.md", writes: 1, edits: 4 }),
    row({ fileName: "c.md", path: "C:\\w\\c.md", writes: 0, edits: 5 }),
  ]);
  view();
  await screen.findByText("a.md");
  fireEvent.click(screen.getByRole("button", { name: /^Write 있음/ }));
  expect(screen.queryByText("c.md")).toBeNull();
  expect(screen.getByText("a.md")).toBeTruthy();
  expect(screen.getByText("b.md")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^Edit만/ }));
  expect(screen.getByText("c.md")).toBeTruthy();
  expect(screen.queryByText("a.md")).toBeNull();
  expect(screen.queryByText("b.md")).toBeNull();
});

test("skill filter and name search narrow the list", async () => {
  listArtifacts.mockResolvedValue([
    row({ invokeName: "deep", fileName: "보고서.md", path: "C:\\w\\보고서.md" }),
    row({ invokeName: "work", fileName: "memo.md", path: "C:\\w\\memo.md" }),
  ]);
  view();
  await screen.findByText("보고서.md");
  fireEvent.change(screen.getByLabelText("스킬"), { target: { value: "work" } });
  expect(screen.queryByText("보고서.md")).toBeNull();
  expect(screen.getByText("memo.md")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("스킬"), { target: { value: "" } });
  fireEvent.change(screen.getByLabelText("파일 이름·폴더 검색"), { target: { value: "보고" } });
  expect(screen.getByText("보고서.md")).toBeTruthy();
  expect(screen.queryByText("memo.md")).toBeNull();
});

test("marks files that no longer exist", async () => {
  listArtifacts.mockResolvedValue([row({ fileName: "gone.md", exists: false }), row({ fileName: "here.md", path: "C:\\work\\h.md", exists: true })]);
  view();
  await screen.findByText("gone.md");
  expect(within(rowOf("gone.md")).getByText("삭제됨")).toBeTruthy();
  expect(within(rowOf("here.md")).getByText("있음")).toBeTruthy();
});

test("reveal button asks the backend to open the recorded path and reports a failure", async () => {
  listArtifacts.mockResolvedValue([row()]);
  view();
  fireEvent.click(await screen.findByRole("button", { name: "a.md 위치 보기" }));
  await vi.waitFor(() => expect(revealArtifact).toHaveBeenCalledWith("C:\\work\\a.md"));
  revealArtifact.mockRejectedValue("파일과 폴더가 모두 없습니다");
  fireEvent.click(screen.getByRole("button", { name: "a.md 위치 보기" }));
  expect(await screen.findByText(/위치를 열지 못했습니다: 파일과 폴더가 모두 없습니다/)).toBeTruthy();
});

test("copy button copies the full path, and says so when copying is unavailable", async () => {
  listArtifacts.mockResolvedValue([row()]);
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  view();
  fireEvent.click(await screen.findByRole("button", { name: "a.md 경로 복사" }));
  await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("C:\\work\\a.md"));
  expect(await screen.findByText("경로를 복사했습니다")).toBeTruthy();
  writeText.mockRejectedValue(new Error("denied"));
  fireEvent.click(screen.getByRole("button", { name: "a.md 경로 복사" }));
  expect(await screen.findByText(/경로를 복사하지 못했습니다/)).toBeTruthy();
});

test("pages 25 files at a time", async () => {
  listArtifacts.mockResolvedValue(Array.from({ length: 30 }, (_, i) => row({ fileName: `f-${String(i + 1).padStart(2, "0")}.md`, path: `C:\\work\\f${i}.md` })));
  view();
  expect(await screen.findByText("표시 1–25 / 30개")).toBeTruthy();
  expect(screen.queryByText("f-26.md")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "2쪽" }));
  expect(screen.getByText("f-26.md")).toBeTruthy();
});

test("explains that attribution is an estimate and what Write and Edit mean", async () => {
  listArtifacts.mockResolvedValue([row()]);
  view();
  await screen.findByText("a.md");
  expect(screen.getByText(/추정한 것/)).toBeTruthy();
  expect(screen.getByText(/Write는 파일을 새로 쓴 것/)).toBeTruthy();
});
```

`src/App.test.tsx`의 api 모의 객체에 `listArtifacts: async () => [],` 한 줄을 `listArchives: async () => [],` 아래에 추가하고, 파일 끝에 시험을 추가:

```tsx
test("results screen is reachable from the icon rail", async () => {
  render(<App />);
  await screen.findByRole("heading", { name: "스킬 목록" });
  const rail = within(screen.getByRole("navigation", { name: "화면" }));
  fireEvent.click(rail.getByRole("button", { name: "결과물" }));
  expect(await screen.findByRole("heading", { name: "결과물" })).toBeTruthy();
});
```

- [ ] **Step 2: 시험이 실패하는지 확인**

Run: `pnpm test src/pages/ArtifactsPage.test.tsx src/App.test.tsx`
Expected: `ArtifactsPage`를 불러올 수 없어 실패, App 시험은 "결과물" 버튼 없음으로 실패.

- [ ] **Step 3: API와 아이콘** 

`src/api.ts`: `IntentAnalysis` 인터페이스 아래에 추가:

```ts
export interface ArtifactRow {
  invokeName: string;
  path: string;
  fileName: string;
  folder: string;
  writes: number;
  edits: number;
  lastTs: string;
  exists: boolean;
}
```
`api` 객체의 `pollIntentAnalyses` 줄 아래에 추가:

```ts
  listArtifacts: () => invoke<ArtifactRow[]>("list_artifacts"),
  revealArtifact: (path: string) => invoke<void>("reveal_artifact", { path }),
```

`src/ui/icons.tsx`: `IconFolderPlus` 정의 바로 아래에 추가:

```tsx
export const IconFolder = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </Svg>
);

export const IconCopy = (p: IconProps) => (
  <Svg {...p}>
    <rect x={9} y={9} width={11} height={11} rx={2} />
    <path d="M5 15V6a2 2 0 0 1 2-2h9" />
  </Svg>
);

export const IconFile = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM14 3v5h5" />
  </Svg>
);
```

- [ ] **Step 4: 화면 구현** — `src/pages/ArtifactsPage.tsx`:

```tsx
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { api, day, type ArtifactRow } from "../api";
import { IconCopy, IconFolder, IconSearch, Mascot } from "../ui/icons";
import Pager from "../ui/Pager";
import { useToast } from "../ui/Toast";

const PAGE_SIZE = 25;
const COLS = { "--cols": "minmax(140px, 1.2fr) minmax(0, 1.6fr) minmax(110px, 0.9fr) 150px 96px 72px 72px" } as CSSProperties;

type Kind = "all" | "write" | "edit";
const KIND_TABS: [Kind, string][] = [
  ["all", "전체"],
  ["write", "Write 있음"],
  ["edit", "Edit만"],
];

const inKind = (r: ArtifactRow, kind: Kind) => kind === "all" || (kind === "write" ? r.writes > 0 : r.writes === 0 && r.edits > 0);

export default function ArtifactsPage({ version }: { version: number }) {
  const toast = useToast();
  const [entries, setEntries] = useState<ArtifactRow[] | null>(null);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [skill, setSkill] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    let live = true;
    api.listArtifacts().then((a) => live && setEntries(a), (e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [version]);

  const all = entries ?? [];
  const skills = useMemo(() => [...new Set(all.map((r) => r.invokeName))].sort(), [all]);
  const counts = useMemo(() => Object.fromEntries(KIND_TABS.map(([k]) => [k, all.filter((r) => inKind(r, k)).length])) as Record<Kind, number>, [all]);
  const q = query.trim().toLowerCase();
  const shownRows = all.filter((r) => inKind(r, kind) && (!skill || r.invokeName === skill) && (!q || `${r.fileName} ${r.folder}`.toLowerCase().includes(q)));
  const count = shownRows.length;
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const current = Math.min(page, pages);
  const first = (current - 1) * PAGE_SIZE;
  const shown = shownRows.slice(first, first + PAGE_SIZE);

  async function reveal(r: ArtifactRow) {
    try {
      await api.revealArtifact(r.path);
    } catch (e) {
      toast.show(`위치를 열지 못했습니다: ${String(e)}`, { kind: "error" });
    }
  }

  async function copy(r: ArtifactRow) {
    try {
      await navigator.clipboard.writeText(r.path);
      toast.show("경로를 복사했습니다");
    } catch {
      toast.show("경로를 복사하지 못했습니다", { kind: "error" });
    }
  }

  const reset = (fn: () => void) => () => {
    fn();
    setPage(1);
  };

  return (
    <section>
      <div className="page-head">
        <h2>결과물</h2>
        {entries && <span className="note">파일 {all.length}개</span>}
      </div>
      <p className="note">스킬을 부른 뒤 60분 안에 쓰거나 고친 파일을 추정한 것입니다. 스킬과 무관한 파일이 섞일 수 있습니다.</p>
      <p className="note">Write는 파일을 새로 쓴 것(기존 파일을 덮어쓴 경우 포함)이고, Edit은 기존 파일의 일부를 고친 것입니다.</p>
      {error && <p className="error">{error}</p>}
      {entries && all.length === 0 && (
        <div className="empty">
          <Mascot mood="sleepy" size={56} />
          <strong>아직 모인 결과물이 없습니다</strong>
          <span>스킬을 쓴 뒤 Claude Code가 파일을 쓰거나 고치면 새로 고침 때 여기에 모입니다.</span>
        </div>
      )}
      {entries && all.length > 0 && (
        <>
          <div className="filter-row">
            <div className="tabs" role="group" aria-label="종류">
              {KIND_TABS.map(([key, label]) => (
                <button key={key} className="tab" aria-pressed={kind === key} onClick={reset(() => setKind(key))}>
                  {label} <span className="tab-count">{counts[key]}</span>
                </button>
              ))}
            </div>
            <div className="search">
              <IconSearch size={16} />
              <input
                type="search"
                aria-label="파일 이름·폴더 검색"
                placeholder="파일 이름·폴더 검색"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>
          <div className="toolbar">
            <label>
              스킬{" "}
              <select
                aria-label="스킬"
                value={skill}
                onChange={(e) => {
                  setSkill(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">전체 스킬</option>
                {skills.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {count === 0 ? (
            <div className="empty">
              <Mascot mood="oops" size={56} />
              <strong>조건에 맞는 결과물이 없습니다</strong>
              <span>검색어나 필터를 바꿔 보세요.</span>
            </div>
          ) : (
            <>
              <div className="dtable" style={COLS} role="table" aria-label="결과물" aria-rowcount={count + 1}>
                <div className="dhead" role="row">
                  <div role="columnheader">파일</div>
                  <div role="columnheader">폴더</div>
                  <div role="columnheader">스킬</div>
                  <div role="columnheader">종류</div>
                  <div role="columnheader">마지막</div>
                  <div role="columnheader">상태</div>
                  <div role="columnheader">
                    <span className="sr-only">동작</span>
                  </div>
                </div>
                <div role="rowgroup">
                  {shown.map((r) => (
                    <div key={`${r.invokeName}|${r.path}`} className="drow static" role="row">
                      <div role="cell" className="c-name" title={r.path}>
                        <strong>{r.fileName}</strong>
                      </div>
                      <div role="cell" title={r.folder}>
                        <code>{r.folder}</code>
                      </div>
                      <div role="cell">{r.invokeName}</div>
                      <div role="cell">
                        {r.writes > 0 && <span className="kind kind-write">Write {r.writes}</span>}
                        {r.edits > 0 && <span className="kind kind-edit">Edit {r.edits}</span>}
                      </div>
                      <div role="cell" className="nowrap">
                        {day(r.lastTs)}
                      </div>
                      <div role="cell" className={r.exists ? "nowrap" : "nowrap gone"}>
                        {r.exists ? "있음" : "삭제됨"}
                      </div>
                      <div role="cell" className="c-actions">
                        <button className="icon-act" aria-label={`${r.fileName} 위치 보기`} title="탐색기에서 위치 보기" onClick={() => reveal(r)}>
                          <IconFolder size={18} />
                        </button>
                        <button className="icon-act" aria-label={`${r.fileName} 경로 복사`} title="경로 복사" onClick={() => copy(r)}>
                          <IconCopy size={18} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="table-foot">
                <span className="note">
                  표시 {first + 1}–{first + shown.length} / {count}개
                </span>
                <Pager page={current} total={pages} onPage={setPage} />
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
```

COLS는 열 7개(파일·폴더·스킬·종류·마지막·상태·동작)에 맞췄다. 동작 칸은 아이콘 2개라 72px로 부족하면 CSS 수정 단계에서 넓힌다.

- [ ] **Step 5: 앱에 탭 연결** — `src/App.tsx`:

import 줄 `import ArchivePage from "./pages/ArchivePage";` 아래에 `import ArtifactsPage from "./pages/ArtifactsPage";`, 아이콘 import에 `IconFile` 추가:
`import { IconArchive, IconFile, IconLayers, IconList, IconMonitor, IconMoon, IconRefresh, IconSliders, IconSun } from "./ui/icons";`

`type Tab`을 `type Tab = "skills" | "overlaps" | "artifacts" | "archive" | "status";`로, `TABS`에 `["overlaps", ...]` 다음 줄로 추가:

```tsx
  ["artifacts", "결과물", IconFile],
```
`main` 안 `overlaps` 줄 아래에 추가:

```tsx
            {tab === "artifacts" && <ArtifactsPage version={version} />}
```

- [ ] **Step 6: 스타일** — `src/styles/base.css` 맨 끝에 추가:

```css
.kind {
  display: inline-block;
  margin-right: 4px;
  padding: 1px 8px;
  border: 1px solid var(--border-control);
  border-radius: 999px;
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  color: var(--text);
  white-space: nowrap;
}
.kind-write {
  background: var(--accent-soft);
}
.kind-edit {
  background: var(--surface-2);
}
.gone {
  color: var(--text-muted);
}
```

- [ ] **Step 7: 시험 통과 확인**

Run: `pnpm test src/pages/ArtifactsPage.test.tsx src/App.test.tsx`
Expected: ArtifactsPage 9개와 App 시험(기존 + 새 1개) 모두 통과.

- [ ] **Step 8: 전체 화면 시험과 빌드**

Run: `pnpm test` 그리고 `pnpm build`
Expected: 전부 통과(기존 80개 + 새 10개 = 90개), 타입 오류 없음.

- [ ] **Step 9: 커밋**

```bash
cd /c/Users/user/Desktop/Project/myskilldashboard && git add src && git commit -q -m "feat: results screen showing Write and Edit separately per skill and file

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: 문서, 사용권, 스펙 정정, 실제 데이터 확인

**Files:**
- Modify: `docs/legal/EULA.ko.txt` (3(1), 3(2))
- Modify: `src/release-config.test.ts` (사용권 시험 1개 추가)
- Modify: `docs/design/design-system.md`, `README.md`, `docs/superpowers/specs/2026-12-14-skill-artifacts-design.md`
- Modify: `src-tauri/src/ingest.rs` (`#[ignore]` 시험 1개 추가)

**Interfaces:**
- Consumes: Task 1~4 전체.
- Produces: 없음(문서·확인).

- [ ] **Step 1: 사용권 시험 작성 (RED)** — `src/release-config.test.ts`의 `EULA names the provider...` 시험 아래에 추가:

```ts
test("EULA discloses that written file paths are stored and contents are not", () => {
  expect(eula).toContain("쓰거나 고친 파일의 경로");
  expect(eula).toContain("파일 내용은 저장하지 않습니다");
});
```
Run: `pnpm test src/release-config.test.ts`
Expected: 새 시험 FAIL.

- [ ] **Step 2: 사용권 고치기** — `docs/legal/EULA.ko.txt`에서 3(2)의 문장 `세션 기록 속 대화 내용은 이 데이터베이스에 저장하지 않습니다.` 바로 뒤에 다음 문장을 끼워 넣는다(앞뒤 문장은 그대로).

`또한 스킬을 호출한 뒤 Claude Code가 쓰거나 고친 파일의 경로, 시각, 세션 식별자, 작업 폴더가 "결과물" 화면을 위해 저장됩니다. 파일 내용은 저장하지 않습니다.`

3(1)의 `세션 기록은 읽기만 하며 수정하지 않습니다.` 앞에 다음 문장을 넣는다.

`세션 기록에서 파일을 쓰거나 고친 호출(Write, Edit)의 경로도 읽습니다.`

Run: `pnpm test src/release-config.test.ts`
Expected: 통과(EULA의 기존 필수 문구 시험도 통과).

- [ ] **Step 3: 실제 데이터 확인용 시험(무시됨) 추가** — `ingest.rs`의 `mod tests` 끝에:

```rust
    /// 이 PC의 실제 세션 기록으로 결과물 수집 결과를 본다. 읽기 전용이며 기본으로는 실행되지 않는다.
    /// 실행: cargo test real_data_probe -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_data_probe() {
        let home = std::env::var("USERPROFILE").unwrap();
        let tmp = tempfile::tempdir().unwrap();
        let paths = Paths { claude_dir: PathBuf::from(home).join(".claude"), data_dir: tmp.path().join("data") };
        let mut conn = db::open_in_memory().unwrap();
        ingest(&mut conn, &paths).unwrap();
        let (w, e, files, skills): (i64, i64, i64, i64) = conn
            .query_row(
                "SELECT COALESCE(SUM(kind='write'),0), COALESCE(SUM(kind='edit'),0), COUNT(DISTINCT path_key), COUNT(DISTINCT invoke_name) FROM artifact_events",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        println!("write={w} edit={e} distinct_files={files} skills={skills}");
        let mut st = conn.prepare("SELECT invoke_name, COUNT(*) c FROM artifact_events GROUP BY invoke_name ORDER BY c DESC LIMIT 8").unwrap();
        for r in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))).unwrap() {
            let (n, c) = r.unwrap();
            println!("  {n}: {c}");
        }
        let mut st = conn.prepare("SELECT invoke_name, kind, path FROM artifact_events ORDER BY ts DESC LIMIT 10").unwrap();
        for r in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))).unwrap() {
            let (n, k, p) = r.unwrap();
            println!("  sample: {n} {k} {p}");
        }
    }
```

Run: `CARGO test real_data_probe -- --ignored --nocapture`
Expected: 건수와 표본이 출력된다. 출력된 숫자(`write`, `edit`, 파일 수, 스킬 수)와 표본 10줄에서 스킬과 무관해 보이는 파일이 몇 개인지를 보고서에 그대로 적는다. 값을 추정해 채우지 않는다. 실행이 실패하면 오류 그대로 보고한다.

- [ ] **Step 4: 문서 갱신**

`README.md`의 `### 의도·개선 분석` 단락 끝(`## 개발` 위)에 추가:

```markdown
### 결과물 모아보기

"결과물" 화면은 스킬을 부른 뒤 60분 안에 Claude Code가 쓴 파일(Write)과 고친 파일(Edit)을 스킬별로 모아 보여 줍니다. 세션 기록의 도구 호출 순서로 추정한 것이라 스킬과 무관한 파일이 섞일 수 있습니다. 앱은 파일 경로와 시각만 저장하고 파일 내용은 저장하지 않으며, 파일을 열거나 옮기지 않고 탐색기에서 위치만 보여 줍니다. 서브에이전트가 쓴 파일은 포함하지 않습니다.
```

`docs/design/design-system.md`의 `## 아이콘` 절 앞 적당한 곳(마지막 화면 설명 뒤)에 한 단락 추가:

```markdown
- 결과물 화면: 스킬·파일 단위 표(보관함과 같은 `drow static`). 종류는 `Write n`·`Edit m` 알약 배지를 따로 두고 0이면 숨긴다(색에 더해 글자로도 구분). 필터는 종류 탭(전체 / Write 있음 / Edit만), 스킬 선택, 파일 이름·폴더 검색. 동작은 탐색기 위치 보기와 경로 복사 아이콘뿐이다.
```

스펙 정정(`docs/superpowers/specs/2026-12-14-skill-artifacts-design.md`):
- §3 제외 항목의 `서브에이전트가 쓴 파일. 기존 수집기가 서브에이전트 기록을 구분하는 방식을 그대로 따르고, 구분되는 기록은 제외한다(4단계 주제).`를 `서브에이전트가 쓴 파일. 기록의 isSidechain 값이 true인 줄은 귀속에서 제외한다(이 PC 기록에서 서브에이전트 파일은 true, 메인 세션 파일은 false임을 확인). 기존 수집기는 서브에이전트를 구분하지 않으며 호출 횟수 집계는 바꾸지 않는다(4단계 주제).`로 바꾼다.
- §5의 표 설명 끝에 추가: `- 세션의 "현재 스킬"은 수집기가 파일을 이어 읽는 동안 유지돼야 하므로 표 artifact_state(session_id, invoke_name, base_ts)에 둔다. 백필 때 이 표도 비운다.`
- 상태 줄을 `상태: 구현 중 (계획: docs/superpowers/plans/2026-12-14-skill-artifacts-v1.md)`로 바꾼다.

- [ ] **Step 5: 전체 확인**

Run: `pnpm test` 그리고 `pnpm build` 그리고 `CARGO test` 그리고 `pnpm check:release`
Expected: 모두 통과(`pnpm notices:check` 포함 — 오픈소스 고지가 바뀌지 않아야 한다). 하나라도 실패하면 이름과 출력을 보고한다.

- [ ] **Step 6: 커밋**

```bash
cd /c/Users/user/Desktop/Project/myskilldashboard && git add -A docs README.md src src-tauri/src && git commit -q -m "docs: EULA, README, design notes and spec corrections for the results screen

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 7: 실제 창 확인 (커밋 안 함, 보고용)**

`pnpm tauri dev`를 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`와 함께 띄우고, 크롬 디버그 프로토콜(`http://127.0.0.1:9222/json`의 `webSocketDebuggerUrl`)로 "결과물" 화면으로 이동해 다음을 확인한다: ① 표 행 수와 배지 텍스트, ② 콘솔·로그에 CSP 위반 없음, ③ 좁은 폭(창 너비 900px 미만)에서 열이 깨지지 않는지 `Page.captureScreenshot`로 캡처해 본다, ④ "위치 보기"를 누르면 탐색기가 열리는지는 사용자 확인으로 남긴다(제가 PC 창을 조작하지 않는다). 확인 뒤 개발 서버와 앱을 종료한다. 확인하지 못한 항목은 그대로 보고한다.
