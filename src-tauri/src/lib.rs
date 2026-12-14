pub mod archive;
pub mod artifacts;
pub mod bridge;
pub mod commands;
pub mod db;
pub mod frontmatter;
pub mod ingest;
pub mod intent;
pub mod overlap;
pub mod paths;
pub mod scanner;
pub mod stats;
pub mod utterance;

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
    // 앱이 꺼져 있는 동안 도착한 결과를 먼저 확정한 뒤(요청 파일 삭제), 24시간 넘게 결과가 없는 요청(발화가 든 파일)을 정리한다.
    let _ = intent::collect_results(&conn, &paths, std::time::Duration::from_secs(2));
    let _ = intent::expire_stale(&conn, &paths, chrono::Duration::hours(24));

    tauri::Builder::default()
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
            commands::install_intent,
            commands::request_intent_analysis,
            commands::poll_intent_analyses,
            commands::list_artifacts,
            commands::reveal_artifact,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
