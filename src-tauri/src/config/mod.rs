//! The settings document: model, persistence and the import from the old app.

pub mod legacy;
pub mod model;
pub mod store;

pub use model::{
    AccentMode, Button, DawSettings, Discord, ElapsedMode, General, Language, LogLevel, Presence,
    Settings, Theme, TransportMode, UpdateChannel, Updates, DEFAULT_DISCORD_CLIENT_ID,
    DEFAULT_STATUS, MAX_CUSTOM_STATUSES, MAX_TEMPLATE_CHARS,
};
pub use store::{LoadReport, SettingsStore};
