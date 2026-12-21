//! Loads and saves the workspace document. Writes go to a temporary file that
//! then replaces the original, so an interrupted save never damages it.
use crate::model::{Workspace, VERSION};
use serde_json::Value;
use std::{
    fs::{self, File},
    io::Write,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

/// `MIGRATIONS[n]` upgrades a version `n + 1` document to version `n + 2`.
/// To change the schema: bump `model::VERSION`, append one step, add a test.
type Migration = fn(&mut Value) -> Result<(), String>;
const MIGRATIONS: &[Migration] = &[];
const BACKUPS_KEPT: usize = 20;

fn migrate(mut value: Value, target: u32, steps: &[Migration]) -> Result<(Value, bool), String> {
    let version = value
        .get("version")
        .and_then(Value::as_u64)
        .filter(|v| *v >= 1)
        .ok_or("The workspace file has no version")? as u32;
    if version > target {
        return Err("This workspace was saved by a newer version of resume++".into());
    }
    for current in version..target {
        let step = steps
            .get(current as usize - 1)
            .ok_or_else(|| format!("No migration from workspace version {current}"))?;
        step(&mut value)?;
        value["version"] = (current + 1).into();
    }
    Ok((value, version != target))
}

/// `rename` replaces an existing file atomically on the same volume.
fn write_atomic(path: &Path, data: &[u8]) -> Result<(), String> {
    let temp = path.with_extension("tmp");
    let write = || -> std::io::Result<()> {
        let mut file = File::create(&temp)?;
        file.write_all(data)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, path)
    };
    write().map_err(|e| {
        let _ = fs::remove_file(&temp);
        format!("Cannot save {}: {e}", path.display())
    })
}

