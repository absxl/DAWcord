//! DAW detection: a registry of definitions plus a matcher that runs on a window snapshot.
//!
//! Detection is pure: the platform layer takes a snapshot of the top-level windows and this
//! module decides what it means, which keeps the rules unit-testable without a live DAW.

mod registry;

use serde::Serialize;

use crate::platform::windows::WinInfo;

pub use registry::{registry, theme, themes, BRAND, STATUS_PRESETS};

/// Shown when the DAW has no project loaded.
pub const DEFAULT_UNSAVED_NAME: &str = "Untitled";

/// Colours the UI borrows from a DAW, sampled from each DAW's default theme.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DawTheme {
    pub id: &'static str,
    pub label: &'static str,
    pub accent: &'static str,
    pub accent_2: &'static str,
    pub led: &'static str,
    pub chart: [&'static str; 6],
}

#[derive(Debug, PartialEq, Eq)]
pub struct DawDef {
    pub id: &'static str,
    pub name: &'static str,
    pub vendor: &'static str,
    /// Lower-case executable file names.
    pub exe_names: &'static [&'static str],
    /// Lower-case executable file name prefixes, for DAWs whose executable carries its edition.
    pub exe_prefixes: &'static [&'static str],
    /// Window classes of the main window. Empty when unknown; then the title decides alone.
    pub window_classes: &'static [&'static str],
    /// Lower-case text every main window title contains.
    pub title_marker: &'static str,
    /// Project file extensions a title may show.
    pub extensions: &'static [&'static str],
    /// Discord Rich Presence asset key of this DAW's artwork.
    pub discord_asset: &'static str,
    /// Bundled image for the in-app preview.
    pub art: &'static str,
    pub theme: DawTheme,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DetectedDaw {
    pub def: &'static DawDef,
    pub pid: u32,
    pub hwnd: isize,
    pub exe: String,
    pub title: String,
    /// Project name without extension, or "Untitled".
    pub project: String,
    /// File name including its extension, when the title shows one.
    pub file_name: Option<String>,
}

impl DetectedDaw {
    /// Name used for statistics: the real file name, never a custom display name.
    pub fn stats_name(&self) -> String {
        self.file_name
            .clone()
            .unwrap_or_else(|| self.project.clone())
    }
}

impl DawDef {
    fn exe_matches(&self, exe: &str) -> bool {
        let exe = exe.to_ascii_lowercase();
        self.exe_names.contains(&exe.as_str())
            || self
                .exe_prefixes
                .iter()
                .any(|prefix| exe.starts_with(prefix))
    }

    fn class_matches(&self, class: &str) -> bool {
        self.window_classes
            .iter()
            .any(|known| known.eq_ignore_ascii_case(class))
    }

    fn title_has_marker(&self, title: &str) -> bool {
        title
            .to_ascii_lowercase()
            .rfind(self.title_marker)
            .is_some()
    }

    /// Splits `"<project> - <DAW> <version>"` into the project name without extension and the
    /// file name as shown. Both are `None` when the title carries no project.
    fn project_from_title(&self, title: &str) -> (Option<String>, Option<String>) {
        let Some(marker_at) = title.to_ascii_lowercase().rfind(self.title_marker) else {
            return (None, None);
        };
        let head = title[..marker_at].trim_end();
        let head = head
            .strip_suffix(['-', '–', '—'])
            .unwrap_or(head)
            .trim_end();
        if head.is_empty() {
            return (None, None);
        }
        for extension in self.extensions {
            // `split_at_checked` refuses to cut inside a multi-byte character.
            let Some(split) = head.len().checked_sub(extension.len()) else {
                continue;
            };
            let Some((stem, shown_extension)) = head.split_at_checked(split) else {
                continue;
            };
            if !stem.is_empty() && shown_extension.eq_ignore_ascii_case(extension) {
                return (Some(stem.to_string()), Some(head.to_string()));
            }
        }
        (Some(head.to_string()), None)
    }
}

