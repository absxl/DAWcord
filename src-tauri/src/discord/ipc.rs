//! The Discord Rich Presence IPC protocol: length-prefixed JSON frames over a local named pipe.
//!
//! Discord exposes `\\.\pipe\discord-ipc-N`. A client opens one, sends a handshake with its
//! application id and waits for a READY frame. Afterwards it sends SET_ACTIVITY and
//! CLEAR_ACTIVITY frames, and must answer Discord's PING frames to keep the connection.

use std::fs::{File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::windows::io::AsRawHandle;
use std::sync::mpsc::{Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use windows::Win32::Foundation::HANDLE;
use windows::Win32::System::Pipes::PeekNamedPipe;

use serde_json::Value;

pub(super) const OP_HANDSHAKE: u32 = 0;
pub(super) const OP_FRAME: u32 = 1;
pub(super) const OP_CLOSE: u32 = 2;
pub(super) const OP_PING: u32 = 3;
pub(super) const OP_PONG: u32 = 4;
/// Discord creates at most ten pipe instances.
const MAX_PIPES: u32 = 10;
const MAX_FRAME_BYTES: usize = 1 << 20;
/// How often the reader looks for a frame that has arrived.
const READ_POLL: Duration = Duration::from_millis(40);

#[derive(Debug)]
pub enum ReaderEvent {
    /// Discord accepted the handshake, with the display name of the logged-in user.
    Ready {
        user: String,
    },
    /// Discord refused a command. The connection stays open and later commands are answered.
    Rejected {
        reason: String,
    },
    Closed {
        reason: String,
    },
}

#[derive(Debug)]
pub enum OpenError {
    /// No Discord pipe exists, so Discord is not running.
    NotRunning,
    /// A pipe exists but could not be opened, typically while Discord is starting or quitting.
    Busy,
    /// The handshake over an open pipe failed.
    Io(io::Error),
}

/// An open pipe to Discord plus the thread that reads from it.
pub struct Pipe {
    /// Shared with the reader, which answers pings: every write takes this lock, so frames never interleave.
    writer: Arc<Mutex<File>>,
    _reader: JoinHandle<()>,
}

impl Pipe {
    /// Opens the first available Discord pipe and performs the handshake.
    pub fn open(client_id: &str) -> Result<(Pipe, Receiver<ReaderEvent>), OpenError> {
        let mut pipe_exists = false;
        for index in 0..MAX_PIPES {
            match OpenOptions::new()
                .read(true)
                .write(true)
                .open(format!(r"\\.\pipe\discord-ipc-{index}"))
            {
                Ok(file) => return handshake(file, client_id),
                Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
                Err(_) => pipe_exists = true,
            }
        }
        Err(if pipe_exists {
            OpenError::Busy
        } else {
            OpenError::NotRunning
        })
    }

    pub fn write(&self, opcode: u32, payload: &str) -> io::Result<()> {
        let mut writer = self
            .writer
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        write_frame(&mut *writer, opcode, payload)?;
        writer.flush()
    }
}

fn handshake(file: File, client_id: &str) -> Result<(Pipe, Receiver<ReaderEvent>), OpenError> {
    let opened = (|| {
        // Duplicates of one synchronous handle: reading, writing and answering pings share a pipe.
        let mut reader = file.try_clone()?;
        let writer = Arc::new(Mutex::new(file));
        write_frame(
            &mut *writer
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner()),
            OP_HANDSHAKE,
            &format!(r#"{{"v":1,"client_id":"{client_id}"}}"#),
        )?;

        let (events, receiver) = std::sync::mpsc::channel();
        let ping_writer = writer.clone();
        let thread = std::thread::Builder::new()
            .name("discord-ipc-reader".into())
            .spawn(move || read_loop(&mut reader, &ping_writer, events))?;
        Ok((
            Pipe {
                writer,
                _reader: thread,
            },
            receiver,
        ))
    })();
    opened.map_err(OpenError::Io)
}

fn write_frame<W: Write>(writer: &mut W, opcode: u32, payload: &str) -> io::Result<()> {
    let mut header = [0u8; 8];
    header[..4].copy_from_slice(&opcode.to_le_bytes());
    header[4..].copy_from_slice(&(payload.len() as u32).to_le_bytes());
    writer.write_all(&header)?;
    writer.write_all(payload.as_bytes())
}

/// Reads one frame. `Ok(None)` means the pipe ended cleanly.
fn read_frame<R: Read>(reader: &mut R) -> io::Result<Option<(u32, String)>> {
    let mut header = [0u8; 8];
    match reader.read_exact(&mut header) {
        Ok(()) => {}
        Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(error) => return Err(error),
    }
    let opcode = u32::from_le_bytes(header[..4].try_into().expect("four bytes"));
    let length = u32::from_le_bytes(header[4..].try_into().expect("four bytes")) as usize;
    if length > MAX_FRAME_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "oversized Discord frame",
        ));
    }
    let mut body = vec![0u8; length];
    reader.read_exact(&mut body)?;
    Ok(Some((opcode, String::from_utf8_lossy(&body).into_owned())))
}

