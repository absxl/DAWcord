//! The main window: created on demand and closed while it stays hidden in the tray, so the app
//! occupies only the small Rust core when nobody is looking at it. The last size and place are
//! remembered, so the window comes back where it was left.

use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::window::Color;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::app::App;
use crate::config::Theme;
use crate::platform::taskbar;

pub const LABEL: &str = "main";
/// Hidden this long, the webview is released to free memory.
const SUSPEND_AFTER: Duration = Duration::from_secs(20);
const DEFAULT_WIDTH: f64 = 1120.0;
const DEFAULT_HEIGHT: f64 = 760.0;
const MIN_WIDTH: f64 = 940.0;
const MIN_HEIGHT: f64 = 640.0;

const DARK: Color = Color(18, 18, 21, 255);
const LIGHT: Color = Color(246, 246, 248, 255);
const OLED: Color = Color(0, 0, 0, 255);

/// Paints the window in the final theme before the first frame, so there is no white flash.
fn background(app: &AppHandle) -> Color {
    match app
        .try_state::<App>()
        .map(|state| state.settings.get().general.theme)
    {
        Some(Theme::Light) => LIGHT,
        Some(Theme::Oled) => OLED,
        Some(Theme::System) if taskbar::apps_use_light() => LIGHT,
        _ => DARK,
    }
}

// ---- Where the window was left ---------------------------------------------------------------

/// The window's last size and place, in logical pixels so that they mean the same on every
/// display scale. A maximized window keeps the place it had before, to come back to.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Placement {
    width: f64,
    height: f64,
    x: i32,
    y: i32,
    maximized: bool,
}

impl Default for Placement {
    fn default() -> Self {
        Self {
            width: DEFAULT_WIDTH,
            height: DEFAULT_HEIGHT,
            x: 0,
            y: 0,
            maximized: false,
        }
    }
}

impl Placement {
    /// Never smaller than the window is allowed to be, and never a size that is not a number.
    fn normalized(self) -> Self {
        let size = |value: f64, minimum: f64, default: f64| {
            if value.is_finite() && value >= minimum {
                value
            } else {
                default
            }
        };
        Self {
            width: size(self.width, MIN_WIDTH, DEFAULT_WIDTH),
            height: size(self.height, MIN_HEIGHT, DEFAULT_HEIGHT),
            ..self
        }
    }
}

fn placement_file(app: &AppHandle) -> Option<PathBuf> {
    app.try_state::<App>()
        .map(|state| state.paths.data.join("window.json"))
}

fn load_placement(app: &AppHandle) -> Option<Placement> {
    let path = placement_file(app)?;
    let bytes = std::fs::read(path).ok()?;
    serde_json::from_slice::<Placement>(&bytes)
        .ok()
        .map(Placement::normalized)
}

/// Remembers where the window is, so that the next one opens there. Called whenever the window
/// is hidden and when the app exits.
pub fn remember(app: &AppHandle) {
    let Some(window) = app.get_webview_window(LABEL) else {
        return;
    };
    let mut placement = load_placement(app).unwrap_or_default();
    if window.is_maximized().unwrap_or(false) {
        placement.maximized = true;
    } else {
        placement.maximized = false;
        // A minimized window reports a placeholder place; the real one is kept from before.
        if !window.is_minimized().unwrap_or(false) {
            let scale = window.scale_factor().unwrap_or(1.0);
            // The inner size, because that is what the window is created with; the outer one
            // includes Windows' invisible resize borders.
            if let (Ok(size), Ok(position)) = (window.inner_size(), window.outer_position()) {
                placement.width = size.width as f64 / scale;
                placement.height = size.height as f64 / scale;
                placement.x = (position.x as f64 / scale).round() as i32;
                placement.y = (position.y as f64 / scale).round() as i32;
            }
        }
    }
    let Some(path) = placement_file(app) else {
        return;
    };
    let saved = match serde_json::to_vec_pretty(&placement.normalized()) {
        Ok(body) => body,
        Err(error) => {
            tracing::debug!(%error, "the window's place was not saved");
            return;
        }
    };
    if let Err(error) = std::fs::write(path, saved) {
        tracing::debug!(%error, "the window's place was not saved");
    }
}

/// Whether a rectangle still reaches into a display: `(x, y, width, height)` for both. A
/// window kept on a display that was unplugged would otherwise open where nobody can reach it.
fn reaches(window: (i64, i64, i64, i64), display: (i64, i64, i64, i64)) -> bool {
    let (wx, wy, ww, wh) = window;
    let (dx, dy, dw, dh) = display;
    let overlap_x = i64::min(wx + ww, dx + dw) - i64::max(wx, dx);
    let overlap_y = i64::min(wy + wh, dy + dh) - i64::max(wy, dy);
    // The title bar has to be on the display, or the window cannot be moved back.
    overlap_x >= 80 && overlap_y >= 24
}

