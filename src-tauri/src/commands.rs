//! The commands the UI calls over IPC. Each is a thin wrapper: settings go through the store,
//! the engine is nudged, and the real work lives in the module behind it.
//!
//! Command names are camelCase on the wire (`get_bootstrap` is `getBootstrap` in TypeScript).

use std::path::Path;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::app::{self, App};
use crate::config::{
    DawSettings, Discord, General, Presence, Settings, TransportMode, Updates, MAX_CUSTOM_STATUSES,
};
use crate::daw::{self, DawTheme};
use crate::engine::{RunningDaw, Snapshot};
use crate::heartbeat;
use crate::links;
use crate::logging;
use crate::platform::audio::AudioMonitor;
use crate::platform::windows;
use crate::window;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DawInfo {
    pub id: &'static str,
    pub name: &'static str,
    pub vendor: &'static str,
    pub theme: DawTheme,
    /// Discord asset key expected for this DAW's artwork.
    pub asset: &'static str,
    /// Bundled image used by the in-app preview.
    pub art: &'static str,
    pub extensions: Vec<String>,
    /// Lower-case text the main window title contains; helps users diagnose detection.
    pub title_marker: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: &'static str,
    pub data_dir: String,
    pub log_dir: String,
    /// Not running from the installed location, so no installer owns this copy.
    pub portable: bool,
    pub hotkey_error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Links {
    pub repo: &'static str,
    pub discord: &'static str,
    pub donate: &'static str,
    pub website: &'static str,
}

/// Everything the UI needs on first load, in one round trip.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bootstrap {
    pub settings: Settings,
    /// The Discord application DAWcord ships with. It is in use while the user's own ID is blank.
    pub default_discord_client_id: &'static str,
    pub load_report: crate::config::LoadReport,
    pub daws: Vec<DawInfo>,
    pub themes: Vec<DawTheme>,
    pub presets: Vec<String>,
    pub app: AppInfo,
    /// Outgoing links, so the UI and the tray menu can never disagree.
    pub links: Links,
    pub snapshot: Option<Snapshot>,
    /// The last update check, if one ran before this interface started.
    pub update: Option<crate::updater::UpdateCheck>,
    /// Whether the release notes of that update were already shown.
    pub update_announced: bool,
    /// The notes of a version that has just been installed, the first time.
    pub whats_new: Option<crate::updater::WhatsNew>,
}

fn daws() -> Vec<DawInfo> {
    daw::registry()
        .iter()
        .map(|def| DawInfo {
            id: def.id,
            name: def.name,
            vendor: def.vendor,
            theme: def.theme,
            asset: def.discord_asset,
            art: def.art,
            extensions: def
                .extensions
                .iter()
                .map(|extension| (*extension).to_string())
                .collect(),
            title_marker: def.title_marker,
        })
        .collect()
}

// ---- Plain functions, also used by the tray menu --------------------------------------------

/// Applies a settings change and its side effects, then tells the engine to re-evaluate.
pub fn patch(app: &AppHandle, change: impl FnOnce(&mut Settings)) -> Result<Settings, String> {
    let state = app.state::<App>();
    let was_counted = state.settings.get().general.check_in;
    let settings = state.settings.update(change)?;
    app::apply_side_effects(app, &settings);
    state.engine.settings_changed();
    // Switching the check-in off takes the installation out of the count as well.
    if heartbeat::switched_off(was_counted, settings.general.check_in) {
        heartbeat::forget(app);
    }
    Ok((*settings).clone())
}

pub fn set_transport_mode(app: &AppHandle, mode: TransportMode) {
    from_the_tray(
        app,
        patch(app, |settings| settings.presence.transport = mode),
    );
}

pub fn set_status(app: &AppHandle, status: &str) {
    from_the_tray(
        app,
        patch(app, |settings| {
            settings.presence.status = status.to_string()
        }),
    );
}

pub fn toggle_presence(app: &AppHandle) {
    let enabled = app.state::<App>().settings.get().presence.enabled;
    from_the_tray(
        app,
        patch(app, |settings| settings.presence.enabled = !enabled),
    );
}

