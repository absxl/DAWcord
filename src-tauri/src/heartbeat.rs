//! The check-in: one small request a day, so that installations can be counted.
//!
//! About half a minute after launch, and then every twenty-four hours while the app runs, it
//! tells the DAWcord website that this installation is running. The message is three fields: the
//! random number in `install-id`, the version, and whether this is the portable build. Nothing
//! else goes into it, and a check-in that cannot be delivered is not an error: it is noted at
//! debug level and tried again the next day. Switching the setting off asks the website to
//! forget the number.
//!
//! A build that is not an ordinary installation stays out of the count: a debug one, or one
//! started with a data folder or an update manifest of its own. `DAWCORD_CHECK_IN_URL` is the one
//! way to make such a build check in, and only with the website it names, which is how the
//! request is tried against a local copy of the site.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager};
use uuid::Uuid;

use crate::app::App;
use crate::links;
use crate::paths::DATA_DIR_OVERRIDE;
use crate::updater::MANIFEST_OVERRIDE;

/// The check-in waits this long after launch, then runs this often.
const FIRST_AFTER: Duration = Duration::from_secs(30);
const CHECK_IN_EVERY: Duration = Duration::from_secs(60 * 60 * 24);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(15);
/// Names another website for the check-in, for a build that is being tested.
const URL_OVERRIDE: &str = "DAWCORD_CHECK_IN_URL";
/// The installation's number, in the data folder.
const ID_FILE: &str = "install-id";

/// Everything a check-in says. It goes out as JSON with exactly these three fields.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct CheckIn {
    id: String,
    version: String,
    portable: bool,
}

impl CheckIn {
    fn new(id: Uuid, portable: bool) -> Self {
        Self {
            id: id.to_string(),
            version: env!("CARGO_PKG_VERSION").to_string(),
            portable,
        }
    }
}

/// What a removal says: the number, and nothing to go with it.
#[derive(Serialize)]
struct Removal {
    id: String,
}

/// Whether this build checks in: why not, when it does not.
fn checks_in() -> Option<&'static str> {
    reason_to_stay_out(
        |name| std::env::var(name).ok().filter(|value| !value.is_empty()),
        cfg!(debug_assertions),
    )
}

/// Why a build does not check in, when it does not, from the variables it was started with
/// (`Some` for each one that is set to something) and whether it is a debug build. Naming the
/// website lifts all of it: such a request goes wherever that name says.
fn reason_to_stay_out(
    variable: impl Fn(&'static str) -> Option<String>,
    debug_build: bool,
) -> Option<&'static str> {
    if variable(URL_OVERRIDE).is_some() {
        return None;
    }
    if debug_build {
        return Some("a debug build");
    }
    [DATA_DIR_OVERRIDE, MANIFEST_OVERRIDE]
        .iter()
        .any(|name| variable(name).is_some())
        .then_some("a build with a data folder or an update manifest of its own")
}

/// The website for this run, from the variable the build was started with.
fn named_website() -> String {
    website(std::env::var(URL_OVERRIDE).ok().as_deref())
}

/// The website the check-in goes to: DAWcord's, unless the build names one that is a web
/// address.
fn website(named: Option<&str>) -> String {
    named
        .map(str::trim)
        .filter(|value| links::is_web_url(value))
        .map(|value| value.trim_end_matches('/').to_string())
        .unwrap_or_else(|| links::WEBSITE.to_string())
}

/// The installation's number, when the folder holds one.
fn read_id(dir: &Path) -> Option<Uuid> {
    std::fs::read_to_string(dir.join(ID_FILE))
        .ok()
        .and_then(|text| parse_id(&text))
}

/// This installation's number: the one in `install-id`, or a new one written there. A folder
/// that will not take the file gets none, so that an installation which cannot be written to
/// never makes a new number on every start.
fn installation_id(dir: &Path) -> Option<Uuid> {
    if let Some(id) = read_id(dir) {
        return Some(id);
    }
    let id = Uuid::new_v4();
    std::fs::write(dir.join(ID_FILE), id.to_string())
        .ok()
        .map(|()| id)
}

/// A UUID of version 4, as the site holds it.
fn parse_id(text: &str) -> Option<Uuid> {
    Uuid::parse_str(text.trim())
        .ok()
        .filter(|id| id.get_version_num() == 4)
}

