use crate::paths::{Paths, INTENT_SKILL, JUDGE_SKILL};
use crate::{db, frontmatter};
use anyhow::Result;
use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

struct Found {
    invoke_name: String,
    source: &'static str,
    path: PathBuf,
    description: String,
    content_hash: String,
    has_frontmatter: bool,
    model_invocable: bool,
    user_invocable: bool,
}

fn read_skill(path: &Path, fallback: &str, source: &'static str, prefix: Option<&str>) -> Option<Found> {
    let bytes = std::fs::read(path).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    let parsed = frontmatter::parse(&text);
    let has_frontmatter = parsed.is_some();
    let fm = parsed.unwrap_or_default();
    let name = fm.name.filter(|n| !n.trim().is_empty()).unwrap_or_else(|| fallback.to_string());
    let invoke_name = match prefix {
        Some(p) => format!("{p}:{name}"),
        None => name,
    };
    Some(Found {
        invoke_name,
        source,
        path: path.to_path_buf(),
        description: fm.description.unwrap_or_default(),
        content_hash: Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect(),
        has_frontmatter,
        model_invocable: !fm.disable_model_invocation,
        user_invocable: fm.user_invocable.unwrap_or(true),
    })
}

/// `dir` 바로 아래 폴더 중 SKILL.md가 있는 것만 읽는다.
fn skills_in(dir: &Path, source: &'static str, prefix: Option<&str>, skip: &[&str], out: &mut Vec<Found>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if skip.contains(&name.as_str()) {
            continue;
        }
        let md = entry.path().join("SKILL.md");
        if md.is_file() {
            out.extend(read_skill(&md, &name, source, prefix));
        }
    }
}

/// `.claude/commands` 아래 md 파일. 하위 폴더는 콜론으로 잇는다 (frontend/component.md → frontend:component).
fn commands_in(dir: &Path, source: &'static str, out: &mut Vec<Found>) {
    for entry in WalkDir::new(dir).into_iter().filter_map(|e| e.ok()) {
        let path = entry.path();
        if !entry.file_type().is_file() || path.extension().map_or(true, |x| x != "md") {
            continue;
        }
        let Ok(rel) = path.strip_prefix(dir) else { continue };
        let name = rel
            .with_extension("")
            .components()
            .map(|c| c.as_os_str().to_string_lossy().to_string())
            .collect::<Vec<_>>()
            .join(":");
        if let Some(mut found) = read_skill(path, &name, source, None) {
            found.invoke_name = name;
            out.push(found);
        }
    }
}

/// 시작 폴더와, 상위에 .git이 있으면 그 폴더까지의 조상들.
fn candidates(start: &Path) -> Vec<PathBuf> {
    let mut chain = Vec::new();
    for dir in start.ancestors() {
        chain.push(dir.to_path_buf());
        if dir.join(".git").exists() {
            return chain;
        }
    }
    vec![start.to_path_buf()]
}

/// (플러그인 이름, 설치 경로, 프로젝트 경로). 파일이 없으면 빈 목록, 형식이 다르면 Err.
fn installed_plugins(claude_dir: &Path) -> std::result::Result<Vec<(String, PathBuf, Option<String>)>, ()> {
    let file = claude_dir.join("plugins").join("installed_plugins.json");
    let Ok(text) = std::fs::read_to_string(&file) else { return Ok(Vec::new()) };
    let value: serde_json::Value = serde_json::from_str(&text).map_err(|_| ())?;
    let plugins = value.get("plugins").and_then(|p| p.as_object()).ok_or(())?;
    let mut out = Vec::new();
    for (key, entries) in plugins {
        let name = key.split('@').next().unwrap_or(key).to_string();
        for entry in entries.as_array().map(|a| a.as_slice()).unwrap_or(&[]) {
            if let Some(install) = entry.get("installPath").and_then(|v| v.as_str()) {
                let project = entry.get("projectPath").and_then(|v| v.as_str()).map(String::from);
                out.push((name.clone(), PathBuf::from(install), project));
            }
        }
    }
    Ok(out)
}

pub fn extra_dirs(conn: &Connection) -> Result<Vec<String>> {
    Ok(match db::get_setting(conn, "extra_dirs")? {
        Some(json) => serde_json::from_str(&json).unwrap_or_default(),
        None => Vec::new(),
    })
}

/// `/`를 `\`로 바꾸고 끝의 구분자를 없앤다. `C:\` 같은 드라이브 루트는 그대로 둔다.
fn normalize_root(p: &Path) -> PathBuf {
    let text = p.to_string_lossy().replace('/', "\\");
    let trimmed = text.trim_end_matches('\\');
    if trimmed.is_empty() || trimmed.ends_with(':') {
        return PathBuf::from(format!("{trimmed}\\"));
    }
    PathBuf::from(trimmed)
}

