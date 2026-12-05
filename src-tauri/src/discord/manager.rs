//! Owns the connection to Discord: connects once Discord runs, reconnects after it restarts,
//! and re-applies the last activity after every reconnect. Nothing here blocks.

use std::sync::mpsc::{Receiver, TryRecvError};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};

use super::ipc::{OpenError, Pipe, ReaderEvent, OP_FRAME};

/// How soon to look for Discord again while it is not running.
const POLL_WHILE_STOPPED: Duration = Duration::from_secs(3);
const RETRY_MIN: Duration = Duration::from_secs(2);
const RETRY_MAX: Duration = Duration::from_secs(30);
/// Discord answers a handshake in milliseconds, but after a client has reconnected a few times
/// in quick succession it keeps a new handshake waiting, for as much as a minute, and answers
/// it then on the same pipe. Reconnecting only sends the new handshake to the back of that
/// queue, so one pipe is given longer than a minute before it is dropped.
const READY_TIMEOUT: Duration = Duration::from_secs(75);
/// How long an activity Discord refused waits before it is offered again.
const REJECTED_HOLD: Duration = Duration::from_secs(30);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ConnState {
    Connecting,
    Connected,
    Disconnected,
}

/// What the UI shows about the connection.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnView {
    pub state: ConnState,
    pub user: Option<String>,
    /// Set when the connection failed for a reason other than Discord not running.
    pub error: Option<String>,
}

pub struct DiscordManager {
    client_id: String,
    pipe: Option<Pipe>,
    events: Option<Receiver<ReaderEvent>>,
    view: ConnView,
    retry_at: Option<Instant>,
    backoff: Duration,
    connecting_since: Option<Instant>,
    /// Set while the latest activity was refused, until it may be offered again.
    rejected_until: Option<Instant>,
    /// Why the last attempt to connect failed, so that it is logged once and not every attempt.
    waiting: Option<String>,
    /// What should be on Discord right now, as the JSON of an activity.
    desired: Option<Value>,
    /// What Discord last took, or refused: either way it is not sent again until it changes.
    applied: Option<Value>,
}

impl DiscordManager {
    pub fn new(client_id: &str) -> Self {
        Self {
            client_id: client_id.to_string(),
            pipe: None,
            events: None,
            view: ConnView {
                state: ConnState::Disconnected,
                user: None,
                error: None,
            },
            retry_at: None,
            backoff: RETRY_MIN,
            connecting_since: None,
            rejected_until: None,
            waiting: None,
            desired: None,
            applied: None,
        }
    }

    /// Switches the application id; the current connection is dropped because it belongs to the old one.
    pub fn set_client_id(&mut self, client_id: &str) {
        if self.client_id != client_id {
            self.disconnect();
            self.client_id = client_id.to_string();
            self.retry_at = None;
        }
    }

    /// Advances the connection state machine and returns the current view.
    pub fn poll(&mut self, now: Instant) -> ConnView {
        self.drain_events();

        if let Some(since) = self.connecting_since {
            if now.duration_since(since) > READY_TIMEOUT {
                tracing::warn!("Discord did not answer the handshake");
                self.disconnect();
                self.view.error = Some("Discord did not answer".into());
                self.schedule_retry();
            }
        }

        if self.pipe.is_none() && self.retry_at.is_none_or(|at| now >= at) {
            self.connect();
        }

        let _ = self.send_desired();
        self.view.clone()
    }

    /// Records what should be shown and sends it when connected. Errors mean the frame could
    /// not be written, in which case a reconnect is already scheduled.
    pub fn set_activity(&mut self, activity: Option<Value>) -> Result<(), String> {
        self.desired = activity;
        self.send_desired()
    }

    /// Offers a refused activity again right away, for when the settings just changed: what
    /// Discord refused may be exactly what was fixed.
    pub fn retry_refused(&mut self) {
        self.rejected_until = None;
    }

