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
    if dst.exists() {
        bail!("복사할 위치에 이미 같은 이름이 있습니다: {}", dst.display());
    }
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

/// skills.path → 실제로 옮길 대상.
/// `.../skills/<이름>/SKILL.md` 이면 그 폴더, 그 밖(명령 파일, 이름이 SKILL.md 인 명령 파일 포함)은 그 파일 하나.
fn target_of(skill_path: &str) -> PathBuf {
    let path = PathBuf::from(skill_path);
    if path.file_name().map_or(false, |n| n == "SKILL.md") {
        if let Some(dir) = path.parent() {
            let under_skills = dir
                .parent()
                .and_then(|p| p.file_name())
                .map_or(false, |n| n.to_string_lossy().eq_ignore_ascii_case("skills"));
            if under_skills {
                return dir.to_path_buf();
            }
        }
    }
    path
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
        // dest 가 남아 있으면 원본 삭제만 실패한 검증된 복사본이다. 일부 지워진 원본의 유일한 짝일 수 있으니 slot 을 지우지 않는다.
        if !dest.exists() {
            let _ = fs::remove_dir_all(&slot);
        }
        return Err(e);
    }

    let original = target.to_string_lossy().to_string();
    let archived_at = db::now_iso();
    let record = (|| -> Result<()> {
        let origin = serde_json::json!({"id": id, "invokeName": invoke_name, "originalPath": original, "archivedAt": archived_at});
        fs::write(slot.join("origin.json"), serde_json::to_string_pretty(&origin)?)?;
        // 두 쓰기는 함께 성공하거나 함께 취소된다 (실패하면 tx 가 drop 되면서 롤백).
        let tx = conn.unchecked_transaction()?;
        tx.execute(
            "INSERT INTO archives(id,invoke_name,original_path,archived_at) VALUES(?1,?2,?3,?4)",
            params![id, invoke_name, original, archived_at],
        )?;
        tx.execute("DELETE FROM skills WHERE path=?1", [skill_path])?;
        tx.commit()?;
        Ok(())
    })();
    if let Err(e) = record {
        return match move_path(&dest, &target) {
            Ok(()) => {
                let _ = fs::remove_dir_all(&slot);
                Err(e)
            }
            // 되돌리기가 실패하면 보관본이 유일한 사본일 수 있으므로 slot 을 지우지 않는다.
            Err(back) => Err(anyhow!("{e:#} / 되돌리기도 실패했습니다: {back:#} (보관본: {})", dest.display())),
        };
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

    #[test]
    fn command_file_named_skill_md_is_archived_as_single_file() {
        let (_t, paths, conn) = setup();
        let commands = paths.claude_dir.join("commands");
        fs::create_dir_all(&commands).unwrap();
        fs::write(commands.join("SKILL.md"), "cmd").unwrap();
        fs::write(commands.join("other.md"), "other").unwrap();
        let path = commands.join("SKILL.md").to_string_lossy().to_string();
        conn.execute(
            "INSERT INTO skills(invoke_name,source,path,description,content_hash,has_frontmatter,model_invocable,user_invocable)
             VALUES('SKILL','project',?1,'d','h',1,1,1)",
            [&path],
        )
        .unwrap();
        let id = archive(&conn, &paths, &path).unwrap();
        assert!(commands.is_dir());
        assert!(!commands.join("SKILL.md").exists());
        assert_eq!(fs::read_to_string(commands.join("other.md")).unwrap(), "other");
        restore(&conn, &paths, &id).unwrap();
        assert_eq!(fs::read_to_string(commands.join("SKILL.md")).unwrap(), "cmd");
        assert_eq!(fs::read_to_string(commands.join("other.md")).unwrap(), "other");
    }

    #[test]
    fn copy_verify_remove_refuses_existing_destination() {
        let tmp = tempfile::tempdir().unwrap();
        let src = tmp.path().join("a.md");
        let dst = tmp.path().join("b.md");
        fs::write(&src, "src").unwrap();
        fs::write(&dst, "keep me").unwrap();
        let err = copy_verify_remove(&src, &dst).unwrap_err();
        assert!(format!("{err:#}").contains("b.md"));
        assert_eq!(fs::read_to_string(&src).unwrap(), "src");
        assert_eq!(fs::read_to_string(&dst).unwrap(), "keep me");
    }

    #[cfg(windows)]
    mod locked {
        use super::*;
        use std::fs::OpenOptions;
        use std::os::windows::fs::OpenOptionsExt;

        #[test]
        fn archive_of_locked_folder_changes_nothing() {
            let (_t, paths, conn) = setup();
            let path = add_skill(&conn, &paths, "deep", "personal");
            let dir = paths.claude_dir.join("skills").join("deep");
            let _lock = OpenOptions::new().read(true).share_mode(0).open(dir.join("references").join("a.md")).unwrap();
            assert!(archive(&conn, &paths, &path).is_err());
            assert_eq!(fs::read_to_string(dir.join("SKILL.md")).unwrap(), "skill deep");
            assert_eq!(fs::read_dir(paths.archive_dir()).unwrap().count(), 0);
            let archives: i64 = conn.query_row("SELECT COUNT(*) FROM archives", [], |r| r.get(0)).unwrap();
            let skills: i64 = conn.query_row("SELECT COUNT(*) FROM skills WHERE path=?1", [&path], |r| r.get(0)).unwrap();
            assert_eq!((archives, skills), (0, 1));
        }

        #[test]
        fn undeletable_source_keeps_verified_copy_and_names_both_paths() {
            let tmp = tempfile::tempdir().unwrap();
            let src = tmp.path().join("src");
            fs::create_dir_all(&src).unwrap();
            fs::write(src.join("a.txt"), "a").unwrap();
            // 읽기는 허용하고 삭제는 막는 잠금 (FILE_SHARE_READ = 1)
            let _lock = OpenOptions::new().read(true).share_mode(1).open(src.join("a.txt")).unwrap();
            let dst = tmp.path().join("dst");
            let err = copy_verify_remove(&src, &dst).unwrap_err();
            let msg = format!("{err:#}");
            assert!(msg.contains("src") && msg.contains("dst"), "{msg}");
            assert_eq!(fs::read_to_string(dst.join("a.txt")).unwrap(), "a");
            assert!(src.join("a.txt").exists());
        }

        #[test]
        fn failed_copy_removes_partial_destination_and_keeps_source() {
            let tmp = tempfile::tempdir().unwrap();
            let src = tmp.path().join("src");
            fs::create_dir_all(&src).unwrap();
            fs::write(src.join("a.txt"), "a").unwrap();
            fs::write(src.join("b.txt"), "b").unwrap();
            let lock = OpenOptions::new().read(true).share_mode(0).open(src.join("b.txt")).unwrap();
            let dst = tmp.path().join("dst");
            assert!(copy_verify_remove(&src, &dst).is_err());
            assert!(!dst.exists());
            drop(lock);
            assert_eq!(fs::read_to_string(src.join("a.txt")).unwrap(), "a");
            assert_eq!(fs::read_to_string(src.join("b.txt")).unwrap(), "b");
        }
    }
}
