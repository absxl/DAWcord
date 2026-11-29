//! The per-user startup entry (`HKCU\...\Run`), written directly so the value name and
//! arguments stay under our control and the old app's entry can be taken over.

use std::io;

use windows::Win32::System::Registry::HKEY_CURRENT_USER;

use super::reg;
use crate::paths::LEGACY_APP_NAME;

const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
/// Debug builds use their own value so experiments never change what starts with Windows.
const VALUE_NAME: &str = if cfg!(debug_assertions) {
    "DAWcord-dev"
} else {
    "DAWcord"
};

/// Command line stored in the Run key for the current executable.
pub fn command() -> io::Result<String> {
    let exe = std::env::current_exe()?;
    Ok(format!("\"{}\" --autostart", exe.display()))
}

pub fn set(enabled: bool) -> io::Result<()> {
    if enabled {
        let command = command()?;
        reg::set_string(HKEY_CURRENT_USER, RUN_KEY, VALUE_NAME, &command)
    } else {
        reg::delete_value(HKEY_CURRENT_USER, RUN_KEY, VALUE_NAME).map(|_| ())
    }
}

/// Re-points an existing entry at the current executable, for a portable exe that moved.
/// Returns true when the entry was rewritten.
pub fn repair() -> io::Result<bool> {
    let Some(current) = reg::read_string(HKEY_CURRENT_USER, RUN_KEY, VALUE_NAME) else {
        return Ok(false);
    };
    if current == command()? {
        return Ok(false);
    }
    set(true)?;
    Ok(true)
}

/// Removes the old FL Discord RPC startup entry. Returns true when it existed.
pub fn remove_legacy() -> bool {
    reg::delete_value(HKEY_CURRENT_USER, RUN_KEY, LEGACY_APP_NAME).unwrap_or(false)
}