/// A value as the site expects it: JSON.
fn body_of<T: Serialize + ?Sized>(value: &T) -> Result<String, String> {
    serde_json::to_string(value).map_err(|error| error.to_string())
}

/// The client both requests go through, with a limit on how long one may take.
fn client() -> Result<reqwest::Client, String> {
    crate::updater::prepare_https();
    reqwest::Client::builder()
        .timeout(REQUEST_TIMEOUT)
        .build()
        .map_err(|error| error.to_string())
}

/// The request: where to, DAWcord's name, and the fields as JSON.
fn request(client: &reqwest::Client, url: &str, body: String) -> Result<reqwest::Request, String> {
    client
        .post(url)
        .header(
            reqwest::header::USER_AGENT,
            concat!("DAWcord/", env!("CARGO_PKG_VERSION")),
        )
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(body)
        .build()
        .map_err(|error| error.to_string())
}

/// Sends one request and lets it go. The website is not needed for anything, so a request that
/// cannot be delivered is not an error the user should hear about.
async fn deliver(url: &str, body: String) -> Result<(), String> {
    let client = client()?;
    let response = client
        .execute(request(&client, url, body)?)
        .await
        .map_err(|error| error.to_string())?;
    response
        .error_for_status()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

/// Checks in shortly after launch and then once a day, for as long as the app runs and the
/// setting is on.
pub fn start(app: AppHandle, data_dir: PathBuf) {
    if let Some(reason) = checks_in() {
        tracing::debug!("this build does not check in: {reason}");
        return;
    }
    let url = format!("{}/api/heartbeat", named_website());
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_AFTER).await;
        loop {
            let state = app.try_state::<App>();
            if let Some(state) = state.filter(|state| state.settings.get().general.check_in) {
                let body =
                    installation_id(&data_dir).map(|id| body_of(&CheckIn::new(id, state.portable)));
                if let Some(Ok(body)) = body {
                    match deliver(&url, body).await {
                        Ok(()) => tracing::info!("checked in with the website"),
                        Err(error) => tracing::debug!("the check-in was not delivered: {error}"),
                    }
                }
            }
            tokio::time::sleep(CHECK_IN_EVERY).await;
        }
    });
}

/// Asks the website to forget this installation, once, when the setting is switched off. An
/// installation that never checked in has no number to forget; one that cannot be told now just
/// stops being seen as active.
pub fn forget(app: &AppHandle) {
    let Some(state) = app.try_state::<App>() else {
        return;
    };
    let Some(id) = read_id(&state.paths.data) else {
        return;
    };
    let url = format!("{}/api/forget", named_website());
    tauri::async_runtime::spawn(async move {
        if let Ok(body) = body_of(&Removal { id: id.to_string() }) {
            match deliver(&url, body).await {
                Ok(()) => tracing::debug!("asked the website to forget this installation"),
                Err(error) => tracing::debug!("the website could not be told: {error}"),
            }
        }
    });
}