fn best_match(def: &'static DawDef, windows: &[WinInfo]) -> Option<DetectedDaw> {
    let class_decides = !def.window_classes.is_empty();
    windows
        .iter()
        .filter(|window| window.visible && def.exe_matches(&window.exe))
        // The process must always match, so a browser tab named after a DAW can never qualify.
        // With a known window class, the class or the title may match; otherwise only the title.
        .filter(|window| {
            (class_decides && def.class_matches(&window.class))
                || def.title_has_marker(&window.title)
        })
        // A DAW can own several top-level windows (Edit and Mix in Pro Tools); take the largest.
        .max_by_key(|window| window.area)
        .map(|window| {
            let (project, file_name) = def.project_from_title(&window.title);
            DetectedDaw {
                def,
                pid: window.pid,
                hwnd: window.hwnd,
                exe: window.exe.clone(),
                title: window.title.clone(),
                project: project.unwrap_or_else(|| DEFAULT_UNSAVED_NAME.to_string()),
                file_name,
            }
        })
}

/// Every enabled DAW that is currently running, in registry order.
pub fn detect_all(
    windows: &[WinInfo],
    is_enabled: impl Fn(&'static str) -> bool,
) -> Vec<DetectedDaw> {
    registry()
        .iter()
        .filter(|def| is_enabled(def.id))
        .filter_map(|def| best_match(def, windows))
        .collect()
}

/// Chooses which of the running DAWs to show. A pinned DAW always wins; otherwise the DAW that
/// owns the foreground window, then the one shown before so the choice is stable.
pub fn pick(
    mut candidates: Vec<DetectedDaw>,
    foreground: Option<u32>,
    pinned: Option<&str>,
    previous: Option<&str>,
) -> Option<DetectedDaw> {
    if candidates.is_empty() {
        return None;
    }
    let index = pinned
        .and_then(|id| candidates.iter().position(|daw| daw.def.id == id))
        .or_else(|| foreground.and_then(|pid| candidates.iter().position(|daw| daw.pid == pid)))
        .or_else(|| previous.and_then(|id| candidates.iter().position(|daw| daw.def.id == id)))
        .unwrap_or(0);
    Some(candidates.swap_remove(index))
}

/// True when the same DAW still shows the same project.
pub fn is_same_project(a: &DetectedDaw, b: &DetectedDaw) -> bool {
    a.pid == b.pid && a.def.id == b.def.id && a.project == b.project && a.file_name == b.file_name
}

#[cfg(test)]
mod tests {
    use super::*;

    fn win(pid: u32, exe: &str, class: &str, title: &str, area: i64) -> WinInfo {
        WinInfo {
            hwnd: pid as isize * 10 + area as isize,
            pid,
            exe: exe.into(),
            class: class.into(),
            title: title.into(),
            visible: true,
            area,
        }
    }

    fn all(windows: &[WinInfo]) -> Vec<DetectedDaw> {
        detect_all(windows, |_| true)
    }

    fn one(windows: &[WinInfo]) -> DetectedDaw {
        let mut found = all(windows);
        assert_eq!(found.len(), 1, "{found:?}");
        found.swap_remove(0)
    }

    #[test]
    fn fl_studio_with_a_project_verified_live() {
        let daw = one(&[win(
            18480,
            "FL64.exe",
            "TFruityLoopsMainForm",
            "geradaso.flp - FL Studio 2024",
            2_400_000,
        )]);
        assert_eq!(daw.def.id, "fl_studio");
        assert_eq!(daw.project, "geradaso");
        assert_eq!(daw.file_name.as_deref(), Some("geradaso.flp"));
    }

    #[test]
    fn fl_studio_without_a_project_is_untitled() {
        // Seen in the old app's log: FL Studio 2024 with nothing loaded.
        let daw = one(&[win(
            1,
            "FL64.exe",
            "TFruityLoopsMainForm",
            "FL Studio 2024",
            100,
        )]);
        assert_eq!(daw.def.id, "fl_studio");
        assert_eq!(daw.project, "Untitled");
        assert_eq!(daw.file_name, None);
    }

    #[test]
    fn a_project_named_after_the_daw_still_resolves() {
        let daw = one(&[win(
            1,
            "FL64.exe",
            "TFruityLoopsMainForm",
            "FL Studio Basics.FLP - FL Studio 21",
            100,
        )]);
        assert_eq!(daw.project, "FL Studio Basics");
        assert_eq!(daw.file_name.as_deref(), Some("FL Studio Basics.FLP"));
    }

    #[test]
    fn fl_studio_title_without_the_known_class_still_matches() {
        let daw = one(&[win(
            1,
            "FL64.exe",
            "SomethingNew",
            "Mix.flp - FL Studio 2025",
            100,
        )]);
        assert_eq!(daw.project, "Mix");
    }

    #[test]
    fn a_browser_tab_named_after_a_daw_is_ignored() {
        assert!(all(&[win(
            7,
            "chrome.exe",
            "Chrome_WidgetWin_1",
            "Tips - FL Studio 20 basics - YouTube",
            500
        )])
        .is_empty());
        assert!(all(&[win(
            7,
            "msedge.exe",
            "Chrome_WidgetWin_1",
            "Ableton Live 12 review",
            500
        )])
        .is_empty());
        assert!(all(&[win(
            7,
            "explorer.exe",
            "CabinetWClass",
            "Pro Tools - File Explorer",
            500
        )])
        .is_empty());
    }

    #[test]
    fn hidden_windows_are_ignored() {
        let mut hidden = win(
            1,
            "FL64.exe",
            "TFruityLoopsMainForm",
            "Mix.flp - FL Studio 2024",
            500,
        );
        hidden.visible = false;
        assert!(all(&[hidden]).is_empty());
    }

    #[test]
    fn unrelated_windows_do_not_match() {
        assert!(all(&[
            win(1, "Discord.exe", "Chrome_WidgetWin_1", "Discord", 500),
            win(2, "devenv.exe", "HwndWrapper", "DAWcord.sln", 500)
        ])
        .is_empty());
    }

    #[test]
    fn ableton_live_editions_and_versions() {
        for exe in [
            "Ableton Live 12 Suite.exe",
            "Ableton Live 11 Standard.exe",
            "Ableton Live 10 Lite.exe",
            "ableton live 12.1.exe",
        ] {
            let daw = one(&[win(
                3,
                exe,
                "Ableton Live Window Class",
                "My Song.als - Ableton Live 12 Suite",
                900,
            )]);
            assert_eq!(daw.def.id, "ableton", "{exe}");
            assert_eq!(daw.project, "My Song");
            assert_eq!(daw.file_name.as_deref(), Some("My Song.als"));
        }
        let unsaved = one(&[win(
            3,
            "Ableton Live 11 Intro.exe",
            "",
            "Untitled - Ableton Live 11 Intro",
            900,
        )]);
        assert_eq!(unsaved.project, "Untitled");
        assert_eq!(unsaved.file_name, None);
    }

    #[test]
    fn pro_tools_sessions() {
        let with_ext = one(&[win(
            4,
            "Pro Tools.exe",
            "MainEditor",
            "Session Blues.ptx - Pro Tools 2024.10.0",
            900,
        )]);
        assert_eq!(with_ext.def.id, "pro_tools");
        assert_eq!(with_ext.project, "Session Blues");
        let plain = one(&[win(
            4,
            "Pro Tools Ultimate.exe",
            "",
            "Session Blues - Pro Tools Ultimate 2023.12",
            900,
        )]);
        assert_eq!(plain.project, "Session Blues");
        assert_eq!(plain.file_name, None);
        let legacy_exe = one(&[win(4, "ProTools.exe", "", "Jam - Pro Tools", 900)]);
        assert_eq!(legacy_exe.def.id, "pro_tools");
    }

    #[test]
    fn the_largest_window_wins_for_one_daw() {
        let daw = one(&[
            win(
                4,
                "Pro Tools.exe",
                "Mix",
                "Song - Pro Tools 2024.10.0",
                400_000,
            ),
            win(
                4,
                "Pro Tools.exe",
                "Edit",
                "Song - Pro Tools 2024.10.0",
                2_000_000,
            ),
        ]);
        assert_eq!(daw.hwnd, 4 * 10 + 2_000_000);
    }

    #[test]
    fn disabled_daws_are_skipped() {
        let windows = [
            win(
                1,
                "FL64.exe",
                "TFruityLoopsMainForm",
                "Mix.flp - FL Studio 2024",
                10,
            ),
            win(
                3,
                "Ableton Live 12 Suite.exe",
                "",
                "Song - Ableton Live 12 Suite",
                10,
            ),
        ];
        let found = detect_all(&windows, |id| id != "ableton");
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].def.id, "fl_studio");
    }

    #[test]
    fn pick_prefers_the_pinned_then_the_foreground_daw() {
        let windows = [
            win(
                1,
                "FL64.exe",
                "TFruityLoopsMainForm",
                "Mix.flp - FL Studio 2024",
                10,
            ),
            win(
                3,
                "Ableton Live 12 Suite.exe",
                "",
                "Song - Ableton Live 12 Suite",
                10,
            ),
        ];

        assert_eq!(
            pick(detect_all(&windows, |_| true), None, None, None).map(|daw| daw.def.id),
            Some("fl_studio"),
            "registry order by default"
        );
        assert_eq!(
            pick(detect_all(&windows, |_| true), Some(3), None, None).map(|daw| daw.def.id),
            Some("ableton"),
            "the foreground DAW wins"
        );
        assert_eq!(
            pick(
                detect_all(&windows, |_| true),
                Some(3),
                Some("fl_studio"),
                None
            )
            .map(|daw| daw.def.id),
            Some("fl_studio"),
            "a pinned DAW beats the foreground"
        );
        assert_eq!(
            pick(
                detect_all(&windows, |_| true),
                Some(99),
                None,
                Some("ableton")
            )
            .map(|daw| daw.def.id),
            Some("ableton"),
            "the previous choice is sticky"
        );
        assert_eq!(pick(Vec::new(), None, None, None), None);
    }

    #[test]
    fn same_project_ignores_title_version_changes() {
        let a = one(&[win(
            1,
            "FL64.exe",
            "TFruityLoopsMainForm",
            "Mix.flp - FL Studio 2024",
            10,
        )]);
        let b = one(&[win(
            1,
            "FL64.exe",
            "TFruityLoopsMainForm",
            "Mix.flp - FL Studio 2025",
            10,
        )]);
        let c = one(&[win(
            1,
            "FL64.exe",
            "TFruityLoopsMainForm",
            "Other.flp - FL Studio 2025",
            10,
        )]);
        let d = one(&[win(
            2,
            "FL64.exe",
            "TFruityLoopsMainForm",
            "Mix.flp - FL Studio 2025",
            10,
        )]);
        assert!(is_same_project(&a, &b));
        assert!(!is_same_project(&a, &c));
        assert!(!is_same_project(&a, &d));
    }

    #[test]
    fn non_ascii_project_names_survive() {
        let daw = one(&[win(
            1,
            "FL64.exe",
            "TFruityLoopsMainForm",
            "Caffè – Nº 5.flp - FL Studio 2024",
            10,
        )]);
        assert_eq!(daw.project, "Caffè – Nº 5");
        assert_eq!(daw.file_name.as_deref(), Some("Caffè – Nº 5.flp"));
        // The extension check must not cut inside a multi-byte character.
        let tricky = one(&[win(
            1,
            "FL64.exe",
            "TFruityLoopsMainForm",
            "♫x♫.flp - FL Studio 2024",
            10,
        )]);
        assert_eq!(tricky.project, "♫x♫");
    }
}
