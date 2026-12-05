//! The headless core: a loop that detects the DAW, samples its audio, computes the presence,
//! records statistics and publishes state. It keeps running while the window is closed.

use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::config::{AccentMode, Settings, SettingsStore, TransportMode};
use crate::daw::{self, DawTheme, DetectedDaw};
use crate::discord::{ConnView, DiscordManager};
use crate::platform::audio::AudioMonitor;
use crate::platform::windows;
use crate::presence::{self, Activity};
use crate::stats::StatsDb;
use crate::window;

const DETECT_INTERVAL: Duration = Duration::from_millis(500);
const METER_INTERVAL: Duration = Duration::from_millis(50);
/// Output level that counts as sound. Well above dither noise, well below a quiet pad.
const SOUND_THRESHOLD: f32 = 0.012;
/// Without sound for this long, the small icon flips to paused.
const SILENCE_AFTER: Duration = Duration::from_secs(4);
const STATS_FLUSH: Duration = Duration::from_secs(10);
const METER_SMOOTHING: f32 = 0.35;

#[derive(Clone, Copy, PartialEq)]
enum Poke {
    /// Settings changed: run a full tick now instead of waiting.
    Tick,
    ResetTimer,
    /// Save the session now and answer when it is on disk.
    Flush,
    Quit,
}

/// Lets the rest of the app nudge the engine thread.
pub struct EngineHandle {
    tx: Sender<Poke>,
    /// Behind a mutex because `Receiver` is not `Sync` and the handle lives in managed state.
    quit_ack: Mutex<Receiver<()>>,
    flush_ack: Mutex<Receiver<()>>,
}

impl EngineHandle {
    fn send(&self, poke: Poke) {
        // The engine thread owns the other end for the life of the process.
        let _ = self.tx.send(poke);
    }

    pub fn settings_changed(&self) {
        self.send(Poke::Tick);
    }

    pub fn reset_session_timer(&self) {
        self.send(Poke::ResetTimer);
    }

    /// Saves the session statistics and returns once they are on disk. For a process that is
    /// about to exit without the shutdown path, which is what the updater's installer does.
    pub fn flush(&self) {
        self.send(Poke::Flush);
        let _ = self
            .flush_ack
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .recv_timeout(Duration::from_millis(500));
    }

