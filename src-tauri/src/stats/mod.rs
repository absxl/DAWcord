//! Session statistics: time per project, per DAW, per day and per week, stored only on this computer.

mod db;

// The types travel over IPC and through serde; not every one is named in Rust code.
#[allow(unused_imports)]
pub use db::{
    DawTotal, DayTotal, ImportReport, LongestSession, PreviousPeriod, ProjectTotal, SessionRow,
    SessionsPage, SessionsQuery, StatsDb, StatsSummary, Streak, WeekTotal,
};
