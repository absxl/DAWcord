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
/// Discord answers a handshake in milliseconds; this only guards against a stuck pipe.
const READY_TIMEOUT: Duration = Duration::from_secs(3);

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
    /// What should be on Discord right now, as the JSON of an activity.
    desired: Option<Value>,
    /// What Discord last acknowledged being shown.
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

    fn drain_events(&mut self) {
        let Some(events) = &self.events else { return };
        loop {
            match events.try_recv() {
                Ok(ReaderEvent::Ready { user }) => {
                    tracing::info!("connected to Discord");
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
                self.view = ConnView {
                    state: ConnState::Connecting,
                    user: None,
                    error: None,
                };
            }
            Err(error) => {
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