    /// Stops the engine and waits briefly for it to flush, so statistics are not lost.
    pub fn quit(&self) {
        self.send(Poke::Quit);
        let _ = self
            .quit_ack
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .recv_timeout(Duration::from_millis(800));
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DawView {
    pub id: String,
    pub name: String,
    pub vendor: String,
    pub project: String,
    pub file_name: Option<String>,
    pub exe: String,
    pub pid: u32,
    /// Unix time at which the project was detected.
    pub since: i64,
    pub theme: DawTheme,
    /// Discord asset key in use for this DAW.
    pub asset: String,
    /// Bundled preview image path.
    pub art: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningDaw {
    pub id: String,
    pub name: String,
    pub project: String,
    pub exe: String,
    pub pid: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransportView {
    pub mode: TransportMode,
    /// Sound within the last few seconds.
    pub audible: bool,
    /// Counted as playing right now.
    pub active: bool,
    /// The DAW exposes a meterable audio session, so Auto mode can work.
    pub auto_available: bool,
    pub idle_minutes: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PresenceView {
    pub enabled: bool,
    /// The status as sent to Discord (localized preset or custom text).
    pub status: String,
    pub activity: Option<Activity>,
    pub error: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionView {
    pub started_at: Option<i64>,
    pub seconds: i64,
}

impl SessionView {
    /// Builds the UI's session clock. Without an open project the clock sits at zero instead of
    /// counting from the Unix epoch or running on after the DAW closes.
    fn build(started_at: Option<i64>, now_unix: i64) -> Self {
        match started_at {
            Some(origin) => Self {
                started_at: Some(origin),
                seconds: (now_unix - origin).max(0),
            },
            None => Self {
                started_at: None,
                seconds: 0,
            },
        }
    }
}

/// Everything the UI and the tray need, published after every tick.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub discord: ConnView,
    pub daw: Option<DawView>,
    pub running: Vec<RunningDaw>,
    pub transport: TransportView,
    pub presence: PresenceView,
    pub session: SessionView,
    /// Theme the UI should use right now: the DAW's, or the brand theme.
    pub theme: DawTheme,
    pub ui_visible: bool,
}

/// Emitted up to 20 times a second while the window is open.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct MeterReading {
    /// Output level from 0 to 1.
    pub level: f32,
}

/// The newest snapshot, for callers that missed the events.
#[derive(Clone, Default)]
pub struct Latest(Arc<Mutex<Option<Snapshot>>>);

impl Latest {
    pub fn get(&self) -> Option<Snapshot> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    fn set(&self, snapshot: Snapshot) {
        *self
            .0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(snapshot);
    }
}

pub fn spawn(
    app: AppHandle,
    settings: Arc<SettingsStore>,
    stats: Option<Arc<StatsDb>>,
) -> (EngineHandle, Latest) {
    let (tx, rx) = mpsc::channel();
    let (ack_tx, ack_rx) = mpsc::channel();
    let (flush_tx, flush_rx) = mpsc::channel();
    let latest = Latest::default();
    let latest_for_engine = latest.clone();

    // A dedicated thread, not the async runtime: COM must be initialised on the thread that
    // uses the audio meters, and the loop's work is tiny and time-critical only in the sense
    // that it must never stall the UI.
    std::thread::Builder::new()
        .name("dawcord-engine".into())
        .spawn(move || {
            let mut engine = Engine {
                app,
                settings,
                stats,
                discord: DiscordManager::new(""),
                audio: AudioMonitor::new(),
                daw: None,
                running: Vec::new(),
                previous_choice: None,
                project_since: 0,
                timer_origin: None,
                active_since: 0,
                was_active: false,
                last_sound: None,
                meter_available: false,
                meter_level: 0.0,
                activity: None,
                presence_error: None,
                last_presence: None,
                session_row: None,
                session_active_seconds: 0,
                last_flush: Instant::now(),
                last_tick_unix: 0,
                latest: latest_for_engine,
            };

            let mut last_detect = Instant::now() - DETECT_INTERVAL;
            let mut last_meter = Instant::now() - METER_INTERVAL;
            loop {
                let forced = match rx.recv_timeout(METER_INTERVAL) {
                    // What Discord refused a moment ago may be exactly what just changed.
                    Ok(Poke::Tick) => {
                        engine.discord.retry_refused();
                        true
                    }
                    Ok(Poke::ResetTimer) => {
                        engine.reset_timer();
                        true
                    }
                    Ok(Poke::Flush) => {
                        engine.flush_session(unix_now());
                        engine.last_flush = Instant::now();
                        let _ = flush_tx.send(());
                        false
                    }
                    Ok(Poke::Quit) | Err(RecvTimeoutError::Disconnected) => break,
                    Err(RecvTimeoutError::Timeout) => false,
                };
                let now = Instant::now();
                if forced || now.duration_since(last_detect) >= DETECT_INTERVAL {
                    last_detect = now;
                    engine.tick(now);
                } else if engine.wants_meter() && now.duration_since(last_meter) >= METER_INTERVAL {
                    last_meter = now;
                    engine.sample_meter(now);
                }
            }
            engine.shutdown();
            let _ = ack_tx.send(());
        })
        .expect("cannot start the engine thread");

    (
        EngineHandle {
            tx,
            quit_ack: Mutex::new(ack_rx),
            flush_ack: Mutex::new(flush_rx),
        },
        latest,
    )
}

fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs() as i64)
        .unwrap_or(0)
}

/// Whether two presence texts differ only in their digits: a `{time}` token ticking over.
fn only_the_clock_changed(before: &(String, String), after: &(String, String)) -> bool {
    fn letters(text: &str) -> impl Iterator<Item = char> + '_ {
        text.chars().filter(|symbol| !symbol.is_ascii_digit())
    }
    letters(&before.0).eq(letters(&after.0)) && letters(&before.1).eq(letters(&after.1))
}

struct Engine {
    app: AppHandle,
    settings: Arc<SettingsStore>,
    stats: Option<Arc<StatsDb>>,
    discord: DiscordManager,
    /// Created on the engine thread, where COM is initialised by its constructor.
    audio: AudioMonitor,
    daw: Option<DetectedDaw>,
    running: Vec<DetectedDaw>,
    /// The DAW shown last time, so the choice stays stable while focus moves to other apps.
    previous_choice: Option<&'static str>,
    project_since: i64,
    /// Where the elapsed timer starts while a project is open. The user can reset it; statistics
    /// are unaffected.
    timer_origin: Option<i64>,
    active_since: i64,
    was_active: bool,
    last_sound: Option<Instant>,
    meter_available: bool,
    meter_level: f32,
    activity: Option<Activity>,
    presence_error: Option<String>,
    /// Details and state last shown, to log only real changes.
    last_presence: Option<(String, String)>,
    /// Row of the open session in the statistics database.
    session_row: Option<i64>,
    session_active_seconds: i64,
    last_flush: Instant,
    last_tick_unix: i64,
    latest: Latest,
}

impl Engine {
    fn ui_visible(&self) -> bool {
        self.app
            .get_webview_window(window::LABEL)
            .is_some_and(|window| window.is_visible().unwrap_or(false))
    }

