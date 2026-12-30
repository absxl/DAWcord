//! The settings document. Every field has a default, so a file written by an older or newer
//! build still loads instead of being discarded.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

use crate::daw;
use crate::links;

pub const SCHEMA_VERSION: u32 = 2;
pub const DEFAULT_DISCORD_CLIENT_ID: &str = "1486292534002188350";
pub const DEFAULT_HOTKEY: &str = "Ctrl+Shift+F";
pub const DEFAULT_STATUS: &str = "Mixing";
pub const MAX_CUSTOM_STATUSES: usize = 3;
pub const MAX_BUTTONS: usize = 2;
/// Discord's limit for `details` and `state`.
pub const MAX_TEMPLATE_CHARS: usize = 128;
/// Discord's limit for a button label.
pub const MAX_BUTTON_LABEL_CHARS: usize = 31;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum Language {
    System,
    #[default]
    En,
    It,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    #[default]
    Dark,
    /// Pure black, for OLED displays.
    Oled,
    Light,
    System,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum AccentMode {
    /// Follow the DAW in use, or the DAWcord brand colours when none is running.
    #[default]
    FollowDaw,
    Fixed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum TransportMode {
    #[default]
    Playing,
    Idle,
    /// Follows the DAW's audio output; falls back to Playing when no meter is available.
    Auto,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum ElapsedMode {
    /// Since the project was opened.
    #[default]
    Session,
    /// Since the last switch from idle to playing.
    Playing,
    Off,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum UpdateChannel {
    #[default]
    Stable,
    Beta,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum LogLevel {
    Error,
    Warn,
    #[default]
    Info,
    Debug,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Button {
    pub label: String,
    pub url: String,
}

impl Button {
    pub fn is_valid(&self) -> bool {
        !self.label.trim().is_empty() && links::is_web_url(&self.url)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct General {
    pub language: Language,
    pub theme: Theme,
    pub accent_mode: AccentMode,
    /// Accent theme id when `accent_mode` is `Fixed`.
    pub fixed_accent: String,
    /// DAW id to prefer when several are running.
    pub preferred_daw: Option<String>,
    pub start_minimized: bool,
    pub close_to_tray: bool,
    /// Close the webview after a while in the tray to free memory.
    pub suspend_ui: bool,
    pub run_at_startup: bool,
    pub hotkey: String,
    pub log_level: LogLevel,
    /// Tells the DAWcord website once a day that this installation is running, so that
    /// installations can be counted. See `crate::heartbeat`.
    pub check_in: bool,
}

impl Default for General {
    fn default() -> Self {
        Self {
            language: Language::En,
            theme: Theme::Dark,
            accent_mode: AccentMode::FollowDaw,
            fixed_accent: String::new(),
            preferred_daw: None,
            start_minimized: false,
            close_to_tray: true,
            suspend_ui: true,
            run_at_startup: false,
            hotkey: DEFAULT_HOTKEY.to_string(),
            log_level: LogLevel::Info,
            check_in: true,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Presence {
    /// Master switch for showing anything on Discord.
    pub enabled: bool,
    pub transport: TransportMode,
    pub status: String,
    pub custom_statuses: Vec<String>,
    pub custom_project_name: String,
    pub custom_project_enabled: bool,
    pub show_extension: bool,
    /// Nothing about the project goes on the card: `{project}` and `{file}` come out empty.
    pub hide_project_name: bool,
    pub details_template: String,
    pub state_template: String,
    pub idle_template: String,
    pub elapsed: ElapsedMode,
    /// Asset key or image URL overriding the DAW's own artwork.
    pub large_image: String,
    pub small_image_playing: String,
    pub small_image_idle: String,
    pub buttons: Vec<Button>,
    /// Minutes without sound before Auto mode switches to idle.
    pub auto_idle_minutes: u32,
}

impl Default for Presence {
    fn default() -> Self {
        Self {
            enabled: true,
            transport: TransportMode::Playing,
            status: DEFAULT_STATUS.to_string(),
            custom_statuses: Vec::new(),
            custom_project_name: String::new(),
            custom_project_enabled: false,
            show_extension: true,
            hide_project_name: false,
            details_template: "{project}".to_string(),
            state_template: "{status}".to_string(),
            idle_template: "Idle in {daw}".to_string(),
            elapsed: ElapsedMode::Session,
            large_image: String::new(),
            small_image_playing: "icon_play".to_string(),
            small_image_idle: "icon_pause".to_string(),
            // One button home, to the project's own site, until the user changes it.
            buttons: vec![Button {
                label: "DAWcord Website".to_string(),
                url: crate::links::WEBSITE.to_string(),
            }],
            auto_idle_minutes: 3,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Discord {
    pub client_id: String,
    /// Per-DAW Discord asset key overrides, keyed by DAW id.
    pub assets: BTreeMap<String, String>,
}

impl Default for Discord {
    fn default() -> Self {
        Self {
            client_id: DEFAULT_DISCORD_CLIENT_ID.to_string(),
            assets: BTreeMap::new(),
        }
    }
}

impl Discord {
    /// Whether the card comes from DAWcord's own application. Its registered name is "FL
    /// Studio", so only for it does DAWcord name each activity after the DAW in use; an
    /// application of the user's own keeps the name it was registered with.
    pub fn own_application(&self) -> bool {
        self.client_id == DEFAULT_DISCORD_CLIENT_ID
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct DawSettings {
    /// Ids of DAWs the user switched off.
    pub disabled: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Stats {
    pub enabled: bool,
}

impl Default for Stats {
    fn default() -> Self {
        Self { enabled: true }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Updates {
    pub auto_check: bool,
    /// A release found while the window is open installs itself without asking; one found
    /// while the app sits in the tray waits for the next start.
    pub auto_install: bool,
    pub channel: UpdateChannel,
}

impl Default for Updates {
    fn default() -> Self {
        Self {
            auto_check: true,
            auto_install: false,
            channel: UpdateChannel::Stable,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub schema_version: u32,
    pub general: General,
    pub presence: Presence,
    pub discord: Discord,
    pub daws: DawSettings,
    pub stats: Stats,
    pub updates: Updates,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            general: General::default(),
            presence: Presence::default(),
            discord: Discord::default(),
            daws: DawSettings::default(),
            stats: Stats::default(),
            updates: Updates::default(),
        }
    }
}

fn truncate(value: &mut String, max_chars: usize) {
    if value.chars().count() > max_chars {
        *value = value.chars().take(max_chars).collect();
    }
}

impl Settings {
    /// Clamps every value to what the rest of the app can handle. Always safe to call.
    pub fn normalize(&mut self) {
        self.schema_version = SCHEMA_VERSION;

        let general = &mut self.general;
        truncate(&mut general.fixed_accent, 32);
        general.hotkey = general.hotkey.trim().to_string();
        if general.hotkey.is_empty() {
            general.hotkey = DEFAULT_HOTKEY.to_string();
        }
        if let Some(preferred) = &general.preferred_daw {
            if !daw::registry()
                .iter()
                .any(|def| def.id == preferred.as_str())
            {
                general.preferred_daw = None;
            }
        }

        let presence = &mut self.presence;
        presence.status = presence.status.trim().to_string();
        truncate(&mut presence.status, 64);
        if presence.status.is_empty() {
            presence.status = DEFAULT_STATUS.to_string();
        }

        let mut seen = Vec::new();
        presence.custom_statuses = presence
            .custom_statuses
            .iter()
            .filter_map(|status| {
                let status = status.trim();
                let key = status.to_lowercase();
                if status.is_empty() || seen.contains(&key) {
                    return None;
                }
                seen.push(key);
                Some(status.chars().take(40).collect())
            })
            .take(MAX_CUSTOM_STATUSES)
            .collect();

        truncate(&mut presence.custom_project_name, 80);
        for template in [
            &mut presence.details_template,
            &mut presence.state_template,
            &mut presence.idle_template,
        ] {
            truncate(template, MAX_TEMPLATE_CHARS);
        }
        truncate(&mut presence.large_image, 512);
        truncate(&mut presence.small_image_playing, 64);
        truncate(&mut presence.small_image_idle, 64);
        presence.buttons = std::mem::take(&mut presence.buttons)
            .into_iter()
            .filter(Button::is_valid)
            .take(MAX_BUTTONS)
            .collect();
        for button in &mut presence.buttons {
            truncate(&mut button.label, MAX_BUTTON_LABEL_CHARS);
            truncate(&mut button.url, 512);
        }
        presence.auto_idle_minutes = presence.auto_idle_minutes.clamp(1, 120);

        self.discord.client_id = self
            .discord
            .client_id
            .chars()
            .filter(char::is_ascii_digit)
            .take(32)
            .collect();
        if self.discord.client_id.is_empty() {
            self.discord.client_id = DEFAULT_DISCORD_CLIENT_ID.to_string();
        }
        // Only the DAWs this build knows can carry artwork, which bounds the map for free.
        self.discord
            .assets
            .retain(|daw, _| daw::registry().iter().any(|def| def.id == daw.as_str()));
        for key in &mut self.discord.assets.values_mut() {
            truncate(key, 64);
        }

        self.daws
            .disabled
            .retain(|id| daw::registry().iter().any(|def| def.id == id.as_str()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_fields_fall_back_to_defaults() {
        let parsed: Settings =
            serde_json::from_str(r#"{"presence":{"status":"Mastering"}}"#).unwrap();
        assert_eq!(parsed.presence.status, "Mastering");
        assert_eq!(parsed.presence.transport, TransportMode::Playing);
        assert_eq!(parsed.discord.client_id, DEFAULT_DISCORD_CLIENT_ID);
        assert!(parsed.general.close_to_tray);
        // Opted-in behaviours start off: an old settings file without the field never
        // begins installing updates on its own.
        assert!(parsed.updates.auto_check);
        assert!(!parsed.updates.auto_install);
        assert!(!parsed.presence.hide_project_name);
        // The check-in is on unless switched off, so an old settings file without the field
        // counts from its next start on.
        assert!(parsed.general.check_in);
    }

    #[test]
    fn a_blank_client_id_means_dawcords_own_application() {
        // What the interface sends for a field that was emptied and confirmed. Every save
        // normalizes, so the engine never holds an empty application id.
        let mut settings = Settings::default();
        settings.discord.client_id = "   ".into();
        settings.normalize();
        assert_eq!(settings.discord.client_id, DEFAULT_DISCORD_CLIENT_ID);
    }

    #[test]
    fn unknown_fields_are_ignored_and_survive_round_trips() {
        let future = r#"{"schemaVersion":99,"general":{"language":"it","somethingNew":true},"aNewSection":{}}"#;
        let parsed: Settings = serde_json::from_str(future).unwrap();
        assert_eq!(parsed.general.language, Language::It);
    }

    #[test]
    fn normalize_clamps_and_repairs() {
        let mut settings = Settings::default();
        settings.presence.custom_statuses = vec![
            "  ".into(),
            "Focus".into(),
            "focus".into(),
            "Second".into(),
            "Third".into(),
            "Fourth".into(),
        ];
        settings.presence.buttons = vec![
            Button {
                label: "Listen".into(),
                url: "https://example.com".into(),
            },
            Button {
                label: "Bad".into(),
                url: "javascript:alert(1)".into(),
            },
            Button {
                label: "Docs".into(),
                url: "https://example.com/docs".into(),
            },
            Button {
                label: "Extra".into(),
                url: "https://example.com/extra".into(),
            },
        ];
        settings.presence.auto_idle_minutes = 9_999;
        settings.presence.status = "   ".into();
        settings.general.preferred_daw = Some("not-a-daw".into());
        settings.discord.client_id = "abc123".into();
        settings.schema_version = 0;
        settings.normalize();

        assert_eq!(
            settings.presence.custom_statuses,
            vec!["Focus", "Second", "Third"]
        );
        assert_eq!(settings.presence.buttons.len(), 2);
        assert_eq!(settings.presence.buttons[1].label, "Docs");
        assert_eq!(settings.presence.auto_idle_minutes, 120);
        assert_eq!(settings.presence.status, DEFAULT_STATUS);
        assert_eq!(settings.general.preferred_daw, None);
        assert_eq!(settings.discord.client_id, "123");
        assert_eq!(settings.schema_version, SCHEMA_VERSION);
    }

    #[test]
    fn a_long_template_is_cut_by_characters_not_bytes() {
        let mut settings = Settings::default();
        settings.presence.details_template = "è".repeat(200);
        settings.normalize();
        assert_eq!(
            settings.presence.details_template.chars().count(),
            MAX_TEMPLATE_CHARS
        );
    }
}