/// The tray changes settings behind the interface's back, so it tells the interface what was
/// saved: a page that later sends its own section would otherwise put an old value back. The
/// tray cannot show a failed save, so that goes to the log instead of being dropped.
fn from_the_tray(app: &AppHandle, saved: Result<Settings, String>) {
    match saved {
        Ok(settings) => {
            if let Err(error) = app.emit("settings", &settings) {
                tracing::warn!("cannot tell the interface about a settings change: {error}");
            }
        }
        Err(error) => tracing::warn!("cannot change the settings from the tray: {error}"),
    }
}

/// Opens an https URL in the default browser. Anything else is refused, plain http included:
/// every address the app opens is https, and so are the links in its release notes. (A button
/// may still carry an http address; Discord shows those, the app never opens them.)
pub fn open_url(app: &AppHandle, url: &str) {
    if !url.starts_with("https://") {
        tracing::warn!("refusing to open a non-https URL: {url}");
        return;
    }
    if let Err(error) = app.opener().open_url(url, None::<&str>) {
        tracing::warn!("cannot open {url}: {error}");
    }
}

fn open_path(app: &AppHandle, path: &Path) {
    if let Err(error) = app.opener().open_path(path.to_string_lossy(), None::<&str>) {
        tracing::warn!("cannot open {}: {error}", path.display());
    }
}

pub fn open_logs(app: &AppHandle) {
    let state = app.state::<App>();
    // Where the log really is: if the log folder could not be opened at start, the file lives
    // in the temporary folder instead.
    let dir = state.log.dir();
    open_path(app, &dir);
}

fn try_add_custom_status(app: &AppHandle, name: String) -> Result<Settings, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("empty".into());
    }
    let current = app.state::<App>().settings.get();
    let taken = current
        .presence
        .custom_statuses
        .iter()
        .any(|status| status.eq_ignore_ascii_case(&name))
        || daw::STATUS_PRESETS.contains(&name.as_str());
    if taken {
        return Err("duplicate".into());
    }
    if current.presence.custom_statuses.len() >= MAX_CUSTOM_STATUSES {
        return Err("full".into());
    }
    // A new status becomes the current one, as it did in the original app.
    patch(app, |settings| {
        settings.presence.status = name.clone();
        settings.presence.custom_statuses.push(name);
    })
}

fn try_remove_custom_status(app: &AppHandle, name: String) -> Result<Settings, String> {
    patch(app, |settings| {
        settings
            .presence
            .custom_statuses
            .retain(|status| *status != name);
        if settings.presence.status == name {
            settings.presence.status = crate::config::DEFAULT_STATUS.to_string();
        }
    })
}

fn reset_settings_to_defaults(app: &AppHandle) -> Result<Settings, String> {
    // Autostart is a system setting the user made deliberately, so it survives a reset.
    let run_at_startup = app.state::<App>().settings.get().general.run_at_startup;
    patch(app, |settings| {
        *settings = Settings::default();
        settings.general.run_at_startup = run_at_startup;
    })
}

/// What every statistics command answers when the database is off.
const STATS_OFF: &str = "statistics are off";
/// A whole backup file is read into memory, so a pick is refused before it is read. The biggest
/// real backup, a lifetime of sessions, stays far below this.
const MAX_IMPORT_BYTES: u64 = 64 * 1024 * 1024;

