//! Reads the Windows theme so the tray glyph and the first window frame match it.

use windows::Win32::System::Registry::HKEY_CURRENT_USER;

use super::reg;

const PERSONALIZE_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";

/// True when the taskbar uses the light theme.
pub fn is_light() -> bool {
    reg::read_dword(HKEY_CURRENT_USER, PERSONALIZE_KEY, "SystemUsesLightTheme") == Some(1)
}

/// True when apps use the light theme (the "Windows mode" setting).
pub fn apps_use_light() -> bool {
    reg::read_dword(HKEY_CURRENT_USER, PERSONALIZE_KEY, "AppsUseLightTheme") == Some(1)
}