/// Whether a whole frame is waiting in the pipe. `Ok(None)` means nothing to read yet.
fn frame_waiting(reader: &File) -> io::Result<Option<usize>> {
    let mut header = [0u8; 8];
    let mut available = 0u32;
    // SAFETY: the handle is valid while the file lives and the sizes match the buffers.
    unsafe {
        PeekNamedPipe(
            HANDLE(reader.as_raw_handle()),
            Some(header.as_mut_ptr().cast()),
            header.len() as u32,
            None,
            Some(&mut available),
            None,
        )?;
    }
    if available < 8 {
        return Ok(None);
    }
    let length = u32::from_le_bytes(header[4..].try_into().expect("four bytes")) as usize;
    if length > MAX_FRAME_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "oversized Discord frame",
        ));
    }
    Ok((available as usize >= 8 + length).then_some(8 + length))
}

fn read_loop(reader: &mut File, writer: &Mutex<File>, events: Sender<ReaderEvent>) {
    loop {
        // A synchronous pipe handle serves one operation at a time. A read that waited here
        // would hold the handle and block the engine's writes on the same pipe forever, so the
        // reader only reads once a whole frame has arrived.
        match frame_waiting(reader) {
            Ok(Some(_)) => {}
            Ok(None) => {
                thread::sleep(READ_POLL);
                continue;
            }
            Err(error) => {
                let _ = events.send(ReaderEvent::Closed {
                    reason: format!("connection error: {error}"),
                });
                return;
            }
        }
        let (opcode, payload) = match read_frame(reader) {
            Ok(Some(frame)) => frame,
            Ok(None) => {
                let _ = events.send(ReaderEvent::Closed {
                    reason: "Discord closed the connection".into(),
                });
                return;
            }
            Err(error) => {
                let _ = events.send(ReaderEvent::Closed {
                    reason: format!("connection error: {error}"),
                });
                return;
            }
        };
        match opcode {
            OP_FRAME => {}
            OP_CLOSE => {
                let _ = events.send(ReaderEvent::Closed {
                    reason: "closed by Discord".into(),
                });
                return;
            }
            OP_PING => {
                let mut writer = writer
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                if write_frame(&mut *writer, OP_PONG, &payload).is_err() {
                    return;
                }
                continue;
            }
            _ => continue,
        }

        let Ok(value) = serde_json::from_str::<Value>(&payload) else {
            continue;
        };
        match value.get("evt").and_then(Value::as_str).unwrap_or_default() {
            "READY" => {
                // Only the display name is kept: the payload also carries private account fields.
                let user = ["global_name", "username", "name"]
                    .iter()
                    .find_map(|key| {
                        value
                            .pointer(&format!("/data/user/{key}"))
                            .and_then(Value::as_str)
                    })
                    .filter(|name| !name.is_empty())
                    .unwrap_or("Discord user")
                    .to_string();
                if events.send(ReaderEvent::Ready { user }).is_err() {
                    return;
                }
            }
            "ERROR" => {
                let code = value
                    .pointer("/data/code")
                    .and_then(Value::as_i64)
                    .unwrap_or(0);
                let message = value
                    .pointer("/data/message")
                    .and_then(Value::as_str)
                    .unwrap_or("unknown error");
                let event = ReaderEvent::Rejected {
                    reason: format!("Discord error {code}: {message}"),
                };
                if events.send(event).is_err() {
                    return;
                }
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_round_trip() {
        let mut buffer = Vec::new();
        write_frame(&mut buffer, OP_FRAME, "{\"cmd\":\"SET_ACTIVITY\"}").unwrap();
        let mut cursor = io::Cursor::new(buffer);
        assert_eq!(
            read_frame(&mut cursor).unwrap(),
            Some((OP_FRAME, "{\"cmd\":\"SET_ACTIVITY\"}".into()))
        );
        assert_eq!(read_frame(&mut cursor).unwrap(), None);
    }

    #[test]
    fn an_oversized_frame_is_rejected() {
        let mut header = Vec::new();
        header.extend_from_slice(&OP_FRAME.to_le_bytes());
        header.extend_from_slice(&u32::MAX.to_le_bytes());
        assert!(read_frame(&mut io::Cursor::new(header)).is_err());
    }
}
