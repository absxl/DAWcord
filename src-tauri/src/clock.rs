//! The clock reading the app stores: seconds since 1970, as statistics and update markers hold
//! them.

use std::time::{SystemTime, UNIX_EPOCH};

/// Seconds since 1970, or zero if the system clock were set before that year.
pub fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs() as i64)
        .unwrap_or(0)
}
