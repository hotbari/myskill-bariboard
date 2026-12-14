use crate::paths::INTENT_SKILL;
use crate::{archive, artifacts, bridge, db, ingest, intent, overlap, scanner, stats, AppState};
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
    pub intent_installed: bool,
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
        intent_installed: intent::intent_installed(&state.paths),
        deep_link_registered: bridge::deep_link_registered(),
    })
}

pub fn do_refresh(state: &AppState) -> anyhow::Result<Status> {
    do_refresh_with(state, RESULT_MIN_AGE)
}

fn do_refresh_with(state: &AppState, result_min_age: Duration) -> anyhow::Result<Status> {
    {
        // 끝난 분석을 확정하고 발화가 든 요청 파일을 지운다(상세 화면이 닫혀 있어도).
        let conn = state.db.lock().unwrap();
        let _ = intent::collect_results(&conn, &state.paths, result_min_age);
    }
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

#[tauri::command(async)]
pub fn get_status(state: State<'_, AppState>) -> Result<Status, String> {
    text(status_of(&state))
}

#[tauri::command(async)]
pub fn get_report(state: State<'_, AppState>, since: Option<String>) -> Result<stats::SkillReport, String> {
    let conn = state.db.lock().unwrap();
    text(stats::report(&conn, since.as_deref()))
}

#[tauri::command(async)]
pub fn get_overlaps(state: State<'_, AppState>) -> Result<Vec<overlap::OverlapGroup>, String> {
    let conn = state.db.lock().unwrap();
    text(overlap::compute(&conn))
}

#[tauri::command(async)]
pub fn archive_skill(state: State<'_, AppState>, path: String) -> Result<String, String> {
    let conn = state.db.lock().unwrap();
    text(archive::archive(&conn, &state.paths, &path))
}

#[tauri::command(async)]
pub fn list_archives(state: State<'_, AppState>) -> Result<Vec<archive::ArchiveEntry>, String> {
    let conn = state.db.lock().unwrap();
    text(archive::list(&conn))
}

#[tauri::command(async)]
pub fn restore_archive(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let mut conn = state.db.lock().unwrap();
    text(archive::restore(&conn, &state.paths, &id))?;
    text(scanner::scan(&mut conn, &state.paths)).map(|_| ())
}

/// 공백을 자르고 빈 줄을 버린 뒤, 존재하는 폴더의 절대 경로가 아닌 첫 항목을 이름으로 짚어 거절한다.
pub fn clean_extra_dirs(dirs: Vec<String>) -> Result<Vec<String>, String> {
    let cleaned: Vec<String> = dirs.into_iter().map(|d| d.trim().to_string()).filter(|d| !d.is_empty()).collect();
    for d in &cleaned {
        let p = std::path::Path::new(d);
        if !p.is_absolute() || !p.is_dir() {
            return Err(format!("존재하는 폴더의 전체 경로가 아닙니다: {d}"));
        }
    }
    Ok(cleaned)
}

#[tauri::command(async)]
pub fn set_extra_dirs(state: State<'_, AppState>, dirs: Vec<String>) -> Result<(), String> {
    let cleaned = clean_extra_dirs(dirs)?;
    let conn = state.db.lock().unwrap();
    text(db::set_setting(&conn, "extra_dirs", &serde_json::to_string(&cleaned).map_err(|e| e.to_string())?))
}

#[tauri::command(async)]
pub fn install_judge(state: State<'_, AppState>) -> Result<(), String> {
    text(bridge::install_judge_skill(&state.paths))
}

#[tauri::command(async)]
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

#[tauri::command(async)]
pub fn poll_judgements(state: State<'_, AppState>) -> Result<Vec<bridge::Judgement>, String> {
    let conn = state.db.lock().unwrap();
    text(bridge::collect_results(&conn, &state.paths, RESULT_MIN_AGE))?;
    text(bridge::list_judgements(&conn))
}

#[tauri::command(async)]
pub fn cancel_judgement(state: State<'_, AppState>, request_id: String) -> Result<(), String> {
    let conn = state.db.lock().unwrap();
    text(bridge::cancel(&conn, &state.paths, &request_id))
}

#[tauri::command(async)]
pub fn install_intent(state: State<'_, AppState>) -> Result<(), String> {
    text(intent::install_intent_skill(&state.paths))
}

#[tauri::command(async)]
pub fn request_intent_analysis(state: State<'_, AppState>, name: String) -> Result<JudgeStart, String> {
    if !intent::intent_installed(&state.paths) {
        return Err("분석용 스킬이 설치되지 않았습니다".to_string());
    }
    let request_id = {
        let conn = state.db.lock().unwrap();
        // 오래된 대기 요청(발화가 든 파일)을 새 요청을 만들기 전에 정리한다.
        text(intent::expire_stale(&conn, &state.paths, chrono::Duration::hours(24)))?;
        text(intent::create_request(&conn, &state.paths, &name))?
    };
    let url = bridge::deep_link_url_for(INTENT_SKILL, &request_id, &state.paths.workspace_dir());
    let opened = bridge::deep_link_registered() && bridge::open_deep_link(&url);
    Ok(JudgeStart { command: bridge::slash_command_for(INTENT_SKILL, &request_id), request_id, opened })
}

#[tauri::command(async)]
pub fn poll_intent_analyses(state: State<'_, AppState>) -> Result<Vec<intent::IntentAnalysis>, String> {
    let conn = state.db.lock().unwrap();
    text(intent::collect_results(&conn, &state.paths, RESULT_MIN_AGE))?;
    text(intent::list(&conn))
}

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
    // 잠금 안에서는 기록 여부만 보고, 파일 시스템 확인과 탐색기 실행은 잠금을 놓은 뒤에 한다(연결이 끊긴 네트워크 경로 대비).
    let recorded = {
        let conn = state.db.lock().unwrap();
        text(artifacts::is_recorded(&conn, &path))?
    };
    if !recorded {
        return Err("기록에 없는 경로입니다".to_string());
    }
    text(artifacts::reveal(&path))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::paths::Paths;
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
    fn status_reports_whether_the_intent_skill_is_installed() {
        let (_t, st) = state();
        assert!(!status_of(&st).unwrap().intent_installed);
        crate::intent::install_intent_skill(&st.paths).unwrap();
        assert!(status_of(&st).unwrap().intent_installed);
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

    #[test]
    fn refresh_finalizes_a_finished_intent_analysis_and_deletes_its_request_file() {
        let (_t, st) = state();
        fs::create_dir_all(st.paths.claude_dir.join("projects")).unwrap();
        let id = {
            let conn = st.db.lock().unwrap();
            conn.execute(
                "INSERT INTO skills(invoke_name,source,path,description,content_hash,has_frontmatter,model_invocable,user_invocable)
                 VALUES('deep','personal','C:\\s\\deep\\SKILL.md','d','h',1,1,1)",
                [],
            )
            .unwrap();
            intent::create_request(&conn, &st.paths, "deep").unwrap()
        };
        let request = st.paths.requests_dir().join(format!("{id}.json"));
        assert!(request.exists());
        let result = serde_json::json!({
            "requestId": id, "skill": "deep", "summary": "요약", "intents": [], "gaps": [],
            "suggestion": {"description": "", "triggers": []}
        });
        fs::write(st.paths.results_dir().join(format!("{id}.json")), result.to_string()).unwrap();

        do_refresh_with(&st, Duration::ZERO).unwrap();

        let conn = st.db.lock().unwrap();
        let status: String = conn.query_row("SELECT status FROM judgements WHERE request_id=?1", [&id], |r| r.get(0)).unwrap();
        assert_eq!(status, "done");
        assert!(!request.exists());
    }

    #[test]
    fn clean_extra_dirs_accepts_existing_absolute_dirs_and_drops_blanks() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().to_string_lossy().to_string();
        let out = clean_extra_dirs(vec![format!("  {dir}  "), String::new(), "   ".to_string(), dir.clone()]).unwrap();
        assert_eq!(out, vec![dir.clone(), dir]);
    }

    #[test]
    fn clean_extra_dirs_rejects_relative_missing_and_file_paths_naming_the_entry() {
        let tmp = tempfile::tempdir().unwrap();
        let ok = tmp.path().to_string_lossy().to_string();
        let file = tmp.path().join("a.txt");
        fs::write(&file, "x").unwrap();
        let missing = tmp.path().join("nope").to_string_lossy().to_string();
        for bad in ["relative/dir".to_string(), missing, file.to_string_lossy().to_string()] {
            let err = clean_extra_dirs(vec![ok.clone(), bad.clone()]).unwrap_err();
            assert!(err.contains(&bad), "{err}");
        }
    }
}
