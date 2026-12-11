pub mod db;
pub mod paths;
pub mod frontmatter;
pub mod scanner;
pub mod ingest;
pub mod stats;
pub mod overlap;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
pub mod archive;
pub mod bridge;
