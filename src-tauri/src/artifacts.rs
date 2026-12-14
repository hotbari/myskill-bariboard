use crate::paths::{INTENT_SKILL, JUDGE_SKILL};
use anyhow::{bail, Result};
use chrono::DateTime;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;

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

/// 사용자가 슬래시로 부른 이름이 스킬 목록에 있을 때만 현재 스킬로 삼는다(`/model` 같은 내장 명령은 무시).
pub fn note_known_skill(conn: &Connection, session: &str, name: &str, ts: &str) -> Result<()> {
    let known: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM skills WHERE invoke_name=?1)", [name], |r| r.get(0))?;
    if known {
        note_skill(conn, session, name, ts)?;
    }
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

/// 이 경로가 결과물로 기록된 것인지(DB 조회만 한다. 잠금을 짧게 쥐도록 파일 시스템은 건드리지 않는다).
pub fn is_recorded(conn: &Connection, path: &str) -> Result<bool> {
    Ok(conn.query_row("SELECT EXISTS(SELECT 1 FROM artifact_events WHERE path=?1)", [path], |r| r.get(0))?)
}

/// 탐색기에서 연다. 파일이 있으면 선택한 상태로, 없으면 상위 폴더를 연다. 기록된 경로인지는 호출한 쪽이 `is_recorded`로 먼저 확인한다.
pub fn reveal(path: &str) -> Result<()> {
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
    fn only_recorded_paths_are_recognised() {
        let conn = db::open_in_memory().unwrap();
        put(&conn, "a", "write", "C:\\p\\x.md", "2026-12-01T10:00:00.000Z", "1");
        assert!(is_recorded(&conn, "C:\\p\\x.md").unwrap());
        assert!(!is_recorded(&conn, "C:\\Windows\\System32\\cmd.exe").unwrap());
    }

    #[test]
    fn reveal_needs_no_database_and_reports_when_neither_file_nor_folder_exists() {
        // 파일 시스템 확인은 DB 잠금 밖에서 하므로 reveal은 연결을 받지 않는다.
        let tmp = tempfile::tempdir().unwrap();
        let missing = tmp.path().join("없는 폴더").join("x.md");
        let err = reveal(&missing.to_string_lossy()).unwrap_err();
        assert!(err.to_string().contains("모두 없습니다"), "{err}");
    }
}
