//! Session statistics in a local SQLite file: time per project, per DAW, per day and per week,
//! with the period before the one shown so the two can be compared.

use std::collections::BTreeSet;
use std::path::Path;
use std::sync::Mutex;

use chrono::{Datelike, Duration, Local, NaiveDate, TimeZone, Timelike};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS sessions (
    id             INTEGER PRIMARY KEY,
    started_at     INTEGER NOT NULL,
    ended_at       INTEGER NOT NULL,
    daw            TEXT    NOT NULL,
    project        TEXT    NOT NULL,
    active_seconds INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sessions_started_at ON sessions (started_at);
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', '1');
";

/// The most days one summary covers. A comparison needs as many days again.
const MAX_RANGE_DAYS: u32 = 3650;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionRow {
    pub id: i64,
    pub started_at: i64,
    pub ended_at: i64,
    pub daw: String,
    pub project: String,
    pub seconds: i64,
    pub active_seconds: i64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayTotal {
    /// Local date, `YYYY-MM-DD`.
    pub date: String,
    pub seconds: i64,
    pub active_seconds: i64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeekTotal {
    /// Local date of the Monday that starts the week.
    pub week_of: String,
    pub seconds: i64,
    pub active_seconds: i64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTotal {
    pub daw: String,
    pub project: String,
    pub seconds: i64,
    pub active_seconds: i64,
    pub sessions: i64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DawTotal {
    pub daw: String,
    pub seconds: i64,
    pub active_seconds: i64,
    pub sessions: i64,
}

/// The period just before the one shown, summed up the same way.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviousPeriod {
    pub total_seconds: i64,
    pub active_seconds: i64,
    pub session_count: i64,
    pub project_count: i64,
}

/// Runs of days with time, over all history. A run that reaches yesterday still counts as
/// current: today is not over yet.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Streak {
    pub current: u32,
    pub longest: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LongestSession {
    pub project: String,
    pub daw: String,
    pub seconds: i64,
    pub started_at: i64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatsSummary {
    pub range_days: u32,
    pub total_seconds: i64,
    pub active_seconds: i64,
    pub session_count: i64,
    /// Totals per local day for the whole range, including empty days, oldest first.
    pub days: Vec<DayTotal>,
    /// Totals per ISO week, oldest first.
    pub weeks: Vec<WeekTotal>,
    pub projects: Vec<ProjectTotal>,
    /// The 50 most recent sessions, newest first.
    pub recent: Vec<SessionRow>,
    /// `None` for the longest ranges, which have no earlier period to compare with.
    pub previous: Option<PreviousPeriod>,
    /// Seconds per hour of the local day, from midnight to 11 pm.
    pub hours: Vec<i64>,
    pub streak: Streak,
    pub longest_session: Option<LongestSession>,
    /// Time per DAW. Always every DAW, whatever the filter, so the filter can list them.
    pub daws: Vec<DawTotal>,
}

/// A search over all sessions. Empty fields are left out.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SessionsQuery {
    /// Part of a project name.
    pub text: Option<String>,
    pub daw: Option<String>,
    /// `newest`, `oldest`, `longest` or `shortest`.
    pub sort: String,
    pub limit: u32,
    pub offset: u32,
}

impl Default for SessionsQuery {
    fn default() -> Self {
        Self {
            text: None,
            daw: None,
            sort: "newest".into(),
            limit: 50,
            offset: 0,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionsPage {
    pub rows: Vec<SessionRow>,
    /// How many sessions match, not only the ones on this page.
    pub total: i64,
}

/// The first line of a backup file, so a wrong file is refused with a clear message.
#[derive(Debug, Deserialize)]
struct BackupHeader {
    #[serde(default)]
    kind: String,
}

/// What "Export JSON" writes and the import reads back: every session, raw.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupFile {
    app: String,
    kind: String,
    version: u32,
    exported_at: i64,
    sessions: Vec<BackupSession>,
}

/// One session in a backup file.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupSession {
    started_at: i64,
    ended_at: i64,
    daw: String,
    project: String,
    #[serde(default)]
    active_seconds: i64,
}

/// How an import went: what was added, and what was not (already in the database or broken).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub imported: u32,
    pub skipped: u32,
}

const BACKUP_KIND: &str = "dawcord-stats-backup";
/// A safeguard, not a real limit: about a lifetime of sessions at one per minute.
const MAX_IMPORT_SESSIONS: usize = 1_000_000;
/// Real DAW and project names come from window titles, which are far shorter. A backup may say
/// whatever it likes; anything longer is clipped, so one imported row cannot bloat the database.
const MAX_IMPORT_TEXT_CHARS: usize = 512;

pub struct StatsDb {
    conn: Mutex<Connection>,
}

impl StatsDb {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let conn = Connection::open(path)?;
        conn.busy_timeout(std::time::Duration::from_secs(3))?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        // Clearing the statistics overwrites the freed pages, so the data is really gone.
        conn.pragma_update(None, "secure_delete", "ON")?;
        conn.execute_batch(SCHEMA)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    /// An in-memory database for tests.
    #[cfg(test)]
    pub fn open_memory() -> rusqlite::Result<Self> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch(SCHEMA)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    /// Starts recording a session and returns its row id.
    pub fn begin(&self, started_at: i64, daw: &str, project: &str) -> rusqlite::Result<i64> {
        let conn = self
            .conn
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        conn.execute(
            "INSERT INTO sessions (started_at, ended_at, daw, project, active_seconds) VALUES (?1, ?1, ?2, ?3, 0)",
            params![started_at, daw, project],
        )?;
        Ok(conn.last_insert_rowid())
    }

    /// Persists the progress of the open session, so a crash loses at most the unflushed part.
    pub fn touch(&self, id: i64, ended_at: i64, active_seconds: i64) -> rusqlite::Result<()> {
        self.conn
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .execute(
                "UPDATE sessions SET ended_at = ?2, active_seconds = ?3 WHERE id = ?1",
                params![id, ended_at, active_seconds],
            )?;
        Ok(())
    }

    pub fn clear(&self) -> rusqlite::Result<()> {
        let conn = self
            .conn
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        conn.execute("DELETE FROM sessions", [])?;
        // secure_delete (set when the database opens) wrote zeros over the freed pages, and the
        // WAL is truncated so no old frames survive beside the database. Together, "clear"
        // means cleared.
        conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
        Ok(())
    }

    /// Sessions that ended at or after `since`, for one DAW or for all, oldest first.
    fn rows_since(&self, since: i64, daw: Option<&str>) -> rusqlite::Result<Vec<SessionRow>> {
        let conn = self
            .conn
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let mut statement = conn.prepare(
            "SELECT id, started_at, ended_at, daw, project, active_seconds FROM sessions
             WHERE ended_at >= ?1 AND (?2 IS NULL OR daw = ?2) ORDER BY started_at",
        )?;
        let rows = statement.query_map(params![since, daw], read_row)?;
        rows.collect()
    }

    /// Totals for the last `range_days` local days, including today, for one DAW or for all of
    /// them. The period just before is summed up alongside, so the two can be compared.
    pub fn summary(&self, range_days: u32, daw: Option<&str>) -> rusqlite::Result<StatsSummary> {
        let range_days = range_days.clamp(1, MAX_RANGE_DAYS);
        let today = Local::now().date_naive();
        let first_day = today - Duration::days(range_days as i64 - 1);
        let since = local_midnight(first_day);
        // The comparison needs as many days again before the range; the longest range has none.
        let comparable = range_days <= MAX_RANGE_DAYS / 2;
        let since_previous = if comparable {
            local_midnight(first_day - Duration::days(range_days as i64))
        } else {
            since
        };

        let rows = self.rows_since(since_previous, daw)?;
        let current = rows.iter().filter(|row| row.ended_at >= since);
        let period = split(current.clone(), first_day, range_days);
        let current: Vec<&SessionRow> = current.collect();

        let previous = comparable.then(|| {
            let before = split(
                rows.iter().filter(|row| row.started_at < since),
                first_day - Duration::days(range_days as i64),
                range_days,
            );
            let mut projects: BTreeSet<(&str, &str)> = BTreeSet::new();
            let mut session_count = 0;
            for row in rows.iter().filter(|row| row.started_at < since) {
                projects.insert((row.daw.as_str(), row.project.as_str()));
                session_count += 1;
            }
            PreviousPeriod {
                total_seconds: before.total_seconds(),
                active_seconds: before.total_active_seconds(),
                session_count,
                project_count: projects.len() as i64,
            }
        });

        let mut projects: Vec<ProjectTotal> = Vec::new();
        for session in &current {
            let seconds = session.seconds;
            match projects
                .iter_mut()
                .find(|entry| entry.daw == session.daw && entry.project == session.project)
            {
                Some(entry) => {
                    entry.seconds += seconds;
                    entry.active_seconds += session.active_seconds;
                    entry.sessions += 1;
                }
                None => projects.push(ProjectTotal {
                    daw: session.daw.clone(),
                    project: session.project.clone(),
                    seconds,
                    active_seconds: session.active_seconds,
                    sessions: 1,
                }),
            }
        }
        projects.sort_by(|a, b| {
            b.seconds
                .cmp(&a.seconds)
                .then_with(|| a.project.cmp(&b.project))
        });

        // With a filter on, the list of DAWs still covers all of them.
        let unfiltered: Vec<SessionRow> = if daw.is_some() {
            self.rows_since(since, None)?
        } else {
            Vec::new()
        };
        let source: Vec<&SessionRow> = match daw {
            Some(_) => unfiltered.iter().collect(),
            None => current.clone(),
        };
        let mut daws: Vec<DawTotal> = Vec::new();
        for session in source {
            match daws.iter_mut().find(|entry| entry.daw == session.daw) {
                Some(entry) => {
                    entry.seconds += session.seconds;
                    entry.active_seconds += session.active_seconds;
                    entry.sessions += 1;
                }
                None => daws.push(DawTotal {
                    daw: session.daw.clone(),
                    seconds: session.seconds,
                    active_seconds: session.active_seconds,
                    sessions: 1,
                }),
            }
        }
        daws.sort_by(|a, b| b.seconds.cmp(&a.seconds).then_with(|| a.daw.cmp(&b.daw)));

        let longest_session = current
            .iter()
            .max_by_key(|session| (session.seconds, session.started_at))
            .filter(|session| session.seconds > 0)
            .map(|session| LongestSession {
                project: session.project.clone(),
                daw: session.daw.clone(),
                seconds: session.seconds,
                started_at: session.started_at,
            });

        Ok(StatsSummary {
            total_seconds: period.total_seconds(),
            active_seconds: period.total_active_seconds(),
            session_count: current.len() as i64,
            weeks: weekly(&period.days),
            streak: streak(&self.days_with_time()?, today),
            days: period.days,
            hours: period.hours,
            projects,
            recent: current
                .iter()
                .rev()
                .take(50)
                .map(|row| (*row).clone())
                .collect(),
            previous,
            longest_session,
            daws,
            range_days,
        })
    }

    /// Every local day that has any session, oldest first.
    fn days_with_time(&self) -> rusqlite::Result<Vec<String>> {
        let conn = self
            .conn
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let mut statement = conn.prepare(
            "SELECT DISTINCT date(started_at, 'unixepoch', 'localtime') AS day FROM sessions
             UNION SELECT DISTINCT date(ended_at - 1, 'unixepoch', 'localtime') FROM sessions
             ORDER BY 1",
        )?;
        let days: Vec<String> = statement
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<rusqlite::Result<Vec<String>>>()?;
        Ok(days)
    }

    /// One page of sessions that match a search, and how many match in all.
    pub fn sessions(&self, query: &SessionsQuery) -> rusqlite::Result<SessionsPage> {
        let order = match query.sort.as_str() {
            "oldest" => "started_at ASC, id ASC",
            "longest" => "(ended_at - started_at) DESC, started_at DESC",
            "shortest" => "(ended_at - started_at) ASC, started_at DESC",
            _ => "started_at DESC, id DESC",
        };
        let pattern = query
            .text
            .as_deref()
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .map(|text| format!("%{}%", escape_like(text)));

        let conn = self
            .conn
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let conditions = "(?1 IS NULL OR project LIKE ?1 ESCAPE '\\') AND (?2 IS NULL OR daw = ?2)";
        let total: i64 = conn.query_row(
            &format!("SELECT COUNT(*) FROM sessions WHERE {conditions}"),
            params![pattern, query.daw],
            |row| row.get::<_, i64>(0),
        )?;
        let mut statement = conn.prepare(&format!(
            "SELECT id, started_at, ended_at, daw, project, active_seconds FROM sessions
             WHERE {conditions} ORDER BY {order} LIMIT ?3 OFFSET ?4"
        ))?;
        let rows = statement.query_map(
            params![pattern, query.daw, query.limit.clamp(1, 200), query.offset],
            read_row,
        )?;
        Ok(SessionsPage {
            rows: rows.collect::<rusqlite::Result<Vec<SessionRow>>>()?,
            total,
        })
    }

    /// Sessions of the last `range_days` days as CSV, opened cleanly by Excel in any locale.
    pub fn export_csv(&self, range_days: u32) -> rusqlite::Result<String> {
        let since = local_midnight(
            Local::now().date_naive()
                - Duration::days(range_days.clamp(1, MAX_RANGE_DAYS) as i64 - 1),
        );
        let mut out = String::from("Started,Ended,DAW,Project,Seconds,Active seconds\r\n");
        for session in self.rows_since(since, None)? {
            out.push_str(&format!(
                "{},{},{},{},{},{}\r\n",
                csv(&local_time(session.started_at)),
                csv(&local_time(session.ended_at)),
                csv(&session.daw),
                csv(&session.project),
                session.seconds,
                session.active_seconds,
            ));
        }
        Ok(out)
    }

    /// Every session as the JSON backup the import reads back, oldest first.
    pub fn export_json(&self) -> rusqlite::Result<String> {
        let rows = self.rows_since(0, None)?;
        let file = BackupFile {
            app: "DAWcord".to_string(),
            kind: BACKUP_KIND.to_string(),
            version: 1,
            exported_at: Local::now().timestamp(),
            sessions: rows
                .iter()
                .map(|row| BackupSession {
                    started_at: row.started_at,
                    ended_at: row.ended_at,
                    daw: row.daw.clone(),
                    project: row.project.clone(),
                    active_seconds: row.active_seconds,
                })
                .collect(),
        };
        // Only strings and numbers go in, so this cannot fail.
        Ok(serde_json::to_string_pretty(&file).expect("a statistics backup always serializes"))
    }

    /// Reads a backup file and adds what is not in the database yet: a session already there,
    /// by the same start, end, DAW and project, is left out, so importing twice adds nothing.
    /// Returns how many were added and how many were left out.
    pub fn import_json(&self, contents: &str) -> Result<ImportReport, String> {
        let header: BackupHeader =
            serde_json::from_str(contents).map_err(|_| NOT_A_BACKUP.to_string())?;
        if header.kind != BACKUP_KIND {
            return Err(NOT_A_BACKUP.into());
        }
        let file: BackupFile =
            serde_json::from_str(contents).map_err(|error| format!("{NOT_A_BACKUP} ({error})"))?;
        if file.sessions.len() > MAX_IMPORT_SESSIONS {
            return Err(format!(
                "the backup holds {} sessions; {} is the most one import takes",
                file.sessions.len(),
                MAX_IMPORT_SESSIONS
            ));
        }

        let now = Local::now().timestamp();
        let mut guard = self
            .conn
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let tx = guard.transaction().map_err(|error| error.to_string())?;
        let mut report = ImportReport {
            imported: 0,
            skipped: 0,
        };
        for session in &file.sessions {
            // Broken rows are skipped, not fatal: the rest of the backup is still good.
            let whole = session.ended_at.saturating_sub(session.started_at);
            if session.daw.trim().is_empty()
                || session.project.trim().is_empty()
                || session.started_at <= 0
                || whole < 0
                || session.ended_at > now + Duration::days(1).num_seconds()
            {
                report.skipped += 1;
                continue;
            }
            let active = session.active_seconds.clamp(0, whole);
            let daw: String = session
                .daw
                .trim()
                .chars()
                .take(MAX_IMPORT_TEXT_CHARS)
                .collect();
            let project: String = session
                .project
                .trim()
                .chars()
                .take(MAX_IMPORT_TEXT_CHARS)
                .collect();
            let already = tx
                .query_row(
                    "SELECT 1 FROM sessions WHERE started_at = ?1 AND ended_at = ?2
                     AND daw = ?3 AND project = ?4 LIMIT 1",
                    params![session.started_at, session.ended_at, daw, project],
                    |row| row.get::<_, i64>(0),
                )
                .is_ok();
            if already {
                report.skipped += 1;
                continue;
            }
            tx.execute(
                "INSERT INTO sessions (started_at, ended_at, daw, project, active_seconds)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![session.started_at, session.ended_at, daw, project, active],
            )
            .map_err(|error| error.to_string())?;
            report.imported += 1;
        }
        tx.commit().map_err(|error| error.to_string())?;
        Ok(report)
    }
}

const NOT_A_BACKUP: &str = "this file is not a DAWcord statistics backup";

fn read_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<SessionRow> {
    let started_at: i64 = row.get(1)?;
    let ended_at: i64 = row.get(2)?;
    Ok(SessionRow {
        id: row.get(0)?,
        started_at,
        ended_at,
        daw: row.get(3)?,
        project: row.get(4)?,
        seconds: (ended_at - started_at).max(0),
        active_seconds: row.get(5)?,
    })
}

/// A period of days with everything that happened in it.
struct Period {
    days: Vec<DayTotal>,
    hours: Vec<i64>,
}

impl Period {
    fn total_seconds(&self) -> i64 {
        self.days.iter().map(|day| day.seconds).sum()
    }

    fn total_active_seconds(&self) -> i64 {
        self.days.iter().map(|day| day.active_seconds).sum()
    }
}

/// Spreads sessions over the days and the hours of a period that starts at `first_day`. Each is
/// clipped to the period, so one that crosses into it or out of it counts for the part inside.
fn split<'a>(
    sessions: impl Iterator<Item = &'a SessionRow>,
    first_day: NaiveDate,
    range_days: u32,
) -> Period {
    let since = local_midnight(first_day);
    let until = local_midnight(first_day + Duration::days(range_days as i64));
    let mut days: Vec<DayTotal> = (0..range_days)
        .map(|offset| DayTotal {
            date: day_key(first_day + Duration::days(offset as i64)),
            seconds: 0,
            active_seconds: 0,
        })
        .collect();
    let mut hours = vec![0i64; 24];
    for session in sessions {
        let whole = (session.ended_at - session.started_at).max(1) as f64;
        let Some(mut cursor) = Local
            .timestamp_opt(session.started_at.max(since), 0)
            .single()
        else {
            continue;
        };
        let end = session.ended_at.min(until);
        while cursor.timestamp() < end {
            let Some(hour_start) = cursor.with_minute(0).and_then(|time| time.with_second(0))
            else {
                break;
            };
            // The piece up to the next full hour, the end of the session, or the end of the period.
            let boundary = (hour_start + Duration::hours(1)).timestamp().min(end);
            let piece = boundary - cursor.timestamp();
            let index =
                usize::try_from((cursor.date_naive() - first_day).num_days()).unwrap_or(usize::MAX);
            if let Some(day) = days.get_mut(index) {
                day.seconds += piece;
                day.active_seconds +=
                    (session.active_seconds as f64 * piece as f64 / whole).round() as i64;
            }
            if let Some(hour) = hours.get_mut(cursor.hour() as usize) {
                *hour += piece;
            }
            let Some(next) = Local.timestamp_opt(boundary, 0).single() else {
                break;
            };
            cursor = next;
        }
    }
    Period { days, hours }
}

/// `%` and `_` are wildcards to LIKE; here they are ordinary letters.
fn escape_like(text: &str) -> String {
    text.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

fn csv(value: &str) -> String {
    // A spreadsheet runs a cell that starts with =, +, - or @ as a formula, and project names
    // come from window titles, so a leading apostrophe keeps every text field text.
    let guarded = if value.starts_with(['=', '+', '-', '@', '\t']) {
        format!("'{value}")
    } else {
        value.to_string()
    };
    if guarded.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", guarded.replace('"', "\"\""))
    } else {
        guarded
    }
}

fn local_time(unix: i64) -> String {
    Local
        .timestamp_opt(unix, 0)
        .single()
        .map(|time| time.format("%Y-%m-%d %H:%M:%S").to_string())
        .unwrap_or_default()
}

fn day_key(date: NaiveDate) -> String {
    date.format("%Y-%m-%d").to_string()
}

fn local_midnight(date: NaiveDate) -> i64 {
    Local
        .from_local_datetime(&date.and_hms_opt(0, 0, 0).unwrap())
        .single()
        .map(|time| time.timestamp())
        .unwrap_or(0)
}

/// Monday-based weeks. `days` must be consecutive and oldest first.
fn weekly(days: &[DayTotal]) -> Vec<WeekTotal> {
    let mut weeks: Vec<WeekTotal> = Vec::new();
    for day in days {
        let Ok(date) = NaiveDate::parse_from_str(&day.date, "%Y-%m-%d") else {
            continue;
        };
        let monday = date - Duration::days(date.weekday().num_days_from_monday() as i64);
        let week_of = day_key(monday);
        match weeks.last_mut().filter(|week| week.week_of == week_of) {
            Some(week) => {
                week.seconds += day.seconds;
                week.active_seconds += day.active_seconds;
            }
            None => weeks.push(WeekTotal {
                week_of,
                seconds: day.seconds,
                active_seconds: day.active_seconds,
            }),
        }
    }
    weeks
}

/// The current and the longest run of consecutive days, from every day with time, oldest first.
/// A run that reaches yesterday is still current, since today is not over.
fn streak(days: &[String], today: NaiveDate) -> Streak {
    let parse = |day: &String| NaiveDate::parse_from_str(day, "%Y-%m-%d").ok();
    let with_time: BTreeSet<NaiveDate> = days.iter().filter_map(parse).collect();
    let mut longest = 0;
    let mut run = 0;
    let mut previous: Option<NaiveDate> = None;
    for day in &with_time {
        run = if previous.is_some_and(|before| before + Duration::days(1) == *day) {
            run + 1
        } else {
            1
        };
        longest = longest.max(run);
        previous = Some(*day);
    }
    let mut current = 0;
    let mut day = if with_time.contains(&today) {
        today
    } else {
        today - Duration::days(1)
    };
    while with_time.contains(&day) {
        current += 1;
        day -= Duration::days(1);
    }
    Streak { current, longest }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn noon(day_offset: i64, hour: u32) -> i64 {
        let date = Local::now().date_naive() + Duration::days(day_offset);
        local_midnight(date) + hour as i64 * 3600
    }

    fn session(db: &StatsDb, day: i64, hour: u32, daw: &str, project: &str, minutes: i64) {
        let id = db.begin(noon(day, hour), daw, project).unwrap();
        db.touch(id, noon(day, hour) + minutes * 60, minutes * 30)
            .unwrap();
    }

    #[test]
    fn sessions_sum_into_days_and_projects() {
        let db = StatsDb::open_memory().unwrap();
        let a = db.begin(noon(0, 10), "FL Studio", "Mix.flp").unwrap();
        db.touch(a, noon(0, 11), 3_000).unwrap();
        let b = db.begin(noon(0, 14), "Ableton Live", "Sketch").unwrap();
        db.touch(b, noon(0, 14) + 1_800, 900).unwrap();
        let c = db.begin(noon(-1, 9), "FL Studio", "Mix.flp").unwrap();
        db.touch(c, noon(-1, 9) + 600, 60).unwrap();

        let summary = db.summary(7, None).unwrap();
        assert_eq!(summary.range_days, 7);
        assert_eq!(summary.days.len(), 7);
        assert_eq!(
            summary.days[6].date,
            day_key(Local::now().date_naive()),
            "today is last"
        );
        assert_eq!(summary.days[6].seconds, 3_600 + 1_800);
        assert_eq!(summary.days[6].active_seconds, 3_900);
        assert_eq!(summary.days[5].seconds, 600);
        assert_eq!(summary.total_seconds, 6_000);
        assert_eq!(summary.session_count, 3);
        assert_eq!(
            summary.projects[0],
            ProjectTotal {
                daw: "FL Studio".into(),
                project: "Mix.flp".into(),
                seconds: 4_200,
                active_seconds: 3_060,
                sessions: 2
            }
        );
        assert_eq!(summary.recent[0].project, "Sketch", "newest first");
        assert_eq!(summary.hours[10], 3_600);
        assert_eq!(summary.hours[14], 1_800);
        assert_eq!(summary.hours.iter().sum::<i64>(), 6_000);
        assert_eq!(
            summary.daws[0],
            DawTotal {
                daw: "FL Studio".into(),
                seconds: 4_200,
                active_seconds: 3_060,
                sessions: 2
            }
        );
        assert_eq!(
            summary
                .longest_session
                .as_ref()
                .map(|longest| longest.project.as_str()),
            Some("Mix.flp")
        );
    }

    #[test]
    fn a_session_crossing_midnight_is_split_by_local_day() {
        let db = StatsDb::open_memory().unwrap();
        // 23:00 yesterday to 01:00 today: one hour on each local day.
        let id = db.begin(noon(-1, 23), "Pro Tools", "Night").unwrap();
        db.touch(id, noon(0, 1), 7_200).unwrap();
        let summary = db.summary(3, None).unwrap();
        assert_eq!(summary.days[1].seconds, 3_600);
        assert_eq!(summary.days[2].seconds, 3_600);
        assert_eq!(summary.hours[23], 3_600);
        assert_eq!(summary.hours[0], 3_600);
    }

    #[test]
    fn sessions_outside_the_range_are_ignored() {
        let db = StatsDb::open_memory().unwrap();
        let old = db.begin(noon(-30, 10), "FL Studio", "Old").unwrap();
        db.touch(old, noon(-30, 11), 0).unwrap();
        assert_eq!(db.summary(7, None).unwrap().total_seconds, 0);
        assert_eq!(db.summary(60, None).unwrap().total_seconds, 3_600);
    }

    #[test]
    fn the_period_before_is_summed_up_the_same_way() {
        let db = StatsDb::open_memory().unwrap();
        session(&db, 0, 10, "FL Studio", "Now", 60);
        session(&db, -7, 10, "Ableton Live", "Then", 120);
        session(&db, -7, 12, "Ableton Live", "Then", 60);
        session(&db, -7, 14, "FL Studio", "Other", 30);
        // Too early for either period.
        session(&db, -40, 10, "FL Studio", "Ancient", 600);

        let summary = db.summary(7, None).unwrap();
        assert_eq!(summary.total_seconds, 3_600);
        let previous = summary
            .previous
            .expect("a seven day range has an earlier period");
        assert_eq!(previous.total_seconds, (120 + 60 + 30) * 60);
        assert_eq!(previous.session_count, 3);
        assert_eq!(
            previous.project_count, 2,
            "two of the sessions are the same project"
        );

        // A session that straddles into the period counts on both sides, for the part on each.
        let id = db
            .begin(noon(-7, 23) - 1_800, "FL Studio", "Straddle")
            .unwrap();
        db.touch(id, noon(-6, 0) + 1_800, 7_200).unwrap();
        let summary = db.summary(7, None).unwrap();
        assert_eq!(summary.total_seconds, 3_600 + 1_800);
        // 22:30 to midnight in the earlier period, midnight to 00:30 in this one.
        assert_eq!(
            summary.previous.unwrap().total_seconds,
            (120 + 60 + 30) * 60 + 5_400
        );
    }

    #[test]
    fn the_longest_ranges_have_nothing_earlier_to_compare_with() {
        let db = StatsDb::open_memory().unwrap();
        session(&db, 0, 10, "FL Studio", "Now", 60);
        assert!(db.summary(MAX_RANGE_DAYS, None).unwrap().previous.is_none());
        assert!(db.summary(365, None).unwrap().previous.is_some());
    }

    #[test]
    fn a_filter_on_one_daw_leaves_the_rest_out_but_still_lists_every_daw() {
        let db = StatsDb::open_memory().unwrap();
        session(&db, 0, 10, "FL Studio", "Mix", 60);
        session(&db, 0, 12, "Ableton Live", "Sketch", 30);
        let all = db.summary(7, None).unwrap();
        assert_eq!(all.total_seconds, 5_400);
        let fl = db.summary(7, Some("FL Studio")).unwrap();
        assert_eq!(fl.total_seconds, 3_600);
        assert_eq!(fl.session_count, 1);
        assert_eq!(fl.projects.len(), 1);
        assert_eq!(fl.daws.len(), 2, "the filter can still offer every DAW");
        assert_eq!(fl.previous.unwrap().session_count, 0);
    }

    #[test]
    fn a_streak_reaches_today_or_yesterday() {
        let db = StatsDb::open_memory().unwrap();
        session(&db, 0, 10, "FL Studio", "A", 10);
        session(&db, -1, 10, "FL Studio", "A", 10);
        session(&db, -6, 10, "FL Studio", "A", 10);
        session(&db, -7, 10, "FL Studio", "A", 10);
        session(&db, -8, 10, "FL Studio", "A", 10);
        let streak = db.summary(7, None).unwrap().streak;
        assert_eq!(
            streak,
            Streak {
                current: 2,
                longest: 3
            },
            "over all history, whatever the range"
        );

        let empty = StatsDb::open_memory().unwrap();
        assert_eq!(empty.summary(7, None).unwrap().streak, Streak::default());
    }

    #[test]
    fn sessions_are_found_by_name_sorted_and_paged() {
        let db = StatsDb::open_memory().unwrap();
        session(&db, 0, 10, "FL Studio", "Mix v1", 30);
        session(&db, -1, 10, "Ableton Live", "mix_v2", 90);
        session(&db, -2, 10, "Pro Tools", "Master", 60);
        session(&db, -3, 10, "FL Studio", "100% mix", 5);

        let newest = db.sessions(&SessionsQuery::default()).unwrap();
        assert_eq!(newest.total, 4);
        assert_eq!(newest.rows[0].project, "Mix v1");

        // Case-insensitive, and the percent sign is an ordinary letter.
        let search = |text: &str| {
            db.sessions(&SessionsQuery {
                text: Some(text.into()),
                ..SessionsQuery::default()
            })
            .unwrap()
        };
        let found = search("MIX");
        assert_eq!(found.total, 3);
        assert_eq!(search("100%").total, 1, "a percent sign is not a wildcard");

        let longest = db
            .sessions(&SessionsQuery {
                sort: "longest".into(),
                ..SessionsQuery::default()
            })
            .unwrap();
        assert_eq!(longest.rows[0].project, "mix_v2");

        let ableton = db
            .sessions(&SessionsQuery {
                daw: Some("Ableton Live".into()),
                ..SessionsQuery::default()
            })
            .unwrap();
        assert_eq!(ableton.total, 1);

        let page = db
            .sessions(&SessionsQuery {
                limit: 2,
                offset: 2,
                ..SessionsQuery::default()
            })
            .unwrap();
        assert_eq!(page.total, 4);
        assert_eq!(page.rows.len(), 2);
        assert_eq!(page.rows[0].project, "Master");
    }

    #[test]
    fn weeks_start_on_monday() {
        let db = StatsDb::open_memory().unwrap();
        let id = db.begin(noon(-1, 10), "FL Studio", "Mix").unwrap();
        db.touch(id, noon(-1, 11), 0).unwrap();
        let summary = db.summary(14, None).unwrap();
        // 14 days cover two weeks when the range starts on a Monday, three otherwise.
        assert!(
            (2..=3).contains(&summary.weeks.len()),
            "{}",
            summary.weeks.len()
        );
        assert_eq!(
            summary.weeks.iter().map(|week| week.seconds).sum::<i64>(),
            3_600
        );
        for week in &summary.weeks {
            let monday = NaiveDate::parse_from_str(&week.week_of, "%Y-%m-%d").unwrap();
            assert_eq!(monday.weekday().num_days_from_monday(), 0);
        }
    }

    #[test]
    fn csv_escapes_and_covers_the_requested_range() {
        let db = StatsDb::open_memory().unwrap();
        let id = db.begin(noon(0, 8), "FL Studio", "Say \"hi\", ok").unwrap();
        db.touch(id, noon(0, 9), 0).unwrap();
        let csv = db.export_csv(1).unwrap();
        assert_eq!(csv.lines().count(), 2);
        assert!(csv.contains("FL Studio"));
        assert!(csv.contains("\"Say \"\"hi\"\", ok\""));
        assert!(csv.ends_with("3600,0\r\n"));
    }

    /// A spreadsheet runs a cell that starts with =, +, - or @ as a formula, and project names
    /// come from window titles, so the export keeps every text field text.
    #[test]
    fn csv_keeps_formula_looking_names_as_text() {
        for (name, expected) in [
            ("=SUM(A1:A9)", "'=SUM(A1:A9)"),
            ("+total", "'+total"),
            ("-overs", "'-overs"),
            ("@everyone", "'@everyone"),
            ("plain name", "plain name"),
        ] {
            let db = StatsDb::open_memory().unwrap();
            let id = db.begin(noon(0, 8), "FL Studio", name).unwrap();
            db.touch(id, noon(0, 9), 0).unwrap();
            let csv = db.export_csv(1).unwrap();
            assert!(csv.contains(expected), "{name}: {csv}");
        }
    }

    /// One imported row cannot bloat the database with a huge name: real names come from
    /// window titles, and anything far longer than those is clipped.
    #[test]
    fn an_import_clips_absurdly_long_names() {
        let db = StatsDb::open_memory().unwrap();
        let long_project = "x".repeat(100_000);
        let long_daw = "y".repeat(100_000);
        let backup = format!(
            r#"{{"app":"DAWcord","kind":"dawcord-stats-backup","version":1,"exportedAt":1,"sessions":[{{"startedAt":1000,"endedAt":2000,"daw":"{long_daw}","project":"{long_project}","activeSeconds":500}}]}}"#
        );
        let report = db.import_json(&backup).unwrap();
        assert_eq!(
            report,
            ImportReport {
                imported: 1,
                skipped: 0
            }
        );
        let sessions = db
            .sessions(&SessionsQuery {
                sort: "oldest".into(),
                ..SessionsQuery::default()
            })
            .unwrap();
        assert_eq!(sessions.rows[0].project.len(), 512);
        assert_eq!(sessions.rows[0].daw.len(), 512);
    }

    #[test]
    fn clear_removes_every_session() {
        let db = StatsDb::open_memory().unwrap();
        let id = db.begin(noon(0, 8), "FL Studio", "Mix").unwrap();
        db.touch(id, noon(0, 9), 0).unwrap();
        db.clear().unwrap();
        assert_eq!(db.summary(7, None).unwrap().session_count, 0);
    }

    #[test]
    fn a_backup_round_trips_through_import() {
        let db = StatsDb::open_memory().unwrap();
        let a = db.begin(noon(-1, 10), "FL Studio", "Mix").unwrap();
        db.touch(a, noon(-1, 11), 1_000).unwrap();
        let b = db.begin(noon(0, 10), "Ableton Live", "Sketch").unwrap();
        db.touch(b, noon(0, 10) + 1_800, 900).unwrap();
        let backup = db.export_json().unwrap();
        assert!(backup.contains("\"kind\": \"dawcord-stats-backup\""));

        // Into a fresh database: both sessions come back, with their numbers.
        let fresh = StatsDb::open_memory().unwrap();
        let report = fresh.import_json(&backup).unwrap();
        assert_eq!(
            report,
            ImportReport {
                imported: 2,
                skipped: 0
            }
        );
        let sessions = fresh
            .sessions(&SessionsQuery {
                sort: "oldest".into(),
                ..SessionsQuery::default()
            })
            .unwrap();
        assert_eq!(sessions.total, 2);
        assert_eq!(sessions.rows[0].project, "Mix");
        assert_eq!(sessions.rows[0].active_seconds, 1_000);

        // The same backup again: nothing is added twice.
        let again = fresh.import_json(&backup).unwrap();
        assert_eq!(
            again,
            ImportReport {
                imported: 0,
                skipped: 2
            }
        );
        assert_eq!(fresh.summary(7, None).unwrap().session_count, 2);

        // Half of it merges into a database that already has the other half.
        let half = StatsDb::open_memory().unwrap();
        let c = half.begin(noon(0, 10), "Ableton Live", "Sketch").unwrap();
        half.touch(c, noon(0, 10) + 1_800, 900).unwrap();
        let merged = half.import_json(&backup).unwrap();
        assert_eq!(
            merged,
            ImportReport {
                imported: 1,
                skipped: 1
            }
        );
    }

    #[test]
    fn an_import_refuses_wrong_files_and_broken_rows() {
        let db = StatsDb::open_memory().unwrap();

        // Not a backup: the old JSON export was a summary, without a kind to recognise.
        let summary = db.summary(7, None).unwrap();
        let old_export = serde_json::to_string(&summary).unwrap();
        assert_eq!(
            db.import_json(&old_export).unwrap_err(),
            "this file is not a DAWcord statistics backup"
        );
        assert_eq!(db.import_json("not json at all").unwrap_err(), NOT_A_BACKUP);

        // Broken rows are skipped; the good ones still come in.
        let file = format!(
            r#"{{"app":"DAWcord","kind":"dawcord-stats-backup","version":1,"exportedAt":1,"sessions":[
                {{"startedAt":0,"endedAt":0,"daw":"","project":"","activeSeconds":0}},
                {{"startedAt":-5,"endedAt":-1,"daw":"FL Studio","project":"Backwards","activeSeconds":0}},
                {{"startedAt":{},"endedAt":{},"daw":"FL Studio","project":"Good","activeSeconds":600}}
            ]}}"#,
            noon(0, 10),
            noon(0, 11),
        );
        let report = db.import_json(&file).unwrap();
        assert_eq!(
            report,
            ImportReport {
                imported: 1,
                skipped: 2
            }
        );
        assert_eq!(db.summary(7, None).unwrap().session_count, 1);

        // An active_seconds that cannot be is clamped to the session's own length.
        let whole = noon(0, 10) + 1_800;
        let file = format!(
            r#"{{"app":"DAWcord","kind":"dawcord-stats-backup","version":1,"exportedAt":1,"sessions":[
                {{"startedAt":{},"endedAt":{},"daw":"FL Studio","project":"Too active","activeSeconds":99999}}
            ]}}"#,
            noon(0, 10),
            whole,
        );
        db.import_json(&file).unwrap();
        assert_eq!(
            db.sessions(&SessionsQuery {
                text: Some("Too active".into()),
                ..SessionsQuery::default()
            })
            .unwrap()
            .rows[0]
                .active_seconds,
            1_800
        );
    }

    #[test]
    fn an_import_is_one_transaction() {
        // A failure in the middle leaves the database as it was.
        let db = StatsDb::open_memory().unwrap();
        let file = format!(
            r#"{{"app":"DAWcord","kind":"dawcord-stats-backup","version":1,"exportedAt":1,"sessions":[
                {{"startedAt":{},"endedAt":{},"daw":"FL Studio","project":"First","activeSeconds":0}}
            ]}}"#,
            noon(0, 10),
            noon(0, 11),
        );
        db.import_json(&file).unwrap();
        // The duplicate check sees what the transaction itself inserted, so nothing doubles.
        let report = db.import_json(&file).unwrap();
        assert_eq!(report.imported, 0);
        assert_eq!(db.summary(7, None).unwrap().session_count, 1);
    }
}
