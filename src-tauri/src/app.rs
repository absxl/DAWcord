//! Wires the pieces together at startup.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use tauri::{AppHandle, Manager, RunEvent, WindowEvent};
use tauri_plugin_global_shortcut::ShortcutState;

use crate::config::{LoadReport, LogLevel, Settings, SettingsStore};
use crate::engine::{self, EngineHandle, Latest};
use crate::paths::AppPaths;
use crate::stats::StatsDb;
use crate::tray::Tray;
use crate::window;

/// Shared state reachable from every command and from the engine thread.
pub struct App {
    pub settings: Arc<SettingsStore>,
    pub engine: EngineHandle,
    /// Newest engine snapshot, for callers that missed the events.
    pub latest: Latest,
    pub paths: AppPaths,
    pub stats: Option<Arc<StatsDb>>,
    pub load_report: LoadReport,
    /// Not running from the installed location, so no installer owns this copy.
    pub portable: bool,
    pub hotkey_error: Mutex<Option<String>>,
    /// An update that did not take effect, found by the startup watchdog.
    pub update_failure: Mutex<Option<crate::updater::Pending>>,
    /// The last update check, for an interface that starts after it ran.
    pub update_found: Mutex<Option<crate::updater::Found>>,
    /// The notes of a version that has just been installed, for the first interface.
    pub whats_new: Mutex<Option<crate::updater::WhatsNew>>,
    /// The open log, so it can be emptied while the engine keeps writing to it.
    pub log: Arc<crate::logging::RotatingFile>,
    /// The tray icon and its menu, created once in `setup`.
    pub tray: Mutex<Option<Tray>>,
    pub set_log_level: Box<dyn Fn(LogLevel) + Send + Sync>,
}

/// Settings that also change something outside the settings file.
pub fn apply_side_effects(app: &AppHandle, settings: &Settings) {
    let state = app.state::<App>();
    (state.set_log_level)(settings.general.log_level);

    if let Err(error) = crate::platform::autostart::set(settings.general.run_at_startup) {
        tracing::warn!("cannot change the startup entry: {error}");
    }
    // A portable exe that moved leaves a stale path behind; point it at the current one.
    if settings.general.run_at_startup && crate::platform::autostart::repair().unwrap_or(false) {
        tracing::info!("startup entry updated to the current location");
    }

    let hotkey = crate::hotkey::apply(app, &settings.general.hotkey);
    *state
        .hotkey_error
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = hotkey.as_ref().err().cloned();
    if let Err(error) = hotkey {
        tracing::warn!("global shortcut: {error}");
    }
}

fn paths_or_temporary() -> AppPaths {
    AppPaths::init().unwrap_or_else(|error| {
        tracing::error!(%error, "the normal data folder is not available; using a temporary one");
        let data = std::env::temp_dir().join("DAWcord");
        let paths = AppPaths {
            logs: data.join("logs"),
            backups: data.join("backups"),
            updates: data.join("updates"),
            data,
            legacy_config: None,
        };
        for dir in [&paths.data, &paths.logs] {
            let _ = std::fs::create_dir_all(dir);
        }
        paths
    })
}

fn is_portable() -> bool {
    let installed_under = dirs::data_local_dir().map(|local| local.join("DAWcord"));
    match (std::env::current_exe(), installed_under) {
        (Ok(exe), Some(dir)) => !exe.starts_with(dir),
        _ => true,
    }
}