#[derive(Clone)]
pub struct Store {
    workspace: Arc<Mutex<Workspace>>,
    path: PathBuf,
}
impl Store {
    pub fn open(directory: PathBuf) -> Result<Self, String> {
        let path = directory.join("workspace.json");
        let store = |workspace| Self {
            workspace: Arc::new(Mutex::new(workspace)),
            path: path.clone(),
        };
        if !path.exists() {
            return Ok(store(Workspace::default()));
        }
        let damaged = |e: String| {
            format!(
                "{e}\n\nThe file was left unchanged: {}\nRestore a copy from the backups folder beside it, or rename it to start with an empty workspace.",
                path.display()
            )
        };
        let data = fs::read(&path).map_err(|e| damaged(format!("Cannot read workspace: {e}")))?;
        let value = serde_json::from_slice(&data)
            .map_err(|e| damaged(format!("The workspace file is damaged: {e}")))?;
        let (value, migrated) = migrate(value, VERSION, MIGRATIONS).map_err(damaged)?;
        let workspace: Workspace = serde_json::from_value(value)
            .map_err(|e| damaged(format!("The workspace file is damaged: {e}")))?;
        workspace.validate().map_err(damaged)?;
        let store = store(workspace.clone());
        if migrated {
            store.save(workspace, true)?;
        }
        Ok(store)
    }
    pub fn directory(&self) -> &Path {
        self.path.parent().unwrap_or(&self.path)
    }
    pub fn workspace(&self) -> Workspace {
        self.workspace.lock().unwrap().clone()
    }
    /// `backup` keeps a copy of the previous file, for changes that overwrite
    /// existing library content.
    pub fn save(&self, workspace: Workspace, backup: bool) -> Result<(), String> {
        workspace.validate()?;
        let data = serde_json::to_vec_pretty(&workspace).map_err(|e| e.to_string())?;
        let mut current = self.workspace.lock().unwrap();
        fs::create_dir_all(self.directory()).map_err(|e| format!("Cannot save: {e}"))?;
        if backup && self.path.exists() {
            self.backup()?;
        }
        write_atomic(&self.path, &data)?;
        *current = workspace;
        Ok(())
    }
    fn backup(&self) -> Result<(), String> {
        let folder = self.directory().join("backups");
        let failed = |e: std::io::Error| format!("Cannot create a backup, nothing was saved: {e}");
        fs::create_dir_all(&folder).map_err(failed)?;
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        fs::copy(&self.path, folder.join(format!("workspace-{stamp}.json"))).map_err(failed)?;
        // Millisecond timestamps have equal length, so names sort by age.
        let mut copies: Vec<_> = fs::read_dir(&folder)
            .map_err(failed)?
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| {
                path.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with("workspace-") && n.ends_with(".json"))
            })
            .collect();
        copies.sort();
        for old in copies.iter().rev().skip(BACKUPS_KEPT) {
            let _ = fs::remove_file(old);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::tests::sample;
    use serde_json::json;

    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let path =
                std::env::temp_dir().join(format!("resumepp-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            Self(path)
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn saves_survive_reopening() {
        let folder = Folder::new("reopen");
        let store = Store::open(folder.0.clone()).unwrap();
        assert_eq!(store.workspace(), Workspace::default());
        store.save(sample(), false).unwrap();
        assert_eq!(Store::open(folder.0.clone()).unwrap().workspace(), sample());
        assert!(!folder.0.join("workspace.tmp").exists());
    }
    #[test]
    fn invalid_workspaces_never_reach_the_disk() {
        let folder = Folder::new("invalid");
        let store = Store::open(folder.0.clone()).unwrap();
        store.save(sample(), false).unwrap();
        let mut bad = sample();
        bad.resumes[0].name.clear();
        assert!(store.save(bad, false).is_err());
        assert_eq!(Store::open(folder.0.clone()).unwrap().workspace(), sample());
    }
    #[test]
    fn damaged_files_are_reported_and_preserved() {
        let folder = Folder::new("damaged");
        fs::create_dir_all(&folder.0).unwrap();
        let path = folder.0.join("workspace.json");
        fs::write(&path, b"{ not json").unwrap();
        let error = Store::open(folder.0.clone()).err().unwrap();
        assert!(error.contains("damaged") && error.contains("left unchanged"));
        assert_eq!(fs::read(&path).unwrap(), b"{ not json");
    }
    #[test]
    fn backups_keep_the_previous_version_and_are_bounded() {
        let folder = Folder::new("backups");
        let backups = folder.0.join("backups");
        fs::create_dir_all(&backups).unwrap();
        for i in 0..30 {
            fs::write(
                backups.join(format!("workspace-10000000000{i:02}.json")),
                "old",
            )
            .unwrap();
        }
        fs::write(backups.join("notes.txt"), "mine").unwrap();
        let store = Store::open(folder.0.clone()).unwrap();
        store.save(sample(), true).unwrap();
        let mut next = sample();
        next.resumes[0].name = "Renamed".into();
        store.save(next, true).unwrap();
        let mut names: Vec<_> = fs::read_dir(&backups)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .filter(|n| n.starts_with("workspace-"))
            .collect();
        names.sort();
        assert_eq!(names.len(), BACKUPS_KEPT);
        let newest = fs::read(backups.join(names.last().unwrap())).unwrap();
        assert_eq!(
            serde_json::from_slice::<Workspace>(&newest).unwrap(),
            sample()
        );
        assert!(backups.join("notes.txt").exists());
    }
    #[test]
    fn migrations_run_in_order_from_the_saved_version() {
        let steps: &[Migration] = &[
            |v| {
                v["log"] = json!("one");
                Ok(())
            },
            |v| {
                let log = format!("{},two", v["log"].as_str().unwrap_or("none"));
                v["log"] = json!(log);
                Ok(())
            },
        ];
        let (value, changed) = migrate(json!({"version": 1}), 3, steps).unwrap();
        assert_eq!(value, json!({"version": 3, "log": "one,two"}));
        assert!(changed);
        let (value, _) = migrate(json!({"version": 2}), 3, steps).unwrap();
        assert_eq!(value["log"], "none,two");
        assert!(!migrate(json!({"version": 3}), 3, steps).unwrap().1);
        assert!(migrate(json!({"version": 4}), 3, steps).is_err());
        assert!(migrate(json!({}), 3, steps).is_err());
    }
    #[test]
    fn every_older_version_has_a_migration() {
        assert_eq!(MIGRATIONS.len() as u32, VERSION - 1);
    }
}
