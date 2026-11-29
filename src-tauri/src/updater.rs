//! Updates: signed releases on GitHub, a Stable and a Beta channel, and a watchdog for failed
//! installs.
//!
//! Every download goes through `tauri-plugin-updater`, which verifies the release signature
//! against the public key compiled into the app before anything is installed. The signature
//! names the version too, so a tampered manifest cannot pass an older package off as a newer
//! release.
//!
//! Right before the installer runs, a `pending.json` marker is written. The next launch
//! reconciles it: if the running version is the one that was installed, the update succeeded and
//! goes into the history; if not, the update failed and the app offers a retry.
//!
//! While a release is tested before it is published, `DAWCORD_UPDATE_MANIFEST` points at its
//! manifest: an `https` address, or the path of a `latest.json` file.

use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use semver::Version;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{RemoteRelease, Update, UpdaterExt};
use url::Url;

use crate::app::App;
use crate::config::{Settings, UpdateChannel};
use crate::links::{REPO, REPO_API};

/// The automatic check waits this long after launch, then runs this often.
const FIRST_CHECK_AFTER: Duration = Duration::from_secs(10);
const CHECK_EVERY: Duration = Duration::from_secs(60 * 60 * 4);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
/// Successful updates kept for the "go back" offer.
const HISTORY_KEEP: usize = 5;
const MANIFEST_OVERRIDE: &str = "DAWCORD_UPDATE_MANIFEST";
const PORTABLE_MESSAGE: &str =
    "The portable build does not update itself. Download the new version from GitHub.";

/// Sent while an update downloads: a [`Progress`] in bytes.
const EVENT_PROGRESS: &str = "update://progress";
/// Sent when a check finds a release: an [`UpdateCheck`].
const EVENT_AVAILABLE: &str = "update://available";
/// Sent when the download is verified and the installer is about to start: a [`Pending`].
const EVENT_INSTALLING: &str = "update://installing";

/// What the UI needs after looking for a newer release.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheck {
    pub available: bool,
    pub version: Option<String>,
    /// Release notes, as markdown.
    pub notes: Option<String>,
    /// Publication date, `YYYY-MM-DD`.
    pub date: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub downloaded: u64,
    pub total: Option<u64>,
}

/// An update that was started: from which version, to which, through which manifest.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pending {
    pub from: String,
    pub to: String,
    /// Unix time at which the installer was launched.
    pub at: i64,
    /// The manifest the update came from, so it can be retried.
    pub endpoint: String,
    /// The release notes of the version being installed, shown once after the restart.
    #[serde(default)]
    pub notes: Option<String>,
    /// Whether those notes were shown.
    #[serde(default)]
    pub notes_shown: bool,
}

/// The release notes of the version that was just installed.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WhatsNew {
    pub version: String,
    pub notes: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct History {
    /// Successful updates, oldest first.
    pub updates: Vec<Pending>,
}

/// What the About screen shows about updates.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateState {
    pub updates: Vec<Pending>,
    /// Earlier versions the user came from, newest first.
    pub rollback: Vec<String>,
    /// An update that did not take effect, until it is retried or dismissed.
    pub failure: Option<Pending>,
}

/// Where a release manifest is read from.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Manifest {
    /// Fetched by the updater from this address.
    Remote(Url),
    /// Read from disk, while a release is being tested.
    Local(PathBuf),
}

impl Manifest {
    /// An `http(s)` address, or the path of a manifest file.
    fn parse(text: &str) -> Result<Self, String> {
        if text.starts_with("https://") || text.starts_with("http://") {
            return Url::parse(text)
                .map(Manifest::Remote)
                .map_err(|error| error.to_string());
        }
        Ok(Manifest::Local(PathBuf::from(text)))
    }
}

impl fmt::Display for Manifest {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Manifest::Remote(url) => f.write_str(url.as_str()),
            Manifest::Local(path) => f.write_str(&path.to_string_lossy()),
        }
    }
}

// ---- Pure logic --------------------------------------------------------------------------------

