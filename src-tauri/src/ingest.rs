use crate::artifacts;
use crate::db;
use crate::paths::{Paths, INTENT_SKILL, JUDGE_SKILL};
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
    #[serde(rename = "isSidechain")]
    is_sidechain: Option<bool>,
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
    if name == JUDGE_SKILL || name == INTENT_SKILL || ts.is_empty() {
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
                if head.is_sidechain != Some(true) {
                    artifacts::note_known_skill(conn, session, &name, ts)?;
                }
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
    // 결과물 수집이 생기기 전에 끝까지 읽은 파일을 한 번 처음부터 다시 읽는다. 낡은 "현재 스킬"도 함께 비운다.
    let first_run = db::get_setting(&tx, "last_ingest")?.is_none();
    if db::get_setting(&tx, "artifacts_backfill_done")?.is_none() {
        tx.execute("DELETE FROM ingest_files", [])?;
        tx.execute("DELETE FROM artifact_state", [])?;
    }
    let mut added = 0;
    let mut failed = 0;
    for entry in WalkDir::new(&root).into_iter().filter_map(|e| e.ok()) {
        if entry.file_type().is_file() && entry.path().extension().map_or(false, |x| x == "jsonl") {
            match ingest_file(&tx, entry.path(), &workspace) {
                Ok(n) => added += n,
                Err(_) => failed += 1,
            }
        }
    }
    db::set_setting(&tx, "ingest_failed_files", &failed.to_string())?;
    db::set_setting(&tx, "last_ingest", &db::now_iso())?;
    // 사용자가 슬래시로 부른 스킬은 스킬 목록(스캔 결과)으로 판별한다. 앱을 처음 여는 새로 고침은 스캔보다 먼저라 목록이 비어 있으므로,
    // 그때는 백필을 끝난 것으로 치지 않고 다음 새로 고침에서 다시 읽는다(스킬이 하나도 없는 사용자도 두 번째에는 끝난다).
    let skills_known: i64 = tx.query_row("SELECT COUNT(*) FROM skills", [], |r| r.get(0))?;
    if !(first_run && skills_known == 0) {
        db::set_setting(&tx, "artifacts_backfill_done", "1")?;
    }
    tx.commit()?;
    Ok(added)
}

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
        add_skill(&conn, "a"); // 스캔이 이미 끝난 기존 사용자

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

    fn add_skill(conn: &rusqlite::Connection, name: &str) {
        conn.execute(
            "INSERT INTO skills(invoke_name,source,path,description,content_hash,has_frontmatter,model_invocable,user_invocable)
             VALUES(?1,'personal',?2,'d','h',1,1,1)",
            params![name, format!("C:\\s\\{name}\\SKILL.md")],
        )
        .unwrap();
    }

    #[test]
    fn a_slash_command_for_a_known_skill_becomes_the_current_skill() {
        let (_t, file, ws, conn) = setup();
        add_skill(&conn, "deep");
        append(
            &file,
            &format!(
                "{}\n{}\n{}\n",
                model_call("k1", "brainstorming", "2026-12-01T10:00:00.000Z", "C:\\proj"),
                user_call("u1", "/deep", "2026-12-01T10:20:00.000Z"),
                write_line("w1", "C:\\proj\\보고서.md", "2026-12-01T10:30:00.000Z"),
            ),
        );
        ingest_file(&conn, &file, &ws).unwrap();
        assert_eq!(artifact_rows(&conn), vec![("deep".into(), "write".into(), "C:\\proj\\보고서.md".into())]);
    }

    #[test]
    fn built_in_commands_do_not_replace_the_current_skill() {
        let (_t, file, ws, conn) = setup();
        add_skill(&conn, "deep");
        append(
            &file,
            &format!(
                "{}\n{}\n{}\n",
                model_call("k1", "brainstorming", "2026-12-01T10:00:00.000Z", "C:\\proj"),
                user_call("u1", "/model", "2026-12-01T10:20:00.000Z"),
                write_line("w1", "C:\\proj\\x.md", "2026-12-01T10:30:00.000Z"),
            ),
        );
        ingest_file(&conn, &file, &ws).unwrap();
        assert_eq!(artifact_rows(&conn), vec![("brainstorming".into(), "write".into(), "C:\\proj\\x.md".into())]);
    }

    #[test]
    fn backfill_waits_until_skills_are_known() {
        let tmp = tempfile::tempdir().unwrap();
        let paths = Paths { claude_dir: tmp.path().join(".claude"), data_dir: tmp.path().join("data") };
        let text = format!("{}\n{}\n", user_call("u1", "/deep", "2026-12-01T10:00:00.000Z"), write_line("w1", "C:\\proj\\x.md", "2026-12-01T10:05:00.000Z"));
        project_with(&paths, &text);
        let mut conn = db::open_in_memory().unwrap();

        // 첫 새로 고침: 스킬 목록이 아직 비어 있어 슬래시 호출을 판별할 수 없다. 백필을 끝난 것으로 치지 않는다.
        ingest(&mut conn, &paths).unwrap();
        assert!(artifact_rows(&conn).is_empty());
        assert_eq!(db::get_setting(&conn, "artifacts_backfill_done").unwrap(), None);

        // 스캔으로 스킬이 채워진 뒤의 새로 고침에서 전체를 다시 읽는다.
        add_skill(&conn, "deep");
        ingest(&mut conn, &paths).unwrap();
        assert_eq!(artifact_rows(&conn), vec![("deep".into(), "write".into(), "C:\\proj\\x.md".into())]);
        assert_eq!(db::get_setting(&conn, "artifacts_backfill_done").unwrap().as_deref(), Some("1"));
    }

    #[test]
    fn a_user_without_any_skills_is_not_reread_forever() {
        let tmp = tempfile::tempdir().unwrap();
        let paths = Paths { claude_dir: tmp.path().join(".claude"), data_dir: tmp.path().join("data") };
        project_with(&paths, &format!("{}\n", model_call("k1", "a", "2026-12-01T10:00:00.000Z", "C:\\proj")));
        let mut conn = db::open_in_memory().unwrap();
        ingest(&mut conn, &paths).unwrap();
        assert_eq!(db::get_setting(&conn, "artifacts_backfill_done").unwrap(), None);
        ingest(&mut conn, &paths).unwrap();
        assert_eq!(db::get_setting(&conn, "artifacts_backfill_done").unwrap().as_deref(), Some("1"));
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
    fn analysis_skill_calls_are_not_counted() {
        let (_t, file, ws, conn) = setup();
        append(
            &file,
            &format!(
                "{}\n{}\n",
                model_call("t8", INTENT_SKILL, "2026-11-01T00:00:00.000Z", "C:\\proj"),
                model_call("t9", JUDGE_SKILL, "2026-11-01T00:00:01.000Z", "C:\\proj"),
            ),
        );
        assert_eq!(ingest_file(&conn, &file, &ws).unwrap(), 0);
        assert!(rows(&conn).is_empty());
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

    #[cfg(windows)]
    #[test]
    fn failing_file_is_counted_not_fatal() {
        use std::os::windows::fs::OpenOptionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let paths = Paths { claude_dir: tmp.path().join(".claude"), data_dir: tmp.path().join("data") };
        let proj = paths.claude_dir.join("projects").join("C--proj");
        fs::create_dir_all(&proj).unwrap();
        fs::write(proj.join("good.jsonl"), format!("{}\n", model_call("t1", "a", "2026-11-01T00:00:00.000Z", "C:\\proj"))).unwrap();
        let locked_path = proj.join("locked.jsonl");
        fs::write(&locked_path, "x\n").unwrap();
        let locked = OpenOptions::new().read(true).share_mode(0).open(&locked_path).unwrap();
        let mut conn = db::open_in_memory().unwrap();
        assert_eq!(ingest(&mut conn, &paths).unwrap(), 1);
        assert_eq!(rows(&conn).len(), 1);
        assert_eq!(db::get_setting(&conn, "ingest_failed_files").unwrap().as_deref(), Some("1"));
        drop(locked);
        ingest(&mut conn, &paths).unwrap();
        assert_eq!(db::get_setting(&conn, "ingest_failed_files").unwrap().as_deref(), Some("0"));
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
        let mut st = conn.prepare("SELECT invoke_name, kind, path FROM artifact_events ORDER BY RANDOM() LIMIT 14").unwrap();
        for r in st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))).unwrap() {
            let (n, k, p) = r.unwrap();
            println!("  sample: {n} {k} {p}");
        }
    }
}
