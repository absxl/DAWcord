//! Loads and saves the settings document. Saves are atomic and a file that cannot be parsed
//! is never overwritten.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::Serialize;

use super::{legacy, Settings};
use crate::paths::AppPaths;

#[derive(Debug, Default, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadReport {
    /// No settings existed, so defaults were written.
    pub created: bool,
    /// A settings file that could not be parsed was moved here for inspection.
    pub corrupt_file: Option<String>,
    /// Settings imported from the old FL Discord RPC.
    pub legacy: Option<legacy::LegacyImport>,
    /// An older settings file was brought up to date.
    pub migrated: bool,
    /// The folder could not be written; changes last for this session only.
    pub read_only: bool,
}

/// Brings a settings file from an older build up to date. `schema_version` still holds the
/// value the file was written with, because `normalize` runs after this. Each step runs once:
/// the file is saved again with the current version.
fn migrate(settings: &mut Settings, report: &mut LoadReport) {
    if settings.schema_version < 2 && settings.presence.buttons.is_empty() {
        // 2.0 shipped with no buttons, so an empty list means "never chosen": it becomes the
        // default website button. Deleting it afterwards stays deleted, version 2 or not.
        settings.presence.buttons = crate::config::Presence::default().buttons;
        tracing::info!("settings: the website button was added to the presence");
    }
    if settings.schema_version != super::model::SCHEMA_VERSION {
        report.migrated = true;
    }
}

pub struct SettingsStore {
    path: PathBuf,
    inner: Mutex<Arc<Settings>>,
}

impl SettingsStore {
    pub fn load(paths: &AppPaths) -> (Self, LoadReport) {
        let path = paths.settings_file();
        let mut report = LoadReport::default();

        let settings = match fs::read(&path) {
            Ok(bytes) => match serde_json::from_slice::<Settings>(&bytes) {
                Ok(mut parsed) => {
                    migrate(&mut parsed, &mut report);
                    parsed.normalize();
                    parsed
                }
                Err(error) => {
                    let quarantine = paths.data.join(format!(
                        "settings.unreadable-{}.json",
                        chrono::Local::now().format("%Y%m%d-%H%M%S")
                    ));
                    let _ = fs::rename(&path, &quarantine);
                    let quarantine_text = crate::paths::display(&quarantine);
                    tracing::error!(%error, file = %quarantine_text, "settings could not be parsed; moved aside and using defaults");
                    report.corrupt_file = Some(crate::paths::display(&quarantine));
                    Settings::default()
                }
            },
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                report.created = true;
                let mut settings = Settings::default();
                if let Some(legacy_path) = &paths.legacy_config {
                    report.legacy = legacy::try_import(&mut settings, legacy_path, &paths.backups);
                }
                settings
            }
            Err(error) => {
                tracing::error!(%error, "settings cannot be read; using defaults for this session only");
                report.read_only = true;
                Settings::default()
            }
        };

        let store = Self {
            path,
            inner: Mutex::new(Arc::new(settings.clone())),
        };
        if report.created || report.corrupt_file.is_some() || report.migrated {
            if let Err(error) = store.save(&settings) {
                tracing::error!(%error, "default settings cannot be written; changes last for this session only");
                report.read_only = true;
            }
        }
        (store, report)
    }

    pub fn get(&self) -> Arc<Settings> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    /// Applies a change, normalizes and saves it, then publishes the result.
    pub fn update(&self, change: impl FnOnce(&mut Settings)) -> Result<Arc<Settings>, String> {
        let mut current = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let mut next = (**current).clone();
        change(&mut next);
        next.normalize();
        self.save(&next)?;
        let next = Arc::new(next);
        *current = next.clone();
        Ok(next)
    }

    fn save(&self, settings: &Settings) -> Result<(), String> {
        let json = serde_json::to_string_pretty(settings).map_err(|error| error.to_string())?;
        write_atomically(&self.path, json.as_bytes())
            .map_err(|error| format!("{}: {error}", self.path.display()))
    }
}