fn export_stats_to_file(
    app: &AppHandle,
    format: &str,
    range_days: u32,
) -> Result<Option<String>, String> {
    let state = app.state::<App>();
    let (filter, extension) = match format {
        "csv" => ("CSV", "csv"),
        "json" => ("JSON", "json"),
        _ => return Err("unknown export format".into()),
    };
    let picked = app
        .dialog()
        .file()
        .set_file_name(format!("dawcord-stats.{extension}"))
        .add_filter(filter, &[extension])
        .blocking_save_file();
    let Some(path) = picked
        .as_ref()
        .and_then(|file| file.as_path())
        .map(Path::to_path_buf)
    else {
        return Ok(None);
    };

    let db = state.stats.as_ref().ok_or_else(|| STATS_OFF.to_string())?;
    // CSV covers the chosen range, for a spreadsheet. JSON is the backup of every session,
    // the file the import reads back.
    let contents = if format == "csv" {
        db.export_csv(range_days)
            .map_err(|error| error.to_string())?
    } else {
        db.export_json().map_err(|error| error.to_string())?
    };
    std::fs::write(&path, contents).map_err(|error| format!("{}: {error}", path.display()))?;
    tracing::info!("statistics exported to {}", path.display());
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// Reads a statistics backup and adds its sessions to the database. Returns what was added and
/// what was left out, or None when the dialog was cancelled. Async so the blocking open dialog
/// never runs on the main thread.
#[tauri::command]
pub async fn import_stats(app: AppHandle) -> Result<Option<crate::stats::ImportReport>, String> {
    // The blocking dialog and the whole-file read run on a pool thread, not on the runtime's
    // workers, so nothing that answers the interface ever waits on either.
    tokio::task::spawn_blocking(move || import_stats_blocking(app))
        .await
        .map_err(|error| format!("the import did not finish: {error}"))?
}

fn import_stats_blocking(app: AppHandle) -> Result<Option<crate::stats::ImportReport>, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("JSON", &["json"])
        .blocking_pick_file();
    let Some(path) = picked
        .as_ref()
        .and_then(|file| file.as_path())
        .map(Path::to_path_buf)
    else {
        return Ok(None);
    };
    // The file is read whole, so its size is checked before anything is read into memory.
    let size = std::fs::metadata(&path)
        .map_err(|error| format!("{}: {error}", path.display()))?
        .len();
    if size > MAX_IMPORT_BYTES {
        return Err(format!(
            "that backup is {} MB; a statistics backup is at most {} MB",
            size / (1024 * 1024),
            MAX_IMPORT_BYTES / (1024 * 1024)
        ));
    }
    let contents =
        std::fs::read_to_string(&path).map_err(|error| format!("{}: {error}", path.display()))?;

    let state = app.state::<App>();
    let db = state.stats.as_ref().ok_or_else(|| STATS_OFF.to_string())?;
    let report = db.import_json(&contents)?;
    tracing::info!(
        "statistics imported from {}: {} added, {} left out",
        path.display(),
        report.imported,
        report.skipped
    );
    Ok(Some(report))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CandidateWindow {
    pub exe: String,
    pub class: String,
    pub title: String,
    pub visible: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioCheck {
    pub daw: String,
    pub pid: u32,
    pub meterable: bool,
    pub peak: f32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostics {
    pub version: &'static str,
    pub running: Vec<RunningDaw>,
    /// Windows of the running DAWs, plus anything matching an optional search term.
    pub candidates: Vec<CandidateWindow>,
    /// For each running DAW: whether its output can be metered, with the current level.
    pub audio: Vec<AudioCheck>,
    pub taskbar_light: bool,
    /// Plain-text summary ready to paste into an issue or a chat message.
    pub report: String,
}

/// Everything needed to find out why a DAW is not detected or Auto mode is unavailable.
/// `query` (an executable, class or title fragment) widens the window list on purpose: only
/// windows the user asks for are ever listed.
///
/// Must stay off the main thread: it initialises COM to read the audio meters.
fn diagnostics(state: &App, query: Option<String>) -> Diagnostics {
    let running: Vec<RunningDaw> = state
        .latest
        .get()
        .map(|snapshot| snapshot.running)
        .unwrap_or_default();

    let query = query
        .map(|query| query.trim().to_lowercase())
        .filter(|query| !query.is_empty());
    let candidates: Vec<CandidateWindow> = windows::snapshot()
        .iter()
        .filter(|window| {
            if running.iter().any(|daw| daw.pid == window.pid) {
                return true;
            }
            let Some(query) = &query else { return false };
            format!("{} {} {}", window.exe, window.class, window.title)
                .to_lowercase()
                .contains(query.as_str())
        })
        .take(40)
        .map(|window| CandidateWindow {
            exe: window.exe.clone(),
            class: window.class.clone(),
            title: window.title.clone(),
            visible: window.visible,
        })
        .collect();

    let audio: Vec<AudioCheck> = running
        .iter()
        .map(|daw| {
            let peak = AudioMonitor::new().peak_for(daw.pid);
            AudioCheck {
                daw: daw.name.clone(),
                pid: daw.pid,
                meterable: peak.is_some(),
                peak: peak.unwrap_or(0.0),
            }
        })
        .collect();

    let mut report = format!("DAWcord {}\r\n", env!("CARGO_PKG_VERSION"));
    if running.is_empty() {
        report.push_str("DAW: none detected\r\n");
    }
    for (daw, audio) in running.iter().zip(audio.iter()) {
        let meter = if audio.meterable {
            format!("available (peak {:.3})", audio.peak)
        } else {
            "not available (exclusive or native ASIO output)".to_string()
        };
        report.push_str(&format!(
            "DAW: {} ({} pid {}) project \"{}\" audio meter: {meter}\r\n",
            daw.name, daw.exe, daw.pid, daw.project
        ));
    }
    for window in &candidates {
        report.push_str(&format!(
            "window: {} | class {} | title \"{}\"{}\r\n",
            window.exe,
            window.class,
            window.title,
            if window.visible { "" } else { " (hidden)" }
        ));
    }

    Diagnostics {
        version: env!("CARGO_PKG_VERSION"),
        running,
        candidates,
        audio,
        taskbar_light: crate::platform::taskbar::is_light(),
        report,
    }
}

// ---- IPC surface ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_bootstrap(state: State<'_, App>) -> Bootstrap {
    let settings = (*state.settings.get()).clone();
    // Asked once: the second time it would say the notes were shown.
    let found = crate::updater::remembered(&state);
    Bootstrap {
        app: AppInfo {
            version: env!("CARGO_PKG_VERSION"),
            data_dir: state.paths.data.to_string_lossy().into_owned(),
            log_dir: state.log.dir().to_string_lossy().into_owned(),
            portable: state.portable,
            hotkey_error: state
                .hotkey_error
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .clone(),
        },
        default_discord_client_id: crate::config::DEFAULT_DISCORD_CLIENT_ID,
        load_report: state.load_report.clone(),
        daws: daws(),
        themes: daw::themes(),
        presets: daw::STATUS_PRESETS
            .iter()
            .map(|preset| (*preset).to_string())
            .collect(),
        links: Links {
            repo: links::REPO,
            discord: links::DISCORD_INVITE,
            donate: links::DONATE,
            website: links::WEBSITE,
        },
        settings,
        snapshot: state.latest.get(),
        update: found.as_ref().map(|found| found.check.clone()),
        update_announced: found.map(|found| found.announced).unwrap_or(true),
        whats_new: crate::updater::take_remembered(&state),
    }
}

#[tauri::command]
pub fn get_state(state: State<'_, App>) -> Option<Snapshot> {
    state.latest.get()
}

/// Why the global shortcut could not be registered, if it could not.
#[tauri::command]
pub fn get_hotkey_error(state: State<'_, App>) -> Option<String> {
    state
        .hotkey_error
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone()
}

/// The UI calls this once it has painted its first frame, so the window appears without a flash.
#[tauri::command]
pub fn ui_ready(app: AppHandle) {
    window::show(&app);
}

#[tauri::command]
pub fn set_transport(app: AppHandle, mode: TransportMode) -> Result<Settings, String> {
    patch(&app, |settings| settings.presence.transport = mode)
}

#[tauri::command]
pub fn set_status_text(app: AppHandle, status: String) -> Result<Settings, String> {
    patch(&app, |settings| settings.presence.status = status)
}

#[tauri::command]
pub fn set_presence_enabled(app: AppHandle, enabled: bool) -> Result<Settings, String> {
    patch(&app, |settings| settings.presence.enabled = enabled)
}

#[tauri::command]
pub fn add_custom_status(app: AppHandle, name: String) -> Result<Settings, String> {
    try_add_custom_status(&app, name)
}

#[tauri::command]
pub fn remove_custom_status(app: AppHandle, name: String) -> Result<Settings, String> {
    try_remove_custom_status(&app, name)
}

macro_rules! section_command {
    ($fn_name:ident, $section:ident, $ty:ty) => {
        #[tauri::command]
        pub fn $fn_name(app: AppHandle, value: $ty) -> Result<Settings, String> {
            patch(&app, |settings| settings.$section = value)
        }
    };
}

section_command!(update_presence, presence, Presence);
section_command!(update_general, general, General);
section_command!(update_discord, discord, Discord);
section_command!(update_daws, daws, DawSettings);
section_command!(update_updates, updates, Updates);

#[tauri::command]
pub fn reset_settings(app: AppHandle) -> Result<Settings, String> {
    reset_settings_to_defaults(&app)
}

#[tauri::command]
pub fn reset_session_timer(state: State<'_, App>) {
    state.engine.reset_session_timer();
}

// ---- window --------------------------------------------------------------------------------

#[tauri::command]
pub fn window_minimize(window: tauri::WebviewWindow) {
    let _ = window.minimize();
}

#[tauri::command]
pub fn window_toggle_maximize(window: tauri::WebviewWindow) {
    let _ = if window.is_maximized().unwrap_or(false) {
        window.unmaximize()
    } else {
        window.maximize()
    };
}

/// The title-bar close button: hide to the tray or quit, following the setting.
#[tauri::command]
pub fn window_close(app: AppHandle) {
    if app.state::<App>().settings.get().general.close_to_tray {
        window::hide(&app)
    } else {
        app.exit(0)
    }
}

#[tauri::command]
pub fn window_hide(app: AppHandle) {
    window::hide(&app);
}

// ---- links, files, logs --------------------------------------------------------------------

#[tauri::command]
pub fn open_link(app: AppHandle, url: String) {
    open_url(&app, &url);
}

#[tauri::command]
pub fn open_repo(app: AppHandle) {
    open_url(&app, links::REPO);
}

#[tauri::command]
pub fn open_data_folder(app: AppHandle) {
    let state = app.state::<App>();
    open_path(&app, &state.paths.data);
}

#[tauri::command]
pub fn open_logs_folder(app: AppHandle) {
    open_logs(&app);
}

#[tauri::command]
pub fn get_log_tail(state: State<'_, App>, lines: usize) -> Vec<String> {
    let dir = state.log.dir();
    logging::tail(&dir, lines.clamp(10, 2_000))
}

#[tauri::command]
pub fn clear_logs(state: State<'_, App>) -> Result<(), String> {
    state.log.clear().map_err(|error| error.to_string())
}

// ---- statistics ----------------------------------------------------------------------------

/// Totals for the last `range_days` days, for every DAW or for one of them.
#[tauri::command]
pub fn get_stats(
    state: State<'_, App>,
    range_days: u32,
    daw: Option<String>,
) -> Result<crate::stats::StatsSummary, String> {
    state
        .stats
        .as_ref()
        .ok_or_else(|| STATS_OFF.to_string())?
        .summary(range_days, daw.as_deref())
        .map_err(|error| error.to_string())
}

/// One page of sessions that match a search.
#[tauri::command]
pub fn get_sessions(
    state: State<'_, App>,
    query: crate::stats::SessionsQuery,
) -> Result<crate::stats::SessionsPage, String> {
    state
        .stats
        .as_ref()
        .ok_or_else(|| STATS_OFF.to_string())?
        .sessions(&query)
        .map_err(|error| error.to_string())
}

/// Asks where to save and writes an image given as a data URL, as the share card is. Returns
/// the file path, or None when the dialog was cancelled. Async for the same reason as the
/// exports: the blocking save dialog must not run on the main thread.
#[tauri::command]
pub async fn save_image(
    app: AppHandle,
    file_name: String,
    data_url: String,
) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || save_image_blocking(app, file_name, data_url))
        .await
        .map_err(|error| format!("the image was not saved: {error}"))?
}