    fn wants_meter(&self) -> bool {
        self.daw.is_some()
            && (self.settings.get().presence.transport == TransportMode::Auto || self.ui_visible())
    }

    /// Reads the DAW's output level. Returns None when the DAW has no meterable session.
    fn read_peak(&self) -> Option<f32> {
        self.daw
            .as_ref()
            .and_then(|daw| self.audio.peak_for(daw.pid))
    }

    fn reset_timer(&mut self) {
        if self.daw.is_some() {
            self.timer_origin = Some(unix_now());
            tracing::info!("session timer reset");
        }
    }

    fn tick(&mut self, now: Instant) {
        let started = Instant::now();
        let settings = self.settings.get();
        let now_unix = unix_now();

        self.discord.set_client_id(&settings.discord.client_id);
        let discord = self.discord.poll(now);

        // 1. Which DAW and project?
        let windows = windows::snapshot();
        let disabled = &settings.daws.disabled;
        let running = daw::detect_all(&windows, |id| !disabled.iter().any(|off| off == id));
        let chosen = daw::pick(
            running.clone(),
            windows::foreground_pid(),
            settings.general.preferred_daw.as_deref(),
            self.previous_choice,
        );
        if let Some(daw) = &chosen {
            self.previous_choice = Some(daw.def.id);
        }
        let project_changed = match (&chosen, &self.daw) {
            (Some(a), Some(b)) => !daw::is_same_project(a, b),
            (None, None) => false,
            _ => true,
        };
        if project_changed {
            self.close_session(now_unix);
            self.daw = chosen;
            if let Some(daw) = &self.daw {
                tracing::info!(daw = daw.def.name, project = %daw.project, "project detected");
                self.project_since = now_unix;
                self.timer_origin = Some(now_unix);
                self.active_since = now_unix;
                self.last_sound = None;
                self.was_active = false;
                self.session_active_seconds = 0;
                self.last_tick_unix = now_unix;
                self.session_row = self.stats.as_ref().and_then(|db| {
                    match db.begin(now_unix, daw.def.name, &daw.stats_name()) {
                        Ok(id) => Some(id),
                        Err(error) => {
                            tracing::warn!("session not recorded: {error}");
                            None
                        }
                    }
                });
            } else {
                self.project_since = 0;
                self.timer_origin = None;
                self.active_since = 0;
                self.last_sound = None;
                self.was_active = false;
                tracing::info!("no DAW is running");
            }
        }
        self.running = running;

        // 2. Is it making sound?
        match self.read_peak() {
            Some(peak) => {
                self.meter_available = true;
                if peak > SOUND_THRESHOLD {
                    self.last_sound = Some(now);
                }
            }
            None => self.meter_available = false,
        }

        // 3. Transport state.
        let mode = settings.presence.transport;
        let idle_after = Duration::from_secs(u64::from(settings.presence.auto_idle_minutes) * 60);
        let within = |after: Duration| {
            self.last_sound
                .is_some_and(|at| now.duration_since(at) < after)
        };
        let (audible, active) = match (&self.daw, mode) {
            (None, _) => (false, false),
            // Without a meterable session Auto cannot see anything and behaves as Playing.
            (Some(_), TransportMode::Auto) if !self.meter_available => (false, true),
            (Some(_), TransportMode::Auto) => (within(SILENCE_AFTER), within(idle_after)),
            (Some(_), TransportMode::Playing) => (false, true),
            (Some(_), TransportMode::Idle) => (false, false),
        };
        if active && !self.was_active {
            self.active_since = now_unix;
        }
        self.was_active = active;

        // 4. Presence.
        self.activity = match &self.daw {
            Some(daw) if settings.presence.enabled => {
                Some(presence::build(&presence::PresenceInput {
                    settings: &settings,
                    daw,
                    large_image: &large_image(&settings, daw),
                    is_active: active,
                    now: now_unix,
                    session_start: self.timer_origin.unwrap_or(now_unix),
                    active_since: self.active_since,
                }))
            }
            _ => None,
        };
        let desired = self.activity.as_ref().map(presence::to_wire);
        self.presence_error = self.discord.set_activity(desired).err();

        if let Some(activity) = &self.activity {
            let shown = (activity.details.clone(), activity.state.clone());
            let before = self.last_presence.replace(shown.clone());
            let news = before.as_ref() != Some(&shown)
                && !before
                    .as_ref()
                    .is_some_and(|last| only_the_clock_changed(last, &shown));
            if news {
                tracing::info!(
                    details = %shown.0,
                    state = %shown.1,
                    discord = ?discord.state,
                    "presence changed"
                );
            }
        } else if self.last_presence.take().is_some() {
            tracing::info!("presence cleared");
        }

        // 5. Statistics.
        if self.session_row.is_some() {
            let step = (now_unix - self.last_tick_unix).clamp(0, 5);
            if active {
                self.session_active_seconds += step;
            }
            if now.duration_since(self.last_flush) >= STATS_FLUSH {
                self.flush_session(now_unix);
            }
        }
        self.last_tick_unix = now_unix;

        // 6. Publish.
        let ui_visible = self.ui_visible();
        let snapshot = Snapshot {
            discord,
            daw: self.daw.as_ref().map(|daw| DawView {
                id: daw.def.id.to_string(),
                name: daw.def.name.to_string(),
                vendor: daw.def.vendor.to_string(),
                project: daw.project.clone(),
                file_name: daw.file_name.clone(),
                exe: daw.exe.clone(),
                pid: daw.pid,
                since: self.project_since,
                theme: daw.def.theme,
                asset: large_image(&settings, daw),
                art: daw.def.art.to_string(),
            }),
            running: self
                .running
                .iter()
                .map(|daw| RunningDaw {
                    id: daw.def.id.to_string(),
                    name: daw.def.name.to_string(),
                    project: daw.stats_name(),
                    exe: daw.exe.clone(),
                    pid: daw.pid,
                })
                .collect(),
            transport: TransportView {
                mode,
                audible,
                active,
                auto_available: self.daw.is_some() && self.meter_available,
                idle_minutes: settings.presence.auto_idle_minutes,
            },
            presence: PresenceView {
                enabled: settings.presence.enabled && self.daw.is_some(),
                status: presence::status_text(&settings.presence.status, settings.general.language),
                activity: self.activity.clone(),
                error: self.presence_error.clone(),
            },
            session: SessionView::build(self.daw.as_ref().and(self.timer_origin), now_unix),
            theme: current_theme(&settings, self.daw.as_ref()),
            ui_visible,
        };
        self.latest.set(snapshot.clone());
        let emitted = Instant::now();
        let _ = self.app.emit("state", &snapshot);
        tracing::debug!(
            publish_us = emitted.elapsed().as_micros() as u64,
            tick_us = started.elapsed().as_micros() as u64,
            "tick"
        );
        crate::tray::sync(&self.app, &snapshot);
        tracing::debug!(
            tray_us = emitted.elapsed().as_micros() as u64,
            "tray synced"
        );
    }

