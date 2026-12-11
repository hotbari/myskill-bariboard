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