fn current_version() -> Version {
    Version::parse(env!("CARGO_PKG_VERSION")).expect("the package version is valid semver")
}

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs() as i64)
        .unwrap_or(0)
}

fn pending_file(dir: &Path) -> PathBuf {
    dir.join("pending.json")
}

fn failed_file(dir: &Path) -> PathBuf {
    dir.join("failed.json")
}

fn history_file(dir: &Path) -> PathBuf {
    dir.join("history.json")
}

fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> Option<T> {
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let body = serde_json::to_string_pretty(value).map_err(|error| error.to_string())?;
    std::fs::write(path, body).map_err(|error| format!("{}: {error}", path.display()))
}

fn stable_manifest() -> Result<Manifest, String> {
    Url::parse(&format!("{REPO}/releases/latest/download/latest.json"))
        .map(Manifest::Remote)
        .map_err(|error| error.to_string())
}

/// The manifest of a given published version, used to install it again.
fn release_manifest(version: &str) -> Result<Manifest, String> {
    Url::parse(&format!("{REPO}/releases/download/v{version}/latest.json"))
        .map(Manifest::Remote)
        .map_err(|error| error.to_string())
}

/// The manifest of the newest pre-release, compared by version number.
///
/// Beta users get the highest pre-release; drafts never count, and a pre-release without a
/// manifest was not built by the release workflow.
fn beta_manifest(releases: &[serde_json::Value]) -> Option<String> {
    releases
        .iter()
        .filter(|release| release["draft"] != true && release["prerelease"] == true)
        .filter_map(|release| {
            let version =
                Version::parse(release["tag_name"].as_str()?.trim_start_matches('v')).ok()?;
            let url = release["assets"]
                .as_array()?
                .iter()
                .find(|asset| asset["name"] == "latest.json")?["browser_download_url"]
                .as_str()?;
            Some((version, url.to_string()))
        })
        .max_by(|a, b| a.0.cmp(&b.0))
        .map(|(_, url)| url)
}

/// Looks at the marker written before the last update. Returns the update when it did not take
/// effect: the running version is not the one that was supposed to be installed.
fn reconcile(dir: &Path) -> Option<Pending> {
    let pending: Pending = read_json(&pending_file(dir))?;
    let _ = std::fs::remove_file(pending_file(dir));
    let installed = Version::parse(&pending.to).ok() == Some(current_version());
    if installed {
        let mut history: History = read_json(&history_file(dir)).unwrap_or_default();
        history.updates.push(pending);
        if history.updates.len() > HISTORY_KEEP {
            let excess = history.updates.len() - HISTORY_KEEP;
            history.updates.drain(..excess);
        }
        let _ = write_json(&history_file(dir), &history);
        let _ = std::fs::remove_file(failed_file(dir));
        None
    } else {
        let _ = write_json(&failed_file(dir), &pending);
        Some(pending)
    }
}

/// The notes of the installed version, the first time the app runs after the update that
/// brought it. They count as shown from the moment they are handed over.
fn take_whats_new(history: &mut History, current: &Version) -> Option<WhatsNew> {
    let last = history.updates.last_mut()?;
    if Version::parse(&last.to).ok().as_ref() != Some(current) || last.notes_shown {
        return None;
    }
    last.notes_shown = true;
    let notes = last
        .notes
        .clone()
        .filter(|notes| !notes.trim().is_empty())?;
    Some(WhatsNew {
        version: last.to.clone(),
        notes,
    })
}

/// Earlier versions the user came from, newest first. Only those can be gone back to.
fn rollback_candidates(history: &[Pending], current: &Version) -> Vec<String> {
    let mut seen: Vec<String> = Vec::new();
    for entry in history.iter().rev() {
        let Ok(version) = Version::parse(&entry.from) else {
            continue;
        };
        if version < *current && !seen.contains(&entry.from) {
            seen.push(entry.from.clone());
        }
    }
    seen
}

fn state_of(dir: &Path, failure: Option<Pending>) -> UpdateState {
    let updates = read_json::<History>(&history_file(dir))
        .unwrap_or_default()
        .updates;
    UpdateState {
        rollback: rollback_candidates(&updates, &current_version()),
        updates,
        failure,
    }
}