pub fn run() {
    let paths = paths_or_temporary();
    let (log, set_log_level) = crate::logging::init(&paths.logs, LogLevel::Info);
    tracing::info!(version = env!("CARGO_PKG_VERSION"), "starting DAWcord");

    // A panic on a worker thread would otherwise vanish without a console: log it first.
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let location = info.location().map(ToString::to_string).unwrap_or_default();
        tracing::error!(target: "panic", location = %location, message = %info, "a thread panicked");
        default_hook(info);
    }));

    let (settings, load_report) = SettingsStore::load(&paths);
    let settings = Arc::new(settings);
    set_log_level(settings.get().general.log_level);
    if let Some(legacy) = &load_report.legacy {
        tracing::info!(
            source = %legacy.source.display(),
            backup = legacy.backup.as_ref().map(|path| path.display().to_string()),
            "imported settings from FL Discord RPC"
        );
    }
    if let Some(corrupt) = &load_report.corrupt_file {
        tracing::error!(file = %corrupt, "the previous settings file could not be read");
    }

    let stats = if settings.get().stats.enabled {
        match StatsDb::open(&paths.stats_file()) {
            Ok(db) => Some(Arc::new(db)),
            Err(error) => {
                tracing::error!(%error, "statistics database cannot be opened; statistics are off for this session");
                None
            }
        }
    } else {
        None
    };

    let startup_paths = paths.updates.clone();
    let data_dir = paths.data.clone();
    let start_hidden = std::env::args().skip(1).any(|arg| arg == "--autostart")
        || settings.get().general.start_minimized;
    let portable = is_portable();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            window::show(app)
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        window::toggle(app);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            crate::commands::get_bootstrap,
            crate::commands::get_state,
            crate::commands::get_hotkey_error,
            crate::commands::ui_ready,
            crate::commands::set_transport,
            crate::commands::set_status_text,
            crate::commands::set_presence_enabled,
            crate::commands::add_custom_status,
            crate::commands::remove_custom_status,
            crate::commands::update_presence,
            crate::commands::update_general,
            crate::commands::update_discord,
            crate::commands::update_daws,
            crate::commands::update_updates,
            crate::commands::reset_settings,
            crate::commands::reset_session_timer,
            crate::commands::window_minimize,
            crate::commands::window_toggle_maximize,
            crate::commands::window_close,
            crate::commands::window_hide,
            crate::commands::open_link,
            crate::commands::open_repo,
            crate::commands::open_data_folder,
            crate::commands::open_logs_folder,
            crate::commands::get_log_tail,
            crate::commands::clear_logs,
            crate::commands::get_stats,
            crate::commands::get_sessions,
            crate::commands::save_image,
            crate::commands::pick_image,
            crate::commands::clear_stats,
            crate::commands::export_stats,
            crate::commands::import_stats,
            crate::commands::get_diagnostics,
            crate::updater::check_updates,
            crate::updater::install_update,
            crate::updater::retry_update,
            crate::updater::rollback_update,
            crate::updater::dismiss_update_failure,
            crate::updater::get_update_state,
        ])
        .setup(move |handle| {
            let app = handle.app_handle().clone();
            let (engine, latest) = engine::spawn(app.clone(), settings.clone(), stats.clone());
            app.manage(App {
                settings: settings.clone(),
                engine,
                latest,
                paths,
                stats,
                load_report,
                portable,
                hotkey_error: Mutex::new(None),
                update_failure: Mutex::new(None),
                update_found: Mutex::new(None),
                whats_new: Mutex::new(None),
                log,
                tray: Mutex::new(None),
                set_log_level,
            });

            crate::tray::build(&app)?;
            crate::updater::startup(
                &startup_paths,
                &app.state::<App>().update_failure,
                &app.state::<App>().whats_new,
            );
            crate::updater::start_auto_check(app.clone());
            crate::heartbeat::start(app.clone(), data_dir);
            apply_side_effects(&app, &settings.get());

            if !start_hidden {
                window::ensure(&app)?;
                // If the UI never reports ready (a rendering problem must not make the app unreachable),
                // show the window anyway after a moment.
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(2_500));
                    let still_unshown = app
                        .get_webview_window(window::LABEL)
                        .is_some_and(|window| !window.is_visible().unwrap_or(true));
                    if still_unshown && app.try_state::<App>().is_some() {
                        window::show(&app);
                    }
                });
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            let WindowEvent::CloseRequested { api, .. } = event else {
                return;
            };
            // A hidden window being closed is the UI being released for memory, not the user quitting.
            if !window.is_visible().unwrap_or(true) {
                return;
            }
            let Some(app) = window.app_handle().try_state::<App>() else {
                return;
            };
            if app.settings.get().general.close_to_tray {
                api.prevent_close();
                window::hide(window.app_handle());
            } else {
                window.app_handle().exit(0);
            }
        })
        .build(tauri::generate_context!())
        .expect("DAWcord cannot start: the app bundle is invalid")
        .run(|app, event| {
            match event {
                RunEvent::ExitRequested {
                    code: None, api, ..
                } => {
                    // The last window closed while the app lives on in the tray: the interface
                    // was released for memory. Only an explicit quit or a restart has a code.
                    api.prevent_exit();
                }
                RunEvent::Exit => {
                    window::remember(app);
                    if let Some(state) = app.try_state::<App>() {
                        state.engine.quit();
                    }
                }
                _ => {}
            }
        });
}
