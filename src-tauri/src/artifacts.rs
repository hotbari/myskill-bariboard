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
