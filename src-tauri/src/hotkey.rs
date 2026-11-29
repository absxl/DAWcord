//! The global shortcut (Ctrl+Shift+F by default) that shows or hides the window. It uses
//! RegisterHotKey, so no keyboard hook is installed and no keystrokes are ever seen.

use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

/// Re-registers the shortcut. A hotkey that cannot be registered (usually taken by another app)
/// leaves the old one unregistered and returns an error for the UI.
pub fn apply(app: &AppHandle, hotkey: &str) -> Result<(), String> {
    let manager = app.global_shortcut();
    let shortcut: Shortcut = hotkey
        .trim()
        .parse()
        .map_err(|_| format!("\"{hotkey}\" is not a valid shortcut"))?;
    manager
        .unregister_all()
        .map_err(|error| error.to_string())?;
    manager
        .register(shortcut)
        .map_err(|_| format!("\"{hotkey}\" could not be registered; another app may be using it"))
}