    fn sample_meter(&mut self, now: Instant) {
        let Some(peak) = self.read_peak() else { return };
        if peak > SOUND_THRESHOLD {
            self.last_sound = Some(now);
        }
        // Light smoothing keeps the on-screen needle from flickering on single samples.
        self.meter_level += (peak - self.meter_level) * METER_SMOOTHING;
        let _ = self.app.emit(
            "meter",
            MeterReading {
                level: self.meter_level,
            },
        );
    }

    fn flush_session(&self, now_unix: i64) {
        let (Some(db), Some(row)) = (&self.stats, self.session_row) else {
            return;
        };
        if let Err(error) = db.touch(row, now_unix, self.session_active_seconds) {
            tracing::warn!("session progress not saved: {error}");
        }
    }

    fn close_session(&mut self, now_unix: i64) {
        self.flush_session(now_unix);
        self.session_row = None;
        self.last_flush = Instant::now();
    }

    fn shutdown(&mut self) {
        self.close_session(unix_now());
        let _ = self.discord.set_activity(None);
        tracing::info!("engine stopped");
    }
}

/// The Discord artwork for a DAW: the user's per-DAW asset key override, then any global
/// image override, then the DAW's own asset. The key overrides name pictures inside the
/// user's own application: DAWcord's artwork is fixed, so they are not sent to it.
fn large_image(settings: &Settings, daw: &DetectedDaw) -> String {
    let own_application = settings.discord.client_id == crate::config::DEFAULT_DISCORD_CLIENT_ID;
    let key = if own_application {
        daw.def.discord_asset
    } else {
        settings
            .discord
            .assets
            .get(daw.def.id)
            .map(String::as_str)
            .unwrap_or(daw.def.discord_asset)
    };
    let global = settings.presence.large_image.trim();
    if global.is_empty() {
        key.to_string()
    } else {
        global.to_string()
    }
}

/// The theme the UI shows: a pinned one, otherwise the DAW's own, otherwise the brand's.
pub fn current_theme(settings: &Settings, daw: Option<&DetectedDaw>) -> DawTheme {
    match settings.general.accent_mode {
        AccentMode::Fixed => daw::theme(&settings.general.fixed_accent),
        AccentMode::FollowDaw => daw.map(|daw| daw.def.theme).unwrap_or(daw::BRAND),
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::{large_image, only_the_clock_changed, SessionView};
    use crate::config::{Settings, DEFAULT_DISCORD_CLIENT_ID};
    use crate::daw::{self, DetectedDaw};

    fn fl_studio() -> DetectedDaw {
        DetectedDaw {
            def: daw::registry()
                .iter()
                .find(|def| def.id == "fl_studio")
                .unwrap(),
            pid: 1,
            hwnd: 1,
            exe: "FL64.exe".into(),
            title: "Night Drive.flp - FL Studio 2024".into(),
            project: "Night Drive".into(),
            file_name: Some("Night Drive.flp".into()),
        }
    }

    /// A key the user typed for their own application reaches DAWcord's own as a blank picture.
    #[test]
    fn artwork_keys_belong_to_the_users_own_application() {
        let mut settings = Settings::default();
        settings.discord.assets = BTreeMap::from([("fl_studio".to_string(), "my_fl".to_string())]);

        assert_eq!(large_image(&settings, &fl_studio()), "fl_logo");

        settings.discord.client_id = "123456789012345678".into();
        assert_eq!(large_image(&settings, &fl_studio()), "my_fl");

        // A DAW without an override keeps its own key, and the global image still wins.
        settings.presence.large_image = "https://example.com/me.png".into();
        assert_eq!(
            large_image(&settings, &fl_studio()),
            "https://example.com/me.png"
        );
        settings.presence.large_image.clear();

        settings.discord.client_id = DEFAULT_DISCORD_CLIENT_ID.to_string();
        assert_eq!(large_image(&settings, &fl_studio()), "fl_logo");
    }

    #[test]
    fn a_ticking_clock_is_not_news() {
        let before = (
            "Night Drive".to_string(),
            "Mixing FL Studio 1:59".to_string(),
        );
        let later = (
            "Night Drive".to_string(),
            "Mixing FL Studio 2:00".to_string(),
        );
        assert!(only_the_clock_changed(&before, &later));

        let elsewhere = (
            "Night Drive".to_string(),
            "Mixing Ableton Live 2:00".to_string(),
        );
        assert!(!only_the_clock_changed(&before, &elsewhere));
    }

    #[test]
    fn session_view_is_zero_without_a_project() {
        let view = SessionView::build(None, 1_796_137_308);
        assert_eq!(view.started_at, None);
        assert_eq!(view.seconds, 0);
    }

    #[test]
    fn session_view_counts_elapsed_seconds_while_a_project_is_open() {
        let view = SessionView::build(Some(1_796_137_000), 1_796_137_125);
        assert_eq!(view.started_at, Some(1_796_137_000));
        assert_eq!(view.seconds, 125);
    }

    #[test]
    fn session_view_clamps_backwards_clock_jump_to_zero() {
        let view = SessionView::build(Some(1_796_137_200), 1_796_137_100);
        assert_eq!(view.started_at, Some(1_796_137_200));
        assert_eq!(view.seconds, 0);
    }
}
