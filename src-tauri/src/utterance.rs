//! 스킬 호출 직전에 사용자가 한 말을 세션 기록에서 뽑는다. 뽑은 글은 호출자에게 돌려줄 뿐 어디에도 저장하지 않는다.

use crate::paths::Paths;
use anyhow::Result;
use rusqlite::{params_from_iter, Connection};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

pub const MAX_SAMPLES: usize = 30;
pub const MAX_CHARS: usize = 300;

#[derive(Debug, Clone, PartialEq)]
pub struct Sample {
    pub ts: String,
    pub actor: String,
    pub utterance: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Collected {
    pub samples: Vec<Sample>,
    /// 발화를 찾은 호출 수
    pub read: usize,
}

struct Target {
    ts: String,
    actor: String,
    source_id: String,
    session_id: String,
}

fn truncate(text: &str) -> String {
    text.trim().chars().take(MAX_CHARS).collect()
}

/// 사용자가 직접 쓴 글만 돌려준다. 도구 결과, 메타 기록, 하위 에이전트 기록, 명령 태그 기록은 건너뛴다.
fn plain_user_text(v: &Value) -> Option<String> {
    if v["isMeta"] == true || v["isSidechain"] == true || v["isCompactSummary"] == true {
        return None;
    }
    fn kept(s: &str) -> Option<&str> {
        let t = s.trim();
        let skip = t.is_empty()
            || ["<command-", "<local-command", "<bash-", "<system-reminder", "[Request interrupted"].iter().any(|p| t.starts_with(p));
        if skip {
            None
        } else {
            Some(t)
        }
    }
    let text = match &v["message"]["content"] {
        Value::String(s) => kept(s)?.to_string(),
        Value::Array(items) => {
            if items.iter().any(|i| i["type"] == "tool_result") {
                return None;
            }
            let parts: Vec<&str> = items.iter().filter(|i| i["type"] == "text").filter_map(|i| i["text"].as_str()).filter_map(kept).collect();
            if parts.is_empty() {
                return None;
            }
            parts.join("\n")
        }
        _ => return None,
    };
    Some(text)
}

/// 사용자가 명령으로 부른 기록이면 명령 인자(없으면 빈 글)를 돌려준다. 명령 기록이 아니면 None.
fn command_args(v: &Value) -> Option<String> {
    let body = match &v["message"]["content"] {
        Value::String(s) => s.clone(),
        Value::Array(items) => items.iter().find_map(|i| if i["type"] == "text" { i["text"].as_str().map(String::from) } else { None })?,
        _ => return None,
    };
    let t = body.trim_start();
    if !(t.starts_with("<command-name>") || t.starts_with("<command-message>")) {
        return None;
    }
    let open = "<command-args>";
    let args = t
        .find(open)
        .and_then(|s| {
            let s = s + open.len();
            t[s..].find("</command-args>").map(|e| t[s..s + e].trim().to_string())
        })
        .unwrap_or_default();
    Some(args)
}

/// 세션 ID마다 그 기록이 든 파일을 모은다. 파일 이름이 세션 ID이거나, 세션 ID 이름의 폴더 아래(하위 에이전트 기록)에 있는 파일이다.
fn session_files(root: &Path, sessions: &HashSet<String>) -> HashMap<String, Vec<PathBuf>> {
    let mut out: HashMap<String, Vec<PathBuf>> = HashMap::new();
    for entry in WalkDir::new(root).into_iter().filter_map(|e| e.ok()) {
        let p = entry.path();
        if !entry.file_type().is_file() || p.extension().map_or(true, |x| x != "jsonl") {
            continue;
        }
        let Ok(rel) = p.strip_prefix(root) else { continue };
        let comps: Vec<String> = rel.components().map(|c| c.as_os_str().to_string_lossy().to_string()).collect();
        let stem = p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        // 첫 폴더는 프로젝트 폴더이므로 세션 폴더 후보에서 뺀다.
        let dirs = if comps.len() > 2 { &comps[1..comps.len() - 1] } else { &comps[..0] };
        for s in sessions {
            if &stem == s || dirs.iter().any(|d| d == s) {
                out.entry(s.clone()).or_default().push(p.to_path_buf());
            }
        }
    }
    out
}

/// 파일을 앞에서 한 번만 읽어 `wanted`(source_id → 호출 주체)에 있는 호출마다 발화를 찾는다.
fn scan_file(file: &Path, wanted: &HashMap<String, String>) -> HashMap<String, Option<String>> {
    let mut found: HashMap<String, Option<String>> = HashMap::new();
    let Ok(f) = File::open(file) else { return found };
    let mut reader = BufReader::new(f);
    let mut buf: Vec<u8> = Vec::new();
    let mut last_user: Option<String> = None;
    loop {
        buf.clear();
        match reader.read_until(b'\n', &mut buf) {
            Ok(0) | Err(_) => break,
            Ok(_) => {}
        }
        if buf.last() != Some(&b'\n') {
            break; // 아직 쓰는 중인 마지막 줄
        }
        let text = String::from_utf8_lossy(&buf);
        let text = text.trim();
        if text.is_empty() {
            continue;
        }
        let is_target = wanted.keys().any(|id| text.contains(id.as_str()));
        if !is_target && !text.contains("\"user\"") {
            continue;
        }
        let Ok(v) = serde_json::from_str::<Value>(text) else { continue };
        match v["type"].as_str() {
            Some("user") => {
                let args = if v["isMeta"] == true { None } else { command_args(&v) };
                if let Some(args) = args {
                    if let Some(uuid) = v["uuid"].as_str() {
                        if wanted.get(uuid).map_or(false, |a| a == "user") {
                            found.insert(uuid.to_string(), if args.is_empty() { None } else { Some(truncate(&args)) });
                        }
                    }
                    last_user = if args.is_empty() { None } else { Some(args) };
                } else if let Some(t) = plain_user_text(&v) {
                    last_user = Some(t);
                }
            }
            Some("assistant") => {
                for item in v["message"]["content"].as_array().map(|a| a.as_slice()).unwrap_or(&[]) {
                    if item["type"] == "tool_use" && item["name"] == "Skill" {
                        if let Some(id) = item["id"].as_str() {
                            if wanted.get(id).map_or(false, |a| a == "model") {
                                found.insert(id.to_string(), last_user.as_deref().map(truncate));
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }
    found
}

pub fn collect(conn: &Connection, paths: &Paths, names: &[String]) -> Result<Collected> {
    if names.is_empty() {
        return Ok(Collected { samples: Vec::new(), read: 0 });
    }
    let marks = vec!["?"; names.len()].join(",");
    let sql = format!(
        "SELECT ts, actor, source_id, session_id FROM invocations WHERE invoke_name IN ({marks}) ORDER BY ts DESC, id DESC LIMIT {MAX_SAMPLES}"
    );
    let mut st = conn.prepare(&sql)?;
    let targets: Vec<Target> = st
        .query_map(params_from_iter(names.iter()), |r| {
            Ok(Target { ts: r.get(0)?, actor: r.get(1)?, source_id: r.get(2)?, session_id: r.get(3)? })
        })?
        .collect::<rusqlite::Result<_>>()?;

    let sessions: HashSet<String> = targets.iter().map(|t| t.session_id.clone()).collect();
    let files = session_files(&paths.claude_dir.join("projects"), &sessions);
    let mut utterances: HashMap<String, Option<String>> = HashMap::new();
    for session in &sessions {
        let Some(list) = files.get(session) else { continue };
        let wanted: HashMap<String, String> =
            targets.iter().filter(|t| &t.session_id == session).map(|t| (t.source_id.clone(), t.actor.clone())).collect();
        for file in list {
            for (id, u) in scan_file(file, &wanted) {
                let slot = utterances.entry(id).or_insert(None);
                if slot.is_none() {
                    *slot = u;
                }
            }
        }
    }
    let samples: Vec<Sample> = targets
        .into_iter()
        .map(|t| Sample { utterance: utterances.get(&t.source_id).cloned().flatten(), ts: t.ts, actor: t.actor })
        .collect();
    let read = samples.iter().filter(|s| s.utterance.is_some()).count();
    Ok(Collected { samples, read })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use serde_json::{json, Value};
    use std::fs;
    use std::path::{Path, PathBuf};

    fn setup() -> (tempfile::TempDir, Paths, Connection) {
        let tmp = tempfile::tempdir().unwrap();
        let paths = Paths { claude_dir: tmp.path().join(".claude"), data_dir: tmp.path().join("data") };
        fs::create_dir_all(paths.claude_dir.join("projects").join("p")).unwrap();
        (tmp, paths, db::open_in_memory().unwrap())
    }

    fn session_file(paths: &Paths, session: &str) -> PathBuf {
        paths.claude_dir.join("projects").join("p").join(format!("{session}.jsonl"))
    }

    fn write_lines(file: &Path, lines: &[Value]) {
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        let mut text = String::new();
        for l in lines {
            text.push_str(&l.to_string());
            text.push('\n');
        }
        fs::write(file, text).unwrap();
    }

    fn user_text(text: &str) -> Value {
        json!({"type":"user","uuid":"x","message":{"content":text}})
    }
    fn tool_result() -> Value {
        json!({"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t0","content":"결과 본문"},{"type":"text","text":"도구 결과와 같이 온 글"}]}})
    }
    fn model_call(id: &str, skill: &str) -> Value {
        json!({"type":"assistant","message":{"content":[{"type":"tool_use","id":id,"name":"Skill","input":{"skill":skill}}]}})
    }
    fn user_command(uuid: &str, name: &str, args: &str) -> Value {
        json!({"type":"user","uuid":uuid,"message":{"content":format!("<command-message>{name}</command-message>\n<command-name>/{name}</command-name>\n<command-args>{args}</command-args>")}})
    }
    fn invoke(conn: &Connection, name: &str, ts: &str, session: &str, actor: &str, source_id: &str) {
        conn.execute(
            "INSERT INTO invocations(invoke_name,ts,session_id,cwd,actor,source_id) VALUES(?1,?2,?3,'C:/p',?4,?5)",
            rusqlite::params![name, ts, session, actor, source_id],
        )
        .unwrap();
    }
    fn names(n: &[&str]) -> Vec<String> {
        n.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn user_command_uses_its_arguments_as_the_utterance() {
        let (_t, paths, conn) = setup();
        invoke(&conn, "deep", "2026-11-01T00:00:00.000Z", "s1", "user", "u1");
        write_lines(&session_file(&paths, "s1"), &[user_command("u1", "deep", "로그인 버그 원인 분석")]);
        let c = collect(&conn, &paths, &names(&["deep"])).unwrap();
        assert_eq!(c.samples.len(), 1);
        assert_eq!(c.samples[0].utterance.as_deref(), Some("로그인 버그 원인 분석"));
        assert_eq!(c.samples[0].actor, "user");
        assert_eq!(c.read, 1);
    }

    #[test]
    fn user_command_without_arguments_has_no_utterance() {
        let (_t, paths, conn) = setup();
        invoke(&conn, "deep", "2026-11-01T00:00:00.000Z", "s1", "user", "u1");
        write_lines(&session_file(&paths, "s1"), &[user_command("u1", "deep", "")]);
        let c = collect(&conn, &paths, &names(&["deep"])).unwrap();
        assert_eq!(c.samples[0].utterance, None);
        assert_eq!(c.read, 0);
    }

    #[test]
    fn model_call_uses_the_nearest_human_text_skipping_tool_results_and_meta_records() {
        let (_t, paths, conn) = setup();
        invoke(&conn, "deep", "2026-11-01T00:00:00.000Z", "s1", "model", "t1");
        write_lines(
            &session_file(&paths, "s1"),
            &[
                user_text("API 오류 원인을 찾아줘"),
                tool_result(),
                json!({"type":"user","isMeta":true,"message":{"content":"Base directory for this skill: C:/x"}}),
                model_call("t1", "deep"),
            ],
        );
        let c = collect(&conn, &paths, &names(&["deep"])).unwrap();
        assert_eq!(c.samples[0].utterance.as_deref(), Some("API 오류 원인을 찾아줘"));
    }

    #[test]
    fn tool_result_record_is_not_an_utterance_even_with_a_text_item() {
        let (_t, paths, conn) = setup();
        invoke(&conn, "deep", "2026-11-01T00:00:00.000Z", "s1", "model", "t1");
        write_lines(&session_file(&paths, "s1"), &[tool_result(), model_call("t1", "deep")]);
        let c = collect(&conn, &paths, &names(&["deep"])).unwrap();
        assert_eq!(c.samples[0].utterance, None);
    }

    #[test]
    fn unfinished_last_line_is_dropped_but_finished_one_is_read() {
        let (_t, paths, conn) = setup();
        invoke(&conn, "deep", "2026-11-01T00:00:00.000Z", "done", "model", "t1");
        invoke(&conn, "deep", "2026-11-02T00:00:00.000Z", "open", "model", "t2");
        write_lines(&session_file(&paths, "done"), &[user_text("요청"), model_call("t1", "deep")]);
        let open = session_file(&paths, "open");
        let text = format!("{}\n{}", user_text("요청"), model_call("t2", "deep"));
        fs::write(&open, text).unwrap();
        let c = collect(&conn, &paths, &names(&["deep"])).unwrap();
        assert_eq!(c.samples[0].utterance, None); // t2, 개행 없는 마지막 줄
        assert_eq!(c.samples[1].utterance.as_deref(), Some("요청")); // t1
    }

    #[test]
    fn array_content_keeps_the_human_item_after_a_system_reminder_item() {
        let (_t, paths, conn) = setup();
        invoke(&conn, "deep", "2026-11-01T00:00:00.000Z", "s1", "model", "t1");
        let mixed = json!({"type":"user","message":{"content":[
            {"type":"text","text":"<system-reminder>자동 삽입</system-reminder>"},
            {"type":"text","text":"진짜 요청"}
        ]}});
        write_lines(&session_file(&paths, "s1"), &[mixed, model_call("t1", "deep")]);
        let c = collect(&conn, &paths, &names(&["deep"])).unwrap();
        assert_eq!(c.samples[0].utterance.as_deref(), Some("진짜 요청"));
    }

    #[test]
    fn utterance_is_cut_to_300_characters() {
        let (_t, paths, conn) = setup();
        invoke(&conn, "deep", "2026-11-01T00:00:00.000Z", "s1", "model", "t1");
        write_lines(&session_file(&paths, "s1"), &[user_text(&"가".repeat(400)), model_call("t1", "deep")]);
        let c = collect(&conn, &paths, &names(&["deep"])).unwrap();
        assert_eq!(c.samples[0].utterance.as_ref().unwrap().chars().count(), MAX_CHARS);
    }

    #[test]
    fn missing_session_file_gives_no_utterance_but_keeps_the_sample() {
        let (_t, paths, conn) = setup();
        invoke(&conn, "deep", "2026-11-01T00:00:00.000Z", "gone", "model", "t1");
        let c = collect(&conn, &paths, &names(&["deep"])).unwrap();
        assert_eq!(c.samples.len(), 1);
        assert_eq!(c.samples[0].utterance, None);
        assert_eq!(c.read, 0);
    }

    #[test]
    fn two_calls_in_one_file_get_their_own_utterances_newest_first() {
        let (_t, paths, conn) = setup();
        invoke(&conn, "deep", "2026-11-01T00:00:00.000Z", "s1", "model", "t1");
        invoke(&conn, "deep", "2026-11-02T00:00:00.000Z", "s1", "model", "t2");
        write_lines(
            &session_file(&paths, "s1"),
            &[user_text("첫째"), model_call("t1", "deep"), user_text("둘째"), model_call("t2", "deep")],
        );
        let c = collect(&conn, &paths, &names(&["deep"])).unwrap();
        let got: Vec<_> = c.samples.iter().map(|s| s.utterance.clone().unwrap()).collect();
        assert_eq!(got, vec!["둘째", "첫째"]);
    }

    #[test]
    fn file_under_a_folder_named_like_the_session_is_found() {
        let (_t, paths, conn) = setup();
        invoke(&conn, "deep", "2026-11-01T00:00:00.000Z", "s1", "model", "t1");
        let nested = paths.claude_dir.join("projects").join("p").join("s1").join("subagents").join("agent-a.jsonl");
        write_lines(&nested, &[user_text("하위 폴더의 요청"), model_call("t1", "deep")]);
        let c = collect(&conn, &paths, &names(&["deep"])).unwrap();
        assert_eq!(c.samples[0].utterance.as_deref(), Some("하위 폴더의 요청"));
    }

    #[test]
    fn sidechain_user_records_are_never_used_as_utterances() {
        let (_t, paths, conn) = setup();
        invoke(&conn, "deep", "2026-11-01T00:00:00.000Z", "s1", "model", "t1");
        write_lines(
            &session_file(&paths, "s1"),
            &[json!({"type":"user","isSidechain":true,"message":{"content":"에이전트가 쓴 글"}}), model_call("t1", "deep")],
        );
        let c = collect(&conn, &paths, &names(&["deep"])).unwrap();
        assert_eq!(c.samples[0].utterance, None);
    }

    #[test]
    fn compact_summary_records_are_not_utterances() {
        let (_t, paths, conn) = setup();
        invoke(&conn, "deep", "2026-11-01T00:00:00.000Z", "s1", "model", "t1");
        write_lines(
            &session_file(&paths, "s1"),
            &[
                user_text("사람이 쓴 요청"),
                json!({"type":"user","isCompactSummary":true,"message":{"content":"자동으로 만든 대화 요약"}}),
                model_call("t1", "deep"),
            ],
        );
        let c = collect(&conn, &paths, &names(&["deep"])).unwrap();
        assert_eq!(c.samples[0].utterance.as_deref(), Some("사람이 쓴 요청"));
    }

    #[test]
    fn a_command_record_resets_the_previous_utterance() {
        let (_t, paths, conn) = setup();
        invoke(&conn, "deep", "2026-11-01T00:00:00.000Z", "s1", "model", "t1");
        write_lines(
            &session_file(&paths, "s1"),
            &[user_text("첫 요청"), user_command("u1", "other", ""), model_call("t1", "deep")],
        );
        let c = collect(&conn, &paths, &names(&["deep"])).unwrap();
        assert_eq!(c.samples[0].utterance, None);
    }

    #[test]
    fn keeps_the_newest_thirty_calls() {
        let (_t, paths, conn) = setup();
        for i in 0..35 {
            invoke(&conn, "deep", &format!("2026-11-01T00:{i:02}:00.000Z"), "s1", "model", &format!("c{i}"));
        }
        let c = collect(&conn, &paths, &names(&["deep"])).unwrap();
        assert_eq!(c.samples.len(), MAX_SAMPLES);
        assert_eq!(c.samples[0].ts, "2026-11-01T00:34:00.000Z");
        assert_eq!(c.samples[29].ts, "2026-11-01T00:05:00.000Z");
    }

    #[test]
    #[ignore = "이 PC의 실제 세션 기록을 읽는다: cargo test real_data -- --ignored --nocapture"]
    fn real_data_extraction_prints_counts_only() {
        let paths = Paths::from_env().expect("USERPROFILE/APPDATA 환경변수가 필요합니다");
        let mut conn = db::open_in_memory().unwrap();
        crate::ingest::ingest(&mut conn, &paths).unwrap();
        let mut st = conn.prepare("SELECT invoke_name, COUNT(*) FROM invocations GROUP BY invoke_name ORDER BY 2 DESC LIMIT 5").unwrap();
        let top: Vec<(String, i64)> = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(|r| r.unwrap()).collect();
        for (name, n) in top {
            let c = collect(&conn, &paths, &[name.clone()]).unwrap();
            let too_long = c.samples.iter().filter(|s| s.utterance.as_ref().map_or(false, |u| u.chars().count() > MAX_CHARS)).count();
            println!("{name}: 호출 {n}, 선택 {}, 발화를 찾음 {}, 300자 초과 {too_long}", c.samples.len(), c.read);
            assert_eq!(too_long, 0);
        }
    }

    #[test]
    fn empty_name_list_collects_nothing() {
        let (_t, paths, conn) = setup();
        let c = collect(&conn, &paths, &[]).unwrap();
        assert!(c.samples.is_empty());
        assert_eq!(c.read, 0);
    }
}