/// Writes to a sibling temporary file and renames it over the target, so a crash never leaves
/// a half-written file behind.
fn write_atomically(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let temporary = path.with_extension("json.tmp");
    fs::write(&temporary, bytes)?;
    fs::rename(&temporary, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_paths(tag: &str) -> AppPaths {
        let data =
            std::env::temp_dir().join(format!("dawcord-settings-{tag}-{}", uuid::Uuid::new_v4()));
        let paths = AppPaths {
            data: data.clone(),
            logs: data.join("logs"),
            backups: data.join("backups"),
            updates: data.join("updates"),
            legacy_config: None,
        };
        fs::create_dir_all(&paths.backups).unwrap();
        paths
    }

    #[test]
    fn first_run_creates_default_settings_and_saves_are_atomic() {
        let paths = temp_paths("create");
        let (store, report) = SettingsStore::load(&paths);
        assert!(report.created);
        assert!(report.legacy.is_none());
        assert_eq!(store.get().presence.status, super::super::DEFAULT_STATUS);

        store
            .update(|settings| settings.presence.status = "Composing".into())
            .unwrap();
        let on_disk: Settings =
            serde_json::from_slice(&fs::read(paths.settings_file()).unwrap()).unwrap();
        assert_eq!(on_disk.presence.status, "Composing");
        assert!(!paths.data.join("settings.json.tmp").exists());
        let _ = fs::remove_dir_all(&paths.data);
    }

    #[test]
    fn a_corrupt_file_is_moved_aside_not_overwritten() {
        let paths = temp_paths("corrupt");
        fs::write(paths.settings_file(), "{ this is not json").unwrap();

        let (store, report) = SettingsStore::load(&paths);
        assert!(report
            .corrupt_file
            .as_deref()
            .is_some_and(|path| path.contains("settings.unreadable-")));
        assert_eq!(*store.get(), Settings::default());

        let kept: Vec<_> = fs::read_dir(&paths.data)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert!(
            kept.iter()
                .any(|name| name.contains("settings.unreadable-")),
            "{kept:?}"
        );
        assert!(kept.contains(&"settings.json".to_string()), "{kept:?}");
        let _ = fs::remove_dir_all(&paths.data);
    }

    #[test]
    fn existing_settings_load_back_identically() {
        let paths = temp_paths("roundtrip");
        let (store, _) = SettingsStore::load(&paths);
        store
            .update(|settings| {
                settings.presence.custom_statuses = vec!["Focus".into(), "Collab 🎧".into()]
            })
            .unwrap();
        let (reloaded, report) = SettingsStore::load(&paths);
        assert!(!report.created);
        assert_eq!(reloaded.get(), store.get());
        assert_eq!(
            reloaded.get().presence.custom_statuses,
            vec!["Focus", "Collab 🎧"]
        );
        let _ = fs::remove_dir_all(&paths.data);
    }

    #[test]
    fn non_ascii_text_survives_a_round_trip() {
        // The old app wrote with the system code page, so an emoji in a status lost every setting.
        let paths = temp_paths("unicode");
        let (store, _) = SettingsStore::load(&paths);
        store
            .update(|settings| settings.presence.details_template = "🐶 {project}".into())
            .unwrap();
        assert!(fs::read_to_string(paths.settings_file())
            .unwrap()
            .contains("🐶"));
        let (reloaded, _) = SettingsStore::load(&paths);
        assert_eq!(reloaded.get().presence.details_template, "🐶 {project}");
        let _ = fs::remove_dir_all(&paths.data);
    }

    #[test]
    fn a_version_one_file_gains_the_website_button_once() {
        let paths = temp_paths("migrate");
        let old = r#"{"schemaVersion":1,"presence":{"status":"Mixing","buttons":[]}}"#;
        fs::write(paths.settings_file(), old).unwrap();

        let (store, report) = SettingsStore::load(&paths);
        assert!(report.migrated);
        let buttons = &store.get().presence.buttons;
        assert_eq!(buttons.len(), 1);
        assert_eq!(buttons[0].url, crate::links::WEBSITE);

        // Saved as the current version, so the next load touches nothing.
        let on_disk: Settings =
            serde_json::from_slice(&fs::read(paths.settings_file()).unwrap()).unwrap();
        assert_eq!(on_disk.schema_version, super::super::model::SCHEMA_VERSION);
        let (again, report) = SettingsStore::load(&paths);
        assert!(!report.migrated);
        assert_eq!(again.get().presence.buttons, *buttons);

        // A list the user chose themselves is left alone, even an empty one from version 2.
        store
            .update(|settings| settings.presence.buttons = Vec::new())
            .unwrap();
        let (cleared, report) = SettingsStore::load(&paths);
        assert!(!report.migrated);
        assert!(cleared.get().presence.buttons.is_empty());
        let _ = fs::remove_dir_all(&paths.data);
    }
}
