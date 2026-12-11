use std::path::PathBuf;

pub const JUDGE_SKILL: &str = "skill-dashboard-judge";
pub const INTENT_SKILL: &str = "skill-dashboard-intent";

#[derive(Clone, Debug)]
pub struct Paths {
    pub claude_dir: PathBuf,
    pub data_dir: PathBuf,
}

impl Paths {
    pub fn from_env() -> Option<Paths> {
        let claude_dir = match std::env::var_os("CLAUDE_CONFIG_DIR") {
            Some(v) if !v.is_empty() => PathBuf::from(v),
            _ => PathBuf::from(std::env::var_os("USERPROFILE")?).join(".claude"),
        };
        let data_dir = PathBuf::from(std::env::var_os("APPDATA")?).join("SkillDashboard");
        Some(Paths { claude_dir, data_dir })
    }
    pub fn db_file(&self) -> PathBuf { self.data_dir.join("data.db") }
    pub fn archive_dir(&self) -> PathBuf { self.data_dir.join("archive") }
    pub fn workspace_dir(&self) -> PathBuf { self.data_dir.join("workspace") }
    pub fn requests_dir(&self) -> PathBuf { self.workspace_dir().join("requests") }
    pub fn results_dir(&self) -> PathBuf { self.workspace_dir().join("results") }
    pub fn ensure_dirs(&self) -> std::io::Result<()> {
        std::fs::create_dir_all(self.archive_dir())?;
        std::fs::create_dir_all(self.requests_dir())?;
        std::fs::create_dir_all(self.results_dir())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derived_paths_live_under_data_dir() {
        let p = Paths { claude_dir: PathBuf::from("C:\\c"), data_dir: PathBuf::from("C:\\d") };
        assert_eq!(p.db_file(), PathBuf::from("C:\\d\\data.db"));
        assert_eq!(p.archive_dir(), PathBuf::from("C:\\d\\archive"));
        assert_eq!(p.requests_dir(), PathBuf::from("C:\\d\\workspace\\requests"));
        assert_eq!(p.results_dir(), PathBuf::from("C:\\d\\workspace\\results"));
    }

    #[test]
    fn ensure_dirs_creates_folders() {
        let tmp = tempfile::tempdir().unwrap();
        let p = Paths { claude_dir: tmp.path().join("c"), data_dir: tmp.path().join("d") };
        p.ensure_dirs().unwrap();
        assert!(p.archive_dir().is_dir());
        assert!(p.requests_dir().is_dir());
        assert!(p.results_dir().is_dir());
    }
}
