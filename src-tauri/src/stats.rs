use anyhow::Result;
use rusqlite::Connection;
use serde::Serialize;
use std::collections::{HashMap, HashSet};

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Location {
    pub path: String,
    pub archivable: bool,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SkillRow {
    pub invoke_name: String,
    pub source: String,
    pub description: String,
    pub has_frontmatter: bool,
    pub locations: Vec<Location>,
    pub calls_user: i64,
    pub calls_model: i64,
    pub last_used: Option<String>,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UnknownRow {
    pub invoke_name: String,
    pub calls: i64,
    pub last_used: Option<String>,
}

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SkillReport {
    pub rows: Vec<SkillRow>,
    pub unknown: Vec<UnknownRow>,
}

#[derive(Default)]
struct Counts {
    user: i64,
    model: i64,
    last: Option<String>,
}

fn later(current: &mut Option<String>, candidate: String) {
    if current.as_ref().map_or(true, |c| &candidate > c) {
        *current = Some(candidate);
    }
}

pub fn report(conn: &Connection, since: Option<&str>) -> Result<SkillReport> {
    let mut st = conn.prepare(
        "SELECT invoke_name, source, path, description, content_hash, has_frontmatter FROM skills ORDER BY invoke_name, path",
    )?;
    let skills: Vec<(String, String, String, String, String, bool)> = st
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))?
        .collect::<rusqlite::Result<_>>()?;

    let names: HashSet<String> = skills.iter().map(|s| s.0.clone()).collect();
    let mut by_bare: HashMap<String, HashSet<String>> = HashMap::new();
    for name in &names {
        if let Some((_, bare)) = name.rsplit_once(':') {
            by_bare.entry(bare.to_string()).or_default().insert(name.clone());
        }
    }
    let resolve = |name: &str| -> Option<String> {
        if names.contains(name) {
            return Some(name.to_string());
        }
        if name.contains(':') {
            return None;
        }
        match by_bare.get(name) {
            Some(set) if set.len() == 1 => set.iter().next().cloned(),
            _ => None,
        }
    };

    let mut counts: HashMap<String, Counts> = HashMap::new();
    let mut unknown: HashMap<String, (i64, Option<String>)> = HashMap::new();
    let mut q = conn.prepare(
        "SELECT invoke_name, actor, COUNT(*), MAX(ts) FROM invocations
         WHERE (?1 IS NULL OR ts >= ?1) GROUP BY invoke_name, actor",
    )?;
    let grouped = q.query_map([since], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?, r.get::<_, String>(3)?))
    })?;
    for item in grouped {
        let (name, actor, n, last) = item?;
        match resolve(&name) {
            Some(full) => {
                let c = counts.entry(full).or_default();
                if actor == "user" { c.user += n } else { c.model += n }
                later(&mut c.last, last);
            }
            None if actor == "model" => {
                let u = unknown.entry(name).or_insert((0, None));
                u.0 += n;
                later(&mut u.1, last);
            }
            None => {}
        }
    }

    let mut rows: Vec<SkillRow> = Vec::new();
    let mut index: HashMap<(String, String), usize> = HashMap::new();
    for (name, source, path, description, hash, has_frontmatter) in skills {
        let location = Location { path, archivable: source == "personal" || source == "project" };
        // plugin skills merge by name alone (several installed versions differ in hash); the rest by (name, hash)
        let key = if source == "plugin" { (name.clone(), "plugin".to_string()) } else { (name.clone(), format!("hash:{hash}")) };
        match index.get(&key) {
            Some(&i) => rows[i].locations.push(location),
            None => {
                let c = counts.get(&name);
                index.insert(key, rows.len());
                rows.push(SkillRow {
                    invoke_name: name,
                    source,
                    description,
                    has_frontmatter,
                    locations: vec![location],
                    calls_user: c.map_or(0, |c| c.user),
                    calls_model: c.map_or(0, |c| c.model),
                    last_used: c.and_then(|c| c.last.clone()),
                });
            }
        }
    }
    rows.sort_by(|a, b| {
        (b.calls_user + b.calls_model)
            .cmp(&(a.calls_user + a.calls_model))
            .then_with(|| a.invoke_name.cmp(&b.invoke_name))
    });

    let mut unknown: Vec<UnknownRow> = unknown
        .into_iter()
        .map(|(invoke_name, (calls, last_used))| UnknownRow { invoke_name, calls, last_used })
        .collect();
    unknown.sort_by(|a, b| b.calls.cmp(&a.calls).then_with(|| a.invoke_name.cmp(&b.invoke_name)));

    Ok(SkillReport { rows, unknown })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn skill(conn: &Connection, name: &str, source: &str, path: &str, hash: &str) {
        conn.execute(
            "INSERT INTO skills(invoke_name,source,path,description,content_hash,has_frontmatter,model_invocable,user_invocable)
             VALUES(?1,?2,?3,'desc',?4,1,1,1)",
            [name, source, path, hash],
        )
        .unwrap();
    }

    fn call(conn: &Connection, id: &str, name: &str, actor: &str, ts: &str) {
        conn.execute(
            "INSERT INTO invocations(invoke_name,ts,session_id,cwd,actor,source_id) VALUES(?1,?2,'s','C:\\p',?3,?4)",
            [name, ts, actor, id],
        )
        .unwrap();
    }

    fn row<'a>(r: &'a SkillReport, name: &str) -> &'a SkillRow {
        r.rows.iter().find(|x| x.invoke_name == name).unwrap()
    }

    #[test]
    fn counts_by_actor_and_keeps_latest_use() {
        let conn = db::open_in_memory().unwrap();
        skill(&conn, "deep", "personal", "C:\\s\\deep\\SKILL.md", "h1");
        skill(&conn, "idle", "personal", "C:\\s\\idle\\SKILL.md", "h2");
        call(&conn, "1", "deep", "user", "2026-11-01T00:00:00.000Z");
        call(&conn, "2", "deep", "model", "2026-11-05T00:00:00.000Z");
        call(&conn, "3", "deep", "user", "2026-11-03T00:00:00.000Z");
        let r = report(&conn, None).unwrap();
        let deep = row(&r, "deep");
        assert_eq!((deep.calls_user, deep.calls_model), (2, 1));
        assert_eq!(deep.last_used.as_deref(), Some("2026-11-05T00:00:00.000Z"));
        let idle = row(&r, "idle");
        assert_eq!((idle.calls_user, idle.calls_model, idle.last_used.clone()), (0, 0, None));
        assert_eq!(r.rows[0].invoke_name, "deep");
    }

    #[test]
    fn since_filters_old_calls() {
        let conn = db::open_in_memory().unwrap();
        skill(&conn, "deep", "personal", "C:\\s\\deep\\SKILL.md", "h1");
        call(&conn, "1", "deep", "user", "2026-10-01T00:00:00.000Z");
        call(&conn, "2", "deep", "user", "2026-12-01T00:00:00.000Z");
        let r = report(&conn, Some("2026-11-15T00:00:00.000Z")).unwrap();
        assert_eq!(row(&r, "deep").calls_user, 1);
    }

    #[test]
    fn bare_name_resolves_to_single_plugin_skill_only() {
        let conn = db::open_in_memory().unwrap();
        skill(&conn, "superpowers:brainstorming", "plugin", "C:\\p\\a\\SKILL.md", "h1");
        skill(&conn, "one:review", "plugin", "C:\\p\\b\\SKILL.md", "h2");
        skill(&conn, "two:review", "plugin", "C:\\p\\c\\SKILL.md", "h3");
        call(&conn, "1", "brainstorming", "model", "2026-11-01T00:00:00.000Z");
        call(&conn, "2", "superpowers:brainstorming", "user", "2026-11-02T00:00:00.000Z");
        call(&conn, "3", "review", "model", "2026-11-03T00:00:00.000Z");
        let r = report(&conn, None).unwrap();
        let b = row(&r, "superpowers:brainstorming");
        assert_eq!((b.calls_user, b.calls_model), (1, 1));
        assert_eq!(row(&r, "one:review").calls_model, 0);
        assert_eq!(r.unknown.len(), 1);
        assert_eq!(r.unknown[0].invoke_name, "review");
    }

    #[test]
    fn unmatched_user_commands_are_dropped_and_model_calls_become_unknown() {
        let conn = db::open_in_memory().unwrap();
        call(&conn, "1", "model", "user", "2026-11-01T00:00:00.000Z");
        call(&conn, "2", "deleted-skill", "model", "2026-11-02T00:00:00.000Z");
        call(&conn, "3", "deleted-skill", "model", "2026-11-04T00:00:00.000Z");
        let r = report(&conn, None).unwrap();
        assert!(r.rows.is_empty());
        assert_eq!(r.unknown.len(), 1);
        assert_eq!(r.unknown[0].calls, 2);
        assert_eq!(r.unknown[0].last_used.as_deref(), Some("2026-11-04T00:00:00.000Z"));
    }

    #[test]
    fn identical_copies_merge_and_archivable_follows_source() {
        let conn = db::open_in_memory().unwrap();
        skill(&conn, "build", "project", "C:\\a\\.claude\\skills\\build\\SKILL.md", "same");
        skill(&conn, "build", "project", "C:\\b\\.claude\\skills\\build\\SKILL.md", "same");
        skill(&conn, "build", "project", "C:\\c\\.claude\\skills\\build\\SKILL.md", "different");
        skill(&conn, "docx", "synced", "C:\\s\\synced\\x\\docx\\SKILL.md", "h9");
        skill(&conn, "p:x", "plugin", "C:\\p\\x\\SKILL.md", "h8");
        let r = report(&conn, None).unwrap();
        let builds: Vec<&SkillRow> = r.rows.iter().filter(|x| x.invoke_name == "build").collect();
        assert_eq!(builds.len(), 2);
        let mut sizes: Vec<usize> = builds.iter().map(|b| b.locations.len()).collect();
        sizes.sort();
        assert_eq!(sizes, vec![1, 2]);
        assert!(builds[0].locations[0].archivable);
        assert!(!row(&r, "docx").locations[0].archivable);
        assert!(!row(&r, "p:x").locations[0].archivable);
    }

    #[test]
    fn plugin_versions_of_same_skill_merge_into_one_row() {
        let conn = db::open_in_memory().unwrap();
        skill(&conn, "superpowers:brainstorming", "plugin", "/p/5.0.6/b/SKILL.md", "h1");
        skill(&conn, "superpowers:brainstorming", "plugin", "/p/6.3.0/b/SKILL.md", "h2");
        call(&conn, "1", "superpowers:brainstorming", "user", "2026-11-01T00:00:00.000Z");
        call(&conn, "2", "superpowers:brainstorming", "model", "2026-11-02T00:00:00.000Z");
        let r = report(&conn, None).unwrap();
        assert_eq!(r.rows.len(), 1);
        let b = &r.rows[0];
        assert_eq!(b.source, "plugin");
        assert_eq!(b.locations.len(), 2);
        assert!(b.locations.iter().all(|l| !l.archivable));
        assert_eq!((b.calls_user, b.calls_model), (1, 1));
    }

    #[test]
    fn personal_and_project_same_name_different_hash_stay_separate() {
        let conn = db::open_in_memory().unwrap();
        skill(&conn, "x", "personal", "/a/x/SKILL.md", "h1");
        skill(&conn, "x", "project", "/b/x/SKILL.md", "h2");
        let r = report(&conn, None).unwrap();
        assert_eq!(r.rows.len(), 2);
    }

    #[test]
    fn plugin_and_personal_same_name_do_not_merge() {
        let conn = db::open_in_memory().unwrap();
        skill(&conn, "x", "plugin", "/a/x/SKILL.md", "h1");
        skill(&conn, "x", "personal", "/b/x/SKILL.md", "h1");
        let r = report(&conn, None).unwrap();
        assert_eq!(r.rows.len(), 2);
    }
}