// ---- Network -----------------------------------------------------------------------------------

fn channel(settings: &Settings) -> UpdateChannel {
    settings.updates.channel
}

fn portable(app: &AppHandle) -> bool {
    app.try_state::<App>().is_some_and(|state| state.portable)
}

fn manifest_override() -> Option<Manifest> {
    let value = std::env::var(MANIFEST_OVERRIDE).ok()?;
    let value = value.trim();
    if value.is_empty() {
        return None;
    }
    match Manifest::parse(value) {
        Ok(manifest) => Some(manifest),
        Err(error) => {
            tracing::warn!(%error, "{MANIFEST_OVERRIDE} is ignored");
            None
        }
    }
}

/// Lets reqwest build an HTTPS client. The dependency graph ends up with reqwest's
/// `rustls-no-provider`, which panics on the first client unless a provider was installed
/// first. The updater plugin does that only inside its own check, which runs after the Beta
/// channel's lookup and never before a package is downloaded from a local manifest.
fn prepare_https() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}

async fn fetch_json<T: serde::de::DeserializeOwned>(url: &str) -> Result<T, String> {
    prepare_https();
    let client = reqwest::Client::builder()
        .user_agent(concat!("DAWcord/", env!("CARGO_PKG_VERSION")))
        .timeout(REQUEST_TIMEOUT)
        .build()
        .map_err(|error| error.to_string())?;
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|error| format!("cannot reach GitHub: {error}"))?;
    let response = response
        .error_for_status()
        .map_err(|error| format!("GitHub answered {error}"))?;
    response
        .json::<T>()
        .await
        .map_err(|error| format!("GitHub sent something unexpected: {error}"))
}

/// The manifest to read for a channel.
async fn manifest_for(channel: UpdateChannel) -> Result<Manifest, String> {
    if let Some(manifest) = manifest_override() {
        tracing::warn!(%manifest, channel = ?channel, "reading releases from {MANIFEST_OVERRIDE}");
        return Ok(manifest);
    }
    if channel == UpdateChannel::Stable {
        return stable_manifest();
    }
    let releases: Vec<serde_json::Value> =
        fetch_json(&format!("{REPO_API}/releases?per_page=20")).await?;
    match beta_manifest(&releases) {
        Some(url) => Url::parse(&url)
            .map(Manifest::Remote)
            .map_err(|error| error.to_string()),
        // Without a pre-release, beta users get the stable build.
        None => stable_manifest(),
    }
}

/// The updater's error, in words a user can act on.
fn explain(error: tauri_plugin_updater::Error) -> String {
    use tauri_plugin_updater::Error;
    match error {
        Error::Minisign(_)
        | Error::Base64(_)
        | Error::SignatureUtf8(_)
        | Error::MissingSignedVersion
        | Error::SignedVersionMismatch { .. } => {
            "The package did not match its signature, so nothing was installed".into()
        }
        Error::ReleaseNotFound => "No release was found on GitHub".into(),
        Error::Reqwest(_) => {
            "GitHub could not be reached. Check the connection and try again".into()
        }
        other => other.to_string(),
    }
}

/// Asks the updater about one manifest. With `target`, the release is accepted whatever its
/// version, as long as it is that one: that is how a retry or a rollback picks its release.
async fn find(
    app: &AppHandle,
    manifest: &Manifest,
    target: Option<Version>,
) -> Result<Option<Update>, String> {
    prepare_https();
    let mut builder = app.updater_builder();
    if let Manifest::Remote(url) = manifest {
        builder = builder.endpoints(vec![url.clone()]).map_err(explain)?;
    }
    let mut builder = builder.timeout(REQUEST_TIMEOUT);
    if let Some(target) = target {
        builder =
            builder.version_comparator(move |_, remote: RemoteRelease| remote.version == target);
    }
    // The installer ends the process without the shutdown path: save the session first.
    let handle = app.clone();
    let updater = builder
        .on_before_exit(move || {
            if let Some(state) = handle.try_state::<App>() {
                state.engine.flush();
            }
        })
        .build()
        .map_err(explain)?;
    match manifest {
        Manifest::Remote(_) => updater.check().await,
        // Read here rather than by the updater, which only downloads manifests over https.
        Manifest::Local(path) => {
            let body =
                std::fs::read(path).map_err(|error| format!("{}: {error}", path.display()))?;
            let raw = serde_json::from_slice(&body)
                .map_err(|error| format!("{}: {error}", path.display()))?;
            updater.restore_update(raw)
        }
    }
    .map_err(explain)
}

