//! File logging with size-based rotation: `dawcord.log` up to 1 MB, then `.1.log` .. `.4.log`.

use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::reload;
use tracing_subscriber::util::SubscriberInitExt;
use tracing_subscriber::{fmt, EnvFilter};

use crate::config::LogLevel;

const MAX_FILE_BYTES: u64 = 1024 * 1024;
const FILES_KEPT: usize = 5;
const LOG_NAME: &str = "dawcord.log";

struct State {
    /// None when no file could be opened anywhere: records are dropped then, and the app runs on.
    file: Option<fs::File>,
    written: u64,
}

pub struct RotatingFile {
    path: PathBuf,
    max_bytes: u64,
    keep: usize,
    state: Mutex<State>,
}

impl RotatingFile {
    pub fn new(path: PathBuf, max_bytes: u64, keep: usize) -> io::Result<Self> {
        let written = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        if written >= max_bytes {
            rotate(&path, keep)?;
        }
        let file = OpenOptions::new().create(true).append(true).open(&path)?;
        Ok(Self {
            path,
            max_bytes,
            keep,
            state: Mutex::new(State {
                file: Some(file),
                written: if written >= max_bytes { 0 } else { written },
            }),
        })
    }

    /// A log with no file behind it, for when none could be opened anywhere: it keeps nothing,
    /// so that a DAWcord that cannot log still runs.
    fn without_file(path: PathBuf, max_bytes: u64, keep: usize) -> Self {
        Self {
            path,
            max_bytes,
            keep,
            state: Mutex::new(State {
                file: None,
                written: 0,
            }),
        }
    }

    /// Where the log lives, which may not be the folder that was asked for.
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// The folder the log file sits in, for commands that open or read it.
    pub fn dir(&self) -> PathBuf {
        self.path
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| self.path.clone())
    }
}

fn rotated(path: &Path, index: usize) -> PathBuf {
    path.with_extension(format!("{index}.log"))
}

fn rotate(path: &Path, keep: usize) -> io::Result<()> {
    let last = keep - 1;
    let _ = fs::remove_file(rotated(path, last));
    for index in (1..last).rev() {
        let from = rotated(path, index);
        if from.exists() {
            fs::rename(&from, rotated(path, index + 1))?;
        }
    }
    fs::rename(path, rotated(path, 1))
}

impl RotatingFile {
    /// Appends a record, rotating first when it would cross the size cap.
    pub fn append(&self, buf: &[u8]) -> io::Result<()> {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        // Both fields at once, so neither borrow holds the other back.
        let State { file, written } = &mut *state;
        let Some(file) = file.as_mut() else {
            // Nowhere to write: the record is dropped and the app runs on.
            return Ok(());
        };
        if *written + buf.len() as u64 > self.max_bytes {
            rotate(&self.path, self.keep)?;
            *file = OpenOptions::new()
                .create(true)
                .append(true)
                .open(&self.path)?;
            *written = 0;
        }
        file.write_all(buf)?;
        *written += buf.len() as u64;
        Ok(())
    }

    pub fn flush(&self) -> io::Result<()> {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(file) = state.file.as_mut() {
            file.flush()?;
        }
        Ok(())
    }
}

impl Write for RotatingFile {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.append(buf)?;
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        RotatingFile::flush(self)
    }
}

/// Last `max_lines` lines of the current log, oldest first.
pub fn tail(logs_dir: &Path, max_lines: usize) -> Vec<String> {
    let Ok(bytes) = fs::read(logs_dir.join(LOG_NAME)) else {
        return Vec::new();
    };
    let text = String::from_utf8_lossy(&bytes);
    let lines: Vec<&str> = text.lines().collect();
    let start = lines.len().saturating_sub(max_lines);
    lines[start..].iter().map(|line| line.to_string()).collect()
}

impl RotatingFile {
    /// Empties the log. The writer holds the file open, and shrinking it from outside would
    /// leave the size counter stale, so the writer moves to a fresh file and the old one goes.
    pub fn clear(&self) -> io::Result<()> {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        for index in 1..self.keep {
            let _ = fs::remove_file(rotated(&self.path, index));
        }
        if state.file.is_none() {
            // No file to clear and nothing to reopen.
            state.written = 0;
            return Ok(());
        }
        let aside = self.path.with_extension("cleared");
        let _ = fs::remove_file(&aside);
        fs::rename(&self.path, &aside)?;
        // From here on every record goes to a new, empty file.
        state.file = Some(
            OpenOptions::new()
                .create(true)
                .append(true)
                .open(&self.path)?,
        );
        state.written = 0;
        // The old file stayed open until the line above replaced it.
        let _ = fs::remove_file(&aside);
        Ok(())
    }
}

