//! One-time import of the old FL Discord RPC settings from `%APPDATA%\FLDiscordRPC\config.json`.
//! Nothing in the old folder is modified or deleted.

use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::Value;

use super::{Presence, Settings, Theme, TransportMode};
use crate::platform::autostart;

/// The old file. Every key is optional and read defensively: the old app wrote keys by hand,
/// so one wrong type must not cost the user the other settings.
#[derive(Debug, Default)]
struct LegacyConfig {
    playing: Option<bool>,
    status: Option<String>,
    custom_statuses: Option<Vec<String>>,
    custom_project_name: Option<String>,
    custom_name_enabled: Option<bool>,
    activity_enabled: Option<bool>,
    theme: Option<String>,
    show_flp_extension: Option<bool>,
}

impl LegacyConfig {
    /// Parses a settings JSON object. Values of an unexpected type are skipped.
    fn parse(bytes: &[u8]) -> Option<Self> {
        let root: Value = serde_json::from_slice(bytes).ok()?;
        if !root.is_object() {
            return None;
        }
        let get = |key: &str| root.get(key);
        let text = |key: &str| get(key).and_then(Value::as_str).map(str::to_string);
        Some(Self {
            playing: get("playing").and_then(Value::as_bool),
            status: text("status"),
            custom_statuses: get("custom_statuses")
                .and_then(Value::as_array)
                .map(|list| {
                    list.iter()
                        .filter_map(Value::as_str)
                        .map(str::to_string)
                        .collect()
                }),
            custom_project_name: text("custom_project_name"),
            custom_name_enabled: get("custom_name_enabled").and_then(Value::as_bool),
            activity_enabled: get("activity_enabled").and_then(Value::as_bool),
            theme: text("theme"),
            show_flp_extension: get("show_flp_extension").and_then(Value::as_bool),
        })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacyImport {
    pub source: PathBuf,
    pub backup: Option<PathBuf>,
    pub startup_entry_taken_over: bool,
}

/// Copies the old values onto fresh settings. Returns false when the old file had nothing usable.
fn apply(settings: &mut Settings, legacy: &LegacyConfig) -> bool {
    let mut imported = false;
    let presence: &mut Presence = &mut settings.presence;

    if let Some(playing) = legacy.playing {
        presence.transport = if playing {
            TransportMode::Playing
        } else {
            TransportMode::Idle
        };
        imported = true;
    }
    if let Some(status) = legacy
        .status
        .as_deref()
        .map(str::trim)
        .filter(|status| !status.is_empty())
    {
        presence.status = status.to_string();
        imported = true;
    }
    if let Some(list) = &legacy.custom_statuses {
        presence.custom_statuses = list
            .iter()
            .map(|status| status.trim().to_string())
            .filter(|status| !status.is_empty())
            .collect();
        imported = true;
    }
    if let Some(name) = &legacy.custom_project_name {
        presence.custom_project_name = name.clone();
        imported = true;
    }
    if let Some(enabled) = legacy.custom_name_enabled {
        presence.custom_project_enabled = enabled;
        imported = true;
    }
    if let Some(enabled) = legacy.activity_enabled {
        presence.enabled = enabled;
        imported = true;
    }
    if let Some(show) = legacy.show_flp_extension {
        presence.show_extension = show;
        imported = true;
    }
    if let Some(theme) = legacy.theme.as_deref().map(str::trim) {
        match theme {
            "dark" => settings.general.theme = Theme::Dark,
            "light" => settings.general.theme = Theme::Light,
            _ => {}
        }
    }

    settings.normalize();
    imported
}

/// Imports when the old file exists: applies it, backs it up and takes over its startup entry.
pub fn try_import(settings: &mut Settings, source: &Path, backups: &Path) -> Option<LegacyImport> {
    let legacy = LegacyConfig::parse(&std::fs::read(source).ok()?)?;
    if !apply(settings, &legacy) {
        return None;
    }

    let backup = backups.join(format!(
        "FLDiscordRPC-config-{}.json",
        chrono::Local::now().format("%Y%m%d-%H%M%S")
    ));
    let backup = std::fs::copy(source, &backup).ok().map(|_| backup);

    // The old entry points at a script inside a temp folder that no longer exists. When it was
    // switched on, the new app takes over so the user does not lose autostart.
    // Debug builds leave the old entry alone: only the installed release takes it over.
    let startup_entry_taken_over = !cfg!(debug_assertions) && autostart::remove_legacy();
    if startup_entry_taken_over {
        settings.general.run_at_startup = true;
    }

    Some(LegacyImport {
        source: source.to_path_buf(),
        backup,
        startup_entry_taken_over,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The exact file found on the author's machine after running v1.3.24c.
    const REAL_CONFIG: &str = r#"{
  "playing": true,
  "status": "Sound Design",
  "custom_statuses": [],
  "custom_project_name": "",
  "custom_name_enabled": true,
  "activity_enabled": true,
  "theme": "dark",
  "today_session_time": 408.4361550807953,
  "show_flp_extension": true
}"#;

    fn import(json: &str) -> (Settings, bool) {
        let legacy = LegacyConfig::parse(json.as_bytes()).expect("valid settings JSON");
        let mut settings = Settings::default();
        let imported = apply(&mut settings, &legacy);
        (settings, imported)
    }

    #[test]
    fn imports_the_real_world_config() {
        let (settings, imported) = import(REAL_CONFIG);
        assert!(imported);
        assert_eq!(settings.presence.status, "Sound Design");
        assert_eq!(settings.presence.transport, TransportMode::Playing);
        assert!(settings.presence.enabled);
        assert!(settings.presence.custom_project_enabled);
        assert!(settings.presence.show_extension);
        assert_eq!(settings.general.theme, Theme::Dark);
        // The saved "session time" was only the length of the last session, so it is not imported.
        assert_eq!(settings.stats, super::super::model::Stats::default());
    }

    #[test]
    fn maps_every_legacy_key() {
        let (settings, _) = import(
            r#"{"playing":false,"status":"Focus","custom_statuses":[" One ","Two",""],"custom_project_name":"Secret mix",
                "custom_name_enabled":true,"activity_enabled":false,"theme":"light","show_flp_extension":false}"#,
        );
        assert_eq!(settings.presence.transport, TransportMode::Idle);
        assert_eq!(settings.presence.status, "Focus");
        assert_eq!(settings.presence.custom_statuses, vec!["One", "Two"]);
        assert_eq!(settings.presence.custom_project_name, "Secret mix");
        assert!(settings.presence.custom_project_enabled);
        assert!(!settings.presence.enabled);
        assert_eq!(settings.general.theme, Theme::Light);
        assert!(!settings.presence.show_extension);
    }

    #[test]
    fn partial_files_keep_defaults_for_missing_keys() {
        let (settings, imported) = import(r#"{"status":"Editing"}"#);
        assert!(imported);
        assert_eq!(
            settings.presence,
            Presence {
                status: "Editing".into(),
                ..Presence::default()
            }
        );
    }

    #[test]
    fn an_empty_file_imports_nothing() {
        let (settings, imported) = import("{}");
        assert!(!imported);
        assert_eq!(settings, Settings::default());
    }

    #[test]
    fn unreadable_files_are_refused() {
        for json in ["", "{ not json", "[1,2,3]", "\"text\"", "null"] {
            assert!(LegacyConfig::parse(json.as_bytes()).is_none(), "{json:?}");
        }
    }

    #[test]
    fn mistyped_or_unknown_keys_do_not_break_the_import() {
        let (settings, imported) = import(
            r#"{"status":"Mixing","playing":"yes","theme":7,"custom_statuses":"nope","future_key":1}"#,
        );
        assert!(imported);
        assert_eq!(settings.presence.status, "Mixing");
        assert_eq!(settings.presence.transport, TransportMode::Playing);
        assert!(settings.presence.custom_statuses.is_empty());
        assert_eq!(settings.general.theme, Theme::Dark);
    }
}