fn save_image_blocking(
    app: AppHandle,
    file_name: String,
    data_url: String,
) -> Result<Option<String>, String> {
    use base64::Engine;

    let (_, payload) = data_url
        .split_once(";base64,")
        .ok_or_else(|| "the image is not in the expected form".to_string())?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(payload)
        .map_err(|error| format!("the image could not be decoded: {error}"))?;
    let picked = app
        .dialog()
        .file()
        .set_file_name(file_name)
        .add_filter("PNG", &["png"])
        .blocking_save_file();
    let Some(path) = picked
        .as_ref()
        .and_then(|file| file.as_path())
        .map(Path::to_path_buf)
    else {
        return Ok(None);
    };
    std::fs::write(&path, bytes).map_err(|error| format!("{}: {error}", path.display()))?;
    tracing::info!("image saved to {}", path.display());
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// A picture the user chose for the share card, as the interface can draw it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedImage {
    /// The file's name, shown with the choice.
    pub name: String,
    pub data_url: String,
}

/// Asks for a picture to put behind the figures on the share card, and reads it. Returns None
/// when the dialog was cancelled. Async for the same reason as the exports: the blocking dialog
/// must not run on the main thread.
#[tauri::command]
pub async fn pick_image(app: AppHandle) -> Result<Option<PickedImage>, String> {
    tokio::task::spawn_blocking(move || pick_image_blocking(app))
        .await
        .map_err(|error| format!("the picture was not read: {error}"))?
}