fn filter_for(level: LogLevel) -> String {
    let level = match level {
        LogLevel::Error => "error",
        LogLevel::Warn => "warn",
        LogLevel::Info => "info",
        LogLevel::Debug => "debug",
    };
    format!("{level},dawcord={level}")
}

struct Writer {
    file: Arc<RotatingFile>,
    stderr: bool,
}

impl Write for Writer {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.file.append(buf)?;
        // Console output is a development convenience; release builds have no usable stderr.
        if self.stderr {
            let _ = io::stderr().write_all(buf);
        }
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        self.file.flush()
    }
}

/// Sets up global tracing and returns the log file plus a handle that changes the level at runtime.
///
/// Nowhere to log is not a reason to quit: if the log folder cannot be opened, the temporary
/// folder is tried, and if that fails too the log exists but keeps nothing, so DAWcord starts
/// anyway and works without a record of it.
pub fn init(
    logs_dir: &Path,
    level: LogLevel,
) -> (Arc<RotatingFile>, Box<dyn Fn(LogLevel) + Send + Sync>) {
    let wanted = logs_dir.join(LOG_NAME);
    let file = match RotatingFile::new(logs_dir.join(LOG_NAME), MAX_FILE_BYTES, FILES_KEPT) {
        Ok(file) => file,
        Err(error) => {
            let fallback_dir = std::env::temp_dir().join("DAWcord");
            let opened = fs::create_dir_all(&fallback_dir)
                .ok()
                .and_then(|()| {
                    RotatingFile::new(fallback_dir.join(LOG_NAME), MAX_FILE_BYTES, FILES_KEPT).ok()
                })
                .unwrap_or_else(|| {
                    RotatingFile::without_file(wanted.clone(), MAX_FILE_BYTES, FILES_KEPT)
                });
            if opened.path() == wanted.as_path() {
                eprintln!("DAWcord cannot open a log file anywhere; running without one ({error})");
            } else {
                eprintln!(
                    "DAWcord cannot open its log folder ({error}); logging to {} instead",
                    opened.path().display()
                );
            }
            opened
        }
    };
    let file = Arc::new(file);
    let initial =
        EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new(filter_for(level)));
    let (filter, handle) = reload::Layer::new(initial);
    let writer = Writer {
        file: file.clone(),
        stderr: cfg!(debug_assertions),
    };
    let formatter = fmt::layer()
        .with_ansi(false)
        .with_target(false)
        .with_writer(move || Writer {
            file: writer.file.clone(),
            stderr: writer.stderr,
        });
    tracing_subscriber::registry()
        .with(filter)
        .with(formatter)
        .init();
    (
        file,
        Box::new(move |level| {
            let _ = handle.modify(|filter| *filter = EnvFilter::new(filter_for(level)));
        }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clearing_starts_a_fresh_file_and_forgets_the_old_size() {
        let dir = std::env::temp_dir().join(format!("dawcord-log-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("dawcord.log");
        let mut log = RotatingFile::new(path.clone(), 64, 3).unwrap();
        for _ in 0..3 {
            writeln!(log, "{}", "x".repeat(40)).unwrap();
        }
        assert!(rotated(&path, 1).exists(), "the cap was reached");

        log.clear().unwrap();

        assert_eq!(fs::metadata(&path).unwrap().len(), 0, "the log is empty");
        assert!(!rotated(&path, 1).exists(), "the rotated files are gone");
        assert!(
            !dir.join("dawcord.cleared").exists(),
            "nothing is left behind"
        );
        // The size count starts over: the old bytes must not count towards the next rotation.
        writeln!(log, "{}", "y".repeat(40)).unwrap();
        assert!(
            !rotated(&path, 1).exists(),
            "a fresh log does not rotate at once"
        );
        writeln!(log, "{}", "z".repeat(40)).unwrap();
        assert!(rotated(&path, 1).exists(), "and the cap is still respected");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rotates_when_the_cap_is_reached() {
        let dir = std::env::temp_dir().join(format!("dawcord-log-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("dawcord.log");
        {
            let mut log = RotatingFile::new(path.clone(), 64, 3).unwrap();
            for _ in 0..10 {
                writeln!(log, "0123456789012345678901234567890123456789").unwrap();
            }
        }
        assert!(dir.join("dawcord.1.log").exists());
        assert!(dir.join("dawcord.2.log").exists());
        assert!(!dir.join("dawcord.3.log").exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