/// Whether a settings change switched the check-in off, which is when it is forgotten.
pub(crate) fn switched_off(before: bool, after: bool) -> bool {
    before && !after
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir() -> PathBuf {
        std::env::temp_dir().join(format!("dawcord-check-in-{}", Uuid::new_v4()))
    }

    #[test]
    fn a_check_in_is_exactly_three_fields() {
        let id = Uuid::parse_str("3f2a9c1e-7b4d-4e8a-9c2f-1d5b6a0e8f21").unwrap();
        let version = env!("CARGO_PKG_VERSION");
        assert_eq!(
            body_of(&CheckIn::new(id, false)).unwrap(),
            format!(r#"{{"id":"{id}","version":"{version}","portable":false}}"#)
        );
        assert_eq!(
            body_of(&CheckIn::new(id, true)).unwrap(),
            format!(r#"{{"id":"{id}","version":"{version}","portable":true}}"#)
        );
        assert_eq!(
            body_of(&Removal { id: id.to_string() }).unwrap(),
            format!(r#"{{"id":"{id}"}}"#)
        );
    }

    #[test]
    fn the_request_is_dawcord_s_json_post() {
        let client = client().unwrap();
        let request = request(
            &client,
            "https://example.invalid/api/heartbeat",
            r#"{"id":"x"}"#.into(),
        )
        .unwrap();
        assert_eq!(request.method(), reqwest::Method::POST);
        assert_eq!(
            request.url().as_str(),
            "https://example.invalid/api/heartbeat"
        );
        let headers = request.headers();
        assert_eq!(
            headers
                .get(reqwest::header::USER_AGENT)
                .unwrap()
                .to_str()
                .unwrap(),
            concat!("DAWcord/", env!("CARGO_PKG_VERSION"))
        );
        assert_eq!(
            headers
                .get(reqwest::header::CONTENT_TYPE)
                .unwrap()
                .to_str()
                .unwrap(),
            "application/json"
        );
        assert_eq!(
            request.body().unwrap().as_bytes().unwrap(),
            b"{\"id\":\"x\"}"
        );
    }

    #[test]
    fn the_number_is_made_once_and_kept() {
        let dir = temp_dir();
        std::fs::create_dir_all(&dir).unwrap();
        let first = installation_id(&dir).unwrap();
        let again = installation_id(&dir).unwrap();
        assert_eq!(first, again);
        assert_eq!(first.get_version_num(), 4);
        assert_eq!(
            std::fs::read_to_string(dir.join(ID_FILE)).unwrap(),
            first.to_string()
        );

        // And it is not another folder's number.
        let other = temp_dir();
        std::fs::create_dir_all(&other).unwrap();
        assert_ne!(installation_id(&other).unwrap(), first);
        for dir in [dir, other] {
            let _ = std::fs::remove_dir_all(dir);
        }
    }

    #[test]
    fn a_file_that_holds_no_number_gets_a_new_one() {
        let dir = temp_dir();
        std::fs::create_dir_all(&dir).unwrap();
        assert!(read_id(&dir).is_none());
        for text in ["garbage", "", "3f2a9c1e-7b4d-1e8a-9c2f-1d5b6a0e8f21", "  "] {
            std::fs::write(dir.join(ID_FILE), text).unwrap();
            assert!(read_id(&dir).is_none(), "{text:?}");
        }
        let made = installation_id(&dir).unwrap();
        assert_eq!(made.get_version_num(), 4);
        assert_eq!(read_id(&dir), Some(made));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_folder_that_cannot_take_the_file_gives_no_number() {
        // A file where the folder should be: nothing can be read or written below it.
        let not_a_dir = temp_dir();
        std::fs::write(&not_a_dir, "x").unwrap();
        assert!(installation_id(&not_a_dir).is_none());
        assert_eq!(std::fs::read_to_string(&not_a_dir).unwrap(), "x");
        let _ = std::fs::remove_file(not_a_dir);
    }

    #[test]
    fn nothing_but_an_ordinary_installation_checks_in() {
        let own_reason = "a build with a data folder or an update manifest of its own";
        let nothing = |_: &'static str| None;
        assert_eq!(reason_to_stay_out(nothing, false), None);
        assert_eq!(reason_to_stay_out(nothing, true), Some("a debug build"));

        for name in [DATA_DIR_OVERRIDE, MANIFEST_OVERRIDE] {
            let only_this = |set: &'static str| (set == name).then(|| "x".to_string());
            assert_eq!(
                reason_to_stay_out(only_this, false),
                Some(own_reason),
                "{name}"
            );
            // Naming the website lifts it: the request goes where that name says.
            let and_the_website =
                |set: &'static str| (set == name || set == URL_OVERRIDE).then(|| "x".to_string());
            assert_eq!(reason_to_stay_out(and_the_website, true), None, "{name}");
        }

        // This test binary itself: a debug build, with nothing named.
        let named = [URL_OVERRIDE, DATA_DIR_OVERRIDE, MANIFEST_OVERRIDE]
            .iter()
            .any(|name| !std::env::var(name).unwrap_or_default().is_empty());
        if !named {
            assert_eq!(
                checks_in(),
                cfg!(debug_assertions).then_some("a debug build")
            );
        }
    }

    #[test]
    fn the_website_is_dawcord_s_unless_a_build_names_one() {
        assert_eq!(website(None), links::WEBSITE);
        assert_eq!(
            website(Some("  http://127.0.0.1:8799/ ")),
            "http://127.0.0.1:8799"
        );
        // Not a web address: ignored, as the update manifest's override is.
        assert_eq!(website(Some("C:\\site")), links::WEBSITE);
        assert_eq!(website(Some("")), links::WEBSITE);
    }

    #[test]
    fn forgetting_follows_the_switch_from_on_to_off_only() {
        assert!(switched_off(true, false));
        assert!(!switched_off(true, true));
        assert!(!switched_off(false, false));
        assert!(!switched_off(false, true));
    }
}