    fn drain_events(&mut self) {
        let Some(events) = &self.events else { return };
        loop {
            match events.try_recv() {
                Ok(ReaderEvent::Ready { user }) => {
                    tracing::info!("connected to Discord");
                    self.waiting = None;
                    self.view = ConnView {
                        state: ConnState::Connected,
                        user: Some(user),
                        error: None,
                    };
                    self.backoff = RETRY_MIN;
                    self.retry_at = None;
                    self.connecting_since = None;
                    // A new connection starts without an activity, so send ours again.
                    self.applied = None;
                }
                Ok(ReaderEvent::Rejected { reason }) => {
                    // Before READY, Discord turned down the handshake itself: nothing will come
                    // of this pipe.
                    if self.view.state != ConnState::Connected {
                        tracing::warn!("Discord refused the handshake: {reason}");
                        self.disconnect();
                        self.view.error = Some(reason);
                        self.schedule_retry();
                        return;
                    }
                    // The connection is fine, only this activity was refused. Dropping the pipe
                    // to try again would be the worst move: after a client has reconnected a
                    // few times in quick succession, Discord answers new handshakes slowly or
                    // not at all for a while.
                    tracing::warn!("Discord refused the activity: {reason}");
                    self.view.error = Some(reason);
                    self.applied = self.desired.clone();
                    self.rejected_until = Some(Instant::now() + REJECTED_HOLD);
                }
                Ok(ReaderEvent::Closed { reason }) => {
                    tracing::warn!("lost the Discord connection: {reason}");
                    self.disconnect();
                    self.view.error = Some(reason);
                    self.schedule_retry();
                    return;
                }
                Err(TryRecvError::Empty) => return,
                Err(TryRecvError::Disconnected) => {
                    self.disconnect();
                    self.view.error = Some("connection lost".into());
                    self.schedule_retry();
                    return;
                }
            }
        }
    }

    fn connect(&mut self) {
        match Pipe::open(&self.client_id) {
            Ok((pipe, events)) => {
                self.pipe = Some(pipe);
                self.events = Some(events);
                self.connecting_since = Some(Instant::now());
                self.waiting = None;
                self.view = ConnView {
                    state: ConnState::Connecting,
                    user: None,
                    error: None,
                };
            }
            Err(error) => {
                // Said once per reason, not once per attempt: this repeats every few seconds.
                let why = match &error {
                    OpenError::NotRunning => "it is not running".to_string(),
                    OpenError::Busy => "a pipe exists but none could be opened".to_string(),
                    OpenError::Io(error) => format!("the handshake failed: {error}"),
                };
                if self.waiting.as_deref() != Some(why.as_str()) {
                    tracing::info!("waiting for Discord: {why}");
                    self.waiting = Some(why);
                }
                self.view = ConnView {
                    state: ConnState::Disconnected,
                    user: None,
                    error: match error {
                        // Expected while Discord is closed: not an error worth showing.
                        OpenError::NotRunning => None,
                        OpenError::Busy => None,
                        OpenError::Io(error) => Some(format!("could not reach Discord: {error}")),
                    },
                };
                self.retry_at = Some(Instant::now() + POLL_WHILE_STOPPED);
                self.backoff = RETRY_MIN;
            }
        }
    }

    fn disconnect(&mut self) {
        self.pipe = None;
        self.events = None;
        self.connecting_since = None;
        self.applied = None;
        self.rejected_until = None;
        if self.view.state == ConnState::Connected || self.view.state == ConnState::Connecting {
            self.view.state = ConnState::Disconnected;
            self.view.user = None;
        }
    }

    fn schedule_retry(&mut self) {
        self.retry_at = Some(Instant::now() + self.backoff);
        self.backoff = (self.backoff * 2).min(RETRY_MAX);
    }

    fn send_desired(&mut self) -> Result<(), String> {
        if self.view.state != ConnState::Connected || self.applied == self.desired {
            return Ok(());
        }
        if self
            .rejected_until
            .is_some_and(|until| Instant::now() < until)
        {
            return Ok(());
        }
        let pid = std::process::id();
        let sent = match &self.desired {
            Some(activity) => {
                self.frame("SET_ACTIVITY", json!({ "pid": pid, "activity": activity }))
            }
            // Discord has no clear command: an empty activity clears the presence.
            None => self.frame("SET_ACTIVITY", json!({ "pid": pid, "activity": null })),
        };
        match sent {
            Ok(()) => {
                self.applied = self.desired.clone();
                self.view.error = None;
                self.rejected_until = None;
                Ok(())
            }
            Err(error) => {
                tracing::warn!("cannot send to Discord: {error}");
                self.disconnect();
                self.view.error = Some(error.clone());
                self.schedule_retry();
                Err(error)
            }
        }
    }