fn pick_image_blocking(app: AppHandle) -> Result<Option<PickedImage>, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("Pictures", &["png", "jpg", "jpeg", "webp", "gif", "bmp"])
        .blocking_pick_file();
    let Some(path) = picked
        .as_ref()
        .and_then(|file| file.as_path())
        .map(Path::to_path_buf)
    else {
        return Ok(None);
    };
    read_picture(&path).map(Some)
}

/// A file as a data URL, in a kind the webview draws and a canvas keeps. SVG is left out: it is
/// a document, not a picture.
fn read_picture(path: &Path) -> Result<PickedImage, String> {
    use base64::Engine;

    let kind = match path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("bmp") => "image/bmp",
        _ => {
            return Err(
                "only a PNG, JPEG, WebP, GIF or BMP picture can go on the card".to_string(),
            );
        }
    };
    let bytes = std::fs::read(path).map_err(|error| format!("{}: {error}", path.display()))?;
    // It crosses to the interface as text, four characters for every three bytes.
    if bytes.len() > 16 * 1024 * 1024 {
        return Err("that picture is too large: up to 16 MB".to_string());
    }
    Ok(PickedImage {
        name: path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default(),
        data_url: format!(
            "data:{kind};base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        ),
    })
}

#[tauri::command]
pub fn clear_stats(state: State<'_, App>) -> Result<(), String> {
    state
        .stats
        .as_ref()
        .ok_or_else(|| STATS_OFF.to_string())?
        .clear()
        .map_err(|error| error.to_string())
}