/// What a check found, and where.
struct Lookup {
    manifest: Manifest,
    check: UpdateCheck,
}

/// The result of the last check, kept for an interface that starts after it ran: with "start
/// minimized" there is no window when the automatic check finds a release.
#[derive(Clone, Debug, PartialEq)]
pub struct Found {
    pub check: UpdateCheck,
    /// The interface was there when the release was found, or has been shown the notes since.
    /// False means the next interface to start opens the release notes.
    pub announced: bool,
}

fn remember(app: &AppHandle, check: UpdateCheck, announced: bool) {
    if let Some(state) = app.try_state::<App>() {
        *state
            .update_found
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(Found { check, announced });
    }
}

/// The remembered check, which counts as delivered from now on.
pub fn remembered(state: &App) -> Option<Found> {
    let mut slot = state
        .update_found
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    slot.as_mut().map(|found| Found {
        announced: std::mem::replace(&mut found.announced, true),
        ..found.clone()
    })
}

async fn look(app: &AppHandle, channel: UpdateChannel) -> Result<Lookup, String> {
    let manifest = manifest_for(channel).await?;
    let check = match find(app, &manifest, None).await? {
        Some(update) => UpdateCheck {
            available: true,
            version: Some(update.version.clone()),
            notes: update.body.clone(),
            date: update.date.map(|date| {
                format!(
                    "{}-{:02}-{:02}",
                    date.year(),
                    date.month() as u8,
                    date.day()
                )
            }),
        },
        None => UpdateCheck {
            available: false,
            version: None,
            notes: None,
            date: None,
        },
    };
    Ok(Lookup { manifest, check })
}

/// Downloads, verifies and installs the release of one manifest, then exits: the installer
/// restarts the app.
async fn install(app: AppHandle, mut pending: Pending, target: Version) -> Result<(), String> {
    if portable(&app) {
        return Err(PORTABLE_MESSAGE.into());
    }
    let manifest = Manifest::parse(&pending.endpoint)?;
    let update = find(&app, &manifest, Some(target))
        .await?
        .ok_or_else(|| format!("version {} was not found in its release", pending.to))?;
    let dir = updates_dir(&app);
    // The next launch shows what changed.
    pending.notes = update.body.clone();

    // Only a package whose signature matches comes back, so nothing is written before this.
    let emitter = app.clone();
    let bytes = update
        .download(
            move |downloaded, total| {
                let _ = emitter.emit(
                    EVENT_PROGRESS,
                    Progress {
                        downloaded: downloaded as u64,
                        total,
                    },
                );
            },
            || {},
        )
        .await
        .map_err(explain)?;

    // From here on the next launch knows an update was under way.
    write_json(&pending_file(&dir), &pending)?;
    tracing::info!(from = %pending.from, to = %pending.to, "installing an update");
    let _ = app.emit(EVENT_INSTALLING, &pending);
    if let Err(error) = update.install(&bytes) {
        // The installer could not be started. Forget the attempt, so the next launch does not
        // report a failure that never happened.
        let _ = std::fs::remove_file(pending_file(&dir));
        return Err(format!("{error}. Restart DAWcord and try again."));
    }
    // On Windows the installer is started and the process exits; nothing after it runs.
    app.restart()
}

fn updates_dir(app: &AppHandle) -> PathBuf {
    app.try_state::<App>()
        .map(|state| state.paths.updates.clone())
        .unwrap_or_else(std::env::temp_dir)
}

// ---- Startup -----------------------------------------------------------------------------------

