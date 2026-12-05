//! The Discord Rich Presence client: the IPC protocol and the connection manager.

pub(super) mod ipc;
pub mod manager;

pub use manager::{ConnView, DiscordManager};