/// Asks where to save and writes the sessions of the last `range_days` days as CSV or JSON.
/// Returns the file path, or None when the dialog was cancelled. Async so the blocking save
/// dialog never runs on the main thread.
#[tauri::command]
pub async fn export_stats(
    app: AppHandle,
    format: String,
    range_days: u32,
) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || export_stats_to_file(&app, &format, range_days))
        .await
        .map_err(|error| format!("the export did not finish: {error}"))?
}

#[tauri::command]
pub async fn get_diagnostics(
    state: State<'_, App>,
    query: Option<String>,
) -> Result<Diagnostics, String> {
    Ok(diagnostics(&state, query))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A picture of the repository, read as the interface draws it.
    #[test]
    fn a_picture_is_read_as_a_data_url() {
        use base64::Engine;

        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../public/brand/app-icon.png");
        let picture = read_picture(&path).expect("a PNG is a picture");
        assert_eq!(picture.name, "app-icon.png");
        let payload = picture
            .data_url
            .strip_prefix("data:image/png;base64,")
            .expect("a PNG data URL");
        assert_eq!(
            base64::engine::general_purpose::STANDARD
                .decode(payload)
                .unwrap(),
            std::fs::read(&path).unwrap()
        );
    }

    #[test]
    fn anything_that_is_not_a_picture_is_refused() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml");
        let error = read_picture(&path).unwrap_err();
        assert!(error.contains("PNG"), "{error}");
    }
}