/// Reconciles the last update: reports a failure for the UI to offer a retry, and keeps the
/// notes of a version that has just been installed for the first interface to show.
pub fn startup(dir: &Path, failure: &Mutex<Option<Pending>>, whats_new: &Mutex<Option<WhatsNew>>) {
    if let Some(pending) = reconcile(dir) {
        tracing::warn!(from = %pending.from, to = %pending.to, "the last update did not take effect");
        *failure
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(pending);
    }
    let Some(mut history) = read_json::<History>(&history_file(dir)) else {
        return;
    };
    let fresh = take_whats_new(&mut history, &current_version());
    let _ = write_json(&history_file(dir), &history);
    if let Some(fresh) = fresh {
        tracing::info!(version = %fresh.version, "showing what changed after the update");
        *whats_new
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(fresh);
    }
}

/// The notes kept for the first interface, which counts as shown from now on.
pub fn take_remembered(state: &App) -> Option<WhatsNew> {
    state
        .whats_new
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .take()
}

/// Checks for a new release shortly after launch and then every few hours.
pub fn start_auto_check(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK_AFTER).await;
        loop {
            let settings = app.try_state::<App>().map(|state| state.settings.get());
            if let Some(settings) = settings.filter(|settings| settings.updates.auto_check) {
                match look(&app, channel(&settings)).await {
                    Ok(found) if found.check.available => {
                        tracing::info!(version = ?found.check.version, "an update is available");
                        let _ = app.emit(EVENT_AVAILABLE, &found.check);
                        // A hidden or released window misses the event; the next one to start
                        // is handed the release instead, unless it was open to see this.
                        let seen = app
                            .get_webview_window(crate::window::LABEL)
                            .is_some_and(|window| window.is_visible().unwrap_or(false));
                        remember(&app, found.check, seen);
                    }
                    Ok(_) => {}
                    Err(error) => tracing::warn!("update check failed: {error}"),
                }
            }
            tokio::time::sleep(CHECK_EVERY).await;
        }
    });
}

// ---- IPC ---------------------------------------------------------------------------------------

#[tauri::command]
pub async fn check_updates(app: AppHandle) -> Result<UpdateCheck, String> {
    let channel = app
        .try_state::<App>()
        .map(|state| channel(&state.settings.get()))
        .unwrap_or_default();
    let check = look(&app, channel).await?.check;
    // Whoever asked is looking at the answer.
    remember(&app, check.clone(), true);
    Ok(check)
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    let channel = app
        .try_state::<App>()
        .map(|state| channel(&state.settings.get()))
        .unwrap_or_default();
    let found = look(&app, channel).await?;
    let to = found
        .check
        .version
        .ok_or("There is no newer release to install")?;
    let to = Version::parse(&to)
        .map_err(|error| format!("the announced version is not valid: {error}"))?;
    install(
        app,
        Pending {
            from: current_version().to_string(),
            to: to.to_string(),
            at: now(),
            endpoint: found.manifest.to_string(),
            notes: None,
            notes_shown: false,
        },
        to,
    )
    .await
}

/// Repeats an update that did not take effect.
#[tauri::command]
pub async fn retry_update(app: AppHandle) -> Result<(), String> {
    let dir = updates_dir(&app);
    let pending: Pending =
        read_json(&failed_file(&dir)).ok_or("There is no failed update to retry")?;
    let target = Version::parse(&pending.to).map_err(|error| error.to_string())?;
    install(
        app,
        Pending {
            from: current_version().to_string(),
            at: now(),
            ..pending
        },
        target,
    )
    .await
}

/// Goes back to an earlier version, through the same signed and verified path.
#[tauri::command]
pub async fn rollback_update(app: AppHandle, version: String) -> Result<(), String> {
    let target = Version::parse(&version)
        .map_err(|error| format!("\"{version}\" is not a version: {error}"))?;
    if target >= current_version() {
        return Err("Only an earlier version can be gone back to".into());
    }
    let endpoint = release_manifest(&target.to_string())?;
    install(
        app,
        Pending {
            from: current_version().to_string(),
            to: target.to_string(),
            at: now(),
            endpoint: endpoint.to_string(),
            notes: None,
            notes_shown: false,
        },
        target,
    )
    .await
}