    fn frame(&self, cmd: &str, args: Value) -> Result<(), String> {
        let pipe = self
            .pipe
            .as_ref()
            .ok_or_else(|| "not connected".to_string())?;
        let payload =
            json!({ "cmd": cmd, "args": args, "nonce": uuid::Uuid::new_v4().to_string() })
                .to_string();
        pipe.write(OP_FRAME, &payload)
            .map_err(|error| error.to_string())
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;
    use crate::config::{Settings, DEFAULT_DISCORD_CLIENT_ID};
    use crate::daw::{registry, DetectedDaw};
    use crate::presence::{self, PresenceInput};

    /// The live tests share the account's one DAWcord presence, so they take turns.
    static TURN: Mutex<()> = Mutex::new(());

    /// A manager that is connected to the Discord client running on this machine. Discord can
    /// keep it waiting for the better part of a minute after earlier handshakes.
    fn connected() -> DiscordManager {
        let mut manager = DiscordManager::new(DEFAULT_DISCORD_CLIENT_ID);
        let ready = (0..900).any(|_| {
            std::thread::sleep(Duration::from_millis(100));
            manager.poll(Instant::now()).state == ConnState::Connected
        });
        assert!(ready, "Discord did not answer the handshake");
        manager
    }

    /// The engine's view a moment later, once the reader has heard Discord's answer.
    fn heard(manager: &mut DiscordManager) -> ConnView {
        std::thread::sleep(Duration::from_millis(300));
        manager.poll(Instant::now())
    }

    /// Talks to the real Discord client under DAWcord's own application id and shows a test
    /// status on the account for a moment. The first activity is one Discord refuses on
    /// purpose: `cargo test discord::manager -- --ignored`. Discord may keep the second
    /// handshake of the run waiting, so this can take a minute or two.
    #[test]
    #[ignore = "needs a running Discord client"]
    fn a_refused_activity_keeps_the_connection() {
        let _turn = TURN.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let mut manager = connected();

        manager
            .set_activity(Some(json!({ "details": "" })))
            .unwrap();
        let view = heard(&mut manager);
        assert_eq!(
            view.state,
            ConnState::Connected,
            "a refusal must not drop the connection"
        );
        assert!(
            view.error
                .as_deref()
                .is_some_and(|reason| reason.contains("details")),
            "{:?}",
            view.error
        );

        manager.retry_refused();
        manager
            .set_activity(Some(json!({ "state": "DAWcord test" })))
            .unwrap();
        assert_eq!(
            heard(&mut manager).error,
            None,
            "an accepted activity clears the refusal"
        );

        manager.set_activity(None).unwrap();
        heard(&mut manager);
    }

    /// What one user had: no details line, and a state that carries the clock. Discord used to
    /// refuse it, because DAWcord sent the empty details along.
    #[test]
    #[ignore = "needs a running Discord client"]
    fn a_blank_details_template_is_shown() {
        let _turn = TURN.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let mut settings = Settings::default();
        settings.presence.details_template.clear();
        settings.presence.state_template = "{status} {daw} {time} {project}".into();
        let daw = DetectedDaw {
            def: registry().iter().find(|def| def.id == "fl_studio").unwrap(),
            pid: 1,
            hwnd: 1,
            exe: "FL64.exe".into(),
            title: "Night Drive.flp - FL Studio 2024".into(),
            project: "Night Drive".into(),
            file_name: Some("Night Drive.flp".into()),
        };

        let mut manager = connected();
        for now in [9_100, 9_101, 9_102] {
            let activity = presence::build(&PresenceInput {
                settings: &settings,
                daw: &daw,
                large_image: "fl_logo",
                is_active: true,
                now,
                session_start: 9_000,
                active_since: 9_000,
            });
            manager
                .set_activity(Some(presence::to_wire(&activity)))
                .unwrap();
            let view = heard(&mut manager);
            assert_eq!(view.error, None, "Discord refused it: {:?}", view.error);
        }

        manager.set_activity(None).unwrap();
        heard(&mut manager);
    }
}
