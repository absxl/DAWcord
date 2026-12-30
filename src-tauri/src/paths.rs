//! Where DAWcord keeps its files. Everything lives in one folder under %APPDATA%.

use std::io;
use std::path::{Path, PathBuf};

/// Name of the old FL Discord RPC data folder, and of its startup registry value.
pub const LEGACY_APP_NAME: &str = "FLDiscordRPC";

/// Keeps everything in another folder: to try the app with fresh settings, or to test a
/// release build without touching the real ones. Nothing is imported from the old app.
pub(crate) const DATA_DIR_OVERRIDE: &str = "DAWCORD_DATA_DIR";

#[derive(Debug, Clone)]
pub struct AppPaths {
    pub data: PathBuf,
    pub logs: PathBuf,
    /// Copies of files that were imported or replaced, such as the legacy config.
    pub backups: PathBuf,
    /// Update markers and history.
    pub updates: PathBuf,
    /// `config.json` of the old app, present only on machines that ran it.
    pub legacy_config: Option<PathBuf>,
}

impl AppPaths {
    pub fn init() -> io::Result<Self> {
        if let Some(data) = std::env::var_os(DATA_DIR_OVERRIDE).filter(|value| !value.is_empty()) {
            return Self::in_dir(PathBuf::from(data), None);
        }
        // Debug builds get their own folder so experiments never touch real settings.
        let app_name = if cfg!(debug_assertions) {
            "DAWcord-dev"
        } else {
            "DAWcord"
        };
        let roaming = dirs::data_dir()
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "%APPDATA% is not available"))?;
        let legacy_config =
            Some(roaming.join(LEGACY_APP_NAME).join("config.json")).filter(|path| path.is_file());
        Self::in_dir(roaming.join(app_name), legacy_config)
    }

    fn in_dir(data: PathBuf, legacy_config: Option<PathBuf>) -> io::Result<Self> {
        let paths = Self {
            legacy_config,
            logs: data.join("logs"),
            backups: data.join("backups"),
            updates: data.join("updates"),
            data,
        };
        for dir in [&paths.data, &paths.logs, &paths.backups, &paths.updates] {
            std::fs::create_dir_all(dir)?;
        }
        Ok(paths)
    }

    pub fn settings_file(&self) -> PathBuf {
        self.data.join("settings.json")
    }

    pub fn stats_file(&self) -> PathBuf {
        self.data.join("stats.db")
    }
}

/// Windows-style path text for the UI and logs.
pub fn display(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_and_stats_live_next_to_each_other() {
        let paths = AppPaths {
            data: PathBuf::from(r"C:\Users\me\AppData\Roaming\DAWcord"),
            ..AppPaths::init().unwrap()
        };
        assert_eq!(
            paths.settings_file(),
            PathBuf::from(r"C:\Users\me\AppData\Roaming\DAWcord\settings.json")
        );
        assert_eq!(
            paths.stats_file(),
            PathBuf::from(r"C:\Users\me\AppData\Roaming\DAWcord\stats.db")
        );
    }
}
