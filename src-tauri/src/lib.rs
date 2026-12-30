//! DAWcord: show your DAW sessions on Discord with Rich Presence.

mod app;
mod clock;
mod commands;
mod config;
mod daw;
mod discord;
mod engine;
mod heartbeat;
mod hotkey;
mod links;
mod logging;
mod paths;
mod platform;
mod presence;
mod stats;
mod tray;
mod updater;
mod window;

pub fn run() {
    app::run()
}