pub fn scan(conn: &mut Connection, paths: &Paths) -> Result<usize> {
    let claude = &paths.claude_dir;
    let claude_key = normalize_root(claude).to_string_lossy().to_lowercase();
    let mut found: Vec<Found> = Vec::new();

    let personal = claude.join("skills");
    skills_in(&personal, "personal", None, &["synced", JUDGE_SKILL, INTENT_SKILL], &mut found);

    for entry in WalkDir::new(personal.join("synced")).min_depth(3).max_depth(3).into_iter().filter_map(|e| e.ok()) {
        if entry.file_name() == "SKILL.md" {
            let fallback = entry.path().parent().and_then(|p| p.file_name()).map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            found.extend(read_skill(entry.path(), &fallback, "synced", None));
        }
    }

    commands_in(&claude.join("commands"), "personal", &mut found);

    let mut roots: Vec<PathBuf> = Vec::new();
    match installed_plugins(claude) {
        Ok(list) => {
            db::set_setting(conn, "plugins_warning", "0")?;
            for (name, install, project) in list {
                skills_in(&install.join("skills"), "plugin", Some(&name), &[], &mut found);
                roots.extend(project.map(PathBuf::from));
            }
        }
        Err(()) => db::set_setting(conn, "plugins_warning", "1")?,
    }
    {
        let mut st = conn.prepare("SELECT path FROM seen_projects")?;
        for row in st.query_map([], |r| r.get::<_, String>(0))? {
            roots.push(PathBuf::from(row?));
        }
    }
    roots.extend(extra_dirs(conn)?.into_iter().map(PathBuf::from));

    let mut visited: HashSet<String> = HashSet::new();
    for root in roots.into_iter().map(|r| normalize_root(&r)) {
        if !root.exists() {
            continue;
        }
        for dir in candidates(&root) {
            let dot = dir.join(".claude");
            let key = dot.to_string_lossy().to_lowercase();
            if key == claude_key || !visited.insert(key) {
                continue;
            }
            skills_in(&dot.join("skills"), "project", None, &[], &mut found);
            commands_in(&dot.join("commands"), "project", &mut found);
        }
    }

    let tx = conn.transaction()?;
    tx.execute("DELETE FROM skills", [])?;
    let mut seen_paths: HashSet<String> = HashSet::new();
    let mut count = 0;
    for f in &found {
        let path = f.path.to_string_lossy().to_string();
        if !seen_paths.insert(path.to_lowercase()) {
            continue;
        }
        tx.execute(
            "INSERT INTO skills(invoke_name,source,path,description,content_hash,has_frontmatter,model_invocable,user_invocable)
             VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
            params![f.invoke_name, f.source, path, f.description, f.content_hash, f.has_frontmatter, f.model_invocable, f.user_invocable],
        )?;
        count += 1;
    }
    tx.commit()?;
    Ok(count)
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use std::fs;
    use std::path::Path;

    fn write(path: &Path, text: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn skill(name: &str, desc: &str) -> String {
        format!("---\nname: {name}\ndescription: {desc}\n---\nbody of {name}")
    }

    fn setup() -> (tempfile::TempDir, Paths, rusqlite::Connection) {
        let tmp = tempfile::tempdir().unwrap();
        let paths = Paths { claude_dir: tmp.path().join(".claude"), data_dir: tmp.path().join("data") };
        fs::create_dir_all(&paths.claude_dir).unwrap();
        (tmp, paths, db::open_in_memory().unwrap())
    }

    fn names(conn: &rusqlite::Connection, source: &str) -> Vec<String> {
        let mut st = conn.prepare("SELECT invoke_name FROM skills WHERE source=?1 ORDER BY invoke_name").unwrap();
        st.query_map([source], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect()
    }

    #[test]
    fn finds_personal_and_synced_skills() {
        let (_t, paths, mut conn) = setup();
        let skills = paths.claude_dir.join("skills");
        write(&skills.join("deep/SKILL.md"), &skill("deep", "d"));
        write(&skills.join("deep/nested/SKILL.md"), &skill("nested", "n"));
        write(&skills.join("empty-folder/notes.md"), "no skill file");
        write(&skills.join("synced/u1_u2/docx/SKILL.md"), &skill("docx", "word"));
        write(&skills.join(JUDGE_SKILL).join("SKILL.md"), &skill(JUDGE_SKILL, "judge"));
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "personal"), vec!["deep"]);
        assert_eq!(names(&conn, "synced"), vec!["docx"]);
    }

    #[test]
    fn analysis_skills_are_not_listed() {
        let (_t, paths, mut conn) = setup();
        let skills = paths.claude_dir.join("skills");
        write(&skills.join("deep/SKILL.md"), &skill("deep", "d"));
        write(&skills.join(JUDGE_SKILL).join("SKILL.md"), &skill(JUDGE_SKILL, "judge"));
        write(&skills.join(INTENT_SKILL).join("SKILL.md"), &skill(INTENT_SKILL, "intent"));
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "personal"), vec!["deep"]);
    }

    #[test]
    fn name_falls_back_to_folder_and_missing_frontmatter_is_flagged() {
        let (_t, paths, mut conn) = setup();
        let skills = paths.claude_dir.join("skills");
        write(&skills.join("keropin/SKILL.md"), "---\ndescription: no name here\n---\n");
        write(&skills.join("plain/SKILL.md"), "# just markdown");
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "personal"), vec!["keropin", "plain"]);
        let (desc, has): (String, bool) = conn
            .query_row("SELECT description, has_frontmatter FROM skills WHERE invoke_name='plain'", [], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap();
        assert_eq!(desc, "");
        assert!(!has);
    }

    #[test]
    fn non_utf8_skill_is_listed() {
        let (_t, paths, mut conn) = setup();
        let file = paths.claude_dir.join("skills/legacy/SKILL.md");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, [b'-', b'-', b'-', b'\n', 0xff, 0xfe, b'\n']).unwrap();
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "personal"), vec!["legacy"]);
    }

    #[test]
    fn plugin_skills_come_only_from_installed_paths() {
        let (tmp, paths, mut conn) = setup();
        let cache = paths.claude_dir.join("plugins/cache/m/superpowers");
        write(&cache.join("6.4.1/skills/brainstorming/SKILL.md"), &skill("brainstorming", "new"));
        write(&cache.join("5.0.6/skills/brainstorming/SKILL.md"), &skill("brainstorming", "old"));
        let install = cache.join("6.4.1").to_string_lossy().replace('\\', "\\\\");
        write(
            &paths.claude_dir.join("plugins/installed_plugins.json"),
            &format!("{{\"version\":2,\"plugins\":{{\"superpowers@m\":[{{\"scope\":\"user\",\"installPath\":\"{install}\"}}]}}}}"),
        );
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "plugin"), vec!["superpowers:brainstorming"]);
        let desc: String = conn.query_row("SELECT description FROM skills WHERE source='plugin'", [], |r| r.get(0)).unwrap();
        assert_eq!(desc, "new");
        assert_eq!(db::get_setting(&conn, "plugins_warning").unwrap().as_deref(), Some("0"));
        drop(tmp);
    }

    #[test]
    fn malformed_plugin_list_sets_warning_and_scan_continues() {
        let (_t, paths, mut conn) = setup();
        write(&paths.claude_dir.join("plugins/installed_plugins.json"), "[1,2,3]");
        write(&paths.claude_dir.join("skills/a/SKILL.md"), &skill("a", "x"));
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "personal"), vec!["a"]);
        assert_eq!(db::get_setting(&conn, "plugins_warning").unwrap().as_deref(), Some("1"));
    }

    #[test]
    fn project_skills_and_commands_from_seen_and_extra_dirs() {
        let (tmp, paths, mut conn) = setup();
        // 임시 폴더의 상위(예: 사용자 홈)에 .git이 있어도 조상 탐색이 임시 폴더에서 멈추게 한다.
        fs::create_dir_all(tmp.path().join(".git")).unwrap();
        let repo = tmp.path().join("repo");
        fs::create_dir_all(repo.join(".git")).unwrap();
        write(&repo.join(".claude/skills/build/SKILL.md"), &skill("build", "b"));
        write(&repo.join(".claude/commands/ship.md"), "---\ndescription: ship it\n---\n");
        write(&repo.join(".claude/commands/frontend/component.md"), "make component");
        let sub = repo.join("apps/web");
        fs::create_dir_all(&sub).unwrap();
        conn.execute("INSERT INTO seen_projects(path) VALUES(?1)", [sub.to_string_lossy().to_string()]).unwrap();
        conn.execute("INSERT INTO seen_projects(path) VALUES(?1)", [tmp.path().join("gone").to_string_lossy().to_string()]).unwrap();

        let extra = tmp.path().join("extra");
        write(&extra.join(".claude/skills/lint/SKILL.md"), &skill("lint", "l"));
        let json = serde_json::to_string(&vec![extra.to_string_lossy().to_string()]).unwrap();
        db::set_setting(&conn, "extra_dirs", &json).unwrap();

        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "project"), vec!["build", "frontend:component", "lint", "ship"]);
    }

    #[test]
    fn claude_dir_is_never_scanned_as_a_project() {
        let tmp = tempfile::tempdir().unwrap();
        fs::create_dir_all(tmp.path().join(".git")).unwrap();
        let home = tmp.path().join("home");
        let paths = Paths { claude_dir: home.join(".claude"), data_dir: tmp.path().join("data") };
        let mut conn = db::open_in_memory().unwrap();
        write(&paths.claude_dir.join("skills/personal-one/SKILL.md"), &skill("personal-one", "p"));
        write(&paths.claude_dir.join("skills").join(JUDGE_SKILL).join("SKILL.md"), &skill(JUDGE_SKILL, "judge"));
        conn.execute("INSERT INTO seen_projects(path) VALUES(?1)", [home.to_string_lossy().to_string()]).unwrap();
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "project"), Vec::<String>::new());
        assert_eq!(names(&conn, "personal"), vec!["personal-one"]);
    }

    #[test]
    fn personal_commands_are_listed_as_personal_and_not_double_listed() {
        let (tmp, paths, mut conn) = setup();
        write(&paths.claude_dir.join("commands/ship.md"), "---\ndescription: ship it\n---\n");
        write(&paths.claude_dir.join("commands/frontend/component.md"), "make a component");
        conn.execute("INSERT INTO seen_projects(path) VALUES(?1)", [tmp.path().to_string_lossy().to_string()]).unwrap();
        let json = serde_json::to_string(&vec![tmp.path().to_string_lossy().to_string()]).unwrap();
        db::set_setting(&conn, "extra_dirs", &json).unwrap();
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "personal"), vec!["frontend:component", "ship"]);
        assert_eq!(names(&conn, "project"), Vec::<String>::new());
    }

    #[test]
    fn extra_dir_with_forward_slashes_or_trailing_separator_is_the_same_root() {
        let (tmp, paths, mut conn) = setup();
        write(&paths.claude_dir.join("skills/mine/SKILL.md"), &skill("mine", "m"));
        let slash = '\u{5c}';
        let root = tmp.path().to_string_lossy().replace(slash, "/");
        let json = serde_json::to_string(&vec![root.clone(), format!("{root}/"), format!("{}{slash}", tmp.path().to_string_lossy())]).unwrap();
        db::set_setting(&conn, "extra_dirs", &json).unwrap();
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "project"), Vec::<String>::new());
        assert_eq!(names(&conn, "personal"), vec!["mine"]);
    }

    #[test]
    fn repo_reached_from_seen_and_extra_dirs_is_scanned_once() {
        let (tmp, paths, mut conn) = setup();
        fs::create_dir_all(tmp.path().join(".git")).unwrap();
        let repo = tmp.path().join("repo");
        fs::create_dir_all(repo.join(".git")).unwrap();
        write(&repo.join(".claude/skills/build/SKILL.md"), &skill("build", "b"));
        let sub = repo.join("apps/web");
        fs::create_dir_all(&sub).unwrap();
        conn.execute("INSERT INTO seen_projects(path) VALUES(?1)", [sub.to_string_lossy().to_string()]).unwrap();
        let json = serde_json::to_string(&vec![repo.to_string_lossy().to_string()]).unwrap();
        db::set_setting(&conn, "extra_dirs", &json).unwrap();
        assert_eq!(scan(&mut conn, &paths).unwrap(), 1);
        assert_eq!(names(&conn, "project"), vec!["build"]);
    }

    #[test]
    fn nonexistent_root_is_skipped_but_existing_repo_root_is_scanned() {
        let (tmp, paths, mut conn) = setup();
        fs::create_dir_all(tmp.path().join(".git")).unwrap();
        let repo = tmp.path().join("repo");
        fs::create_dir_all(repo.join(".git")).unwrap();
        write(&repo.join(".claude/skills/build/SKILL.md"), &skill("build", "b"));
        let ghost = repo.join("ghost/dir");
        conn.execute("INSERT INTO seen_projects(path) VALUES(?1)", [ghost.to_string_lossy().to_string()]).unwrap();
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "project"), Vec::<String>::new());

        conn.execute("INSERT INTO seen_projects(path) VALUES(?1)", [repo.to_string_lossy().to_string()]).unwrap();
        scan(&mut conn, &paths).unwrap();
        assert_eq!(names(&conn, "project"), vec!["build"]);
    }

    #[test]
    fn rescan_replaces_rows_and_does_not_duplicate() {
        let (_t, paths, mut conn) = setup();
        let dir = paths.claude_dir.join("skills/a");
        write(&dir.join("SKILL.md"), &skill("a", "x"));
        assert_eq!(scan(&mut conn, &paths).unwrap(), 1);
        assert_eq!(scan(&mut conn, &paths).unwrap(), 1);
        fs::remove_dir_all(&dir).unwrap();
        assert_eq!(scan(&mut conn, &paths).unwrap(), 0);
    }
}