#[tauri::command]
pub fn dismiss_update_failure(app: AppHandle) {
    let _ = std::fs::remove_file(failed_file(&updates_dir(&app)));
    if let Some(state) = app.try_state::<App>() {
        *state
            .update_failure
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = None;
    }
}

/// What the About screen shows. The failed update lives in the app state: a command parameter
/// of type `State` must name a managed type as a whole, not a field of one.
#[tauri::command]
pub fn get_update_state(state: State<'_, App>) -> UpdateState {
    let failure = state
        .update_failure
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone();
    state_of(&state.paths.updates, failure)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(tag: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("dawcord-updater-{tag}-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn release(tag: &str, draft: bool, prerelease: bool, assets: &[&str]) -> serde_json::Value {
        serde_json::json!({
            "tag_name": tag,
            "draft": draft,
            "prerelease": prerelease,
            "assets": assets.iter().map(|name| serde_json::json!({ "name": name, "browser_download_url": format!("https://example.invalid/{tag}/{name}") })).collect::<Vec<_>>(),
        })
    }

    fn entry(from: &str, to: &str) -> Pending {
        Pending {
            from: from.into(),
            to: to.into(),
            at: 1,
            endpoint: String::new(),
            notes: None,
            notes_shown: false,
        }
    }

    #[test]
    fn beta_is_the_highest_prerelease_that_has_a_manifest() {
        let releases = vec![
            release("v2.1.0", false, false, &["latest.json"]),
            release("v2.2.0-beta.1", true, true, &["latest.json"]),
            release(
                "v2.1.0-beta.2",
                false,
                true,
                &["DAWcord_2.1.0-beta.2_x64-setup.exe"],
            ),
            release("v2.1.0-beta.10", false, true, &["x.exe", "latest.json"]),
            release("v2.1.0-beta.9", false, true, &["latest.json"]),
        ];
        assert_eq!(
            beta_manifest(&releases).as_deref(),
            Some("https://example.invalid/v2.1.0-beta.10/latest.json")
        );
    }

    #[test]
    fn beta_without_a_prerelease_is_none() {
        assert_eq!(
            beta_manifest(&[release("v2.1.0", false, false, &["latest.json"])]),
            None
        );
        assert_eq!(beta_manifest(&[]), None);
    }

    #[test]
    fn a_manifest_is_a_web_address_or_a_file() {
        let remote = Manifest::parse("https://example.invalid/latest.json").unwrap();
        assert_eq!(remote.to_string(), "https://example.invalid/latest.json");
        let local = Manifest::parse(r"C:\Downloads\latest.json").unwrap();
        assert_eq!(local.to_string(), r"C:\Downloads\latest.json");
        assert!(Manifest::parse("https://").is_err());
    }

    #[test]
    fn a_pending_update_that_took_effect_goes_into_the_history() {
        let dir = temp("ok");
        let pending = entry("0.1.0", env!("CARGO_PKG_VERSION"));
        write_json(&pending_file(&dir), &pending).unwrap();
        assert_eq!(reconcile(&dir), None);
        assert!(!pending_file(&dir).exists());
        let history: History = read_json(&history_file(&dir)).unwrap();
        assert_eq!(history.updates, vec![pending]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_pending_update_that_did_not_take_effect_is_reported() {
        let dir = temp("failed");
        let pending = entry("2.0.0", "99.0.0");
        write_json(&pending_file(&dir), &pending).unwrap();
        assert_eq!(reconcile(&dir), Some(pending.clone()));
        assert_eq!(
            read_json::<Pending>(&failed_file(&dir)),
            Some(pending.clone()),
            "the failed update is remembered for the next launch"
        );
        assert_eq!(state_of(&dir, Some(pending.clone())).failure, Some(pending));
        assert!(!history_file(&dir).exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn history_keeps_only_the_latest_entries() {
        let dir = temp("cap");
        write_json(
            &history_file(&dir),
            &History {
                updates: (1..HISTORY_KEEP)
                    .map(|n| entry("0.0.1", &format!("1.0.{n}")))
                    .collect(),
            },
        )
        .unwrap();
        write_json(
            &pending_file(&dir),
            &entry("1.0.3", env!("CARGO_PKG_VERSION")),
        )
        .unwrap();
        reconcile(&dir);
        let history: History = read_json(&history_file(&dir)).unwrap();
        assert_eq!(history.updates.len(), HISTORY_KEEP);
        assert_eq!(
            history.updates.last().unwrap().to,
            env!("CARGO_PKG_VERSION")
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn release_manifests_follow_the_tag() {
        assert_eq!(
            release_manifest("2.0.0").unwrap().to_string(),
            format!("{REPO}/releases/download/v2.0.0/latest.json")
        );
    }

    #[test]
    fn going_back_is_offered_to_versions_the_user_came_from() {
        let current = Version::parse("2.0.3").unwrap();
        let history = [
            entry("2.0.0", "2.0.1"),
            entry("2.0.1", "2.0.2"),
            entry("2.0.2", "2.0.1"),
            entry("2.0.1", "2.0.3"),
            entry("3.0.0", "2.0.3"),
            entry("not a version", "2.0.3"),
        ];
        assert_eq!(
            rollback_candidates(&history, &current),
            vec![
                "2.0.1".to_string(),
                "2.0.2".to_string(),
                "2.0.0".to_string()
            ]
        );
        assert!(rollback_candidates(&[], &current).is_empty());
    }

    #[test]
    fn without_a_marker_nothing_is_reported() {
        let dir = temp("clean");
        assert_eq!(reconcile(&dir), None);
        assert!(!failed_file(&dir).exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_notes_of_a_freshly_installed_version_are_handed_over_once() {
        let mut history = History {
            updates: vec![entry("1.9.0", env!("CARGO_PKG_VERSION"))],
        };
        history.updates[0].notes = Some(
            "## Added
- OLED theme"
                .into(),
        );
        let current = current_version();
        let fresh = take_whats_new(&mut history, &current).expect("the version was just installed");
        assert_eq!(fresh.version, env!("CARGO_PKG_VERSION"));
        assert!(fresh.notes.contains("OLED"));
        assert!(history.updates[0].notes_shown, "it counts as shown");
        assert_eq!(
            take_whats_new(&mut history, &current),
            None,
            "and only once"
        );
    }

    #[test]
    fn no_notes_nothing_is_shown() {
        let current = current_version();
        // Another version is the last one that was installed.
        let mut history = History {
            updates: vec![entry("2.0.0", "99.0.0")],
        };
        history.updates[0].notes = Some("notes".into());
        assert_eq!(take_whats_new(&mut history, &current), None);
        // The notes are empty.
        let mut history = History {
            updates: vec![entry("1.9.0", env!("CARGO_PKG_VERSION"))],
        };
        history.updates[0].notes = Some(
            "  
"
            .into(),
        );
        assert_eq!(take_whats_new(&mut history, &current), None);
        assert!(
            history.updates[0].notes_shown,
            "an empty page still counts as shown"
        );
        // No history at all.
        assert_eq!(take_whats_new(&mut History::default(), &current), None);
    }

    #[test]
    fn a_marker_from_before_the_notes_still_reads() {
        let pending: Pending = serde_json::from_str(
            r#"{"from":"2.0.0","to":"2.0.1","at":5,"endpoint":"https://example.invalid"}"#,
        )
        .unwrap();
        assert_eq!(pending.to, "2.0.1");
        assert_eq!((pending.notes, pending.notes_shown), (None, false));
    }

    #[test]
    fn a_damaged_marker_is_ignored() {
        let dir = temp("damaged");
        std::fs::write(pending_file(&dir), "{ not json").unwrap();
        assert_eq!(reconcile(&dir), None);
        assert!(
            pending_file(&dir).exists(),
            "a file that cannot be read is left for inspection"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}