fn on_a_display(window: &WebviewWindow) -> bool {
    let (Ok(Some(monitor)), Ok(size), Ok(position)) = (
        window.current_monitor(),
        window.outer_size(),
        window.outer_position(),
    ) else {
        return false;
    };
    let (area, origin) = (monitor.size(), monitor.position());
    reaches(
        (
            position.x as i64,
            position.y as i64,
            size.width as i64,
            size.height as i64,
        ),
        (
            origin.x as i64,
            origin.y as i64,
            area.width as i64,
            area.height as i64,
        ),
    )
}

// ---- Show and hide ---------------------------------------------------------------------------

pub fn ensure(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    if let Some(window) = app.get_webview_window(LABEL) {
        return Ok(window);
    }
    let saved = load_placement(app);
    let builder = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
        .title("DAWcord")
        .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
        .decorations(false)
        .visible(false)
        .resizable(true)
        .background_color(background(app));
    let window = match saved {
        Some(placement) => builder
            .inner_size(placement.width, placement.height)
            .position(placement.x as f64, placement.y as f64)
            .build()?,
        None => builder
            .inner_size(DEFAULT_WIDTH, DEFAULT_HEIGHT)
            .center()
            .build()?,
    };
    if saved.is_some() && !on_a_display(&window) {
        tracing::info!("the window was on a display that is gone; centering it");
        let _ = window.center();
    }
    Ok(window)
}

pub fn show(app: &AppHandle) {
    if let Ok(window) = ensure(app) {
        let _ = window.unminimize();
        // Maximizing shows a window, so it waits for here, when the interface is ready to be
        // seen. A window that is already maximized, hidden or not, is left alone.
        if load_placement(app).is_some_and(|placement| placement.maximized)
            && !window.is_maximized().unwrap_or(false)
        {
            let _ = window.maximize();
        }
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn hide(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.hide();
        remember(app);
        schedule_suspend(app);
    }
}

pub fn toggle(app: &AppHandle) {
    let visible = app
        .get_webview_window(LABEL)
        .is_some_and(|window| window.is_visible().unwrap_or(false));
    if visible {
        hide(app)
    } else {
        show(app)
    }
}

fn schedule_suspend(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(SUSPEND_AFTER);
        let Some(state) = app.try_state::<App>() else {
            return;
        };
        if !state.settings.get().general.suspend_ui {
            return;
        }
        let still_hidden = app
            .get_webview_window(LABEL)
            .is_some_and(|window| !window.is_visible().unwrap_or(true));
        if still_hidden {
            // Goes through the close-request handler, which lets hidden windows close.
            if let Some(window) = app.get_webview_window(LABEL) {
                tracing::debug!("releasing the hidden window");
                let _ = window.close();
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_placement_never_opens_smaller_than_the_window_can_be() {
        let small = Placement {
            width: 300.0,
            height: f64::NAN,
            x: -1920,
            y: 40,
            maximized: true,
        }
        .normalized();
        // Too small or not a number: the default size, not the smallest allowed one.
        assert_eq!((small.width, small.height), (DEFAULT_WIDTH, DEFAULT_HEIGHT));
        assert_eq!((small.x, small.y, small.maximized), (-1920, 40, true));

        let large = Placement {
            width: 1400.5,
            height: 900.0,
            ..Placement::default()
        }
        .normalized();
        assert_eq!((large.width, large.height), (1400.5, 900.0));
    }

    #[test]
    fn a_placement_survives_its_file() {
        let placement = Placement {
            width: 1200.0,
            height: 800.0,
            x: -1044,
            y: 12,
            maximized: true,
        };
        let text = serde_json::to_string(&placement).unwrap();
        assert!(text.contains("\"maximized\":true"), "{text}");
        let back: Placement = serde_json::from_str(&text).unwrap();
        assert_eq!(back, placement);
    }

    #[test]
    fn the_title_bar_has_to_be_on_a_display() {
        let display = (0, 0, 1920, 1080);
        assert!(reaches((100, 100, 1120, 760), display));
        // Only a corner reaches in: nothing left to grab.
        assert!(!reaches((1900, 1070, 1120, 760), display));
        // Mostly off to the left, but the title bar is still there.
        assert!(reaches((-1040, 10, 1120, 760), display));
        assert!(!reaches((-5000, 10, 1120, 760), display));
    }
}
