//! The DAW registry. Adding a DAW is one `DawDef` entry here plus its artwork.
//!
//! Title formats were verified live where noted; the others follow the documented
//! `<project> - <DAW> <edition>` convention and can be checked in the app's Diagnostics page.

use super::{DawDef, DawTheme};

/// The eight status presets of the original app.
pub const STATUS_PRESETS: [&str; 8] = [
    "Creating",
    "Mixing",
    "Mastering",
    "Sound Design",
    "Arranging",
    "Composing",
    "Producing",
    "Editing",
];

/// Shown when no DAW is running.
pub const BRAND: DawTheme = DawTheme {
    id: "dawcord",
    label: "DAWcord",
    accent: "#8834F5",
    accent_2: "#A1AFFD",
    led: "#3BD26B",
    chart: [
        "#8834F5", "#A1AFFD", "#F45CB2", "#3B9EFF", "#F4BC41", "#3BD26B",
    ],
};

// FL Studio 21 default theme: blue-grey steel panels, the FL orange, lime LEDs, pastel clips.
const FL_STUDIO: DawTheme = DawTheme {
    id: "fl_studio",
    label: "FL Studio",
    accent: "#FF7E1B",
    accent_2: "#BDC7DB",
    led: "#A6E22E",
    chart: [
        "#FF7E1B", "#BDC7DB", "#E68AB0", "#8FD3F0", "#A6E22E", "#C9A0FF",
    ],
};

// Ableton Live default theme: amber toggles, cyan highlights, pastel clips, green meters.
const ABLETON: DawTheme = DawTheme {
    id: "ableton",
    label: "Ableton Live",
    accent: "#F4BC41",
    accent_2: "#6DEAFC",
    led: "#35D08C",
    chart: [
        "#F4BC41", "#6DEAFC", "#FFA374", "#5CFFE8", "#FF6B6B", "#B49CFF",
    ],
};

// Pro Tools dark theme: steel-blue tool highlight, coral selections, acid-green meters.
const PRO_TOOLS: DawTheme = DawTheme {
    id: "pro_tools",
    label: "Pro Tools",
    accent: "#578AAE",
    accent_2: "#FE7E7D",
    led: "#B6BC16",
    chart: [
        "#578AAE", "#FE7E7D", "#9169DF", "#327775", "#B6BC16", "#C9B84C",
    ],
};

const DEFS: &[DawDef] = &[
    // Verified live on FL Studio 2024 (24.1.1): process FL64.exe, class TFruityLoopsMainForm,
    // title "geradaso.flp - FL Studio 2024" or plain "FL Studio 2024" with nothing loaded.
    DawDef {
        id: "fl_studio",
        name: "FL Studio",
        vendor: "Image-Line",
        exe_names: &["fl64.exe", "fl.exe", "fl32.exe"],
        exe_prefixes: &[],
        window_classes: &["TFruityLoopsMainForm"],
        title_marker: "fl studio",
        extensions: &[".flp"],
        discord_asset: "fl_logo",
        art: "/daw/fl_studio.png",
        theme: FL_STUDIO,
    },
    // The executable carries the edition and version, e.g. "Ableton Live 12 Suite.exe".
    DawDef {
        id: "ableton",
        name: "Ableton Live",
        vendor: "Ableton",
        exe_names: &[],
        exe_prefixes: &["ableton live"],
        window_classes: &[],
        title_marker: "ableton live",
        extensions: &[".als"],
        discord_asset: "ableton_live",
        art: "/daw/ableton_live.png",
        theme: ABLETON,
    },
    DawDef {
        id: "pro_tools",
        name: "Pro Tools",
        vendor: "Avid",
        exe_names: &[],
        exe_prefixes: &["pro tools", "protools"],
        window_classes: &[],
        title_marker: "pro tools",
        extensions: &[".ptx", ".ptxf"],
        discord_asset: "pro_tools",
        art: "/daw/pro_tools.png",
        theme: PRO_TOOLS,
    },
];

pub fn registry() -> &'static [DawDef] {
    DEFS
}

/// Every theme the UI can use: the brand theme first, then one per DAW.
pub fn themes() -> Vec<DawTheme> {
    std::iter::once(BRAND)
        .chain(DEFS.iter().map(|def| def.theme))
        .collect()
}

pub fn theme(id: &str) -> DawTheme {
    themes()
        .into_iter()
        .find(|theme| theme.id == id)
        .unwrap_or(BRAND)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_entry_is_self_consistent() {
        for def in DEFS {
            assert_eq!(
                theme(def.theme.id).id,
                def.id,
                "each DAW needs its own theme"
            );
            assert!(def.title_marker.is_ascii());
            assert!(def.art.starts_with("/daw/") && def.art.ends_with(".png"));
            assert!(def
                .discord_asset
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b == b'_'));
            assert!(def.extensions.iter().all(|ext| ext.starts_with('.')));
        }
        assert_eq!(themes().len(), DEFS.len() + 1);
        assert_eq!(theme("nope"), BRAND);
        assert_eq!(STATUS_PRESETS.len(), 8);
    }
}
